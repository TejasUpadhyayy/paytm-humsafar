"""Pure spending-limit arithmetic. No I/O, so every rule can be tested in isolation."""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class Limits:
    per_payment: int
    daily: int
    total: int


@dataclass(frozen=True)
class Usage:
    today: int
    total: int


@dataclass(frozen=True)
class Verdict:
    within_limits: bool
    reasons: list[str] = field(default_factory=list)


def check(amount: int, limits: Limits, usage: Usage, *, balance: int, reserve: int) -> Verdict:
    """Decide whether a delegate payment can complete without the owner."""
    reasons: list[str] = []
    if amount > limits.per_payment:
        reasons.append("over_payment_limit")
    if usage.today + amount > limits.daily:
        reasons.append("over_daily_limit")
    if usage.total + amount > limits.total:
        reasons.append("over_total_limit")
    if balance - amount < reserve:
        reasons.append("below_reserve")
    return Verdict(within_limits=not reasons, reasons=reasons)


def remaining(limits: Limits, usage: Usage, *, balance: int, reserve: int) -> int:
    """The most the delegate could spend right now in one payment."""
    return max(
        0,
        min(
            limits.per_payment,
            limits.daily - usage.today,
            limits.total - usage.total,
            balance - reserve,
        ),
    )
