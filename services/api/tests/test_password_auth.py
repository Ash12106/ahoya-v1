import hashlib
from datetime import UTC, datetime
from typing import cast
from uuid import uuid4

import jwt
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient
from pymongo import AsyncMongoClient

from app.auth.security import hash_password, verify_password
from app.main import create_app
from tests.test_phase1_routes import FakeMongoClient, make_settings


def password_assertion(private_key: Ed25519PrivateKey, email: str) -> str:
    issued_at = int(datetime.now(UTC).timestamp())
    return jwt.encode(
        {
            "iss": "ahoya-web",
            "aud": "ahoya-api",
            "sub": hashlib.sha256(email.strip().lower().encode()).hexdigest(),
            "provider": "password-auth",
            "jti": uuid4().hex + uuid4().hex,
            "iat": issued_at,
            "exp": issued_at + 60,
        },
        private_key,
        algorithm="EdDSA",
        headers={"kid": "test-key", "typ": "JWT"},
    )


def test_password_hash_round_trip() -> None:
    stored = hash_password("correct horse battery")
    assert stored.startswith("scrypt$")
    assert "correct horse" not in stored
    assert verify_password("correct horse battery", stored)
    assert not verify_password("wrong password", stored)
    assert not verify_password("correct horse battery", "not-a-hash")


def test_register_login_and_reset_flow() -> None:
    settings, private_key = make_settings()
    mongo = FakeMongoClient()
    app = create_app(
        settings=settings,
        mongo_client_factory=lambda uri: cast(AsyncMongoClient, mongo),
        initialize_indexes=False,
    )
    email = "Asha@Example.com"
    register_body = {
        "display_name": "Asha Rao",
        "email": email,
        "password": "correct horse battery",
        "terms_of_service": True,
        "privacy_notice": True,
        "terms_notice_version": "terms-alpha-v1",
        "privacy_notice_version": "privacy-alpha-v1",
    }
    with TestClient(app) as web:
        app.state.phase1_writes_ready = True

        def headers() -> dict[str, str]:
            return {"Authorization": f"Bearer {password_assertion(private_key, email)}"}

        created = web.post("/v1/auth/password/register", json=register_body, headers=headers())
        assert created.status_code == 201
        assert created.json()["email_verification"] == "pending_mail_not_configured"
        users = list(mongo.database["users"].documents.values())
        assert len(users) == 1
        assert "asha@example.com" not in str(users[0])
        assert users[0]["password_hash"].startswith("scrypt$")
        purposes = {doc["purpose"] for doc in mongo.database["consent_events"].documents.values()}
        assert purposes == {"terms_of_service", "privacy_notice"}

        duplicate = web.post("/v1/auth/password/register", json=register_body, headers=headers())
        assert duplicate.status_code == 201  # generic, no enumeration

        wrong = web.post(
            "/v1/auth/password/login",
            json={"email": email, "password": "wrong password"},
            headers=headers(),
        )
        assert wrong.status_code == 401

        unknown = web.post(
            "/v1/auth/password/login",
            json={"email": "nobody@example.com", "password": "wrong password"},
            headers={
                "Authorization": (f"Bearer {password_assertion(private_key, 'nobody@example.com')}")
            },
        )
        assert unknown.status_code == 401

        login = web.post(
            "/v1/auth/password/login",
            json={"email": email, "password": "correct horse battery"},
            headers=headers(),
        )
        assert login.status_code == 200
        token = login.json()["session_token"]
        me = web.get("/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
        profile = web.get("/v1/profiles/me", headers={"Authorization": f"Bearer {token}"})
        assert profile.status_code == 200
        assert profile.json()["profile"] is None
        assert profile.json()["pending_display_name"] == "Asha Rao"

        reset = web.post(
            "/v1/auth/password/reset-request", json={"email": email}, headers=headers()
        )
        assert reset.status_code == 200
        assert reset.json() == {"accepted": True, "delivery": "mail_not_configured"}
        assert len(mongo.database["password_reset_tokens"].documents) == 1

        no_assertion = web.post(
            "/v1/auth/password/login",
            json={"email": email, "password": "correct horse battery"},
        )
        assert no_assertion.status_code == 401


def test_register_requires_consent() -> None:
    settings, private_key = make_settings()
    mongo = FakeMongoClient()
    app = create_app(
        settings=settings,
        mongo_client_factory=lambda uri: cast(AsyncMongoClient, mongo),
        initialize_indexes=False,
    )
    email = "asha@example.com"
    with TestClient(app) as web:
        app.state.phase1_writes_ready = True
        response = web.post(
            "/v1/auth/password/register",
            json={
                "display_name": "Asha Rao",
                "email": email,
                "password": "correct horse battery",
                "terms_of_service": False,
                "privacy_notice": True,
                "terms_notice_version": "terms-alpha-v1",
                "privacy_notice_version": "privacy-alpha-v1",
            },
            headers={"Authorization": f"Bearer {password_assertion(private_key, email)}"},
        )
        assert response.status_code == 422
        assert mongo.database["users"].documents == {}
