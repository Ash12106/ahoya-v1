"""Blocking, reporting, and a minimal moderator review queue.

Market pattern (Mastodon docs, docs.joinmastodon.org/user/moderating):
blocking hides the blocked member from the blocker's feeds and stops
direct contact; reporting sends the target plus a note to moderators,
who resolve or dismiss from a queue. Moderator access is the
``is_moderator`` flag on the user document, set only directly in the
database by an operator; no API can grant it.
"""

import logging
from datetime import UTC, datetime
from enum import StrEnum
from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from pymongo.errors import DuplicateKeyError, PyMongoError

from app.access import content_filter_allows, require_profile
from app.auth.dependencies import AuthenticatedUser, require_user
from app.rate_limit import enforce_shared_rate_limit

logger = logging.getLogger("ahoya.moderation")
router = APIRouter(prefix="/v1", tags=["moderation"])


class BlockCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    username: str = Field(pattern=r"^[a-z0-9_]{3,24}$")


class ReportReason(StrEnum):
    SPAM = "spam"
    HARASSMENT = "harassment"
    UNSAFE = "unsafe"
    OTHER = "other"


class ReportTarget(StrEnum):
    POST = "post"
    MESSAGE = "message"
    GROUP = "group"
    USER = "user"
    STORY = "story"


class ReportCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    target_type: ReportTarget
    target_id: str = Field(min_length=1, max_length=64)
    reason: ReportReason
    note: str = Field(default="", max_length=500)


class ReportReview(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    status: str = Field(pattern=r"^(resolved|dismissed)$")
    note: str = Field(default="", max_length=500)


async def blocked_user_ids(database: Any, user_id: str) -> set[str]:
    """Members this user blocked plus members who blocked this user."""
    ids: set[str] = set()
    cursor = database["blocks"].find({"blocker_user_id": user_id})
    async for document in cursor:
        blocked = document.get("blocked_user_id")
        if isinstance(blocked, str):
            ids.add(blocked)
    await cursor.close()
    cursor = database["blocks"].find({"blocked_user_id": user_id})
    async for document in cursor:
        blocker = document.get("blocker_user_id")
        if isinstance(blocker, str):
            ids.add(blocker)
    await cursor.close()
    return ids


async def is_blocked_between(database: Any, first: str, second: str) -> bool:
    return second in await blocked_user_ids(database, first)


async def _profile_by_username(database: Any, username: str) -> dict[str, Any]:
    profile = await database["profiles"].find_one(
        {"username": username},
        projection={"user_id": 1, "username": 1, "display_name": 1},
    )
    if profile is None or not isinstance(profile.get("user_id"), str):
        raise HTTPException(status_code=404, detail="profile_not_found")
    return dict(profile)


def _public_block(profile: dict[str, Any]) -> dict[str, Any]:
    return {"username": profile.get("username"), "display_name": profile.get("display_name")}


@router.post("/blocks", status_code=201)
async def create_block(
    payload: BlockCreate,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    # Safety exit: blocking stays available after consent withdrawal.
    database = request.app.state.database
    other = await _profile_by_username(database, payload.username)
    if other["user_id"] == user.user_id:
        raise HTTPException(status_code=422, detail="cannot_block_self")
    existing = await database["blocks"].find_one(
        {"blocker_user_id": user.user_id, "blocked_user_id": other["user_id"]}
    )
    if existing is None:
        await enforce_shared_rate_limit(
            database,
            request.app.state.settings,
            "block-create",
            user.user_id,
            limit=30,
            window_seconds=3600,
        )
        try:
            await database["blocks"].insert_one(
                {
                    "_id": uuid4().hex,
                    "blocker_user_id": user.user_id,
                    "blocked_user_id": other["user_id"],
                    "created_at": datetime.now(UTC),
                }
            )
        except (DuplicateKeyError, PyMongoError) as exc:
            if not isinstance(exc, DuplicateKeyError):
                raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"block": _public_block(other)}


@router.get("/blocks")
async def list_blocks(
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    blocks: list[dict[str, Any]] = []
    cursor = database["blocks"].find({"blocker_user_id": user.user_id})
    async for document in cursor.sort("created_at", -1):
        profile = await database["profiles"].find_one(
            {"user_id": document.get("blocked_user_id")},
            projection={"username": 1, "display_name": 1},
        )
        if profile is not None:
            blocks.append(_public_block(dict(profile)))
    await cursor.close()
    response.headers["Cache-Control"] = "private, no-store"
    return {"blocks": blocks}


@router.delete("/blocks/{username}")
async def delete_block(
    username: str,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    other = await _profile_by_username(database, username)
    try:
        await database["blocks"].delete_many(
            {"blocker_user_id": user.user_id, "blocked_user_id": other["user_id"]}
        )
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"unblocked": username}


async def _validate_report_target(
    database: Any, user_id: str, target_type: ReportTarget, target_id: str
) -> str | None:
    """Return the reported member's user id when known; 404 if not visible."""
    if target_type is ReportTarget.POST:
        post = await database["posts"].find_one({"_id": target_id})
        if post is None:
            raise HTTPException(status_code=404, detail="target_not_found")
        group_id = post.get("group_id")
        if isinstance(group_id, str):
            group = await database["groups"].find_one({"_id": group_id})
            members = group.get("member_user_ids") if group is not None else None
            if not isinstance(members, list) or user_id not in members:
                raise HTTPException(status_code=404, detail="target_not_found")
        author = post.get("author_user_id")
        return author if isinstance(author, str) else None
    if target_type is ReportTarget.MESSAGE:
        message = await database["messages"].find_one({"_id": target_id})
        if message is None:
            raise HTTPException(status_code=404, detail="target_not_found")
        conversation = await database["conversations"].find_one(
            {"_id": message.get("conversation_id")}
        )
        participants = (
            conversation.get("participant_user_ids") if conversation is not None else None
        )
        if not isinstance(participants, list) or user_id not in participants:
            raise HTTPException(status_code=404, detail="target_not_found")
        sender = message.get("sender_user_id")
        return sender if isinstance(sender, str) else None
    if target_type is ReportTarget.GROUP:
        group = await database["groups"].find_one({"_id": target_id})
        if group is None:
            raise HTTPException(status_code=404, detail="target_not_found")
        owner = group.get("owner_user_id")
        return owner if isinstance(owner, str) else None
    if target_type is ReportTarget.STORY:
        story = await database["stories"].find_one({"_id": target_id})
        expires_at = story.get("expires_at") if story is not None else None
        if isinstance(expires_at, datetime) and expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=UTC)
        if story is None or not isinstance(expires_at, datetime) or expires_at <= datetime.now(UTC):
            raise HTTPException(status_code=404, detail="target_not_found")
        author = story.get("author_user_id")
        return author if isinstance(author, str) else None
    profile = await _profile_by_username(database, target_id)
    return str(profile["user_id"])


def _public_report(document: dict[str, Any]) -> dict[str, Any]:
    created_at = document.get("created_at")
    return {
        "id": document.get("_id"),
        "target_type": document.get("target_type"),
        "target_id": document.get("target_id"),
        "reason": document.get("reason"),
        "note": document.get("note") or "",
        "status": document.get("status"),
        "created_at": created_at.isoformat() if isinstance(created_at, datetime) else None,
    }


@router.post("/reports", status_code=201)
async def create_report(
    payload: ReportCreate,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    # Safety exit: reporting stays available after consent withdrawal.
    database = request.app.state.database
    if payload.note and not content_filter_allows(payload.note):
        raise HTTPException(status_code=422, detail="contact_details_not_allowed")
    reported_user_id = await _validate_report_target(
        database, user.user_id, payload.target_type, payload.target_id
    )
    if reported_user_id == user.user_id:
        raise HTTPException(status_code=422, detail="cannot_report_self")
    existing = await database["reports"].find_one(
        {
            "reporter_user_id": user.user_id,
            "target_type": payload.target_type.value,
            "target_id": payload.target_id,
            "status": "open",
        }
    )
    if existing is not None:
        response.headers["Cache-Control"] = "private, no-store"
        return {"report": _public_report(dict(existing)), "duplicate": True}
    await enforce_shared_rate_limit(
        database,
        request.app.state.settings,
        "report-create",
        user.user_id,
        limit=20,
        window_seconds=3600,
    )
    document: dict[str, Any] = {
        "_id": uuid4().hex,
        "reporter_user_id": user.user_id,
        "reported_user_id": reported_user_id,
        "target_type": payload.target_type.value,
        "target_id": payload.target_id,
        "reason": payload.reason.value,
        "note": payload.note,
        "status": "open",
        "created_at": datetime.now(UTC),
    }
    try:
        await database["reports"].insert_one(document)
    except PyMongoError as exc:
        logger.warning("report_create_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"report": _public_report(document), "duplicate": False}


async def _require_moderator(database: Any, user_id: str) -> None:
    account = await database["users"].find_one({"_id": user_id}, projection={"is_moderator": 1})
    if account is None or account.get("is_moderator") is not True:
        raise HTTPException(status_code=403, detail="moderator_required")


async def _moderator_report(database: Any, document: dict[str, Any]) -> dict[str, Any]:
    """Queue shape: what was reported, never who reported it."""
    report = _public_report(document)
    reported_id = document.get("reported_user_id")
    if isinstance(reported_id, str):
        profile = await database["profiles"].find_one(
            {"user_id": reported_id}, projection={"username": 1}
        )
        report["reported_username"] = profile.get("username") if profile else None
    target_id = document.get("target_id")
    collection = {
        "post": "posts",
        "message": "messages",
        "group": "groups",
        "story": "stories",
    }.get(str(document.get("target_type")))
    if collection and isinstance(target_id, str):
        target = await database[collection].find_one({"_id": target_id})
        if target is not None:
            text = target.get("body") or target.get("name") or ""
            report["target_excerpt"] = str(text)[:200]
    return report


@router.get("/moderation/reports")
async def list_reports(
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
    status: Annotated[str, Query(pattern=r"^(open|resolved|dismissed)$")] = "open",
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> dict[str, Any]:
    database = request.app.state.database
    await require_profile(database, user.user_id, request.app.state.settings)
    await _require_moderator(database, user.user_id)
    reports: list[dict[str, Any]] = []
    cursor = database["reports"].find({"status": status})
    async for document in cursor.sort("created_at", -1):
        reports.append(await _moderator_report(database, dict(document)))
        if len(reports) >= limit:
            break
    await cursor.close()
    response.headers["Cache-Control"] = "private, no-store"
    return {"reports": reports}


@router.patch("/moderation/reports/{report_id}")
async def review_report(
    report_id: str,
    payload: ReportReview,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    await require_profile(database, user.user_id, request.app.state.settings)
    await _require_moderator(database, user.user_id)
    if payload.note and not content_filter_allows(payload.note):
        raise HTTPException(status_code=422, detail="contact_details_not_allowed")
    report = await database["reports"].find_one({"_id": report_id})
    if report is None:
        raise HTTPException(status_code=404, detail="report_not_found")
    if user.user_id in {report.get("reporter_user_id"), report.get("reported_user_id")}:
        raise HTTPException(status_code=403, detail="cannot_review_own_report")
    if report.get("status") != "open":
        raise HTTPException(status_code=409, detail="report_already_reviewed")
    try:
        await database["reports"].update_one(
            {"_id": report_id},
            {
                "$set": {
                    "status": payload.status,
                    "review_note": payload.note,
                    "reviewed_by_user_id": user.user_id,
                    "reviewed_at": datetime.now(UTC),
                }
            },
        )
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    updated = await database["reports"].find_one({"_id": report_id})
    response.headers["Cache-Control"] = "private, no-store"
    return {"report": await _moderator_report(database, dict(updated or report))}
