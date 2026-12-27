"""Server-to-server sign-in exchange and session revocation routes."""

import asyncio
import hashlib
import hmac
import logging
import re
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, ConfigDict, Field
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError

from app.auth.dependencies import AuthenticatedUser, bearer_scheme, require_user
from app.auth.security import (
    DUMMY_PASSWORD_HASH,
    SESSION_LIFETIME_SECONDS,
    InvalidAssertion,
    WebAssertion,
    assertion_replay_hash,
    encrypt_profile_contact,
    hash_password,
    new_session_token,
    session_token_hash,
    verify_password,
    verify_web_assertion,
)
from app.config import Settings
from app.rate_limit import enforce_shared_rate_limit

logger = logging.getLogger("ahoya.auth")
router = APIRouter(prefix="/v1/auth", tags=["authentication"])


@router.post("/sessions")
async def create_session(request: Request, response: Response) -> dict[str, object]:
    """Exchange a trusted web assertion for a server-side API session."""
    credentials: HTTPAuthorizationCredentials | None = await bearer_scheme(request)
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401)
    if not getattr(request.app.state, "phase1_writes_ready", False):
        raise HTTPException(status_code=503)
    settings = request.app.state.settings
    try:
        assertion = verify_web_assertion(credentials.credentials, settings)
    except InvalidAssertion as exc:
        raise HTTPException(status_code=401) from exc
    if assertion.provider != "google":
        raise HTTPException(status_code=401)
    await enforce_shared_rate_limit(
        request.app.state.database,
        settings,
        "auth-session",
        assertion.google_subject,
        limit=10,
        window_seconds=900,
    )
    await enforce_shared_rate_limit(
        request.app.state.database,
        settings,
        "auth-login-global",
        "global",
        limit=100,
        window_seconds=900,
    )

    now = datetime.now(UTC)
    session_expires_at = now + timedelta(seconds=SESSION_LIFETIME_SECONDS)
    api_token = new_session_token()
    token_hash = session_token_hash(api_token)
    session_id = uuid4().hex
    database = request.app.state.database
    client = request.app.state.mongo_client
    try:
        async with (
            client.start_session().bind() as mongo_session,
            await mongo_session.start_transaction(),
        ):
            await database["auth_assertion_replays"].insert_one(
                {
                    "_id": assertion_replay_hash(assertion.replay_id),
                    "expires_at": assertion.expires_at + timedelta(minutes=5),
                    "created_at": now,
                },
                session=mongo_session,
            )
            user = await database["users"].find_one_and_update(
                {"google_subject": assertion.google_subject},
                {
                    "$setOnInsert": {
                        "_id": uuid4().hex,
                        "google_subject": assertion.google_subject,
                        "status": "active",
                        "created_at": now,
                    },
                    "$set": {"last_login_at": now},
                },
                upsert=True,
                return_document=ReturnDocument.AFTER,
                session=mongo_session,
            )
            if user is None or not isinstance(user.get("_id"), str):
                raise PyMongoError("Account lookup did not return a user")
            if user.get("status") != "active":
                raise HTTPException(status_code=403)
            await database["auth_sessions"].insert_one(
                {
                    "_id": token_hash,
                    "session_id": session_id,
                    "user_id": user["_id"],
                    "created_at": now,
                    "expires_at": session_expires_at,
                },
                session=mongo_session,
            )
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=401) from exc
    except PyMongoError as exc:
        logger.warning(
            "auth_session_create_failed",
            extra={"error_type": type(exc).__name__},
        )
        raise HTTPException(status_code=503) from exc

    response.headers["Cache-Control"] = "private, no-store"
    return {
        "session_token": api_token,
        "expires_at": session_expires_at.isoformat(),
    }


@router.delete("/sessions/current", status_code=204)
async def revoke_session(
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> None:
    """Revoke the current application session in MongoDB."""
    try:
        await request.app.state.database["auth_sessions"].update_one(
            {"_id": user.session_hash, "revoked_at": {"$exists": False}},
            {"$set": {"revoked_at": datetime.now(UTC)}},
        )
    except PyMongoError as exc:
        logger.warning(
            "auth_sessionrevoke_failed",
            extra={"error_type": type(exc).__name__},
        )
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/me")
async def get_current_account(
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, object]:
    """Return onboarding completion without exposing DOB or derived age."""
    profile = await request.app.state.database["profiles"].find_one(
        {"user_id": user.user_id},
        projection={
            "_id": 1,
            "username": 1,
            "dob_key_id": 1,
            "dob_nonce": 1,
            "dob_ciphertext": 1,
        },
    )
    has_encrypted_dob = profile is not None and all(
        key in profile for key in ("dob_key_id", "dob_nonce", "dob_ciphertext")
    )
    has_username = profile is not None and isinstance(profile.get("username"), str)
    profile_complete = (
        profile is not None
        and has_username
        and (not request.app.state.settings.dob_collection_enabled or has_encrypted_dob)
    )
    response.headers["Cache-Control"] = "private, no-store"
    return {
        "account": {
            "profile_complete": profile_complete,
        }
    }


# --- Email/password accounts -------------------------------------------------
# The web BFF signs a short assertion (provider "password-auth", subject =
# sha256 of the normalised email) so these endpoints cannot be called
# directly against the API. Errors are generic to avoid account enumeration.
# No mail provider is configured yet: verification and reset tokens are
# stored hashed with expiry, but nothing is sent and responses say so.

EMAIL_PATTERN = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[^@\s]{2,}$")


class PasswordRegisterInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=10, max_length=128)
    terms_of_service: bool
    privacy_notice: bool
    terms_notice_version: str = Field(min_length=1, max_length=64)
    privacy_notice_version: str = Field(min_length=1, max_length=64)


class PasswordLoginInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)


class PasswordResetInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=254)


def normalise_email(email: str) -> str:
    return email.strip().lower()


def hash_email(email: str, settings: Settings) -> str:
    secret = settings.krawl_hmac_secret.get_secret_value()
    return hmac.new(secret.encode(), f"email:{email}".encode(), hashlib.sha256).hexdigest()


async def password_assertion(request: Request, email: str) -> WebAssertion:
    credentials: HTTPAuthorizationCredentials | None = await bearer_scheme(request)
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401)
    if not getattr(request.app.state, "phase1_writes_ready", False):
        raise HTTPException(status_code=503)
    try:
        assertion = verify_web_assertion(credentials.credentials, request.app.state.settings)
    except InvalidAssertion as exc:
        raise HTTPException(status_code=401) from exc
    expected_subject = hashlib.sha256(email.encode()).hexdigest()
    if assertion.provider != "password-auth" or not hmac.compare_digest(
        assertion.google_subject, expected_subject
    ):
        raise HTTPException(status_code=401)
    return assertion


async def record_replay(request: Request, assertion: WebAssertion, now: datetime) -> None:
    await request.app.state.database["auth_assertion_replays"].insert_one(
        {
            "_id": assertion_replay_hash(assertion.replay_id),
            "expires_at": assertion.expires_at + timedelta(minutes=5),
            "created_at": now,
        }
    )


@router.post("/password/register", status_code=201)
async def register_password_account(
    payload: PasswordRegisterInput, request: Request, response: Response
) -> dict[str, object]:
    """Create an email/password account with terms and privacy consent."""
    email = normalise_email(payload.email)
    if not EMAIL_PATTERN.fullmatch(email) or not payload.display_name.strip():
        raise HTTPException(status_code=422)
    settings_versions = request.app.state.settings
    if payload.terms_of_service is not True or payload.privacy_notice is not True:
        raise HTTPException(status_code=422)
    if (
        payload.terms_notice_version != settings_versions.terms_of_service_notice_version
        or payload.privacy_notice_version != settings_versions.privacy_notice_version
    ):
        raise HTTPException(status_code=409)
    assertion = await password_assertion(request, email)
    settings = request.app.state.settings
    email_hash = hash_email(email, settings)
    request.app.state.last_register_stage = "rate_limit"
    await enforce_shared_rate_limit(
        request.app.state.database,
        settings,
        "auth-register",
        email_hash,
        limit=5,
        window_seconds=3600,
    )
    await enforce_shared_rate_limit(
        request.app.state.database,
        settings,
        "auth-register-global",
        "global",
        limit=30,
        window_seconds=3600,
    )
    now = datetime.now(UTC)
    user_id = uuid4().hex
    database = request.app.state.database
    request.app.state.last_register_stage = "hash"
    password_hash = await asyncio.to_thread(hash_password, payload.password)
    request.app.state.last_register_stage = "transaction"
    client = request.app.state.mongo_client
    try:
        async with (
            client.start_session().bind() as mongo_session,
            await mongo_session.start_transaction(),
        ):
            await database["auth_assertion_replays"].insert_one(
                {
                    "_id": assertion_replay_hash(assertion.replay_id),
                    "expires_at": assertion.expires_at + timedelta(minutes=5),
                    "created_at": now,
                },
                session=mongo_session,
            )
            await database["users"].insert_one(
                {
                    "_id": user_id,
                    "email_hash": email_hash,
                    **encrypt_profile_contact(email, "contact_email", user_id, settings),
                    "password_hash": password_hash,
                    "pending_display_name": payload.display_name.strip(),
                    "email_verified": False,
                    "status": "active",
                    "created_at": now,
                    "last_login_at": now,
                },
                session=mongo_session,
            )
            for purpose, version in (
                ("terms_of_service", settings.terms_of_service_notice_version),
                ("privacy_notice", settings.privacy_notice_version),
            ):
                await database["consent_events"].insert_one(
                    {
                        "user_id": user_id,
                        "purpose": purpose,
                        "scope": [purpose],
                        "notice_version": version,
                        "consented_at": now,
                    },
                    session=mongo_session,
                )
            await database["email_verification_tokens"].insert_one(
                {
                    "_id": session_token_hash(new_session_token()),
                    "user_id": user_id,
                    "expires_at": now + timedelta(hours=24),
                    "created_at": now,
                },
                session=mongo_session,
            )
    except DuplicateKeyError:
        # Generic response: do not reveal whether the email is registered.
        pass
    except PyMongoError as exc:
        request.app.state.last_store_error_code = getattr(exc, "code", None)
        request.app.state.last_store_error_type = type(exc).__name__
        logger.error(
            "password_register_store_failed",
            extra={"error_type": type(exc).__name__, "error_code": getattr(exc, "code", None)},
        )
        raise HTTPException(status_code=503) from exc
    except Exception as exc:
        request.app.state.last_store_error_code = getattr(exc, "code", None)
        request.app.state.last_store_error_type = type(exc).__name__
        request.app.state.last_store_error_message = str(exc)[:120]
        logger.exception("password_register_unexpected_failed")
        raise HTTPException(status_code=503) from exc
    request.app.state.last_register_stage = "created"
    response.headers["Cache-Control"] = "private, no-store"
    return {"created": True, "email_verification": "pending_mail_not_configured"}


@router.post("/password/login")
async def login_password_account(
    payload: PasswordLoginInput, request: Request, response: Response
) -> dict[str, object]:
    """Verify email/password and return an application session token."""
    email = normalise_email(payload.email)
    assertion = await password_assertion(request, email)
    settings = request.app.state.settings
    email_hash = hash_email(email, settings)
    await enforce_shared_rate_limit(
        request.app.state.database,
        settings,
        "auth-login",
        email_hash,
        limit=10,
        window_seconds=900,
    )
    await enforce_shared_rate_limit(
        request.app.state.database,
        settings,
        "auth-login-global",
        "global",
        limit=100,
        window_seconds=900,
    )
    now = datetime.now(UTC)
    database = request.app.state.database
    try:
        await record_replay(request, assertion, now)
        user = await database["users"].find_one({"email_hash": email_hash})
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=401) from exc
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    stored = user.get("password_hash") if user else None
    verified = await asyncio.to_thread(
        verify_password,
        payload.password,
        stored if isinstance(stored, str) else DUMMY_PASSWORD_HASH,
    )
    if user is None or not verified or user.get("status") != "active":
        raise HTTPException(status_code=401)
    session_expires_at = now + timedelta(seconds=SESSION_LIFETIME_SECONDS)
    api_token = new_session_token()
    try:
        await database["auth_sessions"].insert_one(
            {
                "_id": session_token_hash(api_token),
                "session_id": uuid4().hex,
                "user_id": user["_id"],
                "created_at": now,
                "expires_at": session_expires_at,
            }
        )
        await database["users"].update_one({"_id": user["_id"]}, {"$set": {"last_login_at": now}})
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {
        "session_token": api_token,
        "expires_at": session_expires_at.isoformat(),
        "user_id": user["_id"],
    }


@router.post("/password/reset-request")
async def request_password_reset(
    payload: PasswordResetInput, request: Request, response: Response
) -> dict[str, object]:
    """Record a reset token if the account exists; always answer the same."""
    email = normalise_email(payload.email)
    assertion = await password_assertion(request, email)
    settings = request.app.state.settings
    email_hash = hash_email(email, settings)
    await enforce_shared_rate_limit(
        request.app.state.database,
        settings,
        "auth-reset",
        email_hash,
        limit=5,
        window_seconds=3600,
    )
    now = datetime.now(UTC)
    database = request.app.state.database
    try:
        await record_replay(request, assertion, now)
        user = await database["users"].find_one({"email_hash": email_hash})
        if user is not None:
            await database["password_reset_tokens"].insert_one(
                {
                    "_id": session_token_hash(new_session_token()),
                    "user_id": user["_id"],
                    "expires_at": now + timedelta(hours=1),
                    "created_at": now,
                }
            )
    except DuplicateKeyError:
        pass
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"accepted": True, "delivery": "mail_not_configured"}
