"""Private, owner-scoped profile image storage in Cloudflare R2."""

import asyncio
import io
import logging
import uuid
import warnings
from datetime import UTC, datetime
from typing import Annotated, Any, Literal, cast

import boto3  # type: ignore[import-untyped]
from botocore.exceptions import BotoCoreError, ClientError  # type: ignore[import-untyped]
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from PIL import Image, UnidentifiedImageError
from starlette.responses import StreamingResponse

from app.access import require_profile
from app.auth.dependencies import AuthenticatedUser, require_user
from app.config import Settings

logger = logging.getLogger("ahoya.profile_media")
router = APIRouter(prefix="/v1/profiles/me/media", tags=["profile media"])
MediaKind = Literal["avatar", "cover"]
MAX_BYTES: dict[MediaKind, int] = {"avatar": 5 * 1024 * 1024, "cover": 10 * 1024 * 1024}
MAX_PIXELS = 20_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS


def _client(settings: Settings) -> Any:
    assert settings.r2_access_key_id is not None
    assert settings.r2_secret_access_key is not None
    account_id = settings.r2_account_id
    return boto3.client(
        "s3",
        endpoint_url=f"https://{account_id}.r2.cloudflarestorage.com",
        region_name="auto",
        aws_access_key_id=settings.r2_access_key_id.get_secret_value(),
        aws_secret_access_key=settings.r2_secret_access_key.get_secret_value(),
    )


def _configured(settings: Settings) -> bool:
    return bool(
        settings.r2_account_id
        and settings.r2_bucket_name
        and settings.r2_access_key_id
        and settings.r2_secret_access_key
    )


async def _read_limited(request: Request, limit: int) -> bytes:
    content_length = request.headers.get("content-length")
    if content_length is not None:
        try:
            if int(content_length) > limit:
                raise HTTPException(status_code=413, detail="image_too_large")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="invalid_content_length") from exc
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > limit:
            raise HTTPException(status_code=413, detail="image_too_large")
        chunks.append(chunk)
    if total == 0:
        raise HTTPException(status_code=400, detail="image_required")
    return b"".join(chunks)


def _normalize_image(raw: bytes) -> bytes:
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as source:
                if source.format not in {"JPEG", "PNG", "WEBP"}:
                    raise HTTPException(status_code=415, detail="unsupported_image_type")
                if source.width * source.height > MAX_PIXELS:
                    raise HTTPException(status_code=413, detail="image_dimensions_too_large")
                source.verify()
            with Image.open(io.BytesIO(raw)) as source:
                source.seek(0)
                image = source.convert("RGBA" if "A" in source.getbands() else "RGB")
                image.thumbnail((2400, 2400), Image.Resampling.LANCZOS)
                result = io.BytesIO()
                image.save(result, format="WEBP", quality=84, method=6)
                return result.getvalue()
    except HTTPException:
        raise
    except (
        UnidentifiedImageError,
        OSError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as exc:
        raise HTTPException(status_code=415, detail="invalid_image") from exc


def _put(settings: Settings, key: str, content: bytes) -> None:
    client = _client(settings)
    try:
        client.put_object(
            Bucket=settings.r2_bucket_name,
            Key=key,
            Body=content,
            ContentType="image/webp",
            CacheControl="private, no-store",
        )
    finally:
        client.close()


def _get(settings: Settings, key: str) -> bytes:
    client = _client(settings)
    try:
        response = client.get_object(Bucket=settings.r2_bucket_name, Key=key)
        try:
            return cast(bytes, response["Body"].read(MAX_BYTES["cover"] + 1))
        finally:
            response["Body"].close()
    finally:
        client.close()


def _delete(settings: Settings, key: str) -> None:
    client = _client(settings)
    try:
        client.delete_object(Bucket=settings.r2_bucket_name, Key=key)
    finally:
        client.close()


async def _drain_cleanup_pending(database: Any, settings: Settings, user_id: str) -> None:
    profile = await database["profiles"].find_one(
        {"user_id": user_id}, {"_id": 0, "media_cleanup_pending": 1}
    )
    pending = profile.get("media_cleanup_pending", []) if profile else []
    if not isinstance(pending, list):
        return
    for key in pending:
        if not isinstance(key, str) or not key.startswith(f"profiles/{user_id}/"):
            continue
        try:
            await asyncio.to_thread(_delete, settings, key)
        except (BotoCoreError, ClientError) as exc:
            logger.error(
                "profile_media_cleanup_pending",
                extra={"error_type": type(exc).__name__},
            )
            continue
        await database["profiles"].update_one(
            {"user_id": user_id}, {"$pull": {"media_cleanup_pending": key}}
        )


@router.put("/{kind}")
async def upload_profile_media(
    kind: MediaKind,
    request: Request,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, object]:
    """Validate and store one private profile image for the signed-in owner."""
    settings = request.app.state.settings
    await require_profile(request.app.state.database, user.user_id, settings)
    if not _configured(settings):
        raise HTTPException(status_code=503, detail="media_storage_unavailable")
    raw = await _read_limited(request, MAX_BYTES[kind])
    content_type = request.headers.get("content-type", "").split(";", maxsplit=1)[0].lower()
    if content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail="unsupported_image_type")
    content = await asyncio.to_thread(_normalize_image, raw)
    if len(content) > MAX_BYTES[kind]:
        raise HTTPException(status_code=413, detail="image_too_large_after_processing")
    database = request.app.state.database
    profile = await database["profiles"].find_one(
        {"user_id": user.user_id}, {"_id": 1, f"{kind}_media": 1}
    )
    if profile is None:
        raise HTTPException(status_code=409, detail="profile_required")
    key = f"profiles/{user.user_id}/{kind}/{uuid.uuid4().hex}.webp"
    try:
        await asyncio.to_thread(_put, settings, key, content)
        now = datetime.now(UTC)
        update: dict[str, Any] = {
            "$set": {
                f"{kind}_media": {
                    "object_key": key,
                    "content_type": "image/webp",
                    "updated_at": now,
                },
                "updated_at": now,
            }
        }
        old = profile.get(f"{kind}_media")
        old_key = old.get("object_key") if isinstance(old, dict) else None
        if isinstance(old_key, str) and old_key.startswith(f"profiles/{user.user_id}/{kind}/"):
            update["$addToSet"] = {"media_cleanup_pending": old_key}
        result = await database["profiles"].update_one({"user_id": user.user_id}, update)
        if result.matched_count != 1:
            raise HTTPException(status_code=409, detail="profile_required")
    except HTTPException:
        await asyncio.to_thread(_delete, settings, key)
        raise
    except (BotoCoreError, ClientError) as exc:
        logger.error(
            "profile_media_storage_failed",
            extra={"media_kind": kind, "error_type": type(exc).__name__},
        )
        raise HTTPException(status_code=502, detail="media_storage_failed") from exc
    except Exception:
        await asyncio.to_thread(_delete, settings, key)
        raise
    await _drain_cleanup_pending(database, settings, user.user_id)
    return {"media": {"kind": kind, "content_type": "image/webp", "updated_at": now.isoformat()}}


@router.get("/{kind}")
async def get_profile_media(
    kind: MediaKind,
    request: Request,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> Response:
    """Stream only the authenticated owner's private profile image."""
    settings = request.app.state.settings
    if not _configured(settings):
        raise HTTPException(status_code=503, detail="media_storage_unavailable")
    profile = await request.app.state.database["profiles"].find_one(
        {"user_id": user.user_id}, {"_id": 0, f"{kind}_media.object_key": 1}
    )
    media = profile.get(f"{kind}_media") if profile else None
    key = media.get("object_key") if isinstance(media, dict) else None
    if not isinstance(key, str) or not key.startswith(f"profiles/{user.user_id}/{kind}/"):
        raise HTTPException(status_code=404, detail="media_not_found")
    try:
        content = await asyncio.to_thread(_get, settings, key)
    except (BotoCoreError, ClientError) as exc:
        logger.error(
            "profile_media_read_failed",
            extra={"media_kind": kind, "error_type": type(exc).__name__},
        )
        raise HTTPException(status_code=502, detail="media_read_failed") from exc
    return StreamingResponse(
        iter([content]),
        media_type="image/webp",
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.delete("/{kind}", status_code=204)
async def delete_profile_media(
    kind: MediaKind,
    request: Request,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> Response:
    """Remove the signed-in owner's image from MongoDB and private R2 storage."""
    settings = request.app.state.settings
    if not _configured(settings):
        raise HTTPException(status_code=503, detail="media_storage_unavailable")
    database = request.app.state.database
    profile = await database["profiles"].find_one(
        {"user_id": user.user_id}, {"_id": 0, f"{kind}_media": 1}
    )
    media = profile.get(f"{kind}_media") if profile else None
    key = media.get("object_key") if isinstance(media, dict) else None
    if isinstance(key, str) and key.startswith(f"profiles/{user.user_id}/{kind}/"):
        await database["profiles"].update_one(
            {"user_id": user.user_id},
            {
                "$unset": {f"{kind}_media": ""},
                "$addToSet": {"media_cleanup_pending": key},
            },
        )
    await _drain_cleanup_pending(database, settings, user.user_id)
    return Response(status_code=204, headers={"Cache-Control": "private, no-store"})


async def delete_profile_media_objects(database: Any, settings: Settings, user_id: str) -> int:
    """Erase stored avatar/cover objects for account deletion.

    Returns objects deleted. Raises HTTPException 503 when media exists
    but storage is unconfigured or deletion fails, so account deletion
    stops before personal records are removed.
    """
    profile = await database["profiles"].find_one({"user_id": user_id})
    if profile is None:
        return 0
    keys: list[str] = []
    for kind in ("avatar", "cover"):
        media = profile.get(f"{kind}_media")
        if isinstance(media, dict) and isinstance(media.get("object_key"), str):
            keys.append(media["object_key"])
    pending = profile.get("media_cleanup_pending")
    if isinstance(pending, list):
        keys.extend(key for key in pending if isinstance(key, str))
    keys = [key for key in dict.fromkeys(keys) if key.startswith(f"profiles/{user_id}/")]
    if not keys:
        return 0
    if not _configured(settings):
        raise HTTPException(status_code=503, detail="media_storage_unavailable")
    for key in keys:
        try:
            await asyncio.to_thread(_delete, settings, key)
        except (BotoCoreError, ClientError) as exc:
            logger.error("account_delete_media_failed", extra={"error_type": type(exc).__name__})
            raise HTTPException(status_code=503, detail="media_delete_failed") from exc
    return len(keys)
