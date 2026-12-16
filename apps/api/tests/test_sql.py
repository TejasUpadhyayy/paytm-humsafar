"""Static checks on the SQL. Nothing here connects to a database."""

from __future__ import annotations

from datetime import date
from pathlib import Path
from typing import Any

import pglast
import pytest
from pglast import ast

from humsafar.seed.export_sql import statements
from humsafar.store import postgres
from humsafar.store.schema import JSON_COLUMNS, TABLES

ROOT = Path(__file__).resolve().parents[3] / "supabase"


def created_tables() -> dict[str, dict[str, str]]:
    tree = pglast.parse_sql((ROOT / "migrations" / "0001_schema.sql").read_text(encoding="utf-8"))
    found: dict[str, dict[str, str]] = {}
    for node in tree:
        if isinstance(node.stmt, ast.CreateStmt):
            found[node.stmt.relation.relname] = {
                c.colname: c.typeName.names[-1].sval
                for c in node.stmt.tableElts
                if isinstance(c, ast.ColumnDef)
            }
    return found


def test_migration_matches_the_column_registry() -> None:
    tables = created_tables()
    assert set(tables) == set(TABLES)
    for name, columns in TABLES.items():
        assert set(tables[name]) == set(columns), name
        json_columns = {c for c, kind in tables[name].items() if kind == "jsonb"}
        assert json_columns == set(JSON_COLUMNS.get(name, frozenset())), name
        for column, kind in tables[name].items():
            if column.endswith("_paise"):
                assert kind in {"int8", "bigint"}, f"{name}.{column}"


@pytest.mark.parametrize("name", ["migrations/0002_security.sql", "seed/link_auth_users.sql"])
def test_sql_parses(name: str) -> None:
    assert pglast.parse_sql((ROOT / name).read_text(encoding="utf-8"))


def test_every_table_has_row_level_security() -> None:
    text = (ROOT / "migrations" / "0002_security.sql").read_text(encoding="utf-8")
    enabled = text.split("foreach t in array array[")[1].split("] loop")[0]
    assert {t.strip(" '\n") for t in enabled.split(",")} == set(TABLES)
    assert "for insert" not in text
    assert "for all" not in text


def test_seed_export_is_valid_sql() -> None:
    text = "\n".join(statements(1, date(2026, 12, 16)))
    tree = pglast.parse_sql(text)
    inserts = [n.stmt for n in tree if isinstance(n.stmt, ast.InsertStmt)]
    assert sum(len(s.selectStmt.valuesLists) for s in inserts) > 5000
    assert "scrypt$" not in text


class RecordingCursor:
    """Captures what the PostgreSQL store would send, without a database."""

    def __init__(self, log: list[tuple[str, list[Any]]]):
        self.log = log
        self.rowcount = 1

    def __enter__(self) -> RecordingCursor:
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def execute(self, query: Any, values: list[Any]) -> None:
        self.log.append((query.as_string(None), values))

    def fetchall(self) -> list[dict[str, Any]]:
        return [{"id": "x", "business_id": "b"}]


class RecordingConnection:
    def __init__(self) -> None:
        self.log: list[tuple[str, list[Any]]] = []

    def cursor(self, **_: Any) -> RecordingCursor:
        return RecordingCursor(self.log)


def test_postgres_store_sends_valid_parameterised_sql() -> None:
    connection = RecordingConnection()
    tx = postgres.PostgresTx(connection)
    hostile = "x'; drop table users; --"
    tx.get("users", hostile)
    tx.lock("delegations", hostile)
    tx.find("tasks", business_id=hostile, completed_at=None)
    tx.insert("suppliers", {"id": "s", "business_id": "b", "name": hostile, "aliases": ["a"]})
    tx.update("tasks", "t", status=hostile)
    tx.delete_where("tasks", business_id=hostile)
    for text, values in connection.log:
        numbered = text
        for index in range(len(values)):
            numbered = numbered.replace("%s", f"${index + 1}", 1)
        assert pglast.parse_sql(numbered)
        assert "drop table" not in text
    assert "FOR UPDATE" in connection.log[1][0]
    with pytest.raises(ValueError, match="Unknown columns"):
        tx.update("tasks", "t", **{"status = 'done' --": 1})
