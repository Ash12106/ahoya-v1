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
            "bio": "",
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
        # MongoDB hands back naive UTC; the API must label it.
        profile["created_at"] = datetime(2026, 12, 1)
        response = web.get("/v1/profiles/feed_owner", headers=headers)
        assert response.status_code == 200
        body = response.json()["profile"]
        assert body == {
            "username": "feed_owner",
            "display_name": "Feed Owner",
            "bio": "",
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


def test_bio_round_trips_through_own_and_public_profile() -> None:
    web, _mongo, headers = _client_with_profile()
    try:
        saved = web.patch(
            "/v1/profiles/me",
            headers=headers,
            json={
                "username": "feed_owner",
                "display_name": "Feed Owner",
                "bio": "  Building a kinder corner of the internet.  ",
            },
        )
        assert saved.status_code == 200
        assert saved.json()["profile"]["bio"] == "Building a kinder corner of the internet."
        assert saved.json()["profile"]["updated_at"].endswith("+00:00")

        own = web.get("/v1/profiles/me", headers=headers)
        assert own.json()["profile"]["bio"] == "Building a kinder corner of the internet."

        public = web.get("/v1/profiles/feed_owner", headers=headers)
        assert public.json()["profile"]["bio"] == "Building a kinder corner of the internet."

        # Bio is public text: contact details and overlong bios are rejected.
        for bio in ("mail me at owner@example.com", "x" * 281):
            rejected = web.patch(
                "/v1/profiles/me",
                headers=headers,
                json={"username": "feed_owner", "display_name": "Feed Owner", "bio": bio},
            )
            assert rejected.status_code == 422
    finally:
        web.__exit__(None, None, None)


def test_naive_mongo_timestamps_serialize_with_utc_offset() -> None:
    from app.groups.routes import _public_group
    from app.messages.routes import _public_conversation, _public_message
    from app.moderation.routes import _public_report
    from app.posts.routes import public_post
    from app.timestamps import iso_utc

    naive = datetime(2026, 12, 27, 20, 0, 0)  # stored UTC, no tzinfo from MongoDB
    expected = "2026-12-27T20:00:00+00:00"
    assert iso_utc(naive) == expected
    assert iso_utc(datetime(2026, 12, 27, 20, 0, 0, tzinfo=UTC)) == expected
    assert iso_utc(None) is None
    assert iso_utc("2026-12-27") is None

    post = public_post({"_id": "p1", "body": "hi", "created_at": naive}, None)
    assert post["created_at"] == expected
    group = _public_group(
        {"_id": "g1", "name": "Group", "member_user_ids": [], "created_at": naive}, "u1"
    )
    assert group["created_at"] == expected
    conversation = _public_conversation({"_id": "c1", "updated_at": naive}, None)
    assert conversation["updated_at"] == expected
    message = _public_message(
        {"_id": "m1", "body": "hi", "sender_user_id": "u1", "created_at": naive}, "u1"
    )
    assert message["created_at"] == expected
    report = _public_report({"_id": "r1", "created_at": naive})
    assert report["created_at"] == expected
