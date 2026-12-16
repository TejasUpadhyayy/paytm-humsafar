"""Handover planning: who can handle what, safe limits, and how ready the business is.

Pure functions over an ``Analysis``. Nothing here grants a permission or moves money. The output
is a proposal that the owner edits and confirms.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

import numpy as np

from humsafar.domain import kinds
from humsafar.intelligence import liquidity
from humsafar.intelligence.commitments import Commitment, upcoming
from humsafar.intelligence.context import Analysis
from humsafar.intelligence.liquidity import CashProjection
from humsafar.money import round_to

DELEGATE, ASK_ME, SCHEDULE, OWNER = "delegate", "ask_me", "schedule", "owner"
HANDLINGS = frozenset({DELEGATE, ASK_ME, SCHEDULE, OWNER})
FIXED_KINDS = frozenset({kinds.PAYROLL, kinds.RENT})


@dataclass(frozen=True)
class Recommendation:
    kind: str
    value: Any
    reason_key: str
    params: dict[str, Any]
    confidence: float
    evidence: list[str] = field(default_factory=list)


@dataclass
class Outlook:
    """The financial picture for one absence window."""

    start: date
    end: date
    commitments: list[Commitment]
    projection: CashProjection  # today .. end
    offset: int  # index of ``start`` within the projection
    opening: int
    revenue: int
    cash_in: int
    cash_out: int
    reserve: int
    dues: list[dict[str, Any]]
    revenue_by_day: list[int]

    @property
    def days(self) -> int:
        return (self.end - self.start).days


def working_reserve(analysis: Analysis, end: date) -> tuple[int, int]:
    """Cash to leave untouched: the owner's floor, or what the days after the return demand."""
    floor = int(analysis.business["reserve_floor_paise"])
    after = sum(c.high for c in upcoming(analysis, end, end + timedelta(days=3)))
    income = sum(analysis.sales_for(end + timedelta(days=i)) for i in range(3))
    needed = max(floor, after - int(0.7 * income))
    return round_to(needed, 500, up=True), after


def build_outlook(analysis: Analysis, start: date, end: date) -> Outlook:
    today = analysis.today
    start = max(start, today)
    days = [today + timedelta(days=i) for i in range(max(1, (end - today).days))]
    everything = upcoming(analysis, today, end, include_drawings=True)
    committed = np.zeros(len(days))
    uncertain = np.zeros(len(days))
    for item in everything:
        bucket = committed if item.source == "invoice" else uncertain
        bucket[(item.due_on - today).days] += item.amount

    other_in = np.zeros(len(days))
    dues = []
    for row in analysis.receivables:
        if row["status"] != "open":
            continue
        expected = analysis.expected_receipt(row)
        if expected < end:
            other_in[(expected - today).days] += row["amount_paise"]
        if expected < end or row["due_on"] < end:
            dues.append(
                {
                    "receivable_id": row["id"],
                    "customer_id": row["customer_id"],
                    "customer": analysis.customers[row["customer_id"]]["name"],
                    "amount_paise": row["amount_paise"],
                    "due_on": row["due_on"].isoformat(),
                    "expected_on": expected.isoformat(),
                    "overdue": row["due_on"] < today,
                    "usual_delay_days": analysis.delays.get(row["customer_id"], 0.0),
                }
            )
    dues.sort(key=lambda d: d["due_on"])

    sales = np.array([float(analysis.sales_for(day)) for day in days])
    reserve, _ = working_reserve(analysis, end)
    projection = liquidity.project(
        analysis.balance,
        days,
        sales,
        analysis.sales.sigma,
        other_in,
        committed,
        uncertain,
        analysis.everyday,
        reserve,
    )
    offset = (start - today).days
    opening = analysis.balance if offset == 0 else int(projection.mid[offset - 1])
    window = slice(offset, None)
    return Outlook(
        start=start,
        end=end,
        commitments=[c for c in everything if c.due_on >= start and c.kind != kinds.DRAWING],
        projection=projection,
        offset=offset,
        opening=opening,
        revenue=int(sales[window].sum()) + analysis.credit_daily * len(sales[window]),
        cash_in=int(projection.inflow[window].sum()),
        cash_out=int(projection.outflow[window].sum()),
        reserve=reserve,
        dues=dues,
        revenue_by_day=[int(s) + analysis.credit_daily for s in sales],
    )


def routine_suppliers(analysis: Analysis) -> list[str]:
    """Suppliers paid at least weekly. The everyday rhythm a delegate can safely keep going."""
    return [
        p.supplier_id
        for p in analysis.patterns
        if p.supplier_id and p.cadence == "weekly" and p.confidence >= 0.6
    ]


def recommend_limits(analysis: Analysis, outlook: Outlook) -> dict[str, Recommendation]:
    routine = routine_suppliers(analysis)
    frame = analysis.frame
    since = analysis.today - timedelta(days=90)
    paid = frame[
        (frame["kind"] == kinds.SUPPLIER_PAYMENT)
        & frame["supplier_id"].isin(routine)
        & (frame["day"] >= since)
    ]
    p95 = int(np.percentile(paid["amount"], 95)) if len(paid) else 500_000
    in_hand = max(
        (
            c.amount
            for c in outlook.commitments
            if c.supplier_id in routine and c.source == "invoice"
        ),
        default=0,
    )
    per_payment = round_to(max(p95, in_hand), 500, up=True)
    typical_day = int(paid.groupby("day")["amount"].sum().median()) if len(paid) else 0
    evidence = paid.sort_values("occurred_at").tail(6)["id"].tolist()

    delegated = [
        c for c in outlook.commitments if c.supplier_id in routine and c.amount <= per_payment
    ]
    per_day: dict[date, int] = {}
    for item in delegated:
        per_day[item.due_on] = per_day.get(item.due_on, 0) + max(item.amount, item.high)
    petty = round_to(max(analysis.everyday, 40_000), 100, up=True)
    busiest = max(per_day.values(), default=typical_day)
    daily = round_to(max(per_payment, busiest + petty), 500, up=True)
    routine_total = sum(c.amount for c in delegated)
    total = round_to(routine_total * 1.1 + petty * outlook.days, 1000, up=True)
    total = max(total, daily)
    needed = sum(c.amount for c in outlook.commitments) + petty * outlook.days
    confidence = round(min([0.9, *[c.confidence for c in delegated]]), 2)
    return {
        "per_payment": Recommendation(
            "per_payment",
            per_payment,
            "why.perPayment",
            {"typical": p95, "count": len(paid), "days": 90},
            confidence,
            evidence,
        ),
        "daily": Recommendation(
            "daily",
            daily,
            "why.daily",
            {"typical": typical_day, "busiest": busiest, "petty": petty},
            confidence,
            evidence,
        ),
        "total": Recommendation(
            "total",
            total,
            "why.total",
            {"routine": routine_total, "count": len(delegated), "days": outlook.days},
            confidence,
            [c.obligation_id for c in delegated if c.obligation_id],
        ),
        "reserve": Recommendation(
            "reserve",
            outlook.reserve,
            "why.reserve",
            {
                "after": working_reserve(analysis, outlook.end)[1],
                "floor": int(analysis.business["reserve_floor_paise"]),
            },
            0.85,
        ),
        "operating_funds": Recommendation(
            "operating_funds",
            needed,
            "why.funds",
            {"count": len(outlook.commitments), "petty": petty},
            confidence,
        ),
    }


def suggest_handling(item: Commitment, routine: list[str], per_payment: int) -> tuple[str, str]:
    """Return (handling, reason key) for one commitment."""
    if item.kind in FIXED_KINDS:
        return SCHEDULE, "handle.fixed"
    if item.kind == kinds.UTILITY:
        return SCHEDULE, "handle.utility"
    if item.supplier_id in routine:
        if item.amount <= per_payment:
            return DELEGATE, "handle.routine"
        return ASK_ME, "handle.overLimit"
    return ASK_ME, "handle.large"


def best_delegate(analysis: Analysis, exclude: str | None = None) -> dict[str, Any] | None:
    """Longest-serving active employee the owner marked as trusted to stand in."""
    eligible = [
        e
        for e in analysis.employees.values()
        if e["can_be_delegate"] and e["status"] == "active" and e["id"] != exclude
    ]
    return min(eligible, key=lambda e: e["joined_on"], default=None)


@dataclass(frozen=True)
class Factor:
    key: str
    points: int
    out_of: int
    reason_key: str
    params: dict[str, Any]


def continuity_score(
    analysis: Analysis,
    outlook: Outlook,
    handling: dict[str, str],
    limits: dict[str, int],
    delegate: dict[str, Any] | None,
) -> list[Factor]:
    """Five weighted factors that add up to 100. Each one carries the facts behind it."""
    credit = {DELEGATE: 1.0, SCHEDULE: 1.0, ASK_ME: 0.65, OWNER: 0.0}
    weight = covered = 0.0
    uncovered = 0
    for item in outlook.commitments:
        w = 2.0 if item.critical else 1.0
        value = credit[handling.get(item.key, OWNER)]
        if value == 1.0 and handling.get(item.key) == DELEGATE and delegate is None:
            value = 0.0
        uncovered += value == 0.0
        weight += w
        covered += w * value
    coverage = covered / weight if weight else 1.0

    risk = outlook.projection.shortfall_risk
    routine = [c for c in outlook.commitments if handling.get(c.key) == DELEGATE]
    fits = [c for c in routine if c.high <= limits["per_payment"]]
    permission = len(fits) / len(routine) if routine else 1.0

    years = (analysis.today - delegate["joined_on"]).days / 365 if delegate else 0.0
    backup = best_delegate(analysis, exclude=delegate["id"] if delegate else None)
    standing = 0.0 if delegate is None else min(1.0, 0.5 + years / 8) * (1.0 if backup else 0.85)

    horizon = (outlook.end - analysis.today).days
    certainty = max(0.15, 1 - 2.2 * analysis.sales.mape - 0.016 * horizon)
    return [
        Factor(
            "coverage",
            round(30 * coverage),
            30,
            "score.coverage",
            {
                "total": len(outlook.commitments),
                "waiting": uncovered
                + sum(handling.get(c.key) == ASK_ME for c in outlook.commitments),
            },
        ),
        Factor(
            "liquidity",
            round(25 * (1 - risk)),
            25,
            "score.liquidity",
            {
                "lowest": round_to(outlook.projection.lowest_mid, 100),
                "day": outlook.projection.lowest_day.isoformat(),
                "reserve": outlook.reserve,
                "risk": risk,
            },
        ),
        Factor(
            "delegate",
            round(15 * standing),
            15,
            "score.delegate" if delegate else "score.noDelegate",
            {
                "name": delegate["name"] if delegate else "",
                "years": int(years),
                "backup": backup["name"] if backup else "",
            },
        ),
        Factor(
            "permissions",
            round(15 * permission),
            15,
            "score.permissions",
            {"fits": len(fits), "total": len(routine)},
        ),
        Factor(
            "certainty",
            round(15 * certainty),
            15,
            "score.certainty",
            {"error": round(analysis.sales.mape * 100), "days": horizon},
        ),
    ]


def band(score: int) -> str:
    return "strong" if score >= 80 else "fair" if score >= 60 else "weak"


def timeline(outlook: Outlook) -> list[dict[str, Any]]:
    """Day-by-day rows for charts. Includes the days between now and the departure."""
    p = outlook.projection
    due: dict[date, list[Commitment]] = {}
    for item in outlook.commitments:
        due.setdefault(item.due_on, []).append(item)
    return [
        {
            "day": day.isoformat(),
            "away": index >= outlook.offset,
            "in_paise": int(p.inflow[index]),
            "revenue_paise": outlook.revenue_by_day[index],
            "out_paise": int(p.outflow[index]),
            "low_paise": int(p.low[index]),
            "mid_paise": int(p.mid[index]),
            "high_paise": int(p.high[index]),
            "due": [
                {"key": c.key, "title": c.title, "amount_paise": c.amount, "critical": c.critical}
                for c in due.get(day, [])
            ],
        }
        for index, day in enumerate(p.days)
    ]


def ends_at_for(start: datetime, days: int) -> datetime:
    """A seven-day break that starts on Monday hands back on the next Monday at 9 am."""
    target = start + timedelta(days=days)
    return target.replace(hour=9, minute=0, second=0, microsecond=0)
