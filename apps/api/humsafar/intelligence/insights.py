"""Business Memory: facts learned from the ledger, each with the records that support it."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

import numpy as np

from humsafar.domain import kinds
from humsafar.intelligence.context import Analysis

RECENT_DAYS = 120


@dataclass(frozen=True)
class Insight:
    key: str
    topic: str
    params: dict[str, Any]
    confidence: float
    evidence: list[str]
    last_seen: date


def _clamped(value: float) -> float:
    return round(float(min(0.97, max(0.3, value))), 2)


def discover(analysis: Analysis) -> list[Insight]:
    found = [
        _weekend(analysis),
        _peak_hours(analysis),
        _month_start(analysis),
        _growth(analysis),
        *_payers(analysis),
        _margin(analysis),
    ]
    return [i for i in found if i]


def _sales(analysis: Analysis) -> Any:
    frame = analysis.frame
    since = analysis.today - timedelta(days=RECENT_DAYS)
    return frame[
        (frame["kind"] == kinds.SALE) & (frame["day"] >= since) & (frame["day"] < analysis.today)
    ]


def _weekend(analysis: Analysis) -> Insight | None:
    sales = _sales(analysis)
    daily = sales.groupby("day")["amount"].sum()
    if len(daily) < 28:
        return None
    weekend = daily[[d.weekday() >= 5 for d in daily.index]]
    weekday = daily[[d.weekday() < 5 for d in daily.index]]
    uplift = float(weekend.mean() / weekday.mean() - 1)
    # Standard error of the difference, so a noisy shop earns a lower confidence.
    error = float(
        np.sqrt(weekend.var() / len(weekend) + weekday.var() / len(weekday)) / weekday.mean()
    )
    top = sales[sales["day"].isin(list(weekend.tail(2).index))].nlargest(5, "amount")
    return Insight(
        "weekend_uplift",
        "sales",
        {
            "percent": round(uplift * 100),
            "weekend": int(weekend.mean()),
            "weekday": int(weekday.mean()),
            "weeks": len(daily) // 7,
        },
        _clamped(1 - 2 * error / max(abs(uplift), 0.01)),
        top["id"].tolist(),
        weekend.index[-1],
    )


def _peak_hours(analysis: Analysis) -> Insight | None:
    sales = _sales(analysis)
    counter = sales[sales["method"] != "cash"]  # Cash is counted in batches, not per customer.
    if counter.empty:
        return None
    by_hour = counter.groupby("hour")["amount"].sum()
    best = max(range(7, 21), key=lambda h: sum(by_hour.get(h + i, 0) for i in range(3)))
    share = sum(by_hour.get(best + i, 0) for i in range(3)) / by_hour.sum()
    rows = counter[counter["hour"].between(best, best + 2)].tail(5)
    return Insight(
        "peak_hours",
        "sales",
        {"from": best, "to": best + 3, "percent": round(float(share) * 100)},
        _clamped(0.55 + share),
        rows["id"].tolist(),
        rows["day"].iloc[-1],
    )


def _month_start(analysis: Analysis) -> Insight | None:
    daily = _sales(analysis).groupby("day")["amount"].sum()
    early = daily[[d.day <= 7 for d in daily.index]]
    rest = daily[[d.day > 7 for d in daily.index]]
    if len(early) < 14 or rest.empty:
        return None
    uplift = float(early.mean() / rest.mean() - 1)
    if uplift < 0.03:
        return None
    sales = _sales(analysis)
    rows = sales[sales["dom"] <= 7].nlargest(5, "amount")
    return Insight(
        "month_start",
        "sales",
        {"percent": round(uplift * 100)},
        _clamped(0.5 + uplift * 2.5),
        rows["id"].tolist(),
        early.index[-1],
    )


def _growth(analysis: Analysis) -> Insight | None:
    daily = _sales(analysis).groupby("day")["amount"].sum()
    if len(daily) < 84:
        return None
    recent, before = daily.tail(42).mean(), daily.iloc[-84:-42].mean()
    change = float(recent / before - 1)
    return Insight(
        "growth",
        "sales",
        {"percent": round(change * 100), "weeks": 6, "recent": int(recent), "before": int(before)},
        _clamped(0.62),
        [],
        daily.index[-1],
    )


def _payers(analysis: Analysis) -> list[Insight]:
    result: list[Insight] = []
    settled: dict[str, list[dict[str, Any]]] = {}
    for row in analysis.receivables:
        if row["settled_at"]:
            settled.setdefault(row["customer_id"], []).append(row)
    collections = analysis.frame[analysis.frame["kind"] == kinds.COLLECTION]
    for customer_id, rows in settled.items():
        if len(rows) < 5:
            continue
        gaps = [(r["settled_at"].date() - r["due_on"]).days for r in rows]
        late = sum(g >= 4 for g in gaps) / len(gaps)
        if late < 0.6:
            continue
        outstanding = sum(
            r["amount_paise"]
            for r in analysis.receivables
            if r["customer_id"] == customer_id and r["status"] == "open"
        )
        evidence = collections[collections["customer_id"] == customer_id].tail(5)
        result.append(
            Insight(
                f"late_payer:{customer_id}",
                "customers",
                {
                    "name": analysis.customers[customer_id]["name"],
                    "days": round(float(np.median(gaps))),
                    "late": sum(g >= 4 for g in gaps),
                    "total": len(gaps),
                    "outstanding": outstanding,
                },
                _clamped(late * len(gaps) / (len(gaps) + 1.5)),
                evidence["id"].tolist(),
                max(r["settled_at"].date() for r in rows),
            )
        )
    return result


def _margin(analysis: Analysis) -> Insight | None:
    since = analysis.today - timedelta(days=90)
    frame = analysis.frame[analysis.frame["day"] >= since]
    revenue = int(frame[frame["kind"].isin(kinds.REVENUE_KINDS)]["amount"].sum())
    goods = int(frame[frame["kind"] == kinds.SUPPLIER_PAYMENT]["amount"].sum())
    if not revenue:
        return None
    rows = frame[frame["kind"] == kinds.SUPPLIER_PAYMENT].nlargest(5, "amount")
    return Insight(
        "margin",
        "costs",
        {
            "percent": round((1 - goods / revenue) * 100),
            "revenue": revenue,
            "goods": goods,
            "days": 90,
        },
        0.8,
        rows["id"].tolist(),
        analysis.today,
    )


def anomalies(
    analysis: Analysis, days: int = 45, *, delegation_id: str | None = None
) -> list[dict[str, Any]]:
    """Payments worth a second look: possible duplicates and unusual one-off expenses."""
    frame = analysis.frame
    since = analysis.today - timedelta(days=days)
    out = frame[(frame["direction"] == "out") & (frame["day"] >= since)]
    if delegation_id:
        out = out[out["delegation_id"] == delegation_id]
    flagged: list[dict[str, Any]] = []
    suppliers = out[out["kind"] == kinds.SUPPLIER_PAYMENT].sort_values("occurred_at")
    for _, rows in suppliers.groupby(["supplier_id", "amount"]):
        if len(rows) < 2:
            continue
        gap = (rows["occurred_at"].iloc[-1] - rows["occurred_at"].iloc[-2]).total_seconds()
        if gap <= 86400:
            flagged.append(
                {
                    "code": "possible_duplicate",
                    "amount_paise": int(rows["amount"].iloc[0]),
                    "name": analysis.suppliers[str(rows["supplier_id"].iloc[0])]["name"],
                    "minutes": int(gap // 60),
                    "day": rows["day"].iloc[-1].isoformat(),
                    "evidence": rows["id"].tolist()[-2:],
                }
            )
    usual = frame[(frame["kind"] == kinds.EXPENSE) & (frame["day"] < since)]["amount"]
    ceiling = max(150_000.0, float(usual.quantile(0.95)) * 2 if len(usual) else 0.0)
    for _, row in out[(out["kind"] == kinds.EXPENSE) & (out["amount"] > ceiling)].iterrows():
        flagged.append(
            {
                "code": "unusual_expense",
                "amount_paise": int(row["amount"]),
                "name": row["category"],
                "minutes": 0,
                "day": row["day"].isoformat(),
                "evidence": [row["id"]],
            }
        )
    return sorted(flagged, key=lambda f: f["day"], reverse=True)
