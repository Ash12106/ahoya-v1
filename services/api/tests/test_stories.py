from datetime import UTC, datetime, timedelta
from typing import cast

from fastapi.testclient import TestClient
from pymongo import AsyncMongoClient

from app.main import create_app
from tests.test_groups import _login
from tests.test_phase1_routes import FakeMongoClient, make_settings


def test_story_lifecycle_expiry_block_and_delete() -> None:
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
        alice = _login(web, private_key, "subject-alice", "alice_story")
        bob = _login(web, private_key, "subject-bob", "bob_story")
        created = web.post("/v1/stories", headers=bob, json={"body": "match day"})
        assert created.status_code == 201, created.text
        story = created.json()["story"]
        assert "author_user_id" not in created.text
        created_at = datetime.fromisoformat(story["created_at"])
        expires_at = datetime.fromisoformat(story["expires_at"])
        assert expires_at - created_at == timedelta(hours=24)
        assert len(web.get("/v1/stories", headers=alice).json()["stories"]) == 1
        # Contact details stay filtered.
        assert (
            web.post("/v1/stories", headers=bob, json={"body": "call 9876543210"}).status_code
            == 422
        )
        # Expired stories disappear from the list.
        database = mongo["ahoya_test"]
        document = database["stories"].documents[story["id"]]
        document["expires_at"] = datetime.now(UTC) - timedelta(minutes=1)
        assert web.get("/v1/stories", headers=alice).json()["stories"] == []
        document["expires_at"] = datetime.now(UTC) + timedelta(hours=1)
        # Blocking hides stories; only the author can delete.
        web.post("/v1/blocks", headers=alice, json={"username": "bob_story"})
        assert web.get("/v1/stories", headers=alice).json()["stories"] == []
        assert web.delete(f"/v1/stories/{story['id']}", headers=alice).status_code == 404
        assert web.delete(f"/v1/stories/{story['id']}", headers=bob).status_code == 200
        assert web.get("/v1/stories", headers=bob).json()["stories"] == []
    finally:
        web.__exit__(None, None, None)


def test_expired_story_cannot_be_reported() -> None:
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
        alice = _login(web, private_key, "subject-alice", "alice_story")
        bob = _login(web, private_key, "subject-bob", "bob_story")
        created = web.post("/v1/stories", headers=bob, json={"body": "report me"})
        story_id = created.json()["story"]["id"]
        assert created.json()["story"]["is_mine"] is True
        live = web.post(
            "/v1/reports",
            headers=alice,
            json={"target_type": "story", "target_id": story_id, "reason": "other"},
        )
        assert live.status_code == 201, live.text
        document = mongo["ahoya_test"]["stories"].documents[story_id]
        document["expires_at"] = datetime.now(UTC) - timedelta(minutes=1)
        expired = web.post(
            "/v1/reports",
            headers=alice,
            json={"target_type": "story", "target_id": story_id, "reason": "spam"},
        )
        assert expired.status_code == 404
    finally:
        web.__exit__(None, None, None)
