"""One analysed view of the business, shared by every screen and every plan.

Because the dashboard, the simulator and the handover planner all read this object, their numbers
cannot disagree. It is rebuilt only when the underlying records change or the hour turns.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

import numpy as np
import pandas as pd

from humsafar.domain import kinds
from humsafar.intelligence import forecast, recurring
from humsafar.intelligence.forecast import DailyForecast
from humsafar.intelligence.recurring import Pattern
from humsafar.store.base import Store, Tx

Row = dict[str, Any]
HORIZON_DAYS = 75


@dataclass
class Analysis:
    business: Row
    now: datetime
    frame: pd.DataFrame
    patterns: list[Pattern]
    sales: DailyForecast  # counter sales that arrive as cash, UPI or card
    credit_daily: int  # average goods sold on credit per day, paise
    everyday: int
    remaining_today: float  # share of today's counter sales still to come
    suppliers: dict[str, Row]
    customers: dict[str, Row]
    employees: dict[str, Row]
    obligations: list[Row]
    receivables: list[Row]
    delays: dict[str, float]  # customer id -> median days beyond the due date
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def today(self) -> date:
        return self.now.date()

    @property
    def balance(self) -> int:
        return int(self.business["balance_paise"])

    def sales_for(self, day: date) -> int:
        index = (day - self.today).days
        if not 0 <= index < len(self.sales.days):
            return 0
        value = float(self.sales.mid[index])
        return int(value * self.remaining_today) if index == 0 else int(value)

    def expected_receipt(self, receivable: Row) -> date:
        """When this customer is likely to pay, judged by how they have paid before."""
        delay = self.delays.get(receivable["customer_id"], 0.0)
        day: date = receivable["due_on"] + timedelta(days=round(delay))
        return max(day, self.today + timedelta(days=1))


_EMPTY = [
    "id",
    "occurred_at",
    "direction",
    "kind",
    "category",
    "amount_paise",
    "method",
    "supplier_id",
    "customer_id",
    "obligation_id",
    "receivable_id",
    "delegation_id",
    "flags",
]


def _frame(rows: list[Row]) -> pd.DataFrame:
    frame = pd.DataFrame.from_records(rows, columns=_EMPTY)
    frame["day"] = [d.date() for d in frame["occurred_at"]]
    frame["hour"] = [d.hour for d in frame["occurred_at"]]
    frame["dom"] = [d.day for d in frame["day"]]
    frame["amount"] = frame["amount_paise"].astype("int64")
    return frame


def _daily(frame: pd.DataFrame, kind: str, start: date, today: date) -> pd.Series:
    totals = frame[(frame["kind"] == kind) & (frame["day"] < today)].groupby("day")["amount"].sum()
    days = [start + timedelta(days=i) for i in range(max(0, (today - start).days))]
    return totals.reindex(days, fill_value=0)


def _remaining_share(frame: pd.DataFrame, now: datetime) -> float:
    recent = frame[
        (frame["kind"] == kinds.SALE)
        & (frame["day"] < now.date())
        & (frame["day"] >= now.date() - timedelta(days=42))
    ]
    if recent.empty:
        return 1.0
    late = recent[recent["hour"] >= now.hour]["amount"].sum()
    return round(float(late / recent["amount"].sum()), 3)


def _delays(receivables: list[Row]) -> dict[str, float]:
    gaps: dict[str, list[int]] = {}
    for row in receivables:
        if row["settled_at"]:
            gaps.setdefault(row["customer_id"], []).append(
                (row["settled_at"].date() - row["due_on"]).days
            )
    return {customer: float(np.median(values)) for customer, values in gaps.items()}


def analyse(tx: Tx, business: Row, now: datetime) -> Analysis:
    scope = {"business_id": business["id"]}
    frame = _frame(tx.find("transactions", **scope))
    suppliers = {row["id"]: row for row in tx.find("suppliers", **scope)}
    receivables = tx.find("receivables", **scope)
    patterns = recurring.apply_corrections(
        recurring.detect(frame, {k: v["name"] for k, v in suppliers.items()}),
        tx.find("memory_corrections", **scope),
    )
    today = now.date()
    start = business["records_from"]
    credit = _daily(frame, kinds.CREDIT_SALE, start, today)
    recurring_suppliers = {p.supplier_id for p in patterns if p.supplier_id}
    return Analysis(
        business=business,
        now=now,
        frame=frame,
        patterns=patterns,
        sales=forecast.forecast_sales(_daily(frame, kinds.SALE, start, today), today, HORIZON_DAYS),
        credit_daily=int(credit.tail(60).mean()) if len(credit) else 0,
        everyday=forecast.everyday_expense(frame, recurring_suppliers, today),
        remaining_today=_remaining_share(frame, now),
        suppliers=suppliers,
        customers={row["id"]: row for row in tx.find("customers", **scope)},
        employees={row["id"]: row for row in tx.find("employees", **scope)},
        obligations=tx.find("obligations", **scope),
        receivables=receivables,
        delays=_delays(receivables),
    )


class AnalysisCache:
    def __init__(self, store: Store):
        self._store = store
        self._lock = threading.Lock()
        self._cached: dict[str, tuple[tuple[int, date, int], Analysis]] = {}

    def get(self, tx: Tx, business: Row, now: datetime) -> Analysis:
        key = (self._store.version(business["id"]), now.date(), now.hour)
        with self._lock:
            hit = self._cached.get(business["id"])
        if hit and hit[0] == key:
            analysis = hit[1]
            analysis.business, analysis.now = business, now
            return analysis
        analysis = analyse(tx, business, now)
        with self._lock:
            self._cached[business["id"]] = (key, analysis)
        return analysis

    def clear(self) -> None:
        with self._lock:
            self._cached.clear()
