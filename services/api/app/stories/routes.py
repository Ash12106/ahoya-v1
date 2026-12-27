"""Text stories that expire 24 hours after posting.

The 24-hour lifetime matches the market pattern (Instagram Help: stories
disappear after 24 hours). Media stories are not offered yet: the only
verified media pipeline is owner-scoped private profile images in R2,
with no public serving or expiry cleanup for story objects, so text is
the honest scope.
"""

import logging
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pymongo.errors import PyMongoError

from app.auth.dependencies import AuthenticatedUser, require_user
from app.groups.routes import require_profile
from app.moderation.routes import blocked_user_ids
from app.posts.routes import PostCreate, content_filter_allows
from app.rate_limit import enforce_shared_rate_limit

logger = logging.getLogger("ahoya.stories")
router = APIRouter(prefix="/v1/stories", tags=["stories"])
STORY_LIFETIME = timedelta(hours=24)


def _iso(value: object) -> str | None:
    if not isinstance(value, datetime):
        return None
    # MongoDB returns naive UTC datetimes; label them so clients do not
    # parse the expiry as local time.
    aware = value if value.tzinfo is not None else value.replace(tzinfo=UTC)
    return aware.isoformat()


def _public_story(
    document: dict[str, Any], author: dict[str, Any] | None, user_id: str = ""
) -> dict[str, Any]:
    return {
        "id": document.get("_id"),
        "body": document.get("body"),
        "is_mine": document.get("author_user_id") == user_id,
        "created_at": _iso(document.get("created_at")),
        "expires_at": _iso(document.get("expires_at")),
        "author": {
            "username": author.get("username") if author else None,
            "display_name": author.get("display_name") if author else None,
        },
    }


@router.post("", status_code=201)
async def create_story(
    payload: PostCreate,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    profile = await require_profile(database, user.user_id, request.app.state.settings)
    if not content_filter_allows(payload.body):
        raise HTTPException(status_code=422, detail="contact_details_not_allowed")
    await enforce_shared_rate_limit(
        database,
        request.app.state.settings,
        "story-create",
        user.user_id,
        limit=20,
        window_seconds=3600,
    )
    now = datetime.now(UTC)
    document: dict[str, Any] = {
        "_id": uuid4().hex,
        "author_user_id": user.user_id,
        "body": payload.body,
        "created_at": now,
        "expires_at": now + STORY_LIFETIME,
    }
    try:
        await database["stories"].insert_one(document)
    except PyMongoError as exc:
        logger.warning("story_create_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"story": _public_story(document, profile, user.user_id)}


@router.get("")
async def list_stories(
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
    limit: Annotated[int, Query(ge=1, le=50)] = 30,
) -> dict[str, Any]:
    database = request.app.state.database
    await require_profile(database, user.user_id, request.app.state.settings)
    hidden = await blocked_user_ids(database, user.user_id)
    now = datetime.now(UTC)
    stories: list[dict[str, Any]] = []
    try:
        cursor = database["stories"].find({"expires_at": {"$gt": now}})
        async for document in cursor.sort("created_at", -1):
            if document.get("author_user_id") in hidden:
                continue
            author = await database["profiles"].find_one(
                {"user_id": document.get("author_user_id")},
                projection={"username": 1, "display_name": 1},
            )
            stories.append(
                _public_story(dict(document), dict(author) if author else None, user.user_id)
            )
            if len(stories) >= limit:
                break
        await cursor.close()
    except PyMongoError as exc:
        logger.warning("story_list_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"stories": stories}


@router.delete("/{story_id}")
async def delete_story(
    story_id: str,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    story = await database["stories"].find_one({"_id": story_id})
    if story is None or story.get("author_user_id") != user.user_id:
        raise HTTPException(status_code=404, detail="story_not_found")
    try:
        await database["stories"].delete_many({"_id": story_id})
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"deleted": True}
