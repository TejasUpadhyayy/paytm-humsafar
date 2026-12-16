"""Recurring obligation detection from transaction dates and amounts."""

from __future__ import annotations

import calendar
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, replace
from datetime import date, timedelta
from typing import Any

import numpy as np
import pandas as pd

from humsafar.domain import kinds

MIN_OCCURRENCES = 4


@dataclass(frozen=True)
class Pattern:
    key: str
    kind: str
    label: str
    cadence: str  # weekly | monthly | interval
    anchor: dict[str, Any]
    supplier_id: str | None
    typical: int
    low: int
    high: int
    confidence: float
    occurrences: int
    last_seen: date
    evidence: tuple[str, ...]
    confirmed: bool = False

    def dates(self, start: date, end: date) -> Iterator[date]:
        """Expected dates in [start, end), never repeating a period already paid."""
        if self.cadence == "weekly":
            day = max(start, self.last_seen + timedelta(days=1))
            while day < end:
                if day.weekday() in self.anchor["weekdays"]:
                    yield day
                day += timedelta(days=1)
        elif self.cadence == "monthly":
            year, month = self.last_seen.year, self.last_seen.month
            for _ in range(60):
                month += 1
                if month > 12:
                    year, month = year + 1, 1
                last = calendar.monthrange(year, month)[1]
                day = date(year, month, min(self.anchor["day"], last))
                if day >= end:
                    return
                if day >= start:
                    yield day
        else:
            step = self.anchor["every_days"]
            day = self.last_seen + timedelta(days=step)
            drift = (day.toordinal() - self.anchor["phase"]) % step
            day += timedelta(days=-drift if drift <= step // 2 else step - drift)
            while day <= self.last_seen:
                day += timedelta(days=step)
            while day < end:
                if day >= start:
                    yield day
                day += timedelta(days=step)

    def next_after(self, today: date) -> date | None:
        return next(self.dates(today, today + timedelta(days=120)), None)


def _cadence(days: list[date]) -> tuple[str, dict[str, Any], float] | None:
    """Return (cadence, anchor, regularity 0..1) or None when there is no reliable rhythm."""
    gaps = np.diff([d.toordinal() for d in days])
    if len(gaps) < MIN_OCCURRENCES - 1:
        return None
    span_weeks = max(1.0, (days[-1] - days[0]).days / 7)

    counts = Counter(d.weekday() for d in days)
    chosen: list[int] = []
    for weekday, count in counts.most_common(3):
        if count / len(days) >= 0.18:
            chosen.append(weekday)
    share = sum(counts[w] for w in chosen) / len(days)
    weekly_rate = len(days) / (span_weeks + 1 / max(1, len(chosen)))
    if share >= 0.82 and abs(weekly_rate - len(chosen)) <= 0.25 * len(chosen):
        return "weekly", {"weekdays": sorted(chosen)}, share

    median = float(np.median(gaps))
    spread = float(np.median(np.abs(gaps - median)))
    month_days = np.array([d.day for d in days])
    if 26 <= median <= 33 and month_days.max() - month_days.min() <= 4:
        centre = int(np.median(month_days))
        near = float(np.mean(np.abs(month_days - centre) <= 2))
        return (
            "monthly",
            {
                "day": centre,
                "from_day": int(month_days.min()),
                "to_day": int(month_days.max()),
            },
            near,
        )
    if median >= 9 and spread <= 1.5:
        step = round(median)
        phases = Counter(d.toordinal() % step for d in days)
        phase, _ = phases.most_common(1)[0]
        near = float(np.mean(np.abs(gaps - median) <= 1.5))
        if near >= 0.7:
            return "interval", {"every_days": step, "phase": phase}, near
    return None


def _confidence(regularity: float, count: int, amounts: np.ndarray) -> float:
    variation = float(np.std(amounts) / np.mean(amounts)) if np.mean(amounts) else 1.0
    score = 0.6 * regularity + 0.25 * (count / (count + 2)) + 0.15 * max(0.0, 1 - 2 * variation)
    return round(min(0.98, score), 2)


def detect(frame: pd.DataFrame, suppliers: dict[str, str]) -> list[Pattern]:
    """Find every recurring outflow. ``frame`` holds cash-out rows with a ``day`` column."""
    out = frame[frame["direction"] == "out"]
    groups: list[tuple[str, str, str, str | None, pd.DataFrame]] = []
    for found, rows in out[out["kind"] == kinds.SUPPLIER_PAYMENT].groupby("supplier_id"):
        name = suppliers.get(str(found), "Supplier")
        groups.append((f"supplier:{found}", kinds.SUPPLIER_PAYMENT, name, str(found), rows))
    for kind, category, label in (
        (kinds.PAYROLL, None, "Staff salaries"),
        (kinds.RENT, None, "Shop rent"),
        (kinds.UTILITY, "Electricity", "Electricity bill"),
        (kinds.UTILITY, "Internet", "Internet bill"),
        (kinds.DRAWING, None, "Transfer to your savings"),
    ):
        mask = out["kind"] == kind
        if category:
            mask &= out["category"] == category
        key = f"{kind}:{(category or 'all').lower()}"
        groups.append((key, kind, label, None, out[mask]))

    patterns: list[Pattern] = []
    for key, kind, label, supplier_id, rows in groups:
        if rows.empty:
            continue
        if kind == kinds.DRAWING:
            patterns.extend(_split_month(key, kind, label, rows))
            continue
        pattern = _build(key, kind, label, supplier_id, rows)
        if pattern:
            patterns.append(pattern)
    return sorted(patterns, key=lambda p: (-p.confidence, p.label))


def _split_month(key: str, kind: str, label: str, rows: pd.DataFrame) -> list[Pattern]:
    """Twice-a-month habits are two monthly rhythms, so look at each half separately."""
    found = [
        _build(f"{key}:{name}", kind, label, None, rows[mask])
        for name, mask in (("early", rows["dom"] <= 15), ("late", rows["dom"] > 15))
        if mask.any()
    ]
    return [p for p in found if p]


def _build(
    key: str, kind: str, label: str, supplier_id: str | None, rows: pd.DataFrame
) -> Pattern | None:
    daily = rows.groupby("day")["amount"].sum().sort_index()
    days = list(daily.index)
    cadence = _cadence(days)
    if cadence is None:
        return None
    name, anchor, regularity = cadence
    recent = daily.tail(8).to_numpy(dtype=float)
    evidence = rows.sort_values("occurred_at").tail(6)["id"].tolist()
    return Pattern(
        key=key,
        kind=kind,
        label=label,
        cadence=name,
        anchor=anchor,
        supplier_id=supplier_id,
        typical=int(np.median(recent)),
        low=int(np.percentile(recent, 10)),
        high=int(np.percentile(recent, 90)),
        confidence=_confidence(regularity, len(days), recent),
        occurrences=len(days),
        last_seen=days[-1],
        evidence=tuple(reversed(evidence)),
    )


def apply_corrections(patterns: list[Pattern], corrections: list[dict[str, Any]]) -> list[Pattern]:
    """The owner knows best. The latest correction for a pattern wins over the statistics."""
    latest: dict[str, dict[str, Any]] = {}
    for item in sorted(corrections, key=lambda c: c["created_at"]):
        latest[item["subject_key"]] = item
    result: list[Pattern] = []
    for pattern in patterns:
        correction = latest.get(pattern.key)
        if correction is None:
            result.append(pattern)
            continue
        if correction["action"] == "dismiss":
            continue
        changes = correction["changes"] or {}
        updated = replace(pattern, confirmed=True, confidence=0.99)
        if amount := changes.get("amount_paise"):
            updated = replace(updated, typical=amount, low=amount, high=amount)
        if changes.get("weekdays") and pattern.cadence == "weekly":
            updated = replace(updated, anchor={"weekdays": sorted(changes["weekdays"])})
        if (day := changes.get("day")) and pattern.cadence == "monthly":
            updated = replace(updated, anchor={"day": day, "from_day": day, "to_day": day})
        if (step := changes.get("every_days")) and pattern.cadence == "interval":
            updated = replace(
                updated, anchor={"every_days": step, "phase": pattern.last_seen.toordinal() % step}
            )
        result.append(updated)
    return result
