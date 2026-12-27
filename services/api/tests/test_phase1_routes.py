import base64
import json
from datetime import UTC, datetime
from typing import Any, cast
from uuid import uuid4

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from fastapi.testclient import TestClient
from pymongo import AsyncMongoClient
from pymongo.errors import DuplicateKeyError

from app.account.routes import _consent_export, _history_timestamps, _timestamp
from app.config import Settings
from app.main import create_app


class FakeCursor:
    def __init__(self, documents: list[dict[str, Any]]) -> None:
        self.documents = documents
        self.index = 0
        self.closed = False

    def sort(self, field: str, direction: int) -> "FakeCursor":
        self.documents.sort(key=lambda document: document.get(field), reverse=direction < 0)
        return self

    def __aiter__(self) -> "FakeCursor":
        return self

    async def __anext__(self) -> dict[str, Any]:
        if self.index >= len(self.documents):
            raise StopAsyncIteration
        document = self.documents[self.index]
        self.index += 1
        return document

    async def close(self) -> None:
        self.closed = True


def _matches(document: dict[str, Any], name: str, value: Any) -> bool:
    actual = document.get(name)
    if isinstance(value, dict) and "$exists" in value:
        return (name in document) == value["$exists"]
    if isinstance(value, dict) and "$gt" in value:
        return actual is not None and actual > value["$gt"]
    if isinstance(value, dict) and "$in" in value:
        return actual in value["$in"] or (
            isinstance(actual, list) and any(item in value["$in"] for item in actual)
        )
    if isinstance(actual, list) and not isinstance(value, list):
        return value in actual
    return actual == value


class FakeCollection:
    def __init__(self) -> None:
        self.documents: dict[str, dict[str, Any]] = {}

    async def insert_one(
        self,
        document: dict[str, Any],
        session: object | None = None,
    ) -> None:
        del session
        document_id = str(document["_id"]) if "_id" in document else uuid4().hex
        if document_id in self.documents:
            raise DuplicateKeyError("duplicate key")
        self.documents[document_id] = dict(document)

    async def find_one_and_update(
        self,
        query: dict[str, Any],
        update: dict[str, Any],
        *,
        upsert: bool,
        return_document: object,
        session: object | None = None,
    ) -> dict[str, Any] | None:
        del return_document, session
        if "google_subject" in query:
            subject = query["google_subject"]
            document = next(
                (item for item in self.documents.values() if item.get("google_subject") == subject),
                None,
            )
        else:
            document = self.documents.get(str(query["_id"]))
        if document is None:
            if not upsert:
                return None
            document = {"_id": query.get("_id", update.get("$setOnInsert", {}).get("_id"))}
            self.documents[str(document["_id"])] = document
            document.update(update.get("$setOnInsert", {}))
        for field, amount in update.get("$inc", {}).items():
            document[field] = document.get(field, 0) + amount
        document.update(update.get("$set", {}))
        return dict(document)

    async def find_one(
        self,
        query: dict[str, Any],
        projection: dict[str, int] | None = None,
        session: object | None = None,
    ) -> dict[str, Any] | None:
        del projection, session
        for key, document in self.documents.items():
            matched = True
            for name, value in query.items():
                actual = key if name == "_id" else document.get(name)
                if isinstance(value, dict):
                    if "$exists" in value and (name in document) != value["$exists"]:
                        matched = False
                    if "$gt" in value and (actual is None or actual <= value["$gt"]):
                        matched = False
                elif not _matches(document, name, value):
                    matched = False
            if matched:
                return dict(document)
        return None

    def find(
        self,
        query: dict[str, Any],
        projection: dict[str, int] | None = None,
    ) -> FakeCursor:
        if projection is not None:
            included = {
                field for field, enabled in projection.items() if enabled and field != "_id"
            }
            excluded = {
                field for field, enabled in projection.items() if not enabled and field != "_id"
            }
            if included and excluded:
                raise AssertionError("MongoDB projections cannot mix inclusion and exclusion")
        return FakeCursor(
            [
                dict(document)
                for document in self.documents.values()
                if all(_matches(document, name, value) for name, value in query.items())
            ]
        )

    async def update_one(
        self,
        query: dict[str, Any],
        update: dict[str, Any],
        *,
        upsert: bool = False,
        session: object | None = None,
    ) -> None:
        del session
        document = next(
            (
                item
                for item in self.documents.values()
                if all(_matches(item, name, value) for name, value in query.items())
            ),
            None,
        )
        if document is None and upsert:
            key = str(query.get("_id", query.get("user_id", uuid4().hex)))
            document = {"_id": key, **dict(update.get("$setOnInsert", {}))}
            self.documents[key] = document
        if document is not None:
            document.update(update.get("$set", {}))
            for field in update.get("$unset", {}):
                document.pop(field, None)
            for field, value in update.get("$addToSet", {}).items():
                current = document.setdefault(field, [])
                if value not in current:
                    current.append(value)
            for field, value in update.get("$pull", {}).items():
                current = document.get(field)
                if isinstance(current, list):
                    document[field] = [item for item in current if item != value]
            for field, amount in update.get("$inc", {}).items():
                document[field] = document.get(field, 0) + amount


    async def delete_one(self, query: dict[str, Any]) -> Any:
        for key, document in list(self.documents.items()):
            if all(_matches(document, name, value) for name, value in query.items()):
                del self.documents[key]
                return type("Result", (), {"deleted_count": 1})()
        return type("Result", (), {"deleted_count": 0})()

    async def delete_many(self, query: dict[str, Any]) -> Any:
        keys = [
            key
            for key, document in self.documents.items()
            if all(_matches(document, name, value) for name, value in query.items())
        ]
        for key in keys:
            del self.documents[key]
        return type("Result", (), {"deleted_count": len(keys)})()

    async def update_many(self, query: dict[str, Any], update: dict[str, Any]) -> Any:
        count = 0
        for document in self.documents.values():
            if all(_matches(document, name, value) for name, value in query.items()):
                count += 1
                document.update(update.get("$set", {}))
                for field, value in update.get("$pull", {}).items():
                    current = document.get(field)
                    if isinstance(current, list):
                        document[field] = [item for item in current if item != value]
        return type("Result", (), {"modified_count": count})()


class FakeDatabase:
    def __init__(self) -> None:
        self.collections: dict[str, FakeCollection] = {}

    def __getitem__(self, name: str) -> FakeCollection:
        return self.collections.setdefault(name, FakeCollection())


class FakeTransaction:
    async def __aenter__(self) -> None:
        return None

    async def __aexit__(self, *args: object) -> None:
        return None


class FakeSession:
    async def start_transaction(self) -> FakeTransaction:
        return FakeTransaction()


class FakeBoundSession:
    async def __aenter__(self) -> FakeSession:
        return FakeSession()

    async def __aexit__(self, *args: object) -> None:
        return None


class FakeSessionStart:
    def bind(self) -> FakeBoundSession:
        return FakeBoundSession()


class FakeAdmin:
    async def command(self, command: dict[str, int]) -> dict[str, int]:
        del command
        return {"ok": 1}


class FakeMongoClient:
    def __init__(self) -> None:
        self.admin = FakeAdmin()
        self.database = FakeDatabase()

    def __getitem__(self, name: str) -> FakeDatabase:
        del name
        return self.database

    def start_session(self) -> FakeSessionStart:
        return FakeSessionStart()

    async def close(self) -> None:
        return None


def make_settings(enabled: bool = True) -> tuple[Settings, Ed25519PrivateKey]:
    private_key = Ed25519PrivateKey.generate()
    public_der = private_key.public_key().public_bytes(
        serialization.Encoding.DER,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    settings = Settings(
        _env_file=None,
        app_env="test",
        mongodb_uri="mongodb://localhost:27017",
        database_name="ahoya_test",
        krawl_hmac_secret="r" * 40,
        web_assertion_public_keys=json.dumps({"test-key": base64.b64encode(public_der).decode()}),
        pii_encryption_keys=json.dumps({"test-pii": base64.b64encode(b"k" * 32).decode()}),
        pii_encryption_active_key_id="test-pii",
        dob_collection_enabled=enabled,
        dob_collection_notice_version="test-v1" if enabled else "",
        dob_collection_notice_text="Test-only notice." if enabled else "",
    )
    return settings, private_key


def make_assertion(
    private_key: Ed25519PrivateKey, subject: str = "google-subject-for-route-test"
) -> str:
    issued_at = int(datetime.now(UTC).timestamp())
    return jwt.encode(
        {
            "iss": "ahoya-web",
            "aud": "ahoya-api",
            "sub": subject,
            "provider": "google",
            "jti": uuid4().hex + uuid4().hex,
            "iat": issued_at,
            "exp": issued_at + 60,
        },
        private_key,
        algorithm="EdDSA",
        headers={"kid": "test-key", "typ": "JWT"},
    )


def test_session_profile_consent_and_logout_use_server_side_state() -> None:
    settings, private_key = make_settings()
    mongo = FakeMongoClient()
    app = create_app(
        settings=settings,
        mongo_client_factory=lambda uri: cast(AsyncMongoClient, mongo),
        initialize_indexes=False,
    )
    assertion = make_assertion(private_key)

    with TestClient(app) as web:
        app.state.phase1_writes_ready = True
        login = web.post("/v1/auth/sessions", headers={"Authorization": f"Bearer {assertion}"})
        assert login.status_code == 200
        token = login.json()["session_token"]
        assert token not in json.dumps(mongo.database["auth_sessions"].documents, default=str)
        headers = {"Authorization": f"Bearer {token}"}

        empty = web.get("/v1/profiles/me", headers=headers)
        assert empty.status_code == 200
        assert empty.json()["profile"] is None
        assert (
            web.get("/v1/auth/me", headers=headers).json()["account"]["profile_complete"] is False
        )
        empty_export = web.get("/v1/account/export", headers=headers)
        assert empty_export.status_code == 200
        assert empty_export.json()["profile"] is None
        assert empty_export.json()["consents"] == []

        for purpose, notice_version in (
            ("terms_of_service", "terms-alpha-v1"),
            ("privacy_notice", "privacy-alpha-v1"),
            ("id_assisted_age_screening", "test-v1"),
        ):
            consent = web.post(
                "/v1/consents",
                headers=headers,
                json={
                    "purpose": purpose,
                    "notice_version": notice_version,
                    "consented": True,
                },
            )
            assert consent.status_code == 201

        saved = web.patch(
            "/v1/profiles/me",
            headers=headers,
            json={
                "username": "profile_owner",
                "display_name": "Profile Owner",
                "date_of_birth": "1998-03-14",
                "date_of_birth_source": "on_device_ocr",
                "cover_alt_text": "",
                "contact_email": "ash@example.com",
                "phone_number": "+91 (98765) 43210",
            },
        )
        assert saved.status_code == 200
        assert saved.json()["profile"]["date_of_birth"] == "1998-03-14"
        assert saved.json()["profile"]["contact_email"] == "ash@example.com"
        assert saved.json()["profile"]["phone_number"] == "+919876543210"
        assert saved.json()["contact_email_changes_remaining"] == 2
        profile_document = next(iter(mongo.database["profiles"].documents.values()))
        assert "1998-03-14" not in json.dumps(profile_document, default=str)
        assert "ash@example.com" not in json.dumps(profile_document, default=str)
        assert "+919876543210" not in json.dumps(profile_document, default=str)
        assert len(mongo.database["consent_events"].documents) == 3

        read_back = web.get("/v1/profiles/me", headers=headers)
        assert read_back.json()["profile"]["date_of_birth"] == "1998-03-14"
        assert read_back.json()["profile"]["contact_email"] == "ash@example.com"
        assert read_back.json()["profile"]["phone_number"] == "+919876543210"

        current_user = next(iter(mongo.database["users"].documents.values()))
        current_user["created_at"] = datetime(2026, 1, 1)
        for index, event in enumerate(mongo.database["consent_events"].documents.values()):
            event["consented_at"] = datetime(2026, 1, 2 + index, tzinfo=UTC)
        mongo.database["consent_events"].documents["second-consent"] = {
            "user_id": current_user["_id"],
            "purpose": "id_assisted_age_screening",
            "scope": ["date_of_birth_storage"],
            "notice_version": "test-v2",
            "consented_at": datetime(2026, 1, 5, tzinfo=UTC),
            "withdrawn_at": datetime(2026, 1, 6, tzinfo=UTC),
        }
        mongo.database["users"].documents["another-user"] = {
            "_id": "another-user",
            "status": "active",
            "google_subject": "another-google-subject",
            "created_at": datetime.now(UTC),
        }
        mongo.database["profiles"].documents["another-profile"] = {
            "user_id": "another-user",
            "username": "another_person",
            "display_name": "Another Person",
        }
        mongo.database["consent_events"].documents["another-consent"] = {
            "user_id": "another-user",
            "purpose": "id_assisted_age_screening",
            "scope": ["other_personal_data"],
            "notice_version": "another-user-notice",
            "consented_at": datetime.now(UTC),
        }

        exported = web.get("/v1/account/export", headers=headers)
        assert exported.status_code == 200
        assert exported.headers["cache-control"] == "private, no-store"
        assert exported.headers["content-disposition"] == (
            'attachment; filename="ahoya-account-export.json"'
        )
        export_data = exported.json()
        assert export_data["profile"]["date_of_birth"] == "1998-03-14"
        assert export_data["profile"]["contact_email"] == "ash@example.com"
        assert export_data["profile"]["phone_number"] == "+919876543210"
        assert export_data["account"]["status"] == "active"
        assert len(export_data["consents"]) == 4
        assert {item["notice_version"] for item in export_data["consents"]} >= {
            "test-v1",
            "test-v2",
            "terms-alpha-v1",
            "privacy-alpha-v1",
        }
        withdrawn = next(
            item for item in export_data["consents"] if item["notice_version"] == "test-v2"
        )
        assert withdrawn["withdrawn_at"] == "2026-01-06T00:00:00+00:00"
        serialized_export = json.dumps(export_data)
        assert "google-subject-for-route-test" not in serialized_export
        assert "another-google-subject" not in serialized_export
        assert "Another Person" not in serialized_export
        assert "another-user-notice" not in serialized_export
        assert "dob_ciphertext" not in serialized_export
        assert "contact_email_ciphertext" not in serialized_export
        assert token not in serialized_export

        for email, remaining in (("ash2@example.com", 1), ("ash3@example.com", 0)):
            changed = web.patch(
                "/v1/profiles/me",
                headers=headers,
                json={
                    "username": "profile_owner",
                    "display_name": "Profile Owner",
                    "cover_alt_text": "",
                    "contact_email": email,
                },
            )
            assert changed.status_code == 200
            assert changed.json()["contact_email_changes_remaining"] == remaining
            assert changed.json()["profile"]["phone_number"] == "+919876543210"

        limited = web.patch(
            "/v1/profiles/me",
            headers=headers,
            json={
                "username": "profile_owner",
                "display_name": "Profile Owner",
                "cover_alt_text": "",
                "contact_email": "ash4@example.com",
            },
        )
        assert limited.status_code == 429
        assert limited.json()["code"] == "CONTACT_EMAIL_CHANGE_LIMIT"

        cleared = web.patch(
            "/v1/profiles/me",
            headers=headers,
            json={
                "username": "profile_owner",
                "display_name": "Profile Owner",
                "cover_alt_text": "",
                "contact_email": None,
                "phone_number": None,
            },
        )
        assert cleared.status_code == 200
        assert cleared.json()["profile"]["contact_email"] is None
        assert cleared.json()["profile"]["phone_number"] is None
        profile_document = next(iter(mongo.database["profiles"].documents.values()))
        assert not any(
            key in profile_document
            for key in (
                "contact_email_key_id",
                "contact_email_nonce",
                "contact_email_ciphertext",
                "phone_number_key_id",
                "phone_number_nonce",
                "phone_number_ciphertext",
            )
        )
        assert web.get("/v1/auth/me", headers=headers).json()["account"]["profile_complete"] is True
        assert (
            web.post(
                "/v1/auth/sessions",
                headers={"Authorization": f"Bearer {assertion}"},
            ).status_code
            == 401
        )
        assert web.delete("/v1/auth/sessions/current", headers=headers).status_code == 204
        assert web.get("/v1/profiles/me", headers=headers).status_code == 401


def test_dob_collection_gate_allows_basic_profile_but_blocks_dob() -> None:
    settings, private_key = make_settings(enabled=False)
    mongo = FakeMongoClient()
    app = create_app(
        settings=settings,
        mongo_client_factory=lambda uri: cast(AsyncMongoClient, mongo),
        initialize_indexes=False,
    )

    with TestClient(app) as web:
        app.state.phase1_writes_ready = True
        assert web.get("/v1/account/export").status_code == 401
        login = web.post(
            "/v1/auth/sessions",
            headers={"Authorization": f"Bearer {make_assertion(private_key)}"},
        )
        token = login.json()["session_token"]
        headers = {"Authorization": f"Bearer {token}"}
        for purpose, notice_version in (
            ("terms_of_service", "terms-alpha-v1"),
            ("privacy_notice", "privacy-alpha-v1"),
        ):
            assert (
                web.post(
                    "/v1/consents",
                    headers=headers,
                    json={"purpose": purpose, "notice_version": notice_version, "consented": True},
                ).status_code
                == 201
            )
        basic_profile = web.patch(
            "/v1/profiles/me",
            headers=headers,
            json={
                "username": "profile_owner",
                "display_name": "Profile Owner",
                "cover_alt_text": "",
            },
        )
        assert basic_profile.status_code == 200
        assert basic_profile.json()["profile"]["date_of_birth"] is None
        assert len(mongo.database["consent_events"].documents) == 2
        export = web.get("/v1/account/export", headers={"Authorization": f"Bearer {token}"})
        assert export.status_code == 200
        assert export.json()["profile"]["username"] == "profile_owner"
        assert export.json()["profile"]["date_of_birth"] is None
        assert len(export.json()["consents"]) == 2

        dob_profile = web.patch(
            "/v1/profiles/me",
            headers=headers,
            json={
                "username": "profile_owner",
                "display_name": "Profile Owner",
                "date_of_birth": "1998-03-14",
                "cover_alt_text": "",
            },
        )
        assert dob_profile.status_code == 503
        stored = next(iter(mongo.database["profiles"].documents.values()))
        assert not any(key.startswith("dob_") for key in stored)


def test_export_serializers_ignore_malformed_stored_values() -> None:
    assert _timestamp("not-a-timestamp") is None
    assert _history_timestamps("not-a-history") == []
    assert _consent_export(
        {
            "purpose": object(),
            "scope": "not-a-list",
            "notice_version": object(),
            "provider_terms_version": None,
            "consented_at": "not-a-timestamp",
        }
    ) == {
        "purpose": None,
        "scope": [],
        "notice_version": None,
        "provider_terms_version": None,
        "consented_at": None,
        "withdrawn_at": None,
    }
