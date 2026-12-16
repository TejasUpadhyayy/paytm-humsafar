"""The only place that writes a transaction. Balance and record always change together."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from humsafar.domain import kinds
from humsafar.domain.kinds import cash_effect
from humsafar.errors import Conflict, Invalid
from humsafar.services.common import Row
from humsafar.store.base import Tx, new_id

_DIRECTION = {
    **dict.fromkeys(kinds.CASH_IN_KINDS, "in"),
    **dict.fromkeys(kinds.CASH_OUT_KINDS, "out"),
    kinds.CREDIT_SALE: "none",
}


def record(
    tx: Tx,
    business_id: str,
    now: datetime,
    *,
    kind: str,
    category: str,
    amount_paise: int,
    method: str,
    narration: str,
    counterparty: str,
    created_by: str | None,
    source: str,
    **links: Any,
) -> Row:
    if amount_paise <= 0:
        raise Invalid("bad_amount", "Amount must be more than zero")
    business = tx.lock("businesses", business_id)
    assert business is not None
    direction = _DIRECTION[kind]
    balance = business["balance_paise"] + cash_effect(direction, amount_paise)
    if balance < 0:
        raise Conflict("insufficient_balance", "Not enough business balance for this payment")
    row = tx.insert(
        "transactions",
        {
            "id": new_id("txn"),
            "business_id": business_id,
            "occurred_at": now,
            "direction": direction,
            "kind": kind,
            "category": category,
            "amount_paise": amount_paise,
            "method": method,
            "narration": narration,
            "counterparty": counterparty,
            "created_by": created_by,
            "source": source,
            "confidence": links.pop("confidence", 1.0),
            "flags": links.pop("flags", []),
            "reference": new_id("SIM").upper(),
            "created_at": now,
            **links,
        },
    )
    tx.update("businesses", business_id, balance_paise=balance)
    return row


def settle_receivable(
    tx: Tx,
    business_id: str,
    receivable_id: str,
    now: datetime,
    *,
    method: str,
    created_by: str | None,
    source: str,
    delegation_id: str | None = None,
) -> Row:
    """Record a customer paying back credit. Full settlement only."""
    receivable = tx.lock("receivables", receivable_id)
    if receivable is None or receivable["business_id"] != business_id:
        raise Invalid("unknown_due", "That customer due was not found")
    if receivable["status"] != "open":
        raise Conflict("already_settled", "This due has already been collected")
    customer = tx.get("customers", receivable["customer_id"])
    assert customer is not None
    row = record(
        tx,
        business_id,
        now,
        kind=kinds.COLLECTION,
        category="Credit collected",
        amount_paise=receivable["amount_paise"],
        method=method,
        narration=f"KHATA COLLECTION {customer['name'].upper()}",
        counterparty=customer["name"],
        created_by=created_by,
        source=source,
        customer_id=customer["id"],
        receivable_id=receivable_id,
        delegation_id=delegation_id,
    )
    tx.update("receivables", receivable_id, status="settled", settled_at=now)
    for task in tx.find("tasks", business_id=business_id, receivable_id=receivable_id):
        if task["status"] == "open":
            tx.update("tasks", task["id"], status="done", completed_at=now, completed_by=created_by)
    return row
