"""Direct messages between two members. Participants only, nothing public."""

import hashlib
import logging
from datetime import UTC, datetime
from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from pymongo.errors import DuplicateKeyError, PyMongoError

from app.access import content_filter_allows, require_profile
from app.auth.dependencies import AuthenticatedUser, require_user
from app.posts.routes import PostCreate
from app.rate_limit import enforce_shared_rate_limit

logger = logging.getLogger("ahoya.messages")
router = APIRouter(prefix="/v1/conversations", tags=["conversations"])


class ConversationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    username: str = Field(pattern=r"^[a-z0-9_]{3,24}$")


def _conversation_id(first: str, second: str) -> str:
    pair = ":".join(sorted([first, second]))
    return hashlib.sha256(pair.encode("utf-8")).hexdigest()[:32]


def _participants(document: dict[str, Any]) -> list[str]:
    value = document.get("participant_user_ids")
    if not isinstance(value, list):
        return []
    return [item for item in value if isinstance(item, str)]


async def _other_profile(
    database: Any, document: dict[str, Any], user_id: str
) -> dict[str, Any] | None:
    others = [item for item in _participants(document) if item != user_id]
    if len(others) != 1:
        return None
    profile = await database["profiles"].find_one(
        {"user_id": others[0]},
        projection={"username": 1, "display_name": 1},
    )
    return dict(profile) if profile is not None else None


def _public_conversation(document: dict[str, Any], other: dict[str, Any] | None) -> dict[str, Any]:
    updated_at = document.get("updated_at")
    return {
        "id": document.get("_id"),
        "other": {
            "username": other.get("username") if other else None,
            "display_name": other.get("display_name") if other else None,
        },
        "updated_at": updated_at.isoformat() if isinstance(updated_at, datetime) else None,
    }


def _public_message(document: dict[str, Any], user_id: str) -> dict[str, Any]:
    created_at = document.get("created_at")
    return {
        "id": document.get("_id"),
        "body": document.get("body"),
        "mine": document.get("sender_user_id") == user_id,
        "created_at": created_at.isoformat() if isinstance(created_at, datetime) else None,
    }


async def _require_participant(database: Any, conversation_id: str, user_id: str) -> dict[str, Any]:
    document = await database["conversations"].find_one({"_id": conversation_id})
    # 404, not 403: non-participants learn nothing about the conversation.
    if document is None or user_id not in _participants(document):
        raise HTTPException(status_code=404, detail="conversation_not_found")
    return dict(document)


@router.post("", status_code=201)
async def create_conversation(
    payload: ConversationCreate,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    await require_profile(database, user.user_id, request.app.state.settings)
    other = await database["profiles"].find_one(
        {"username": payload.username},
        projection={"user_id": 1, "username": 1, "display_name": 1},
    )
    if other is None or not isinstance(other.get("user_id"), str):
        raise HTTPException(status_code=404, detail="profile_not_found")
    if other["user_id"] == user.user_id:
        raise HTTPException(status_code=422, detail="cannot_message_self")
    from app.moderation.routes import is_blocked_between

    if await is_blocked_between(database, user.user_id, other["user_id"]):
        raise HTTPException(status_code=403, detail="blocked")
    conversation_id = _conversation_id(user.user_id, other["user_id"])
    existing = await database["conversations"].find_one({"_id": conversation_id})
    if existing is None:
        await enforce_shared_rate_limit(
            database,
            request.app.state.settings,
            "conversation-create",
            user.user_id,
            limit=20,
            window_seconds=3600,
        )
        now = datetime.now(UTC)
        document: dict[str, Any] = {
            "_id": conversation_id,
            "participant_user_ids": sorted([user.user_id, other["user_id"]]),
            "created_at": now,
            "updated_at": now,
        }
        try:
            await database["conversations"].insert_one(document)
            existing = document
        except DuplicateKeyError:
            existing = await database["conversations"].find_one({"_id": conversation_id})
        except PyMongoError as exc:
            logger.warning("conversation_create_failed", extra={"error_type": type(exc).__name__})
            raise HTTPException(status_code=503) from exc
    if existing is None:
        raise HTTPException(status_code=503)
    response.headers["Cache-Control"] = "private, no-store"
    return {"conversation": _public_conversation(existing, other)}


@router.get("")
async def list_conversations(
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0, le=1000)] = 0,
) -> dict[str, Any]:
    database = request.app.state.database
    await require_profile(database, user.user_id, request.app.state.settings)
    try:
        cursor = database["conversations"].find({"participant_user_ids": user.user_id})
        documents: list[dict[str, Any]] = []
        skipped = 0
        async for document in cursor.sort("updated_at", -1):
            if skipped < offset:
                skipped += 1
                continue
            documents.append(document)
            if len(documents) >= limit:
                break
        await cursor.close()
        conversations = []
        for document in documents:
            other = await _other_profile(database, document, user.user_id)
            conversations.append(_public_conversation(document, other))
    except PyMongoError as exc:
        logger.warning("conversation_list_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"conversations": conversations}


@router.get("/{conversation_id}/messages")
async def list_messages(
    conversation_id: str,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
    limit: Annotated[int, Query(ge=1, le=50)] = 50,
    offset: Annotated[int, Query(ge=0, le=1000)] = 0,
) -> dict[str, Any]:
    database = request.app.state.database
    await require_profile(database, user.user_id, request.app.state.settings)
    await _require_participant(database, conversation_id, user.user_id)
    try:
        cursor = database["messages"].find({"conversation_id": conversation_id})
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
        logger.warning("message_list_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    documents.reverse()
    response.headers["Cache-Control"] = "private, no-store"
    return {"messages": [_public_message(document, user.user_id) for document in documents]}


@router.post("/{conversation_id}/messages", status_code=201)
async def create_message(
    conversation_id: str,
    payload: PostCreate,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    await require_profile(database, user.user_id, request.app.state.settings)
    conversation = await _require_participant(database, conversation_id, user.user_id)
    from app.moderation.routes import is_blocked_between

    others = [item for item in _participants(conversation) if item != user.user_id]
    if others and await is_blocked_between(database, user.user_id, others[0]):
        raise HTTPException(status_code=403, detail="blocked")
    if not content_filter_allows(payload.body):
        raise HTTPException(status_code=422, detail="contact_details_not_allowed")
    await enforce_shared_rate_limit(
        database,
        request.app.state.settings,
        "message-create",
        user.user_id,
        limit=30,
        window_seconds=60,
    )
    now = datetime.now(UTC)
    document: dict[str, Any] = {
        "_id": uuid4().hex,
        "conversation_id": conversation_id,
        "sender_user_id": user.user_id,
        "body": payload.body,
        "created_at": now,
    }
    try:
        await database["messages"].insert_one(document)
        await database["conversations"].update_one(
            {"_id": conversation_id},
            {"$set": {"updated_at": now}},
        )
    except PyMongoError as exc:
        logger.warning("message_create_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"message": _public_message(document, user.user_id)}
