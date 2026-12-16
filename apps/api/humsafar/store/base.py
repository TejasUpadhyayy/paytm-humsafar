"""Storage contract shared by demo mode and PostgreSQL.

Services only ever talk to a ``Tx``. A transaction either commits everything or nothing, and
``lock`` serialises writers on one row, which is what makes spending-limit checks atomic.
"""

from __future__ import annotations

import secrets
from collections.abc import Iterable
from contextlib import AbstractContextManager
from typing import Any, Protocol

Record = dict[str, Any]

_ALPHABET = "0123456789abcdefghijkmnpqrstuvwxyz"


def new_id(prefix: str) -> str:
    return f"{prefix}_" + "".join(secrets.choice(_ALPHABET) for _ in range(16))


class Tx(Protocol):
    def get(self, table: str, row_id: str | None) -> Record | None: ...

    def find(self, table: str, **equals: Any) -> list[Record]: ...

    def lock(self, table: str, row_id: str) -> Record | None: ...

    def insert(self, table: str, row: Record) -> Record: ...

    def insert_many(self, table: str, rows: Iterable[Record]) -> None: ...

    def update(self, table: str, row_id: str, **changes: Any) -> Record: ...

    def delete_where(self, table: str, **equals: Any) -> int: ...

    def after_commit(self, event: Record) -> None:
        """Queue a realtime event. It is published only if the transaction commits."""


class Store(Protocol):
    def tx(self) -> AbstractContextManager[Tx]: ...

    def version(self, business_id: str) -> int:
        """A counter that changes whenever the business data changes. Used for caching."""

    def close(self) -> None: ...
