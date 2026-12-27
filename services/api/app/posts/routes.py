"""Feed posts: authenticated create/list with a content-filter hook."""

import logging
import re
import unicodedata
from datetime import UTC, datetime
from typing import Annotated, Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator
from pymongo.errors import PyMongoError

from app.auth.dependencies import AuthenticatedUser, require_user
from app.rate_limit import enforce_shared_rate_limit

logger = logging.getLogger("ahoya.posts")
router = APIRouter(prefix="/v1/posts", tags=["posts"])

_CONTACT_PATTERNS = (
    re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"),
    re.compile(r"(?:\+?\d[\s()-]*){10,}"),
)


def content_filter_allows(body: str) -> bool:
    """Under-16 safety hook: block posts sharing direct contact details.

    Accounts are 16+ today, but the filter stays as the single place
    age-based content rules plug in when younger accounts are scoped.
    """
    return not any(pattern.search(body) for pattern in _CONTACT_PATTERNS)


class PostCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    body: str = Field(min_length=1, max_length=500)

    @field_validator("body")
    @classmethod
    def reject_control_characters(cls, value: str) -> str:
        if any(
            unicodedata.category(character) in {"Cc", "Cs"} and character not in "\n\t"
            for character in value
        ):
            raise ValueError("Post contains unsupported characters")
        return value


def public_post(document: dict[str, Any], author: dict[str, Any] | None) -> dict[str, Any]:
    created_at = document.get("created_at")
    return {
        "id": document.get("_id"),
        "body": document.get("body"),
        "created_at": created_at.isoformat() if isinstance(created_at, datetime) else None,
        "author": {
            "username": author.get("username") if author else None,
            "display_name": author.get("display_name") if author else None,
        },
    }


@router.post("", status_code=201)
async def create_post(
    payload: PostCreate,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    profile = await database["profiles"].find_one(
        {"user_id": user.user_id},
        projection={"username": 1, "display_name": 1},
    )
    if profile is None or not profile.get("username"):
        raise HTTPException(status_code=403, detail="profile_required")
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
        "body": payload.body,
        "created_at": datetime.now(UTC),
    }
    try:
        await database["posts"].insert_one(document)
    except PyMongoError as exc:
        logger.warning("post_create_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"post": public_post(document, profile)}


@router.get("")
async def list_posts(
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> dict[str, Any]:
    database = request.app.state.database
    from app.moderation.routes import blocked_user_ids

    hidden = await blocked_user_ids(database, user.user_id)
    try:
        cursor = database["posts"].find(
            {"group_id": None}, projection={"author_user_id": 1, "body": 1, "created_at": 1}
        )
        documents = []
        async for document in cursor.sort("created_at", -1):
            if document.get("author_user_id") in hidden:
                continue
            documents.append(document)
            if len(documents) >= limit:
                break
        await cursor.close()
        author_ids = {document.get("author_user_id") for document in documents}
        authors: dict[str, dict[str, Any]] = {}
        for author_id in author_ids:
            if isinstance(author_id, str):
                profile = await database["profiles"].find_one(
                    {"user_id": author_id},
                    projection={"username": 1, "display_name": 1},
                )
                if profile is not None:
                    authors[author_id] = profile
    except PyMongoError as exc:
        logger.warning("post_list_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {
        "posts": [
            public_post(document, authors.get(str(document.get("author_user_id"))))
            for document in documents
        ]
    }
