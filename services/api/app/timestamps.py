"""Serialize stored timestamps with an explicit UTC offset.

MongoDB returns naive datetimes that are UTC by convention. Emitting them
without an offset makes browsers parse them as local time, so every API
serializer goes through here.
"""

from datetime import UTC, datetime


def iso_utc(value: object) -> str | None:
    if not isinstance(value, datetime):
        return None
    aware = value if value.tzinfo is not None else value.replace(tzinfo=UTC)
    return aware.astimezone(UTC).isoformat()
