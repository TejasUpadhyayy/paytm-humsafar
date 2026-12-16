"""Business time. Every business carries a clock offset so a presenter can move time forward.

All services receive ``now`` explicitly. Nothing in the domain layer reads the system clock.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

IST = ZoneInfo("Asia/Kolkata")


def business_now(offset_seconds: int) -> datetime:
    return (datetime.now(UTC) + timedelta(seconds=offset_seconds)).astimezone(IST)


def at(day: date, hour: int, minute: int = 0, second: int = 0) -> datetime:
    return datetime.combine(day, time(hour, minute, second), tzinfo=IST)


def day_bounds(day: date) -> tuple[datetime, datetime]:
    start = at(day, 0)
    return start, start + timedelta(days=1)
