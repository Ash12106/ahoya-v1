"""MongoDB startup checks and application indexes."""

import logging

from pymongo import ASCENDING, DESCENDING, IndexModel
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.asynchronous.mongo_client import AsyncMongoClient
from pymongo.collation import Collation
from pymongo.errors import PyMongoError
from pymongo.read_concern import ReadConcern

logger = logging.getLogger("ahoya.database")


async def _create_indexes_resilient(
    database: AsyncDatabase[dict[str, object]],
    collection: str,
    indexes: list[IndexModel],
) -> None:
    """Create one collection's indexes; log and continue on conflict."""
    try:
        await database[collection].create_indexes(indexes)
    except PyMongoError as exc:
        logger.error(
            "index_group_failed",
            extra={
                "collection": collection,
                "error_type": type(exc).__name__,
                "error_code": getattr(exc, "code", None),
            },
        )


async def ensure_foundation_indexes(
    database: AsyncDatabase[dict[str, object]], retention_days: int
) -> None:
    """Create Krawl indexes idempotently for event lookup and expiry.

    Each collection is independent: an index conflict on one (for example a
    TTL value changed since first creation) must not disable every write.
    """
    event_ttl_seconds = retention_days * 24 * 60 * 60
    groups: tuple[tuple[str, list[IndexModel]], ...] = (
        (
            "security_events",
            [
                IndexModel(
                    [("observed_at", ASCENDING)],
                    expireAfterSeconds=event_ttl_seconds,
                    name="security_events_retention_ttl",
                ),
                IndexModel(
                    [("event_type", ASCENDING), ("observed_at", DESCENDING)],
                    name="security_events_type_time",
                ),
                IndexModel(
                    [("client_ip_hash", ASCENDING), ("observed_at", DESCENDING)],
                    name="security_events_ip_time",
                ),
            ],
        ),
        (
            "krawl_bans",
            [
                IndexModel(
                    [("expires_at", ASCENDING)],
                    expireAfterSeconds=0,
                    name="krawl_bans_expiry_ttl",
                )
            ],
        ),
        (
            "krawl_counters",
            [
                IndexModel(
                    [("expires_at", ASCENDING)],
                    expireAfterSeconds=0,
                    name="krawl_counters_expiry_ttl",
                )
            ],
        ),
    )
    for collection, indexes in groups:
        await _create_indexes_resilient(database, collection, indexes)


async def supports_phase1_transactions(
    client: AsyncMongoClient[dict[str, object]],
    database: AsyncDatabase[dict[str, object]],
) -> bool:
    """Prove transaction support using a read-only query and explicit abort."""
    topology = await client.admin.command({"hello": 1})
    if not topology.get("setName") and topology.get("msg") != "isdbgrid":
        return False

    class AbortReadOnlyPreflight(Exception):
        pass

    async with client.start_session() as session:
        try:
            async with await session.start_transaction(read_concern=ReadConcern("snapshot")):
                await database["security_events"].find_one(
                    {},
                    {"_id": 1},
                    session=session,
                )
                raise AbortReadOnlyPreflight
        except AbortReadOnlyPreflight:
            pass
    return True


async def ensure_phase1_indexes(database: AsyncDatabase[dict[str, object]]) -> None:
    """Create account, profile and consent indexes after transaction preflight."""
    # Password accounts have no google_subject, so both identity indexes are
    # partial. Drop the original non-partial index first: creating the
    # partial replacement beside it conflicts on the same key pattern.
    try:
        existing = await database["users"].index_information()
        if "users_google_subject_unique" in existing:
            await database["users"].drop_index("users_google_subject_unique")
    except PyMongoError as exc:
        logger.error(
            "index_group_failed",
            extra={
                "collection": "users",
                "error_type": type(exc).__name__,
                "error_code": getattr(exc, "code", None),
            },
        )
    await _create_indexes_resilient(
        database,
        "users",
        [
            IndexModel(
                [("google_subject", ASCENDING)],
                unique=True,
                name="users_google_subject_unique_v2",
                partialFilterExpression={"google_subject": {"$type": "string"}},
            ),
            IndexModel(
                [("email_hash", ASCENDING)],
                unique=True,
                name="users_email_hash_unique",
                partialFilterExpression={"email_hash": {"$type": "string"}},
            ),
        ],
    )
    for collection in ("email_verification_tokens", "password_reset_tokens"):
        await _create_indexes_resilient(
            database,
            collection,
            [
                IndexModel(
                    [("expires_at", ASCENDING)],
                    expireAfterSeconds=0,
                    name=f"{collection}_expiry_ttl",
                ),
            ],
        )
    await _create_indexes_resilient(
        database,
        "auth_sessions",
        [
            IndexModel(
                [("expires_at", ASCENDING)],
                expireAfterSeconds=0,
                name="auth_sessions_expiry_ttl",
            ),
            IndexModel(
                [("user_id", ASCENDING), ("created_at", DESCENDING)],
                name="auth_sessions_user_created",
            ),
            IndexModel(
                [("session_id", ASCENDING)],
                unique=True,
                name="auth_sessions_session_id_unique_v2",
                partialFilterExpression={"session_id": {"$type": "string"}},
            ),
        ],
    )
    await _create_indexes_resilient(
        database,
        "auth_assertion_replays",
        [
            IndexModel(
                [("expires_at", ASCENDING)],
                expireAfterSeconds=0,
                name="auth_assertion_replays_expiry_ttl",
            ),
        ],
    )
    await _create_indexes_resilient(
        database,
        "profiles",
        [
            IndexModel(
                [("user_id", ASCENDING)],
                unique=True,
                name="profiles_user_unique_v2",
                partialFilterExpression={"user_id": {"$type": "string"}},
            ),
            IndexModel(
                [("username", ASCENDING)],
                unique=True,
                collation=Collation(locale="en", strength=2),
                partialFilterExpression={"username": {"$type": "string"}},
                name="profiles_username_unique",
            ),
        ],
    )
    # Provenance correction: the server never verified client OCR, so
    # stored dates of birth are self-declared. Idempotent backfill.
    await database["profiles"].update_many(
        {"date_of_birth_source": "on_device_ocr"},
        {"$set": {"date_of_birth_source": "self_declared"}},
    )
    await _create_indexes_resilient(
        database,
        "consent_events",
        [
            IndexModel(
                [("user_id", ASCENDING), ("consented_at", DESCENDING)],
                name="consent_events_user_time",
            ),
        ],
    )


async def ensure_post_indexes(database: AsyncDatabase[dict[str, object]]) -> None:
    """Create feed indexes: newest first, and per-author history."""
    await database["posts"].create_indexes(
        [
            IndexModel([("created_at", DESCENDING)], name="posts_created_desc"),
            IndexModel(
                [("author_user_id", ASCENDING), ("created_at", DESCENDING)],
                name="posts_author_created",
            ),
        ]
    )


async def ensure_group_indexes(database: AsyncDatabase[dict[str, object]]) -> None:
    """Create group indexes: discovery order, membership, and group posts."""
    await database["groups"].create_indexes(
        [
            IndexModel([("created_at", DESCENDING)], name="groups_created_desc"),
        ]
    )
    await database["posts"].create_indexes(
        [
            IndexModel(
                [("group_id", ASCENDING), ("created_at", DESCENDING)],
                name="posts_group_created",
            )
        ]
    )


async def ensure_message_indexes(database: AsyncDatabase[dict[str, object]]) -> None:
    """Create conversation and message indexes for participant lookups."""
    await database["conversations"].create_indexes(
        [
            IndexModel(
                [("participant_user_ids", ASCENDING), ("updated_at", DESCENDING)],
                name="conversations_participant_updated",
            )
        ]
    )
    await database["messages"].create_indexes(
        [
            IndexModel(
                [("conversation_id", ASCENDING), ("created_at", DESCENDING)],
                name="messages_conversation_created",
            )
        ]
    )


async def ensure_moderation_indexes(database: AsyncDatabase[dict[str, object]]) -> None:
    """Create block/report indexes: unique pair, queue order, dedupe lookup."""
    await database["blocks"].create_indexes(
        [
            IndexModel(
                [("blocker_user_id", ASCENDING), ("blocked_user_id", ASCENDING)],
                unique=True,
                name="blocks_pair_unique",
            ),
            IndexModel([("blocked_user_id", ASCENDING)], name="blocks_blocked"),
        ]
    )
    await database["reports"].create_indexes(
        [
            IndexModel(
                [("status", ASCENDING), ("created_at", DESCENDING)],
                name="reports_status_created",
            ),
            IndexModel(
                [
                    ("reporter_user_id", ASCENDING),
                    ("target_type", ASCENDING),
                    ("target_id", ASCENDING),
                    ("status", ASCENDING),
                ],
                name="reports_dedupe",
            ),
        ]
    )


async def ensure_story_indexes(database: AsyncDatabase[dict[str, object]]) -> None:
    """Stories expire in the database too, not only in list queries."""
    await database["stories"].create_indexes(
        [
            IndexModel(
                [("expires_at", ASCENDING)],
                expireAfterSeconds=0,
                name="stories_expiry_ttl",
            ),
            IndexModel([("created_at", DESCENDING)], name="stories_created_desc"),
        ]
    )
