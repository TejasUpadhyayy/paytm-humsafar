"""Demo-mode store: an in-process, transactional record store. This is not a database.

* One re-entrant lock serialises transactions, so check-then-write sequences are atomic.
* Rows are copy-on-write. Rolling back restores the previous row references.
* State is snapshotted to a JSON file so a restart does not lose the demonstration.
"""

from __future__ import annotations

import contextlib
import json
import os
import threading
from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from datetime import date, datetime
from pathlib import Path
from typing import Any

from humsafar.store.base import Record
from humsafar.store.schema import ANALYTIC_TABLES, TABLES

Publisher = Callable[[Record], None]


class UniqueViolation(Exception):
    pass


UNIQUE: dict[str, tuple[tuple[str, ...], ...]] = {
    "users": (("email",),),
    "payment_requests": (("business_id", "idempotency_key"),),
    "memberships": (("business_id", "user_id", "role"),),
}


class MemoryTx:
    def __init__(self, store: MemoryStore):
        self._store = store
        self._undo: list[tuple[str, str, Record | None]] = []
        self.events: list[Record] = []
        self.touched: set[str] = set()
        self.wrote = False

    def get(self, table: str, row_id: str | None) -> Record | None:
        return self._store.tables[table].get(row_id) if row_id else None

    def lock(self, table: str, row_id: str) -> Record | None:
        # The store-wide lock is already held for the life of the transaction.
        return self.get(table, row_id)

    def find(self, table: str, **equals: Any) -> list[Record]:
        items = list(equals.items())
        return [
            row
            for row in self._store.tables[table].values()
            if all(row[key] == value for key, value in items)
        ]

    def insert(self, table: str, row: Record) -> Record:
        unknown = set(row) - set(TABLES[table])
        if unknown:
            raise ValueError(f"Unknown columns for {table}: {sorted(unknown)}")
        full = {column: row.get(column) for column in TABLES[table]}
        for columns in UNIQUE.get(table, ()):
            values = tuple(full[c] for c in columns)
            if None in values:
                continue
            for other in self._store.tables[table].values():
                if tuple(other[c] for c in columns) == values:
                    raise UniqueViolation(f"{table} {columns} already exists")
        row_id = str(full["id"])
        if row_id in self._store.tables[table]:
            raise UniqueViolation(f"{table}.id {row_id} already exists")
        self._write(table, row_id, full)
        return full

    def insert_many(self, table: str, rows: Iterable[Record]) -> None:
        for row in rows:
            self.insert(table, row)

    def update(self, table: str, row_id: str, **changes: Any) -> Record:
        unknown = set(changes) - set(TABLES[table])
        if unknown:
            raise ValueError(f"Unknown columns for {table}: {sorted(unknown)}")
        current = self._store.tables[table][row_id]
        merged = {**current, **changes}
        self._write(table, row_id, merged)
        return merged

    def delete_where(self, table: str, **equals: Any) -> int:
        rows = self.find(table, **equals)
        for row in rows:
            self._write(table, row["id"], None)
        return len(rows)

    def after_commit(self, event: Record) -> None:
        self.events.append(event)

    def _write(self, table: str, row_id: str, row: Record | None) -> None:
        bucket = self._store.tables[table]
        previous = bucket.get(row_id)
        self._undo.append((table, row_id, previous))
        if row is None:
            bucket.pop(row_id, None)
        else:
            bucket[row_id] = row
        self.wrote = True
        if table in ANALYTIC_TABLES:
            self.touched.add(str((row or previous or {}).get("business_id")))

    def rollback(self) -> None:
        for table, row_id, previous in reversed(self._undo):
            if previous is None:
                self._store.tables[table].pop(row_id, None)
            else:
                self._store.tables[table][row_id] = previous


class MemoryStore:
    def __init__(self, publisher: Publisher | None = None, snapshot: Path | None = None):
        self.tables: dict[str, dict[str, Record]] = {name: {} for name in TABLES}
        self._lock = threading.RLock()
        self._versions: dict[str, int] = {}
        self._active: MemoryTx | None = None
        self.publisher = publisher
        self._snapshot = snapshot
        self._dirty = threading.Event()
        self._closing = threading.Event()
        self._writer: threading.Thread | None = None
        if snapshot is not None:
            self._writer = threading.Thread(target=self._persist_loop, daemon=True)
            self._writer.start()

    @contextmanager
    def tx(self) -> Iterator[MemoryTx]:
        with self._lock:
            if self._active is not None:
                raise RuntimeError("Nested transactions are not supported")
            tx = MemoryTx(self)
            self._active = tx
            try:
                yield tx
            except BaseException:
                tx.rollback()
                raise
            finally:
                self._active = None
            for owner in tx.touched:
                self._versions[owner] = self._versions.get(owner, 0) + 1
            if tx.wrote:
                self._dirty.set()
        if self.publisher:
            for event in tx.events:
                self.publisher(event)

    def version(self, business_id: str) -> int:
        return self._versions.get(business_id, 0)

    # -- snapshot ---------------------------------------------------------------------------

    def load(self) -> bool:
        if self._snapshot is None or not self._snapshot.exists():
            return False
        try:
            raw = json.loads(self._snapshot.read_text(encoding="utf-8"), object_hook=_decode)
        except (OSError, ValueError):
            return False
        if set(raw) != set(TABLES):
            return False
        for table, rows in raw.items():
            if rows and set(rows[0]) != set(TABLES[table]):
                return False  # Written by an older schema. The caller reseeds.
        with self._lock:
            self.tables = {name: {row["id"]: row for row in rows} for name, rows in raw.items()}
        return True

    def save(self) -> None:
        if self._snapshot is None:
            return
        with self._lock:
            payload = {name: list(rows.values()) for name, rows in self.tables.items()}
        text = json.dumps(payload, default=_encode, ensure_ascii=False, separators=(",", ":"))
        self._snapshot.parent.mkdir(parents=True, exist_ok=True)
        temporary = self._snapshot.with_suffix(".tmp")
        temporary.write_text(text, encoding="utf-8")
        os.replace(temporary, self._snapshot)

    def close(self) -> None:
        self._closing.set()
        self._dirty.set()
        if self._writer:
            self._writer.join(timeout=5)

    def _persist_loop(self) -> None:
        while True:
            self._dirty.wait()
            closing = self._closing.wait(timeout=1.5)  # Coalesce bursts of writes.
            self._dirty.clear()
            with contextlib.suppress(OSError):  # The next write retries a failed snapshot.
                self.save()
            if closing:
                return


def _encode(value: Any) -> Any:
    if isinstance(value, datetime):
        return {"$dt": value.isoformat()}
    if isinstance(value, date):
        return {"$d": value.isoformat()}
    raise TypeError(f"Cannot serialise {type(value)!r}")


def _decode(value: dict[str, Any]) -> Any:
    if len(value) == 1:
        if "$dt" in value:
            return datetime.fromisoformat(value["$dt"])
        if "$d" in value:
            return date.fromisoformat(value["$d"])
    return value
