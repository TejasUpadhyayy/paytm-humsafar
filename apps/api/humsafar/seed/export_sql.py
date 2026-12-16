"""Write the demonstration business as a SQL file: ``python -m humsafar.seed.export_sql``.

This only writes a file. Review it and run it yourself against your Supabase project.
"""

from __future__ import annotations

import json
import sys
from collections.abc import Iterator
from datetime import date, datetime
from pathlib import Path
from typing import Any

from humsafar.config import REPO_ROOT, get_settings
from humsafar.seed.loader import LOAD_ORDER, anchor_date, build_rows
from humsafar.store.schema import JSON_COLUMNS, TABLES

BATCH = 400


def literal(table: str, column: str, value: Any) -> str:
    if value is None:
        return "null"
    if column in JSON_COLUMNS.get(table, frozenset()):
        text = json.dumps(value, ensure_ascii=False).replace("'", "''")
        return f"'{text}'::jsonb"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, (datetime, date)):
        return f"'{value.isoformat()}'"
    return "'" + str(value).replace("'", "''") + "'"


def statements(seed: int, anchor: date) -> Iterator[str]:
    rows = build_rows(seed, anchor)
    yield "-- Sharma General Stores: SYNTHETIC demonstration data. Names and numbers are fictional."
    yield f"-- Generated for demo date {anchor.isoformat()} with seed {seed}."
    yield "begin;"
    for table in LOAD_ORDER:
        items = rows[table]
        if table == "users":
            items = [{**row, "password_hash": None} for row in items]  # Supabase Auth signs in.
        columns = TABLES[table]
        for start in range(0, len(items), BATCH):
            values = ",\n".join(
                "(" + ", ".join(literal(table, c, row.get(c)) for c in columns) + ")"
                for row in items[start : start + BATCH]
            )
            yield f"insert into public.{table} ({', '.join(columns)}) values\n{values};"
    yield "commit;"


def main() -> None:
    settings = get_settings()
    anchor = anchor_date(sys.argv[1] if len(sys.argv) > 1 else settings.demo_date)
    target: Path = REPO_ROOT / "supabase" / "seed" / "demo_seed.sql"
    target.write_text("\n".join(statements(settings.seed, anchor)) + "\n", encoding="utf-8")
    print(f"Wrote {target} ({target.stat().st_size // 1024} KB). Review it, then run it yourself.")


if __name__ == "__main__":
    main()
