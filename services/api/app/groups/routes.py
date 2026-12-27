"""Community groups: create, discover, join, leave, and member posts."""

import logging
import unicodedata
from datetime import UTC, datetime
from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pymongo.errors import PyMongoError

from app.auth.dependencies import AuthenticatedUser, require_user
from app.posts.routes import PostCreate, content_filter_allows, public_post
from app.rate_limit import enforce_shared_rate_limit

logger = logging.getLogger("ahoya.groups")
router = APIRouter(prefix="/v1/groups", tags=["groups"])


def _clean_text(value: str) -> str:
    if any(
        unicodedata.category(character) in {"Cc", "Cs"} and character not in "\n\t"
        for character in value
    ):
        raise ValueError("Text contains unsupported characters")
    return value


class GroupCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=3, max_length=60)
    description: str = Field(default="", max_length=280)

    @field_validator("name", "description")
    @classmethod
    def reject_control_characters(cls, value: str) -> str:
        return _clean_text(value)


async def require_profile(database: Any, user_id: str, settings: Any = None) -> dict[str, Any]:
    """Completed profile plus active terms/privacy consent.

    Withdrawal must restrict use, not only erase data: without active
    consent the member cannot use social routes until they re-consent.
    """
    profile = await database["profiles"].find_one(
        {"user_id": user_id},
        projection={"username": 1, "display_name": 1},
    )
    if profile is None or not profile.get("username"):
        raise HTTPException(status_code=403, detail="profile_required")
    versions = {
        "terms_of_service": getattr(settings, "terms_of_service_notice_version", None),
        "privacy_notice": getattr(settings, "privacy_notice_version", None),
    }
    for purpose, version in versions.items():
        query: dict[str, Any] = {
            "user_id": user_id,
            "purpose": purpose,
            "withdrawn_at": {"$exists": False},
        }
        if version:
            query["notice_version"] = version
        accepted = await database["consent_events"].find_one(query)
        if accepted is None:
            raise HTTPException(status_code=403, detail="consent_required")
    return dict(profile)


def _members(document: dict[str, Any]) -> list[str]:
    members = document.get("member_user_ids")
    if not isinstance(members, list):
        return []
    return [member for member in members if isinstance(member, str)]


def _public_group(document: dict[str, Any], user_id: str) -> dict[str, Any]:
    members = _members(document)
    created_at = document.get("created_at")
    return {
        "id": document.get("_id"),
        "name": document.get("name"),
        "description": document.get("description") or "",
        "member_count": len(members),
        "is_member": user_id in members,
        "is_owner": document.get("owner_user_id") == user_id,
        "created_at": created_at.isoformat() if isinstance(created_at, datetime) else None,
    }


async def _get_group(database: Any, group_id: str) -> dict[str, Any]:
    group = await database["groups"].find_one({"_id": group_id})
    if group is None:
        raise HTTPException(status_code=404, detail="group_not_found")
    return dict(group)


@router.post("", status_code=201)
async def create_group(
    payload: GroupCreate,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    await require_profile(database, user.user_id, request.app.state.settings)
    if not content_filter_allows(payload.name) or not content_filter_allows(payload.description):
        raise HTTPException(status_code=422, detail="contact_details_not_allowed")
    await enforce_shared_rate_limit(
        database,
        request.app.state.settings,
        "group-create",
        user.user_id,
        limit=5,
        window_seconds=3600,
    )
    document: dict[str, Any] = {
        "_id": uuid4().hex,
        "name": payload.name,
        "description": payload.description,
        "owner_user_id": user.user_id,
        "member_user_ids": [user.user_id],
        "created_at": datetime.now(UTC),
    }
    try:
        await database["groups"].insert_one(document)
    except PyMongoError as exc:
        logger.warning("group_create_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"group": _public_group(document, user.user_id)}


@router.get("")
async def list_groups(
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0, le=1000)] = 0,
) -> dict[str, Any]:
    database = request.app.state.database
    try:
        cursor = database["groups"].find({})
        documents: list[dict[str, Any]] = []
        skipped = 0
        async for document in cursor.sort("created_at", -1):
            if skipped < offset:
                skipped += 1
                continue
            documents.append(document)
            if len(documents) >= limit:
                break
        await cursor.close()
    except PyMongoError as exc:
        logger.warning("group_list_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"groups": [_public_group(document, user.user_id) for document in documents]}


@router.post("/{group_id}/join")
async def join_group(
    group_id: str,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    await require_profile(database, user.user_id, request.app.state.settings)
    group = await _get_group(database, group_id)
    if user.user_id not in _members(group):
        await enforce_shared_rate_limit(
            database,
            request.app.state.settings,
            "group-join",
            user.user_id,
            limit=20,
            window_seconds=3600,
        )
        try:
            await database["groups"].update_one(
                {"_id": group_id},
                {"$addToSet": {"member_user_ids": user.user_id}},
            )
        except PyMongoError as exc:
            raise HTTPException(status_code=503) from exc
        group = await _get_group(database, group_id)
    response.headers["Cache-Control"] = "private, no-store"
    return {"group": _public_group(group, user.user_id)}


@router.post("/{group_id}/leave")
async def leave_group(
    group_id: str,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    group = await _get_group(database, group_id)
    if group.get("owner_user_id") == user.user_id:
        raise HTTPException(status_code=409, detail="owner_cannot_leave")
    if user.user_id in _members(group):
        try:
            await database["groups"].update_one(
                {"_id": group_id},
                {"$pull": {"member_user_ids": user.user_id}},
            )
        except PyMongoError as exc:
            raise HTTPException(status_code=503) from exc
        group = await _get_group(database, group_id)
    response.headers["Cache-Control"] = "private, no-store"
    return {"group": _public_group(group, user.user_id)}


async def _require_member(database: Any, group_id: str, user_id: str) -> dict[str, Any]:
    group = await _get_group(database, group_id)
    if user_id not in _members(group):
        raise HTTPException(status_code=403, detail="group_membership_required")
    return dict(group)


@router.get("/{group_id}/posts")
async def list_group_posts(
    group_id: str,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0, le=1000)] = 0,
) -> dict[str, Any]:
    database = request.app.state.database
    await _require_member(database, group_id, user.user_id)
    from app.moderation.routes import blocked_user_ids

    hidden = await blocked_user_ids(database, user.user_id)
    try:
        cursor = database["posts"].find(
            {"group_id": group_id},
            projection={"author_user_id": 1, "body": 1, "created_at": 1, "group_id": 1},
        )
        documents: list[dict[str, Any]] = []
        skipped = 0
        async for document in cursor.sort("created_at", -1):
            if document.get("author_user_id") in hidden:
                continue
            if skipped < offset:
                skipped += 1
                continue
            documents.append(document)
            if len(documents) >= limit:
                break
        await cursor.close()
        posts = []
        for document in documents:
            author = await database["profiles"].find_one(
                {"user_id": document.get("author_user_id")},
                projection={"username": 1, "display_name": 1},
            )
            posts.append(public_post(document, author))
    except PyMongoError as exc:
        logger.warning("group_post_list_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"posts": posts}


@router.post("/{group_id}/posts", status_code=201)
async def create_group_post(
    group_id: str,
    payload: PostCreate,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    profile = await require_profile(database, user.user_id, request.app.state.settings)
    await _require_member(database, group_id, user.user_id)
    if not content_filter_allows(payload.body):
        raise HTTPException(status_code=422, detail="contact_details_not_allowed")
    await enforce_shared_rate_limit(
        database,
        request.app.state.settings,
        "post-create",
        user.user_id,
        limit=10,
        window_seconds=60,
    )
    document: dict[str, Any] = {
        "_id": uuid4().hex,
        "author_user_id": user.user_id,
        "group_id": group_id,
        "body": payload.body,
        "created_at": datetime.now(UTC),
    }
    try:
        await database["posts"].insert_one(document)
    except PyMongoError as exc:
        logger.warning("group_post_create_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"post": public_post(document, profile)}


class GroupUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=3, max_length=60)
    description: str | None = Field(default=None, max_length=280)

    @field_validator("name", "description")
    @classmethod
    def reject_control_characters(cls, value: str | None) -> str | None:
        return _clean_text(value) if value is not None else None


class GroupTransfer(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    username: str = Field(pattern=r"^[a-z0-9_]{3,24}$")


async def _require_owner(database: Any, group_id: str, user_id: str) -> dict[str, Any]:
    group = await _get_group(database, group_id)
    if group.get("owner_user_id") != user_id:
        raise HTTPException(status_code=403, detail="group_owner_required")
    return group


@router.patch("/{group_id}")
async def update_group(
    group_id: str,
    payload: GroupUpdate,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    await _require_owner(database, group_id, user.user_id)
    changes = payload.model_dump(exclude_none=True)
    if not changes:
        raise HTTPException(status_code=422, detail="nothing_to_update")
    for value in changes.values():
        if not content_filter_allows(str(value)):
            raise HTTPException(status_code=422, detail="contact_details_not_allowed")
    try:
        await database["groups"].update_one(
            {"_id": group_id, "owner_user_id": user.user_id}, {"$set": changes}
        )
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    group = await _get_group(database, group_id)
    if group.get("owner_user_id") != user.user_id:
        raise HTTPException(status_code=403, detail="group_owner_required")
    response.headers["Cache-Control"] = "private, no-store"
    return {"group": _public_group(group, user.user_id)}


@router.delete("/{group_id}")
async def delete_group(
    group_id: str,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    await _require_owner(database, group_id, user.user_id)
    try:
        result = await database["groups"].delete_many(
            {"_id": group_id, "owner_user_id": user.user_id}
        )
        if result.deleted_count == 0:
            raise HTTPException(status_code=403, detail="group_owner_required")
        await database["posts"].delete_many({"group_id": group_id})
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"deleted": True}


@router.post("/{group_id}/transfer")
async def transfer_group(
    group_id: str,
    payload: GroupTransfer,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    group = await _require_owner(database, group_id, user.user_id)
    profile = await database["profiles"].find_one(
        {"username": payload.username}, projection={"user_id": 1}
    )
    if profile is None or not isinstance(profile.get("user_id"), str):
        raise HTTPException(status_code=404, detail="profile_not_found")
    new_owner = profile["user_id"]
    if new_owner == user.user_id:
        raise HTTPException(status_code=422, detail="already_owner")
    if new_owner not in _members(group):
        raise HTTPException(status_code=422, detail="new_owner_must_be_member")
    try:
        await database["groups"].update_one(
            {"_id": group_id, "owner_user_id": user.user_id, "member_user_ids": new_owner},
            {"$set": {"owner_user_id": new_owner}},
        )
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    updated = await _get_group(database, group_id)
    if updated.get("owner_user_id") != new_owner:
        raise HTTPException(status_code=409, detail="transfer_conflict")
    response.headers["Cache-Control"] = "private, no-store"
    return {"group": _public_group(updated, user.user_id)}
