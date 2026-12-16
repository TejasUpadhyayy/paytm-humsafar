"""Realtime fan-out. Server-sent events carry small hints; clients then refetch what they may see.

Events never contain financial details, so a leaked event reveals nothing. Authorisation happens
on the follow-up request.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any

Record = dict[str, Any]


@dataclass(eq=False)
class Subscriber:
    business_id: str
    role: str
    user_id: str
    queue: asyncio.Queue[Record]


class Hub:
    def __init__(self) -> None:
        self._subscribers: set[Subscriber] = set()
        self._loop: asyncio.AbstractEventLoop | None = None

    def bind(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def publish(self, event: Record) -> None:
        """Safe to call from any worker thread."""
        if self._loop and not self._loop.is_closed():
            self._loop.call_soon_threadsafe(self._deliver, event)

    def _deliver(self, event: Record) -> None:
        audience = event["audience"]
        for subscriber in list(self._subscribers):
            if subscriber.business_id != event["business_id"]:
                continue
            # The presenter watches both sides of the demonstration.
            if subscriber.role != "presenter" and audience not in {
                "all",
                subscriber.role,
                subscriber.user_id,
            }:
                continue
            if subscriber.queue.full():
                subscriber.queue.get_nowait()
            subscriber.queue.put_nowait({"type": event["type"], "at": event.get("at")})

    async def stream(self, business_id: str, role: str, user_id: str) -> AsyncIterator[Record]:
        subscriber = Subscriber(business_id, role, user_id, asyncio.Queue(maxsize=100))
        self._subscribers.add(subscriber)
        try:
            yield {"type": "ready"}
            while True:
                try:
                    yield await asyncio.wait_for(subscriber.queue.get(), timeout=15)
                except TimeoutError:
                    yield {"type": "ping"}
        finally:
            self._subscribers.discard(subscriber)
