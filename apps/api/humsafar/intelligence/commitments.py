"""What has to be paid, and when: invoices in hand merged with predicted payments."""

from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import date
from typing import Any

from humsafar.domain import kinds
from humsafar.intelligence.context import Analysis

UNPAID = frozenset({"open", "awaiting_approval", "scheduled"})


@dataclass(frozen=True)
class Commitment:
    key: str
    kind: str
    title: str
    amount: int
    low: int
    high: int
    due_on: date
    source: str  # invoice | predicted
    confidence: float
    critical: bool
    supplier_id: str | None = None
    obligation_id: str | None = None
    pattern_key: str | None = None
    invoice_number: str | None = None
    status: str = "open"
    overdue: bool = False
    evidence: tuple[str, ...] = ()

    def as_dict(self) -> dict[str, Any]:
        return {**asdict(self), "due_on": self.due_on.isoformat(), "evidence": list(self.evidence)}


ALWAYS_CRITICAL = frozenset({kinds.PAYROLL, kinds.RENT, kinds.UTILITY})


def upcoming(
    analysis: Analysis, start: date, end: date, *, include_drawings: bool = False
) -> list[Commitment]:
    """Commitments due in [start, end). Anything already overdue counts as due today."""
    today = analysis.today
    found: list[Commitment] = []
    taken: list[tuple[str, date]] = []
    by_supplier = {p.supplier_id: p for p in analysis.patterns if p.supplier_id}

    for row in analysis.obligations:
        subject = row["supplier_id"] or row["pattern_id"] or row["kind"]
        taken.append((subject, row["due_on"]))
        if row["status"] not in UNPAID:
            continue
        due = max(row["due_on"], today)
        if not start <= due < end:
            continue
        pattern = by_supplier.get(row["supplier_id"])
        exact = row["source"] == "invoice"
        amount = row["amount_paise"]
        found.append(
            Commitment(
                key=row["id"],
                kind=row["kind"],
                title=row["title"],
                amount=amount,
                low=amount,
                high=amount,
                due_on=due,
                source=row["source"],
                confidence=1.0 if exact else (pattern.confidence if pattern else 0.9),
                critical=bool(row["is_critical"]),
                supplier_id=row["supplier_id"],
                obligation_id=row["id"],
                pattern_key=pattern.key if pattern else row["pattern_id"],
                invoice_number=row["invoice_number"],
                status=row["status"],
                overdue=row["due_on"] < today,
                evidence=pattern.evidence if pattern else (),
            )
        )

    for pattern in analysis.patterns:
        if pattern.kind == kinds.DRAWING and not include_drawings:
            continue
        subject = pattern.supplier_id or pattern.key
        supplier = analysis.suppliers.get(pattern.supplier_id or "")
        slack = 2 if pattern.cadence == "weekly" else 4
        for day in pattern.dates(max(start, today), end):
            if any(s == subject and abs((d - day).days) <= slack for s, d in taken):
                continue
            found.append(
                Commitment(
                    key=f"{pattern.key}@{day.isoformat()}",
                    kind=pattern.kind,
                    title=pattern.label,
                    amount=pattern.typical,
                    low=pattern.low,
                    high=pattern.high,
                    due_on=day,
                    source="predicted",
                    confidence=pattern.confidence,
                    critical=pattern.kind in ALWAYS_CRITICAL
                    or bool(supplier and supplier["is_critical"]),
                    supplier_id=pattern.supplier_id,
                    pattern_key=pattern.key,
                    evidence=pattern.evidence,
                )
            )
    return sorted(found, key=lambda c: (c.due_on, not c.critical, -c.amount, c.key))
