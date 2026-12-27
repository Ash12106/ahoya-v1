"""Shared social-access gate and contact-detail filter."""

import re
from typing import Any

from fastapi import HTTPException

_CONTACT_PATTERNS = (
    re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"),
    re.compile(r"(?:\+?\d[\s()-]*){10,}"),
)


def content_filter_allows(body: str) -> bool:
    """Under-16 safety hook: block sharing direct contact details.

    Accounts are 16+ today, but the filter stays as the single place
    age-based content rules plug in when younger accounts are scoped.
    """
    return not any(pattern.search(body) for pattern in _CONTACT_PATTERNS)


async def require_profile(database: Any, user_id: str, settings: Any) -> dict[str, Any]:
    """Completed profile plus active terms/privacy consent.

    Withdrawal must restrict use, not only erase data: without active
    consent the member cannot use social routes until they re-consent.
    Rights and safety exits (export, deletion, leave, block, report,
    unblock, delete own content) deliberately do not call this gate.
    """
    profile = await database["profiles"].find_one(
        {"user_id": user_id},
        projection={"username": 1, "display_name": 1},
    )
    if profile is None or not profile.get("username"):
        raise HTTPException(status_code=403, detail="profile_required")
    versions = {
        "terms_of_service": settings.terms_of_service_notice_version,
        "privacy_notice": settings.privacy_notice_version,
    }
    for purpose, version in versions.items():
        accepted = await database["consent_events"].find_one(
            {
                "user_id": user_id,
                "purpose": purpose,
                "notice_version": version,
                "withdrawn_at": {"$exists": False},
            }
        )
        if accepted is None:
            raise HTTPException(status_code=403, detail="consent_required")
    return dict(profile)
