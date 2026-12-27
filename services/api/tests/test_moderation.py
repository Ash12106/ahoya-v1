from typing import cast

from fastapi.testclient import TestClient
from pymongo import AsyncMongoClient

from app.main import create_app
from tests.test_groups import _login
from tests.test_phase1_routes import FakeMongoClient, make_settings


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
    alice = _login(web, private_key, "subject-alice", "alice_mod")
    bob = _login(web, private_key, "subject-bob", "bob_mod")
    return web, mongo, alice, bob


def test_block_hides_feed_and_stops_dms_then_unblock_restores() -> None:
    web, _mongo, alice, bob = _setup()
    try:
        post = web.post("/v1/posts", headers=bob, json={"body": "hello from bob"})
        assert post.status_code == 201, post.text
        assert len(web.get("/v1/posts", headers=alice).json()["posts"]) == 1

        assert (
            web.post("/v1/blocks", headers=alice, json={"username": "alice_mod"}).status_code == 422
        )
        blocked = web.post("/v1/blocks", headers=alice, json={"username": "bob_mod"})
        assert blocked.status_code == 201, blocked.text
        assert "user_id" not in blocked.text
        # Idempotent second block.
        assert (
            web.post("/v1/blocks", headers=alice, json={"username": "bob_mod"}).status_code == 201
        )
        assert web.get("/v1/posts", headers=alice).json()["posts"] == []
        listed = web.get("/v1/blocks", headers=alice)
        assert listed.json()["blocks"][0]["username"] == "bob_mod"
        # Blocked member cannot start or continue a DM either direction.
        assert (
            web.post("/v1/conversations", headers=bob, json={"username": "alice_mod"}).status_code
            == 403
        )
        assert (
            web.post("/v1/conversations", headers=alice, json={"username": "bob_mod"}).status_code
            == 403
        )
        assert web.delete("/v1/blocks/bob_mod", headers=alice).status_code == 200
        assert len(web.get("/v1/posts", headers=alice).json()["posts"]) == 1
    finally:
        web.__exit__(None, None, None)


def test_report_dedupe_visibility_and_moderator_queue() -> None:
    web, mongo, alice, bob = _setup()
    try:
        post = web.post("/v1/posts", headers=bob, json={"body": "spammy post"})
        post_id = post.json()["post"]["id"]
        # Own content and missing targets are rejected.
        assert (
            web.post(
                "/v1/reports",
                headers=bob,
                json={"target_type": "post", "target_id": post_id, "reason": "spam"},
            ).status_code
            == 422
        )
        assert (
            web.post(
                "/v1/reports",
                headers=alice,
                json={"target_type": "post", "target_id": "missing", "reason": "spam"},
            ).status_code
            == 404
        )
        created = web.post(
            "/v1/reports",
            headers=alice,
            json={
                "target_type": "post",
                "target_id": post_id,
                "reason": "spam",
                "note": "repeated links",
            },
        )
        assert created.status_code == 201, created.text
        assert created.json()["duplicate"] is False
        assert "reporter_user_id" not in created.text
        again = web.post(
            "/v1/reports",
            headers=alice,
            json={"target_type": "post", "target_id": post_id, "reason": "spam"},
        )
        assert again.json()["duplicate"] is True
        # Queue is moderator-only until the flag is set in the database.
        assert web.get("/v1/moderation/reports", headers=alice).status_code == 403
        database = mongo["ahoya_test"]
        for account in database["users"].documents.values():
            account["is_moderator"] = True
            break
        queue = web.get("/v1/moderation/reports", headers=alice)
        assert queue.status_code == 200, queue.text
        assert len(queue.json()["reports"]) == 1
        assert queue.json()["reports"][0]["target_excerpt"] == "spammy post"
        report_id = queue.json()["reports"][0]["id"]
        # A moderator cannot review a report they filed themselves.
        assert (
            web.patch(
                f"/v1/moderation/reports/{report_id}",
                headers=alice,
                json={"status": "resolved"},
            ).status_code
            == 403
        )
    finally:
        web.__exit__(None, None, None)


def test_report_group_user_message_targets() -> None:
    web, _mongo, alice, bob = _setup()
    try:
        group = web.post("/v1/groups", headers=bob, json={"name": "Reportable Group"})
        group_id = group.json()["group"]["id"]
        for payload in (
            {"target_type": "group", "target_id": group_id, "reason": "unsafe"},
            {"target_type": "user", "target_id": "bob_mod", "reason": "harassment"},
        ):
            created = web.post("/v1/reports", headers=alice, json=payload)
            assert created.status_code == 201, created.text
        conversation = web.post("/v1/conversations", headers=alice, json={"username": "bob_mod"})
        conversation_id = conversation.json()["conversation"]["id"]
        message = web.post(
            f"/v1/conversations/{conversation_id}/messages",
            headers=bob,
            json={"body": "rude message"},
        )
        message_id = message.json()["message"]["id"]
        created = web.post(
            "/v1/reports",
            headers=alice,
            json={"target_type": "message", "target_id": message_id, "reason": "harassment"},
        )
        assert created.status_code == 201, created.text
        # Unknown block target and unknown report review stay honest 404s.
        assert (
            web.post("/v1/blocks", headers=alice, json={"username": "nobody_here"}).status_code
            == 404
        )
    finally:
        web.__exit__(None, None, None)


def test_moderation_authz_edges() -> None:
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
    try:
        alice = _login(web, private_key, "subject-alice", "alice_mod")
        bob = _login(web, private_key, "subject-bob", "bob_mod")
        carol = _login(web, private_key, "subject-carol", "carol_mod")
        conversation = web.post("/v1/conversations", headers=alice, json={"username": "bob_mod"})
        conversation_id = conversation.json()["conversation"]["id"]
        message = web.post(
            f"/v1/conversations/{conversation_id}/messages",
            headers=bob,
            json={"body": "private words"},
        )
        message_id = message.json()["message"]["id"]
        # Non-participant cannot report (or learn about) the message.
        assert (
            web.post(
                "/v1/reports",
                headers=carol,
                json={"target_type": "message", "target_id": message_id, "reason": "other"},
            ).status_code
            == 404
        )
        created = web.post(
            "/v1/reports",
            headers=alice,
            json={"target_type": "message", "target_id": message_id, "reason": "harassment"},
        )
        report_id = created.json()["report"]["id"]
        # Non-moderator cannot review.
        assert (
            web.patch(
                f"/v1/moderation/reports/{report_id}",
                headers=carol,
                json={"status": "resolved"},
            ).status_code
            == 403
        )
        # Block list is outgoing-only; bob cannot undo alice's block.
        web.post("/v1/blocks", headers=alice, json={"username": "bob_mod"})
        assert web.get("/v1/blocks", headers=bob).json()["blocks"] == []
        web.delete("/v1/blocks/alice_mod", headers=bob)
        assert len(web.get("/v1/blocks", headers=alice).json()["blocks"]) == 1
        # Sending inside the existing conversation is blocked too.
        assert (
            web.post(
                f"/v1/conversations/{conversation_id}/messages",
                headers=bob,
                json={"body": "still here"},
            ).status_code
            == 403
        )
        # Moderator sees excerpt + reported username, never the reporter.
        database = mongo["ahoya_test"]
        for account in database["users"].documents.values():
            profile = database["profiles"].documents
            usernames = {doc.get("user_id"): doc.get("username") for doc in profile.values()}
            if usernames.get(account["_id"]) == "carol_mod":
                account["is_moderator"] = True
        queue = web.get("/v1/moderation/reports", headers=carol)
        assert queue.status_code == 200, queue.text
        item = queue.json()["reports"][0]
        assert item["reported_username"] == "bob_mod"
        assert item["target_excerpt"] == "private words"
        assert "alice_mod" not in queue.text
        reviewed = web.patch(
            f"/v1/moderation/reports/{report_id}",
            headers=carol,
            json={"status": "dismissed"},
        )
        assert reviewed.status_code == 200, reviewed.text
        # Closed reports cannot be re-reviewed.
        assert (
            web.patch(
                f"/v1/moderation/reports/{report_id}",
                headers=carol,
                json={"status": "resolved"},
            ).status_code
            == 409
        )
        # Unknown report review is an honest 404 for moderators.
        assert (
            web.patch(
                "/v1/moderation/reports/" + "0" * 32,
                headers=carol,
                json={"status": "resolved"},
            ).status_code
            == 404
        )
    finally:
        web.__exit__(None, None, None)


def test_consent_withdrawal_restricts_social_routes() -> None:
    web, _mongo, alice, bob = _setup()
    try:
        group = web.post("/v1/groups", headers=alice, json={"name": "Consent Group"}).json()[
            "group"
        ]
        web.post(f"/v1/groups/{group['id']}/join", headers=bob)
        bob_post = web.post("/v1/posts", headers=bob, json={"body": "hello"}).json()["post"]
        conversation = web.post(
            "/v1/conversations", headers=alice, json={"username": "bob_mod"}
        ).json()["conversation"]
        assert web.get("/v1/posts", headers=alice).status_code == 200
        withdrawn = web.post(
            "/v1/consents/withdraw", headers=alice, json={"purpose": "terms_of_service"}
        )
        assert withdrawn.status_code == 200, withdrawn.text
        # Social reads and writes close until re-consent.
        for response in (
            web.get("/v1/posts", headers=alice),
            web.post("/v1/posts", headers=alice, json={"body": "hi"}),
            web.get("/v1/groups", headers=alice),
            web.get(f"/v1/groups/{group['id']}/posts", headers=alice),
            web.patch(f"/v1/groups/{group['id']}", headers=alice, json={"name": "Renamed"}),
            web.post(
                f"/v1/groups/{group['id']}/transfer",
                headers=alice,
                json={"username": "bob_mod"},
            ),
            web.get("/v1/conversations", headers=alice),
            web.get(f"/v1/conversations/{conversation['id']}/messages", headers=alice),
            web.get("/v1/profiles/bob_mod", headers=alice),
            web.put(
                "/v1/profiles/me/media/avatar",
                headers={**alice, "Content-Type": "image/png"},
                content=b"not-an-image",
            ),
            web.get("/v1/stories", headers=alice),
        ):
            assert response.status_code == 403, response.text
        assert web.get("/v1/posts", headers=bob).status_code == 200
        # Safety and rights exits stay open after withdrawal.
        assert (
            web.post("/v1/blocks", headers=alice, json={"username": "bob_mod"}).status_code
            == 201
        )
        assert (
            web.post(
                "/v1/reports",
                headers=alice,
                json={"target_type": "post", "target_id": bob_post["id"], "reason": "spam"},
            ).status_code
            == 201
        )
        assert web.get("/v1/account/export", headers=alice).status_code == 200
        # Re-consent restores access.
        reconsent = web.post(
            "/v1/consents",
            headers=alice,
            json={
                "purpose": "terms_of_service",
                "notice_version": "terms-alpha-v1",
                "consented": True,
            },
        )
        assert reconsent.status_code == 201, reconsent.text
        assert web.get("/v1/posts", headers=alice).status_code == 200
        assert web.get("/v1/groups", headers=alice).status_code == 200
    finally:
        web.__exit__(None, None, None)
