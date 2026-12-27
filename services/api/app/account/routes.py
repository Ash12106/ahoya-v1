"""Authenticated, MongoDB-backed account data export."""

import json
import logging
from collections.abc import AsyncIterator
from datetime import UTC, date, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from pymongo.errors import PyMongoError

from app.auth.dependencies import AuthenticatedUser, require_user
from app.auth.security import decrypt_date_of_birth, decrypt_profile_contact, encrypt_date_of_birth
from app.config import Settings
from app.profiles.media import delete_profile_media_objects
from app.rate_limit import enforce_shared_rate_limit

logger = logging.getLogger("ahoya.account")
router = APIRouter(prefix="/v1/account", tags=["account"])


def _timestamp(value: object) -> str | None:
    """Serialize a stored MongoDB timestamp as an explicit UTC value."""
    if not isinstance(value, datetime):
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(UTC).isoformat()


def _history_timestamps(value: object) -> list[str]:
    if not isinstance(value, list):
        return []
    return [timestamp for item in value if (timestamp := _timestamp(item)) is not None]


def _json_bytes(value: object) -> bytes:
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode(
        "utf-8"
    )


def _optional_text(value: object) -> str | None:
    return value if isinstance(value, str) else None


def _media_export(profile: dict[str, Any], kind: str) -> dict[str, object] | None:
    media = profile.get(f"{kind}_media")
    if not isinstance(media, dict) or not isinstance(media.get("object_key"), str):
        return None
    return {
        "path": f"/api/profile/media/{kind}",
        "content_type": "image/webp",
        "updated_at": _timestamp(media.get("updated_at")),
    }


def _profile_export(profile: dict[str, Any], user_id: str, settings: Settings) -> dict[str, object]:
    has_dob = any(key in profile for key in ("dob_key_id", "dob_nonce", "dob_ciphertext"))
    date_of_birth = decrypt_date_of_birth(profile, user_id, settings) if has_dob else None
    return {
        "username": _optional_text(profile.get("username")),
        "display_name": _optional_text(profile.get("display_name")),
        "date_of_birth": date_of_birth.isoformat() if date_of_birth is not None else None,
        "contact_email": decrypt_profile_contact(profile, "contact_email", user_id, settings),
        "phone_number": decrypt_profile_contact(profile, "phone_number", user_id, settings),
        "cover_alt_text": _optional_text(profile.get("cover_alt_text")),
        "avatar_media": _media_export(profile, "avatar"),
        "cover_media": _media_export(profile, "cover"),
        "created_at": _timestamp(profile.get("created_at")),
        "updated_at": _timestamp(profile.get("updated_at")),
        "username_change_timestamps": _history_timestamps(profile.get("username_change_history")),
        "contact_email_change_timestamps": _history_timestamps(
            profile.get("contact_email_change_history")
        ),
    }


def _consent_export(event: dict[str, Any]) -> dict[str, object]:
    scope = event.get("scope")
    exported_scope = (
        [item for item in scope if isinstance(item, str)] if isinstance(scope, list) else []
    )
    return {
        "purpose": event.get("purpose") if isinstance(event.get("purpose"), str) else None,
        "scope": exported_scope,
        "notice_version": (
            event.get("notice_version") if isinstance(event.get("notice_version"), str) else None
        ),
        "provider_terms_version": (
            event.get("provider_terms_version")
            if isinstance(event.get("provider_terms_version"), str)
            else None
        ),
        "consented_at": _timestamp(event.get("consented_at")),
        "withdrawn_at": _timestamp(event.get("withdrawn_at")),
    }


@router.get("/export")
async def export_account_data(
    request: Request,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> StreamingResponse:
    """Stream the caller's allowlisted account, profile, and consent data."""
    database = request.app.state.database
    try:
        account = await database["users"].find_one(
            {"_id": user.user_id, "status": "active"},
            projection={"_id": 0, "status": 1, "created_at": 1, "last_login_at": 1},
        )
        if account is None:
            raise HTTPException(status_code=401)
        profile = await database["profiles"].find_one(
            {"user_id": user.user_id},
            projection={"_id": 0, "user_id": 0},
        )
        profile_data = (
            _profile_export(profile, user.user_id, request.app.state.settings)
            if profile is not None
            else None
        )
        consent_cursor = (
            database["consent_events"]
            .find(
                {"user_id": user.user_id},
                projection={
                    "_id": 0,
                    "purpose": 1,
                    "scope": 1,
                    "notice_version": 1,
                    "provider_terms_version": 1,
                    "consented_at": 1,
                    "withdrawn_at": 1,
                },
            )
            .sort("consented_at", 1)
        )
    except HTTPException:
        raise
    except ValueError as exc:
        logger.error("account_export_pii_decrypt_failed", extra={"field": "profile"})
        raise HTTPException(status_code=503) from exc
    except PyMongoError as exc:
        logger.warning("account_export_read_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc

    account_data = {
        "status": _optional_text(account.get("status")),
        "created_at": _timestamp(account.get("created_at")),
        "last_login_at": _timestamp(account.get("last_login_at")),
    }

    async def content() -> AsyncIterator[bytes]:
        yield b'{"format_version":1,"account":'
        yield _json_bytes(account_data)
        yield b',"profile":'
        yield _json_bytes(profile_data)
        yield b',"consents":['
        first = True
        try:
            async for event in consent_cursor:
                if not first:
                    yield b","
                yield _json_bytes(_consent_export(event))
                first = False
        except PyMongoError as exc:
            logger.warning("account_export_stream_failed", extra={"error_type": type(exc).__name__})
            raise
        finally:
            await consent_cursor.close()
        yield b"]}\n"

    return StreamingResponse(
        content(),
        media_type="application/json",
        headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": 'attachment; filename="ahoya-account-export.json"',
            "X-Content-Type-Options": "nosniff",
        },
    )


def _requested_dob(document: dict[str, Any], user_id: str, request: Request) -> str | None:
    encrypted = document.get("requested_dob_encrypted")
    if not isinstance(encrypted, dict):
        return None
    try:
        return decrypt_date_of_birth(encrypted, user_id, request.app.state.settings).isoformat()
    except ValueError:
        return None


class DobCorrectionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    requested_date_of_birth: date


class AccountDeleteInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    confirm_username: str = Field(min_length=1, max_length=64)


@router.post("/dob-correction", status_code=201)
async def request_dob_correction(
    payload: DobCorrectionInput,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    """Record a DOB correction request for review. DOB itself is not changed here:
    it was ID-screened, so correction needs verification, not a silent edit."""
    today = datetime.now(UTC).date()
    if payload.requested_date_of_birth > today or payload.requested_date_of_birth.year < 1900:
        raise HTTPException(status_code=422, detail="invalid_date_of_birth")
    database = request.app.state.database
    await enforce_shared_rate_limit(
        database,
        request.app.state.settings,
        "dob-correction",
        user.user_id,
        limit=3,
        window_seconds=86400,
    )
    from uuid import uuid4

    try:
        pending = await database["dob_correction_requests"].find_one(
            {"user_id": user.user_id, "status": "pending"}
        )
        if pending is not None:
            raise HTTPException(status_code=409)
        document: dict[str, Any] = {
            "_id": uuid4().hex,
            "user_id": user.user_id,
            "requested_dob_encrypted": encrypt_date_of_birth(
                payload.requested_date_of_birth, user.user_id, request.app.state.settings
            ),
            "status": "pending",
            "created_at": datetime.now(UTC),
        }
        await database["dob_correction_requests"].insert_one(document)
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {
        "request": {
            "id": document["_id"],
            "requested_date_of_birth": payload.requested_date_of_birth.isoformat(),
            "status": "pending",
            "created_at": document["created_at"].isoformat(),
        }
    }


@router.get("/dob-correction")
async def list_dob_corrections(
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    database = request.app.state.database
    try:
        cursor = database["dob_correction_requests"].find({"user_id": user.user_id})
        requests = []
        async for document in cursor.sort("created_at", -1):
            created_at = document.get("created_at")
            requests.append(
                {
                    "id": document.get("_id"),
                    "requested_date_of_birth": _requested_dob(document, user.user_id, request),
                    "status": document.get("status"),
                    "created_at": created_at.isoformat()
                    if isinstance(created_at, datetime)
                    else None,
                }
            )
            if len(requests) >= 20:
                break
        await cursor.close()
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"requests": requests}


@router.delete("")
async def delete_account(
    payload: AccountDeleteInput,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, Any]:
    """Delete the caller's account and personal content. Confirmation must
    match the profile username (or DELETE when no profile exists yet)."""
    database = request.app.state.database
    profile = await database["profiles"].find_one(
        {"user_id": user.user_id}, projection={"username": 1}
    )
    expected = profile.get("username") if profile and profile.get("username") else "DELETE"
    if payload.confirm_username != expected:
        raise HTTPException(status_code=422, detail="confirmation_mismatch")
    deleted: dict[str, int] = {}
    # Media first: if object erasure fails, nothing else is removed.
    deleted["media_objects"] = await delete_profile_media_objects(
        database, request.app.state.settings, user.user_id
    )
    try:
        # Deactivate first so no new session can start during the cascade.
        await database["users"].update_one({"_id": user.user_id}, {"$set": {"status": "deleting"}})
        # Groups owned by the caller go with their posts; membership elsewhere ends.
        owned_cursor = database["groups"].find({"owner_user_id": user.user_id})
        owned_ids = []
        async for group in owned_cursor:
            owned_ids.append(group.get("_id"))
        await owned_cursor.close()
        for group_id in owned_ids:
            result = await database["posts"].delete_many({"group_id": group_id})
            deleted["group_posts"] = deleted.get("group_posts", 0) + result.deleted_count
        result = await database["groups"].delete_many({"owner_user_id": user.user_id})
        deleted["owned_groups"] = result.deleted_count
        await database["groups"].update_many(
            {"member_user_ids": user.user_id},
            {"$pull": {"member_user_ids": user.user_id}},
        )
        # Conversations the caller took part in are erased with their messages.
        conversation_cursor = database["conversations"].find({"participant_user_ids": user.user_id})
        conversation_ids = []
        async for conversation in conversation_cursor:
            conversation_ids.append(conversation.get("_id"))
        await conversation_cursor.close()
        for conversation_id in conversation_ids:
            result = await database["messages"].delete_many({"conversation_id": conversation_id})
            deleted["messages"] = deleted.get("messages", 0) + result.deleted_count
        result = await database["conversations"].delete_many({"participant_user_ids": user.user_id})
        deleted["conversations"] = result.deleted_count
        for collection, query in (
            ("blocks", {"blocker_user_id": user.user_id}),
            ("blocks", {"blocked_user_id": user.user_id}),
            ("reports", {"reporter_user_id": user.user_id}),
            ("stories", {"author_user_id": user.user_id}),
            ("posts", {"author_user_id": user.user_id}),
            ("consent_events", {"user_id": user.user_id}),
            ("dob_correction_requests", {"user_id": user.user_id}),
            ("profiles", {"user_id": user.user_id}),
            ("auth_sessions", {"user_id": user.user_id}),
            ("email_verification_tokens", {"user_id": user.user_id}),
            ("password_reset_tokens", {"user_id": user.user_id}),
            ("users", {"_id": user.user_id}),
        ):
            result = await database[collection].delete_many(query)
            deleted[collection] = result.deleted_count
    except PyMongoError as exc:
        logger.warning("account_delete_failed", extra={"error_type": type(exc).__name__})
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"deleted": True, "counts": deleted}
