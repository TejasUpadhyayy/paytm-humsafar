"""PostgreSQL (Supabase) store. Same contract as demo mode, with row locks doing the serialising."""

from __future__ import annotations

from collections.abc import Callable, Iterable, Iterator
from contextlib import contextmanager
from typing import Any

from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool

from humsafar.clock import IST
from humsafar.store.base import Record
from humsafar.store.schema import ANALYTIC_TABLES, JSON_COLUMNS, TABLES

Publisher = Callable[[Record], None]


def _checked(table: str, columns: Iterable[str]) -> None:
    if table not in TABLES:
        raise ValueError(f"Unknown table {table}")
    unknown = set(columns) - set(TABLES[table])
    if unknown:
        raise ValueError(f"Unknown columns for {table}: {sorted(unknown)}")


def _adapt(table: str, column: str, value: Any) -> Any:
    if value is not None and column in JSON_COLUMNS.get(table, frozenset()):
        return Jsonb(value)
    return value


def build_select(table: str, columns: list[str], *, for_update: bool = False) -> sql.Composed:
    _checked(table, columns)
    query = sql.SQL("SELECT {} FROM {}").format(
        sql.SQL(", ").join(map(sql.Identifier, TABLES[table])), sql.Identifier("public", table)
    )
    if columns:
        query += sql.SQL(" WHERE ") + sql.SQL(" AND ").join(
            sql.SQL("{} = %s").format(sql.Identifier(c)) for c in columns
        )
    if for_update:
        query += sql.SQL(" FOR UPDATE")
    return query if isinstance(query, sql.Composed) else sql.Composed([query])


def build_insert(table: str, columns: list[str]) -> sql.Composed:
    _checked(table, columns)
    return sql.SQL("INSERT INTO {} ({}) VALUES ({}) RETURNING *").format(
        sql.Identifier("public", table),
        sql.SQL(", ").join(map(sql.Identifier, columns)),
        sql.SQL(", ").join([sql.Placeholder()] * len(columns)),
    )


def build_update(table: str, columns: list[str]) -> sql.Composed:
    _checked(table, columns)
    return sql.SQL("UPDATE {} SET {} WHERE id = %s RETURNING *").format(
        sql.Identifier("public", table),
        sql.SQL(", ").join(sql.SQL("{} = %s").format(sql.Identifier(c)) for c in columns),
    )


def build_delete(table: str, columns: list[str]) -> sql.Composed:
    _checked(table, columns)
    if not columns:
        raise ValueError("Refusing to delete without a filter")
    return sql.SQL("DELETE FROM {} WHERE {}").format(
        sql.Identifier("public", table),
        sql.SQL(" AND ").join(sql.SQL("{} = %s").format(sql.Identifier(c)) for c in columns),
    )


class PostgresTx:
    def __init__(self, connection: Any):
        self._connection = connection
        self.events: list[Record] = []
        self.touched: set[str] = set()

    def _rows(self, query: sql.Composed, values: list[Any]) -> list[Record]:
        with self._connection.cursor(row_factory=dict_row) as cursor:
            cursor.execute(query, values)
            return list(cursor.fetchall())

    def get(self, table: str, row_id: str | None) -> Record | None:
        if not row_id:
            return None
        rows = self._rows(build_select(table, ["id"]), [row_id])
        return rows[0] if rows else None

    def lock(self, table: str, row_id: str) -> Record | None:
        rows = self._rows(build_select(table, ["id"], for_update=True), [row_id])
        return rows[0] if rows else None

    def find(self, table: str, **equals: Any) -> list[Record]:
        columns = [c for c, v in equals.items() if v is not None]
        query = build_select(table, columns)
        nulls = [c for c, v in equals.items() if v is None]
        _checked(table, nulls)
        for index, column in enumerate(nulls):
            joiner = sql.SQL(" AND ") if columns or index else sql.SQL(" WHERE ")
            query += joiner + sql.SQL("{} IS NULL").format(sql.Identifier(column))
        return self._rows(query, [equals[c] for c in columns])

    def insert(self, table: str, row: Record) -> Record:
        columns = [c for c, v in row.items() if v is not None]
        values = [_adapt(table, c, row[c]) for c in columns]
        self._touch(table, row)
        return self._rows(build_insert(table, columns), values)[0]

    def insert_many(self, table: str, rows: Iterable[Record]) -> None:
        for row in rows:
            self.insert(table, row)

    def update(self, table: str, row_id: str, **changes: Any) -> Record:
        columns = list(changes)
        values = [_adapt(table, c, changes[c]) for c in columns]
        row = self._rows(build_update(table, columns), [*values, row_id])[0]
        self._touch(table, row)
        return row

    def delete_where(self, table: str, **equals: Any) -> int:
        columns = list(equals)
        with self._connection.cursor() as cursor:
            cursor.execute(build_delete(table, columns), [equals[c] for c in columns])
            self._touch(table, equals)
            return int(cursor.rowcount)

    def after_commit(self, event: Record) -> None:
        self.events.append(event)

    def _touch(self, table: str, row: Record) -> None:
        if table in ANALYTIC_TABLES and row.get("business_id"):
            self.touched.add(str(row["business_id"]))


class PostgresStore:
    def __init__(self, dsn: str, publisher: Publisher | None = None):
        self.publisher = publisher
        self._versions: dict[str, int] = {}
        self._pool = ConnectionPool(
            dsn,
            min_size=1,
            max_size=10,
            open=True,
            kwargs={"options": f"-c timezone={IST.key}", "prepare_threshold": None},
        )

    @contextmanager
    def tx(self) -> Iterator[PostgresTx]:
        with self._pool.connection() as connection:  # Commits on exit, rolls back on error.
            tx = PostgresTx(connection)
            yield tx
        for owner in tx.touched:
            self._versions[owner] = self._versions.get(owner, 0) + 1
        if self.publisher:
            for event in tx.events:
                self.publisher(event)

    def version(self, business_id: str) -> int:
        # Per-process. Run one API instance, or route a business to one instance, for demo scale.
        return self._versions.get(business_id, 0)

    def close(self) -> None:
        self._pool.close()
