"""Money is always an integer number of paise. Floats never hold an amount that is stored."""

from __future__ import annotations

from decimal import ROUND_HALF_UP, Decimal


def rupees(value: str | float | Decimal) -> int:
    """Convert rupees to paise."""
    return int((Decimal(str(value)) * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def to_rupees(paise: int) -> Decimal:
    return (Decimal(paise) / 100).quantize(Decimal("0.01"))


def round_to(paise: float, step_rupees: int, *, up: bool = False) -> int:
    """Round to a human-friendly step, e.g. the nearest 500 rupees."""
    step = step_rupees * 100
    quotient = Decimal(str(paise)) / step
    whole = int(quotient.to_integral_value(rounding=ROUND_HALF_UP))
    if up and Decimal(whole) < quotient:
        whole += 1
    return whole * step


def group_indian(whole: int) -> str:
    digits = str(abs(whole))
    if len(digits) <= 3:
        return digits
    head, tail = digits[:-3], digits[-3:]
    parts: list[str] = []
    while len(head) > 2:
        parts.insert(0, head[-2:])
        head = head[:-2]
    if head:
        parts.insert(0, head)
    return ",".join([*parts, tail])


def inr(paise: int) -> str:
    """Format paise the way an Indian ledger would: 1,24,500 with the rupee sign."""
    sign = "-" if paise < 0 else ""
    whole, fraction = divmod(abs(paise), 100)
    text = f"{sign}₹{group_indian(whole)}"
    return f"{text}.{fraction:02d}" if fraction else text
