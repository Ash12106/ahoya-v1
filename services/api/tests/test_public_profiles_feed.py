from datetime import UTC, datetime
from typing import cast

from fastapi.testclient import TestClient
from pymongo import AsyncMongoClient

from app.main import create_app
from app.posts.routes import content_filter_allows
from tests.test_phase1_routes import FakeMongoClient, make_assertion, make_settings


def _client_with_profile() -> tuple[TestClient, FakeMongoClient, dict[str, str]]:
    settings, private_key = make_settings(enabled=False)
    mongo = FakeMongoClient()
    app = create_app(
        settings=settings,
        mongo_client_factory=lambda uri: cast(AsyncMongoClient, mongo),
        initialize_indexes=False,
    )
    web = TestClient(app)
    web.__enter__()
    app.state.phase1_writes_ready = True
    login = web.post(
        "/v1/auth/sessions",
        headers={"Authorization": f"Bearer {make_assertion(private_key)}"},
    )
    assert login.status_code == 200
    headers = {"Authorization": f"Bearer {login.json()['session_token']}"}
    for purpose, version in (
        ("terms_of_service", "terms-alpha-v1"),
        ("privacy_notice", "privacy-alpha-v1"),
    ):
        consent = web.post(
            "/v1/consents",
            headers=headers,
            json={"purpose": purpose, "notice_version": version, "consented": True},
        )
        assert consent.status_code == 201
    saved = web.patch(
        "/v1/profiles/me",
        headers=headers,
        json={
            "username": "feed_owner",
            "display_name": "Feed Owner",
            "cover_alt_text": "Blue cover",
            "contact_email": "owner@example.com",
            "phone_number": "+919876543210",
        },
    )
    assert saved.status_code == 200
    return web, mongo, headers


def test_public_profile_exposes_only_public_fields() -> None:
    web, mongo, headers = _client_with_profile()
    try:
        profile = next(iter(mongo.database["profiles"].documents.values()))
        profile["created_at"] = datetime(2026, 12, 1, tzinfo=UTC)
        response = web.get("/v1/profiles/feed_owner", headers=headers)
        assert response.status_code == 200
        body = response.json()["profile"]
        assert body == {
            "username": "feed_owner",
            "display_name": "Feed Owner",
            "cover_alt_text": "Blue cover",
            "avatar_media_present": False,
            "cover_media_present": False,
            "member_since": "2026-12-01T00:00:00+00:00",
        }
        serialized = response.text
        for private in ("owner@example.com", "9876543210", "date_of_birth", "user_id"):
            assert private not in serialized
        assert web.get("/v1/profiles/nobody_here", headers=headers).status_code == 404
        assert web.get("/v1/profiles/feed_owner").status_code == 401
    finally:
        web.__exit__(None, None, None)


def test_feed_create_list_and_contact_filter() -> None:
    web, mongo, headers = _client_with_profile()
    try:
        empty = web.get("/v1/posts", headers=headers)
        assert empty.status_code == 200
        assert empty.json() == {"posts": []}

        created = web.post("/v1/posts", headers=headers, json={"body": "Hello Ahoya"})
        assert created.status_code == 201
        post = created.json()["post"]
        assert post["body"] == "Hello Ahoya"
        assert post["author"] == {"username": "feed_owner", "display_name": "Feed Owner"}
        assert "author_user_id" not in created.text

        blocked = web.post(
            "/v1/posts", headers=headers, json={"body": "mail me at owner@example.com"}
        )
        assert blocked.status_code == 422
        assert web.post("/v1/posts", json={"body": "anon"}).status_code == 401
        assert web.post("/v1/posts", headers=headers, json={"body": "  "}).status_code == 422

        listed = web.get("/v1/posts", headers=headers)
        assert [item["body"] for item in listed.json()["posts"]] == ["Hello Ahoya"]
        assert len(mongo.database["posts"].documents) == 1
    finally:
        web.__exit__(None, None, None)


def test_content_filter_hook() -> None:
    assert content_filter_allows("See you at the community meetup")
    assert not content_filter_allows("call +91 98765 43210")
    assert not content_filter_allows("write to a@b.example.com")
