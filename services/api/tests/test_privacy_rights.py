from tests.test_groups import _setup


def test_consent_withdrawal_and_dob_correction() -> None:
    web, mongo, owner, _member = _setup()
    try:
        withdrawn = web.post(
            "/v1/consents/withdraw", headers=owner, json={"purpose": "privacy_notice"}
        )
        assert withdrawn.status_code == 200, withdrawn.text
        events = list(mongo.database["consent_events"].documents.values())
        owner_id = next(
            doc["user_id"]
            for doc in mongo.database["profiles"].documents.values()
            if doc.get("username") == "group_owner"
        )
        privacy = [
            event
            for event in events
            if event["purpose"] == "privacy_notice" and event["user_id"] == owner_id
        ]
        assert privacy and all("withdrawn_at" in event for event in privacy)
        # Idempotent.
        assert (
            web.post(
                "/v1/consents/withdraw", headers=owner, json={"purpose": "privacy_notice"}
            ).status_code
            == 200
        )
        assert (
            web.post("/v1/consents/withdraw", json={"purpose": "privacy_notice"}).status_code == 401
        )

        created = web.post(
            "/v1/account/dob-correction",
            headers=owner,
            json={"requested_date_of_birth": "2004-05-01"},
        )
        assert created.status_code == 201, created.text
        assert created.json()["request"]["status"] == "pending"
        listed = web.get("/v1/account/dob-correction", headers=owner)
        assert listed.json()["requests"][0]["requested_date_of_birth"] == "2004-05-01"
        stored = list(mongo.database["dob_correction_requests"].documents.values())
        assert stored and "2004-05-01" not in str(stored)
        duplicate = web.post(
            "/v1/account/dob-correction",
            headers=owner,
            json={"requested_date_of_birth": "2004-05-02"},
        )
        assert duplicate.status_code == 409
        future = web.post(
            "/v1/account/dob-correction",
            headers=owner,
            json={"requested_date_of_birth": "2999-01-01"},
        )
        assert future.status_code == 422
    finally:
        web.__exit__(None, None, None)


def test_account_deletion_cascades() -> None:
    web, mongo, owner, member = _setup()
    try:
        group = web.post("/v1/groups", headers=owner, json={"name": "Delete Me Group"}).json()[
            "group"
        ]
        web.post(f"/v1/groups/{group['id']}/join", headers=member)
        web.post("/v1/posts", headers=owner, json={"body": "owner post"})
        conversation = web.post(
            "/v1/conversations", headers=owner, json={"username": "group_member"}
        ).json()["conversation"]
        web.post(
            f"/v1/conversations/{conversation['id']}/messages",
            headers=owner,
            json={"body": "secret hello"},
        )

        wrong = web.request(
            "DELETE", "/v1/account", headers=owner, json={"confirm_username": "not_me"}
        )
        assert wrong.status_code == 422
        deleted = web.request(
            "DELETE", "/v1/account", headers=owner, json={"confirm_username": "group_owner"}
        )
        assert deleted.status_code == 200, deleted.text
        counts = deleted.json()["counts"]
        assert counts["users"] == 1 and counts["profiles"] == 1 and counts["posts"] == 1
        assert counts["owned_groups"] == 1 and counts["conversations"] == 1
        # Session is gone with the account.
        assert web.get("/v1/profiles/me", headers=owner).status_code == 401
        assert web.get("/v1/groups", headers=member).json() == {"groups": []}
        assert web.get("/v1/conversations", headers=member).json() == {"conversations": []}
        assert len(mongo.database["messages"].documents) == 0
    finally:
        web.__exit__(None, None, None)
