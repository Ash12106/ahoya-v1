"""Versioned, purpose-specific consent endpoints."""

from datetime import UTC, datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from pymongo.errors import PyMongoError

from app.auth.dependencies import AuthenticatedUser, require_user

router = APIRouter(prefix="/v1/consents", tags=["consents"])


class ConsentInput(BaseModel):
    """Accept only an explicit, versioned onboarding consent."""

    model_config = ConfigDict(extra="forbid")

    purpose: Literal[
        "self_declared_date_of_birth",
        "id_assisted_age_screening",
        "terms_of_service",
        "privacy_notice",
    ]
    notice_version: str = Field(min_length=1, max_length=64)
    consented: Literal[True]


@router.post("", status_code=201)
async def record_consent(
    payload: ConsentInput,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, bool]:
    """Persist consent before the corresponding personal data is accepted."""
    settings = request.app.state.settings
    active_versions = {
        "self_declared_date_of_birth": settings.dob_collection_notice_version,
        "id_assisted_age_screening": settings.dob_collection_notice_version,
        "terms_of_service": settings.terms_of_service_notice_version,
        "privacy_notice": settings.privacy_notice_version,
    }
    expected_version = active_versions[payload.purpose]
    if not expected_version or payload.notice_version != expected_version:
        raise HTTPException(status_code=409)
    if payload.purpose in {"self_declared_date_of_birth", "id_assisted_age_screening"} and (
        not settings.dob_collection_enabled
    ):
        raise HTTPException(status_code=503)

    scopes = {
        "self_declared_date_of_birth": [
            "date_of_birth_storage",
            "age_eligibility_calculation",
        ],
        "id_assisted_age_screening": [
            "id_assisted_age_screening",
            "date_of_birth_storage",
            "age_eligibility_calculation",
        ],
        "terms_of_service": ["terms_of_service"],
        "privacy_notice": ["privacy_notice"],
    }

    consented_at = datetime.now(UTC)
    try:
        client = request.app.state.mongo_client
        async with (
            client.start_session().bind() as mongo_session,
            await mongo_session.start_transaction(),
        ):
            await request.app.state.database["consent_events"].insert_one(
                {
                    "user_id": user.user_id,
                    "purpose": payload.purpose,
                    "scope": scopes[payload.purpose],
                    "notice_version": expected_version,
                    "consented_at": consented_at,
                },
                session=mongo_session,
            )
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc

    response.headers["Cache-Control"] = "private, no-store"
    return {"recorded": True}


class ConsentWithdrawInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    purpose: Literal[
        "self_declared_date_of_birth",
        "id_assisted_age_screening",
        "terms_of_service",
        "privacy_notice",
    ]


@router.post("/withdraw")
async def withdraw_consent(
    payload: ConsentWithdrawInput,
    request: Request,
    response: Response,
    user: Annotated[AuthenticatedUser, Depends(require_user)],
) -> dict[str, bool]:
    """Withdraw a purpose consent. Idempotent; history is kept with withdrawn_at."""
    try:
        database = request.app.state.database
        await database["consent_events"].update_many(
            {
                "user_id": user.user_id,
                "purpose": payload.purpose,
                "withdrawn_at": {"$exists": False},
            },
            {"$set": {"withdrawn_at": datetime.now(UTC)}},
        )
        if payload.purpose in {"self_declared_date_of_birth", "id_assisted_age_screening"}:
            # Withdrawal has a real effect: stored DOB and pending correction
            # requests are erased, not merely flagged.
            await database["profiles"].update_one(
                {"user_id": user.user_id},
                {"$unset": {"dob_key_id": "", "dob_nonce": "", "dob_ciphertext": ""}},
            )
            await database["dob_correction_requests"].delete_many({"user_id": user.user_id})
    except PyMongoError as exc:
        raise HTTPException(status_code=503) from exc
    response.headers["Cache-Control"] = "private, no-store"
    return {"withdrawn": True}
