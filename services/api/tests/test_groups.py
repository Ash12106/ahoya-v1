from typing import cast

from fastapi.testclient import TestClient
from pymongo import AsyncMongoClient

from app.main import create_app
from tests.test_phase1_routes import FakeMongoClient, make_assertion, make_settings


def _login(web: TestClient, private_key: object, subject: str, username: str) -> dict[str, str]:
    login = web.post(
        "/v1/auth/sessions",
        headers={"Authorization": f"Bearer {make_assertion(private_key, subject)}"},  # type: ignore[arg-type]
    )
    assert login.status_code == 200, login.text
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
        assert consent.status_code == 201, consent.text
    saved = web.patch(
        "/v1/profiles/me",
        headers=headers,
        json={"username": username, "display_name": username.title()},
    )
    assert saved.status_code == 200, saved.text
    return headers


def _setup() -> tuple[TestClient, FakeMongoClient, dict[str, str], dict[str, str]]:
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
    owner = _login(web, private_key, "subject-owner", "group_owner")
    member = _login(web, private_key, "subject-member", "group_member")
    return web, mongo, owner, member


def test_group_lifecycle_membership_and_privacy() -> None:
    web, mongo, owner, member = _setup()
    try:
        assert web.get("/v1/groups").status_code == 401
        created = web.post(
            "/v1/groups",
            headers=owner,
            json={"name": "Weekend Builders", "description": "Build together"},
        )
        assert created.status_code == 201, created.text
        group = created.json()["group"]
        assert group["member_count"] == 1
        assert group["is_owner"] is True and group["is_member"] is True
        assert "owner_user_id" not in created.text
        assert "member_user_ids" not in created.text
        group_id = group["id"]

        listed = web.get("/v1/groups", headers=member)
        assert "owner_user_id" not in listed.text
        assert "member_user_ids" not in listed.text
        assert listed.status_code == 200
        assert listed.json()["groups"][0]["is_member"] is False

        # Non-members cannot read or write group posts.
        assert web.get(f"/v1/groups/{group_id}/posts", headers=member).status_code == 403
        assert (
            web.post(
                f"/v1/groups/{group_id}/posts", headers=member, json={"body": "hi"}
            ).status_code
            == 403
        )

        joined = web.post(f"/v1/groups/{group_id}/join", headers=member)
        assert joined.status_code == 200, joined.text
        assert joined.json()["group"]["member_count"] == 2
        # Joining twice is idempotent.
        assert (
            web.post(f"/v1/groups/{group_id}/join", headers=member).json()["group"]["member_count"]
            == 2
        )

        posted = web.post(
            f"/v1/groups/{group_id}/posts", headers=member, json={"body": "Group hello"}
        )
        assert posted.status_code == 201, posted.text
        blocked = web.post(
            f"/v1/groups/{group_id}/posts",
            headers=member,
            json={"body": "call +91 98765 43210"},
        )
        assert blocked.status_code == 422

        group_posts = web.get(f"/v1/groups/{group_id}/posts", headers=owner)
        assert [post["body"] for post in group_posts.json()["posts"]] == ["Group hello"]
        assert "author_user_id" not in group_posts.text
        # Group posts stay out of the public feed.
        feed = web.get("/v1/posts", headers=owner)
        assert feed.json() == {"posts": []}

        # Owner cannot leave their own group.
        assert web.post(f"/v1/groups/{group_id}/leave", headers=owner).status_code == 409
        left = web.post(f"/v1/groups/{group_id}/leave", headers=member)
        assert left.json()["group"]["member_count"] == 1
        assert web.get(f"/v1/groups/{group_id}/posts", headers=member).status_code == 403
        assert web.post("/v1/groups/nope/join", headers=member).status_code == 404
        assert len(mongo.database["groups"].documents) == 1
    finally:
        web.__exit__(None, None, None)


def test_group_create_validation() -> None:
    web, _mongo, owner, _member = _setup()
    try:
        assert web.post("/v1/groups", headers=owner, json={"name": "ab"}).status_code == 422
        contact = web.post("/v1/groups", headers=owner, json={"name": "mail a@b.example.com"})
        assert contact.status_code == 422
    finally:
        web.__exit__(None, None, None)


def test_group_owner_rename_transfer_and_delete() -> None:
    web, _mongo, owner, member = _setup()
    try:
        created = web.post(
            "/v1/groups", headers=owner, json={"name": "Old Name", "description": "before"}
        )
        group_id = created.json()["group"]["id"]
        # Non-owner cannot rename, transfer, or delete.
        assert (
            web.patch(f"/v1/groups/{group_id}", headers=member, json={"name": "Hijack"}).status_code
            == 403
        )
        assert web.delete(f"/v1/groups/{group_id}", headers=member).status_code == 403
        assert (
            web.post(
                f"/v1/groups/{group_id}/transfer",
                headers=member,
                json={"username": "group_member"},
            ).status_code
            == 403
        )
        renamed = web.patch(
            f"/v1/groups/{group_id}",
            headers=owner,
            json={"name": "New Name", "description": "after"},
        )
        assert renamed.status_code == 200, renamed.text
        assert renamed.json()["group"]["name"] == "New Name"
        # Transfer requires the new owner to already be a member.
        assert (
            web.post(
                f"/v1/groups/{group_id}/transfer",
                headers=owner,
                json={"username": "group_member"},
            ).status_code
            == 422
        )
        web.post(f"/v1/groups/{group_id}/join", headers=member)
        transferred = web.post(
            f"/v1/groups/{group_id}/transfer",
            headers=owner,
            json={"username": "group_member"},
        )
        assert transferred.status_code == 200, transferred.text
        assert transferred.json()["group"]["is_owner"] is False
        # Former owner can now leave; new owner deletes group and its posts.
        web.post(f"/v1/groups/{group_id}/posts", headers=member, json={"body": "owner post"})
        assert web.delete(f"/v1/groups/{group_id}", headers=member).status_code == 200
        assert web.get("/v1/groups", headers=owner).json()["groups"] == []
        assert _mongo["ahoya_test"]["posts"].documents == {}
    finally:
        web.__exit__(None, None, None)
