"""Transaction kinds and how each one affects revenue, expenses and cash."""

from __future__ import annotations

from typing import Final

SALE: Final = "sale"
CREDIT_SALE: Final = "credit_sale"  # Goods sold on udhaar. Revenue now, cash later.
COLLECTION: Final = "collection"  # Udhaar repaid. Cash now, no new revenue.
SUPPLIER_PAYMENT: Final = "supplier_payment"
PAYROLL: Final = "payroll"
RENT: Final = "rent"
UTILITY: Final = "utility"
EXPENSE: Final = "expense"
DRAWING: Final = "owner_drawing"  # The owner's own money. Not a business expense.

REVENUE_KINDS: Final = frozenset({SALE, CREDIT_SALE})
CASH_IN_KINDS: Final = frozenset({SALE, COLLECTION})
EXPENSE_KINDS: Final = frozenset({SUPPLIER_PAYMENT, PAYROLL, RENT, UTILITY, EXPENSE})
CASH_OUT_KINDS: Final = EXPENSE_KINDS | {DRAWING}


def cash_effect(direction: str, amount_paise: int) -> int:
    if direction == "in":
        return amount_paise
    if direction == "out":
        return -amount_paise
    return 0
