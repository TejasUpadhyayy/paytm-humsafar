"""Assemble the demonstration business and load it through the storage contract."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from typing import Any

from humsafar.clock import IST
from humsafar.domain.kinds import cash_effect
from humsafar.intelligence.classify import label_feed
from humsafar.money import rupees
from humsafar.passwords import hash_password
from humsafar.seed import business as biz
from humsafar.seed.history import build_history
from humsafar.store.base import Tx
from humsafar.store.schema import TABLES

Row = dict[str, Any]
DEMO_PASSWORD = "chhutti-demo"


@dataclass(frozen=True)
class DemoAccount:
    user_id: str
    name: str
    email: str
    role: str
    employee_id: str | None = None


ACCOUNTS: tuple[DemoAccount, ...] = (
    DemoAccount(biz.OWNER_USER, "Rajesh Sharma", "rajesh@sharmastores.example", "owner"),
    DemoAccount(
        biz.DELEGATE_USER, "Ramesh Yadav", "ramesh@sharmastores.example", "employee", "emp_ramesh"
    ),
    DemoAccount("usr_amit", "Amit Patil", "amit@sharmastores.example", "employee", "emp_amit"),
    DemoAccount("usr_pooja", "Pooja Sharma", "pooja@sharmastores.example", "employee", "emp_pooja"),
    DemoAccount(biz.PRESENTER_USER, "Presenter", "presenter@humsafar.example", "presenter"),
)


@lru_cache(maxsize=1)
def _demo_hash() -> str:
    return hash_password(DEMO_PASSWORD)


def anchor_date(configured: str) -> date:
    return date.fromisoformat(configured) if configured else datetime.now(IST).date()


def build_rows(
    seed: int, anchor: date, *, real_now: datetime | None = None
) -> dict[str, list[Row]]:
    """Every seeded row, keyed by table. Also used to export the SQL seed file."""
    history = build_history(seed, anchor)
    now = history.now
    offset = int((now - (real_now or datetime.now(UTC))).total_seconds())
    scope = {"business_id": biz.BUSINESS_ID}
    joined = {a.employee_id: a.user_id for a in ACCOUNTS if a.employee_id}

    employees = [
        {
            "id": e.id,
            **scope,
            "user_id": joined.get(e.id),
            "name": e.name,
            "role_title": e.role,
            "phone": e.phone,
            "monthly_salary_paise": rupees(e.salary),
            "joined_on": anchor - timedelta(days=365 * e.joined_years_ago + 41),
            "can_be_delegate": e.delegate,
            "status": "active",
        }
        for e in biz.EMPLOYEES
    ]
    suppliers = [
        {
            "id": s.id,
            **scope,
            "name": s.name,
            "category": s.category,
            "aliases": list(s.aliases),
            "upi_id": s.upi,
            "is_critical": s.critical,
            "terms_days": s.terms,
            "status": "active",
            "created_at": now - timedelta(days=900),
        }
        for s in (*biz.SUPPLIERS, biz.IRREGULAR)
    ]
    customers = [
        {
            "id": c.id,
            **scope,
            "name": c.name,
            "kind": c.kind,
            "phone": c.phone,
            "credit_limit_paise": rupees(c.limit),
            "created_at": now - timedelta(days=700),
        }
        for c in biz.CUSTOMERS
    ]
    transactions = label_feed(history.transactions, suppliers, employees)
    opening = rupees(biz.OPENING_BALANCE_RUPEES)
    balance = opening + sum(cash_effect(t["direction"], t["amount_paise"]) for t in transactions)

    rows: dict[str, list[Row]] = {name: [] for name in TABLES}
    rows["users"] = [
        {
            "id": a.user_id,
            "name": a.name,
            "email": a.email,
            "phone": None,
            "password_hash": _demo_hash(),
            "language": "en",
            "auth_user_id": None,
            "created_at": now,
        }
        for a in ACCOUNTS
    ]
    rows["businesses"] = [
        {
            "id": biz.BUSINESS_ID,
            "name": "Sharma General Stores",
            "location": "Goregaon West, Mumbai",
            "industry": "Grocery and daily essentials",
            "founded_year": anchor.year - 11,
            "timezone": "Asia/Kolkata",
            "opening_balance_paise": opening,
            "balance_paise": balance,
            "records_from": history.start,
            "reserve_floor_paise": rupees(biz.RESERVE_FLOOR_RUPEES),
            "clock_offset_seconds": offset,
            "is_synthetic": True,
            "created_at": now,
        }
    ]
    rows["memberships"] = [
        {
            "id": f"mem_{a.user_id[4:]}",
            **scope,
            "user_id": a.user_id,
            "role": a.role,
            "employee_id": a.employee_id,
            "created_at": now,
        }
        for a in ACCOUNTS
    ]
    rows["employees"] = employees
    rows["suppliers"] = suppliers
    rows["customers"] = customers
    rows["receivables"] = history.receivables
    rows["obligations"] = history.obligations
    rows["transactions"] = transactions
    return rows


# Children first, so foreign keys hold while a business is cleared.
CLEAR_ORDER = (
    "realtime_events",
    "receipts",
    "forecasts",
    "audit_logs",
    "notifications",
    "approval_decisions",
    "tasks",
    "transactions",
    "payment_requests",
    "delegation_suppliers",
    "delegation_permissions",
    "delegations",
    "ai_recommendations",
    "absence_plans",
    "memory_corrections",
    "business_insights",
    "recurring_patterns",
    "receivables",
    "obligations",
    "memberships",
    "customers",
    "suppliers",
    "employees",
)
LOAD_ORDER = (
    "users",
    "businesses",
    "employees",
    "suppliers",
    "customers",
    "memberships",
    "obligations",
    "receivables",
    "transactions",
)


def load(tx: Tx, seed: int, anchor: date) -> Row:
    rows = build_rows(seed, anchor)
    for table in CLEAR_ORDER:
        tx.delete_where(table, business_id=biz.BUSINESS_ID)
    tx.delete_where("businesses", id=biz.BUSINESS_ID)
    # People outlive a reset: their language choice and Supabase Auth link must survive it.
    rows["users"] = [user for user in rows["users"] if tx.get("users", user["id"]) is None]
    for table in LOAD_ORDER:
        tx.insert_many(table, rows[table])
    business = tx.get("businesses", biz.BUSINESS_ID)
    assert business is not None
    return business
