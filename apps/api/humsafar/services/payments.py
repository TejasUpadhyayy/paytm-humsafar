"""Simulated payments under delegated authority.

Every path that moves simulated money on an employee's word goes through ``submit``. It runs in one
transaction that first locks the delegation row, so two simultaneous requests are checked one after
the other and can never jointly exceed a limit.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from humsafar.domain import kinds
from humsafar.domain.limits import check
from humsafar.errors import Conflict, Forbidden, Invalid, NotFound
from humsafar.intelligence.classify import classify_text
from humsafar.services import delegations, ledger
from humsafar.services.common import Actor, Row, audit, emit, notify, owner_user_id
from humsafar.store.base import Tx, new_id

WAITING = frozenset({"pending", "clarification"})
MAX_AMOUNT = 50_00_000_00  # A sanity cap of 50 lakh rupees, in paise.


def _fingerprint(supplier_id: str | None, obligation_id: str | None, amount: int) -> str:
    return f"{supplier_id or '-'}|{obligation_id or '-'}|{amount}"


def _match_obligation(
    tx: Tx, business_id: str, supplier_id: str, amount: int, now: datetime
) -> Row | None:
    """Link a payment to the bill it clearly settles, so the bill cannot be paid twice."""
    bills = [
        o
        for o in tx.find("obligations", business_id=business_id, supplier_id=supplier_id)
        if o["status"] != "paid" and abs((o["due_on"] - now.date()).days) <= 7
    ]
    exact = [o for o in bills if o["amount_paise"] == amount]
    close = [
        o
        for o in bills
        if o["source"] == "predicted"
        and abs(o["amount_paise"] - amount) <= 0.25 * o["amount_paise"]
    ]
    return min(exact or close, key=lambda o: o["due_on"], default=None)


def submit(
    tx: Tx,
    actor: Actor,
    now: datetime,
    *,
    amount_paise: int,
    idempotency_key: str,
    supplier_id: str | None = None,
    beneficiary: str | None = None,
    obligation_id: str | None = None,
    method: str = "upi",
    note: str = "",
    ask_owner: bool = False,
) -> tuple[Row, bool]:
    """Pay now if fully within authority, otherwise ask the owner. Returns (request, created)."""
    delegation = delegations.require_active(tx, actor, now, lock=True)
    if not 0 < amount_paise <= MAX_AMOUNT:
        raise Invalid("bad_amount", "Enter a valid amount")

    fingerprint = _fingerprint(supplier_id, obligation_id, amount_paise)
    previous = tx.find(
        "payment_requests", business_id=actor.business_id, idempotency_key=idempotency_key
    )
    if previous:
        same = (
            previous[0]["fingerprint"] == fingerprint
            and previous[0]["requested_by"] == actor.user_id
        )
        if not same:
            raise Conflict(
                "idempotency_mismatch", "This request was already used for another payment"
            )
        return previous[0], False

    obligation = tx.get("obligations", obligation_id)
    if obligation_id and (obligation is None or obligation["business_id"] != actor.business_id):
        raise NotFound("unknown_bill", "That bill was not found")
    asked_bill = False
    if obligation:
        tasks = tx.find("tasks", delegation_id=delegation["id"], obligation_id=obligation["id"])
        if not tasks:
            raise Forbidden(
                "not_assigned",
                "That bill is not part of your responsibility",
                beneficiary=obligation["title"],
                amount_paise=amount_paise,
            )
        asked_bill = bool(tasks[0]["needs_approval"])
        supplier_id = obligation["supplier_id"]

    approved = delegations.suppliers_of(tx, delegation["id"])
    supplier = tx.get("suppliers", supplier_id)
    if supplier is not None and supplier["business_id"] != actor.business_id:
        supplier = None
    if not asked_bill and supplier is not None and supplier_id not in approved:
        # A known supplier outside the approved list may still be one of the bills to ask about.
        bill = _match_obligation(tx, actor.business_id, supplier["id"], amount_paise, now)
        asked_bill = bool(
            bill
            and any(
                t["needs_approval"]
                for t in tx.find("tasks", delegation_id=delegation["id"], obligation_id=bill["id"])
            )
        )
        obligation = bill if asked_bill else obligation
    if not asked_bill and (supplier is None or supplier_id not in approved):
        raise Forbidden(
            "unauthorised_beneficiary",
            "You are not authorised to pay this person",
            beneficiary=supplier["name"] if supplier else (beneficiary or "Unknown"),
            amount_paise=amount_paise,
        )

    if obligation is None and supplier_id:
        obligation = _match_obligation(tx, actor.business_id, supplier_id, amount_paise, now)
        if obligation:
            asked_bill = any(
                t["needs_approval"]
                for t in tx.find(
                    "tasks", delegation_id=delegation["id"], obligation_id=obligation["id"]
                )
            )
    if obligation:
        if obligation["status"] == "paid":
            raise Conflict("already_paid", "This bill has already been paid")
        if obligation["status"] == "awaiting_approval":
            raise Conflict("already_requested", "This payment is already waiting for the owner")
        if obligation["status"] == "scheduled":
            raise Conflict("owner_scheduled", "The owner has already scheduled this payment")

    business = tx.lock("businesses", actor.business_id)
    assert business is not None
    verdict = check(
        amount_paise,
        delegations.limits_of(delegation),
        delegations.usage_of(tx, delegation, now),
        balance=business["balance_paise"],
        reserve=delegation["reserve_paise"],
    )
    reasons = list(verdict.reasons)
    if asked_bill:
        reasons.append("owner_asked")
    if (
        obligation
        and obligation["source"] == "invoice"
        and obligation["amount_paise"] != amount_paise
    ):
        reasons.append("amount_differs")
    if _looks_duplicate(tx, delegation["id"], supplier_id, obligation, amount_paise, now):
        reasons.append("possible_duplicate")
    if ask_owner and not reasons:
        reasons.append("employee_asked")

    permission = "request_exception" if reasons else "pay_approved_suppliers"
    delegations.require_permission(tx, delegation, permission)

    name = supplier["name"] if supplier else str(obligation["title"] if obligation else "")
    request = tx.insert(
        "payment_requests",
        {
            "id": new_id("pay"),
            "business_id": actor.business_id,
            "delegation_id": delegation["id"],
            "requested_by": actor.user_id,
            "supplier_id": supplier_id,
            "beneficiary": name,
            "obligation_id": obligation["id"] if obligation else None,
            "amount_paise": amount_paise,
            "method": method,
            "note": note.strip()[:280],
            "status": "pending",
            "reasons": reasons,
            "idempotency_key": idempotency_key,
            "fingerprint": fingerprint,
            "counts_towards_limit": not reasons,
            "thread": [],
            "created_at": now,
            "updated_at": now,
        },
    )
    if reasons:
        if obligation:
            tx.update("obligations", obligation["id"], status="awaiting_approval", updated_at=now)
            for task in tx.find(
                "tasks", delegation_id=delegation["id"], obligation_id=obligation["id"]
            ):
                tx.update("tasks", task["id"], status="waiting")
        audit(
            tx,
            actor,
            now,
            "approval_requested",
            entity_type="payment_request",
            entity_id=request["id"],
            delegation_id=delegation["id"],
            name=name,
            amount_paise=amount_paise,
            reasons=reasons,
        )
        notify(
            tx,
            actor.business_id,
            delegation["granted_by"],
            now,
            "approval_needed",
            severity="action",
            link="/owner/requests",
            employee=actor.name,
            name=name,
            amount_paise=amount_paise,
        )
        emit(tx, actor.business_id, "approval.requested", now)
        return request, True

    completed = _complete(tx, request, now, actor=actor)
    audit(
        tx,
        actor,
        now,
        "payment_made",
        entity_type="payment_request",
        entity_id=request["id"],
        delegation_id=delegation["id"],
        name=name,
        amount_paise=amount_paise,
    )
    notify(
        tx,
        actor.business_id,
        delegation["granted_by"],
        now,
        "payment_made",
        link="/owner",
        employee=actor.name,
        name=name,
        amount_paise=amount_paise,
    )
    emit(tx, actor.business_id, "money.changed", now)
    return completed, True


def _looks_duplicate(
    tx: Tx,
    delegation_id: str,
    supplier_id: str | None,
    obligation: Row | None,
    amount: int,
    now: datetime,
) -> bool:
    """Same supplier, same amount, within a day, and no separate bill to explain it."""
    for row in tx.find(
        "payment_requests",
        delegation_id=delegation_id,
        supplier_id=supplier_id,
        amount_paise=amount,
    ):
        if row["status"] not in {"completed", *WAITING}:
            continue
        if now - row["created_at"] > timedelta(days=1):
            continue
        # Only a second invoice in hand explains it. A predicted future bill does not.
        separate_bill = (
            obligation is not None
            and obligation["source"] == "invoice"
            and row["obligation_id"] not in (None, obligation["id"])
        )
        if not separate_bill:
            return True
    return False


def _complete(tx: Tx, request: Row, now: datetime, *, actor: Actor) -> Row:
    obligation = tx.get("obligations", request["obligation_id"])
    if obligation:
        transaction = delegations.settle_obligation(
            tx,
            obligation,
            now,
            actor=actor,
            method=request["method"],
            source="delegate",
            amount_paise=request["amount_paise"],
            delegation_id=request["delegation_id"],
            payment_request_id=request["id"],
        )
    else:
        supplier = tx.get("suppliers", request["supplier_id"])
        assert supplier is not None
        transaction = ledger.record(
            tx,
            request["business_id"],
            now,
            kind=kinds.SUPPLIER_PAYMENT,
            category=supplier["category"],
            amount_paise=request["amount_paise"],
            method=request["method"],
            narration=f"SIMULATED/{supplier['name'].upper()}",
            counterparty=supplier["name"],
            created_by=request["requested_by"],
            source="delegate",
            supplier_id=supplier["id"],
            delegation_id=request["delegation_id"],
            payment_request_id=request["id"],
        )
    return tx.update(
        "payment_requests",
        request["id"],
        status="completed",
        decided_at=now,
        transaction_id=transaction["id"],
        updated_at=now,
    )


def decide(
    tx: Tx, actor: Actor, request_id: str, now: datetime, *, decision: str, note: str = ""
) -> Row:
    """The owner approves, rejects or asks a question about one request."""
    request = tx.lock("payment_requests", request_id)
    if request is None or request["business_id"] != actor.business_id:
        raise NotFound("unknown_request", "That request was not found")
    if request["status"] not in WAITING:
        raise Conflict("already_decided", "This request has already been decided")
    note = note.strip()[:280]
    if decision == "clarify" and not note:
        raise Invalid("question_required", "Write the question you want to ask")
    tx.insert(
        "approval_decisions",
        {
            "id": new_id("dec"),
            "business_id": actor.business_id,
            "payment_request_id": request_id,
            "decided_by": actor.user_id,
            "decision": decision,
            "note": note,
            "created_at": now,
        },
    )
    if decision == "approve":
        row = _complete(tx, request, now, actor=actor)
        code = "request_approved"
    elif decision == "reject":
        row = tx.update(
            "payment_requests", request_id, status="rejected", decided_at=now, updated_at=now
        )
        _reopen(tx, request, now)
        code = "request_rejected"
    else:
        row = tx.update(
            "payment_requests",
            request_id,
            status="clarification",
            updated_at=now,
            thread=[*request["thread"], {"from": "owner", "text": note, "at": now.isoformat()}],
        )
        code = "request_question"
    audit(
        tx,
        actor,
        now,
        code,
        entity_type="payment_request",
        entity_id=request_id,
        delegation_id=request["delegation_id"],
        name=request["beneficiary"],
        amount_paise=request["amount_paise"],
        note=note,
    )
    notify(
        tx,
        actor.business_id,
        request["requested_by"],
        now,
        code,
        severity="action",
        link="/employee/requests",
        owner=actor.name,
        name=request["beneficiary"],
        amount_paise=request["amount_paise"],
        note=note,
    )
    emit(tx, actor.business_id, "approval.decided", now)
    return row


def _reopen(tx: Tx, request: Row, now: datetime) -> None:
    if not request["obligation_id"]:
        return
    obligation = tx.get("obligations", request["obligation_id"])
    if obligation and obligation["status"] == "awaiting_approval":
        tx.update("obligations", obligation["id"], status="open", updated_at=now)
    for task in tx.find(
        "tasks", delegation_id=request["delegation_id"], obligation_id=request["obligation_id"]
    ):
        if task["status"] == "waiting":
            tx.update("tasks", task["id"], status="open", needs_approval=True)


def reply(tx: Tx, actor: Actor, request_id: str, now: datetime, text: str) -> Row:
    delegations.require_active(tx, actor, now)
    request = tx.lock("payment_requests", request_id)
    if request is None or request["requested_by"] != actor.user_id:
        raise NotFound("unknown_request", "That request was not found")
    if request["status"] != "clarification":
        raise Conflict("no_question", "The owner has not asked a question on this request")
    text = text.strip()[:280]
    if not text:
        raise Invalid("empty_reply", "Write a reply first")
    row = tx.update(
        "payment_requests",
        request_id,
        status="pending",
        updated_at=now,
        thread=[*request["thread"], {"from": "employee", "text": text, "at": now.isoformat()}],
    )
    audit(
        tx,
        actor,
        now,
        "question_answered",
        entity_type="payment_request",
        entity_id=request_id,
        delegation_id=request["delegation_id"],
        name=request["beneficiary"],
        amount_paise=request["amount_paise"],
        note=text,
    )
    notify(
        tx,
        actor.business_id,
        owner_user_id(tx, actor.business_id),
        now,
        "question_answered",
        severity="action",
        link="/owner/requests",
        employee=actor.name,
        name=request["beneficiary"],
        note=text,
    )
    emit(tx, actor.business_id, "approval.requested", now)
    return row


def record_expense(
    tx: Tx, actor: Actor, now: datetime, *, amount_paise: int, note: str, method: str = "cash"
) -> Row:
    """Petty cash spent by the delegate. Shares the same allowance as supplier payments."""
    delegation = delegations.require_active(tx, actor, now, lock=True)
    delegations.require_permission(tx, delegation, "record_expense")
    if not 0 < amount_paise <= MAX_AMOUNT:
        raise Invalid("bad_amount", "Enter a valid amount")
    note = note.strip()[:120]
    if len(note) < 3:
        raise Invalid("note_required", "Say what the money was spent on")
    for row in tx.find(
        "transactions",
        delegation_id=delegation["id"],
        kind=kinds.EXPENSE,
        amount_paise=amount_paise,
    ):
        recent = now - row["occurred_at"] < timedelta(minutes=2)
        if recent and row["narration"].endswith(note.upper()):
            raise Conflict("duplicate_expense", "You just recorded this expense")
    business = tx.lock("businesses", actor.business_id)
    assert business is not None
    verdict = check(
        amount_paise,
        delegations.limits_of(delegation),
        delegations.usage_of(tx, delegation, now),
        balance=business["balance_paise"],
        reserve=delegation["reserve_paise"],
    )
    if not verdict.within_limits:
        raise Forbidden(
            "over_limit",
            "This is more than you may spend without asking",
            amount_paise=amount_paise,
            beneficiary=note,
            reasons=verdict.reasons,
        )
    label = classify_text(note)
    category = label.category if label.kind == kinds.EXPENSE else "Other"
    row = ledger.record(
        tx,
        actor.business_id,
        now,
        kind=kinds.EXPENSE,
        category=category,
        amount_paise=amount_paise,
        method=method,
        narration=f"CASH/{note.upper()}",
        counterparty=note,
        created_by=actor.user_id,
        source="delegate",
        delegation_id=delegation["id"],
        confidence=label.confidence,
    )
    audit(
        tx,
        actor,
        now,
        "expense_recorded",
        entity_type="transaction",
        entity_id=row["id"],
        delegation_id=delegation["id"],
        name=note,
        amount_paise=amount_paise,
        category=category,
    )
    emit(tx, actor.business_id, "money.changed", now)
    return row


def collect_due(tx: Tx, actor: Actor, receivable_id: str, now: datetime, *, method: str) -> Row:
    delegation = delegations.require_active(tx, actor, now, lock=True)
    delegations.require_permission(tx, delegation, "record_collection")
    if not tx.find("tasks", delegation_id=delegation["id"], receivable_id=receivable_id):
        raise Forbidden("not_assigned", "That customer due is not part of your responsibility")
    row = ledger.settle_receivable(
        tx,
        actor.business_id,
        receivable_id,
        now,
        method=method,
        created_by=actor.user_id,
        source="delegate",
        delegation_id=delegation["id"],
    )
    audit(
        tx,
        actor,
        now,
        "due_collected",
        entity_type="transaction",
        entity_id=row["id"],
        delegation_id=delegation["id"],
        name=row["counterparty"],
        amount_paise=row["amount_paise"],
    )
    emit(tx, actor.business_id, "money.changed", now)
    return row


def complete_task(tx: Tx, actor: Actor, task_id: str, now: datetime) -> Row:
    delegation = delegations.require_active(tx, actor, now)
    delegations.require_permission(tx, delegation, "view_tasks")
    task = tx.lock("tasks", task_id)
    if task is None or task["delegation_id"] != delegation["id"]:
        raise NotFound("unknown_task", "That task was not found")
    if task["kind"] != "operational":
        raise Invalid("needs_payment", "This task closes by itself once the money is recorded")
    if task["status"] == "done":
        return task
    row = tx.update("tasks", task_id, status="done", completed_at=now, completed_by=actor.user_id)
    audit(
        tx,
        actor,
        now,
        "task_done",
        entity_type="task",
        entity_id=task_id,
        delegation_id=delegation["id"],
        task=task["title"],
    )
    emit(tx, actor.business_id, "task.changed", now)
    return row


def owner_pay(tx: Tx, actor: Actor, obligation_id: str, now: datetime) -> Row:
    """The owner settles a bill personally. Owner authority, so no limits apply."""
    obligation = tx.lock("obligations", obligation_id)
    if obligation is None or obligation["business_id"] != actor.business_id:
        raise NotFound("unknown_bill", "That bill was not found")
    if obligation["status"] == "awaiting_approval":
        raise Conflict("already_requested", "Decide the pending request for this bill instead")
    delegation = delegations.current(tx, actor.business_id)
    running = delegation["id"] if delegation and delegation["status"] != "scheduled" else None
    row = delegations.settle_obligation(
        tx, obligation, now, actor=actor, method="upi", source="owner", delegation_id=running
    )
    audit(
        tx,
        actor,
        now,
        "owner_paid",
        entity_type="obligation",
        entity_id=obligation_id,
        delegation_id=running,
        name=row["counterparty"],
        amount_paise=row["amount_paise"],
    )
    emit(tx, actor.business_id, "money.changed", now)
    return row


_SAFE_DETAILS = frozenset({"beneficiary", "amount_paise", "resource"})


def blocked(tx: Tx, actor: Actor, now: datetime, code: str, details: dict[str, Any]) -> None:
    """Record a refused attempt. Runs in its own transaction, after the attempt rolled back."""
    delegation = delegations.current(tx, actor.business_id)
    mine = delegation if delegation and delegation["delegate_id"] == actor.employee_id else None
    safe = {k: v for k, v in details.items() if k in _SAFE_DETAILS}
    audit(
        tx,
        actor,
        now,
        "attempt_blocked",
        outcome="blocked",
        delegation_id=mine["id"] if mine else None,
        code=code,
        **safe,
    )
    notify(
        tx,
        actor.business_id,
        owner_user_id(tx, actor.business_id),
        now,
        "attempt_blocked",
        severity="critical",
        link="/owner/activity",
        employee=actor.name,
        why=code,
        **safe,
    )
    emit(tx, actor.business_id, "attempt.blocked", now)
