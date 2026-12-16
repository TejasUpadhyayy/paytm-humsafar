"""Temporary authority: activation, live enforcement, changes, expiry and revocation."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

from humsafar.clock import day_bounds
from humsafar.domain import kinds
from humsafar.domain.limits import Limits, Usage, remaining
from humsafar.domain.permissions import clean_permissions
from humsafar.errors import Conflict, Forbidden, Invalid, NotFound
from humsafar.services import ledger
from humsafar.services.common import Actor, Row, audit, emit, notify, system_actor
from humsafar.store.base import Tx, new_id

LIVE = frozenset({"scheduled", "active", "paused"})


def current(tx: Tx, business_id: str) -> Row | None:
    """The delegation in force or waiting to start. There is at most one."""
    rows = [d for d in tx.find("delegations", business_id=business_id) if d["status"] in LIVE]
    return max(rows, key=lambda d: d["created_at"], default=None)


def limits_of(delegation: Row) -> Limits:
    return Limits(
        delegation["per_payment_limit_paise"],
        delegation["daily_limit_paise"],
        delegation["total_limit_paise"],
    )


def usage_of(tx: Tx, delegation: Row, now: datetime) -> Usage:
    """Money the delegate spent on their own authority. Owner-approved payments do not count."""
    start, end = day_bounds(now.date())
    today = total = 0
    for row in tx.find("payment_requests", delegation_id=delegation["id"], status="completed"):
        if not row["counts_towards_limit"]:
            continue
        total += row["amount_paise"]
        if start <= row["decided_at"] < end:
            today += row["amount_paise"]
    for row in tx.find("transactions", delegation_id=delegation["id"], kind=kinds.EXPENSE):
        if row["payment_request_id"]:
            continue
        total += row["amount_paise"]
        if start <= row["occurred_at"] < end:
            today += row["amount_paise"]
    return Usage(today=today, total=total)


def permissions_of(tx: Tx, delegation_id: str) -> dict[str, bool]:
    rows = tx.find("delegation_permissions", delegation_id=delegation_id)
    return {r["action"]: bool(r["allowed"]) for r in rows}


def suppliers_of(tx: Tx, delegation_id: str) -> list[str]:
    return [r["supplier_id"] for r in tx.find("delegation_suppliers", delegation_id=delegation_id)]


def allowance(tx: Tx, delegation: Row, now: datetime) -> dict[str, int]:
    business = tx.get("businesses", delegation["business_id"])
    assert business is not None
    limits, usage = limits_of(delegation), usage_of(tx, delegation, now)
    return {
        "per_payment_paise": limits.per_payment,
        "daily_paise": limits.daily,
        "total_paise": limits.total,
        "spent_today_paise": usage.today,
        "spent_total_paise": usage.total,
        "available_now_paise": remaining(
            limits, usage, balance=business["balance_paise"], reserve=delegation["reserve_paise"]
        ),
        "left_today_paise": max(0, min(limits.daily - usage.today, limits.total - usage.total)),
    }


def require_active(tx: Tx, actor: Actor, now: datetime, *, lock: bool = False) -> Row:
    """The delegation this employee holds right now, or a precise refusal."""
    mine = list(
        tx.find("delegations", business_id=actor.business_id, delegate_id=actor.employee_id)
    )
    latest = max(mine, key=lambda d: d["created_at"], default=None)
    if latest is None:
        raise Forbidden("no_delegation", "You have not been given responsibility for the shop")
    if lock:
        latest = tx.lock("delegations", latest["id"]) or latest
    if latest["status"] == "scheduled":
        raise Forbidden("not_started", "Your responsibility has not started yet")
    if latest["status"] == "paused":
        raise Forbidden("paused", "The owner has paused your access")
    if latest["status"] == "revoked":
        raise Forbidden("revoked", "The owner has ended your access")
    if latest["status"] != "active" or not latest["starts_at"] <= now < latest["ends_at"]:
        raise Forbidden("expired", "Your responsibility for the shop has ended")
    return latest


def require_permission(tx: Tx, delegation: Row, action: str) -> None:
    if not permissions_of(tx, delegation["id"]).get(action, False):
        raise Forbidden("not_permitted", "The owner has not allowed this action", resource=action)


def activate(tx: Tx, actor: Actor, plan: Row, now: datetime) -> Row:
    """Turn an approved plan into enforceable, time-bound authority."""
    if plan["status"] != "draft":
        raise Conflict("plan_not_draft", "This plan has already been used")
    if current(tx, actor.business_id):
        raise Conflict("already_away", "Another handover is already running")
    if plan["ends_at"] <= now:
        raise Invalid("plan_in_past", "This plan has already ended")
    delegate = tx.get("employees", plan["delegate_id"])
    if delegate is None or not delegate["can_be_delegate"] or not delegate["user_id"]:
        raise Invalid("not_eligible", "This employee cannot take responsibility")
    scope = {"business_id": actor.business_id}
    limits = plan["limits"]
    starts_now = plan["starts_at"] <= now
    delegation = tx.insert(
        "delegations",
        {
            "id": new_id("dlg"),
            **scope,
            "plan_id": plan["id"],
            "delegate_id": delegate["id"],
            "delegate_user_id": delegate["user_id"],
            "granted_by": actor.user_id,
            "status": "active" if starts_now else "scheduled",
            "starts_at": plan["starts_at"],
            "ends_at": plan["ends_at"],
            "per_payment_limit_paise": limits["per_payment"],
            "daily_limit_paise": limits["daily"],
            "total_limit_paise": limits["total"],
            "reserve_paise": limits["reserve"],
            "owner_note": plan["owner_note"],
            "activated_at": now if starts_now else None,
            "created_at": now,
            "updated_at": now,
        },
    )
    allowed, _ = clean_permissions(plan["permissions"])
    for action, value in allowed.items():
        tx.insert(
            "delegation_permissions",
            {
                "id": new_id("prm"),
                **scope,
                "delegation_id": delegation["id"],
                "action": action,
                "allowed": value,
                "granted_by": actor.user_id,
                "updated_at": now,
            },
        )
    for supplier_id in plan["supplier_ids"]:
        tx.insert(
            "delegation_suppliers",
            {
                "id": new_id("dsp"),
                **scope,
                "delegation_id": delegation["id"],
                "supplier_id": supplier_id,
                "granted_by": actor.user_id,
                "created_at": now,
            },
        )
    _create_tasks(tx, plan, delegation, actor, now)
    for row in plan["forecast"]["timeline"]:
        if not row["away"]:
            continue
        for kind, column in (("revenue", "revenue_paise"), ("expenses", "out_paise")):
            value = row[column]
            tx.insert(
                "forecasts",
                {
                    "id": new_id("fct"),
                    **scope,
                    "plan_id": plan["id"],
                    "delegation_id": delegation["id"],
                    "kind": kind,
                    "day": datetime.fromisoformat(row["day"]).date(),
                    "low_paise": value,
                    "mid_paise": value,
                    "high_paise": value,
                    "model": plan["forecast"]["model"],
                    "created_at": now,
                },
            )
    tx.update("absence_plans", plan["id"], status="activated", updated_at=now)
    audit(
        tx,
        actor,
        now,
        "delegation_activated" if starts_now else "delegation_scheduled",
        entity_type="delegation",
        entity_id=delegation["id"],
        delegation_id=delegation["id"],
        name=delegate["name"],
        daily_paise=limits["daily"],
        per_payment_paise=limits["per_payment"],
        until=plan["ends_at"].isoformat(),
    )
    notify(
        tx,
        actor.business_id,
        delegate["user_id"],
        now,
        "responsibility_given",
        severity="action",
        link="/employee",
        owner=actor.name,
        until=plan["ends_at"].isoformat(),
    )
    emit(tx, actor.business_id, "delegation.changed", now)
    return delegation


def _create_tasks(tx: Tx, plan: Row, delegation: Row, actor: Actor, now: datetime) -> None:
    scope = {"business_id": plan["business_id"]}
    delegate = delegation["delegate_id"]

    def add(kind: str, title: str, due: Any, **extra: Any) -> None:
        tx.insert(
            "tasks",
            {
                "id": new_id("tsk"),
                **scope,
                "delegation_id": delegation["id"],
                "assignee_id": delegate,
                "kind": kind,
                "title": title,
                "due_on": due,
                "status": "open",
                "needs_approval": False,
                "created_at": now,
                **extra,
            },
        )

    for item in plan["commitments"]:
        due = datetime.fromisoformat(item["due_on"]).date()
        obligation = tx.get("obligations", item["obligation_id"])
        if obligation is None:
            obligation = tx.insert(
                "obligations",
                {
                    "id": new_id("obl"),
                    **scope,
                    "kind": item["kind"],
                    "supplier_id": item["supplier_id"],
                    "title": item["title"],
                    "amount_paise": item["amount"],
                    "due_on": due,
                    "status": "open",
                    "source": "predicted",
                    "pattern_id": item["pattern_key"],
                    "is_critical": item["critical"],
                    "created_at": now,
                    "updated_at": now,
                },
            )
        if item["handling"] == "schedule":
            tx.update(
                "obligations",
                obligation["id"],
                status="scheduled",
                scheduled_by=actor.user_id,
                scheduled_for=due,
                updated_at=now,
            )
            audit(
                tx,
                actor,
                now,
                "payment_scheduled",
                entity_type="obligation",
                entity_id=obligation["id"],
                delegation_id=delegation["id"],
                title=item["title"],
                amount_paise=item["amount"],
                day=item["due_on"],
            )
        elif item["handling"] in {"delegate", "ask_me"}:
            add(
                "pay_supplier",
                item["title"],
                due,
                supplier_id=item["supplier_id"],
                obligation_id=obligation["id"],
                amount_paise=item["amount"],
                needs_approval=item["handling"] == "ask_me",
            )
    for due_row in plan["facts"]["dues"]:
        add(
            "collect_due",
            due_row["customer"],
            datetime.fromisoformat(due_row["expected_on"]).date(),
            customer_id=due_row["customer_id"],
            receivable_id=due_row["receivable_id"],
            amount_paise=due_row["amount_paise"],
        )
    first = max(now, delegation["starts_at"]).date()
    for index in range((delegation["ends_at"].date() - first).days):
        day = first + timedelta(days=index)
        add("operational", "count_till", day)
        if index % 3 == 0:
            add("operational", "check_stock", day)


def change(
    tx: Tx,
    actor: Actor,
    delegation_id: str,
    now: datetime,
    *,
    limits: dict[str, int] | None = None,
    permissions: dict[str, bool] | None = None,
    supplier_ids: list[str] | None = None,
) -> Row:
    """Edit a running delegation. Takes effect on the very next request."""
    delegation = _owned(tx, actor, delegation_id)
    updates: dict[str, Any] = {"updated_at": now}
    if limits:
        merged: dict[str, int] = {
            "per_payment": delegation["per_payment_limit_paise"],
            "daily": delegation["daily_limit_paise"],
            "total": delegation["total_limit_paise"],
            "reserve": delegation["reserve_paise"],
            **limits,
        }
        check_limits(merged)
        updates |= {
            "per_payment_limit_paise": merged["per_payment"],
            "daily_limit_paise": merged["daily"],
            "total_limit_paise": merged["total"],
            "reserve_paise": merged["reserve"],
        }
        audit(
            tx,
            actor,
            now,
            "limits_changed",
            entity_type="delegation",
            entity_id=delegation_id,
            delegation_id=delegation_id,
            daily_paise=merged["daily"],
            per_payment_paise=merged["per_payment"],
        )
    if permissions is not None:
        clean, refused = clean_permissions({**permissions_of(tx, delegation_id), **permissions})
        if refused:
            raise Invalid("never_grantable", "This access can never be given", actions=refused)
        for row in tx.find("delegation_permissions", delegation_id=delegation_id):
            if row["allowed"] != clean[row["action"]]:
                tx.update(
                    "delegation_permissions",
                    row["id"],
                    allowed=clean[row["action"]],
                    granted_by=actor.user_id,
                    updated_at=now,
                )
        audit(
            tx,
            actor,
            now,
            "permissions_changed",
            entity_type="delegation",
            entity_id=delegation_id,
            delegation_id=delegation_id,
        )
    if supplier_ids is not None:
        known = {s["id"] for s in tx.find("suppliers", business_id=actor.business_id)}
        if not set(supplier_ids) <= known:
            raise Invalid("unknown_supplier", "One of those suppliers does not exist")
        tx.delete_where("delegation_suppliers", delegation_id=delegation_id)
        for supplier_id in dict.fromkeys(supplier_ids):
            tx.insert(
                "delegation_suppliers",
                {
                    "id": new_id("dsp"),
                    "business_id": actor.business_id,
                    "delegation_id": delegation_id,
                    "supplier_id": supplier_id,
                    "granted_by": actor.user_id,
                    "created_at": now,
                },
            )
        audit(
            tx,
            actor,
            now,
            "suppliers_changed",
            entity_type="delegation",
            entity_id=delegation_id,
            delegation_id=delegation_id,
            count=len(supplier_ids),
        )
    row = tx.update("delegations", delegation_id, **updates)
    notify(
        tx,
        actor.business_id,
        delegation["delegate_user_id"],
        now,
        "access_changed",
        link="/employee/access",
        owner=actor.name,
    )
    emit(tx, actor.business_id, "delegation.changed", now)
    return row


def check_limits(limits: dict[str, int]) -> None:
    if min(limits["per_payment"], limits["daily"], limits["total"]) <= 0 or limits["reserve"] < 0:
        raise Invalid("bad_limits", "Limits must be more than zero")
    if limits["per_payment"] > limits["daily"]:
        raise Invalid("payment_over_daily", "One payment cannot be more than the daily limit")
    if limits["daily"] > limits["total"]:
        raise Invalid("daily_over_total", "The daily limit cannot be more than the total limit")


def _owned(tx: Tx, actor: Actor, delegation_id: str) -> Row:
    delegation = tx.lock("delegations", delegation_id)
    if delegation is None or delegation["business_id"] != actor.business_id:
        raise NotFound("unknown_delegation", "That handover was not found")
    if delegation["status"] not in LIVE:
        raise Conflict("delegation_over", "This handover has already ended")
    return delegation


def pause(tx: Tx, actor: Actor, delegation_id: str, now: datetime, *, paused: bool) -> Row:
    delegation = _owned(tx, actor, delegation_id)
    wanted = "active" if paused else "paused"
    if delegation["status"] != wanted:
        raise Conflict("wrong_state", "The handover is not in a state that allows this")
    row = tx.update(
        "delegations",
        delegation_id,
        status="paused" if paused else "active",
        paused_at=now if paused else None,
        updated_at=now,
    )
    code = "access_paused" if paused else "access_resumed"
    audit(
        tx,
        actor,
        now,
        code,
        entity_type="delegation",
        entity_id=delegation_id,
        delegation_id=delegation_id,
    )
    notify(
        tx,
        actor.business_id,
        delegation["delegate_user_id"],
        now,
        code,
        severity="action",
        link="/employee",
        owner=actor.name,
    )
    emit(tx, actor.business_id, "delegation.changed", now)
    return row


def finish(tx: Tx, actor: Actor, delegation_id: str, now: datetime, *, reason: str) -> Row:
    """End authority immediately. ``reason`` is returned | revoked | expired."""
    delegation = _owned(tx, actor, delegation_id)
    started = delegation["activated_at"] is not None
    status = "revoked" if reason == "revoked" else ("ended" if started else "cancelled")
    row = tx.update(
        "delegations",
        delegation_id,
        status=status,
        ended_at=now,
        end_reason=reason,
        updated_at=now,
        acknowledged_at=None if started else now,
    )
    for task in tx.find("tasks", delegation_id=delegation_id, status="open"):
        tx.update("tasks", task["id"], status="handed_back")
    if not started:
        for obligation in tx.find("obligations", business_id=actor.business_id, status="scheduled"):
            tx.update(
                "obligations",
                obligation["id"],
                status="open",
                scheduled_by=None,
                scheduled_for=None,
                updated_at=now,
            )
    audit(
        tx,
        actor,
        now,
        f"delegation_{reason}",
        entity_type="delegation",
        entity_id=delegation_id,
        delegation_id=delegation_id,
    )
    notify(
        tx,
        actor.business_id,
        delegation["delegate_user_id"],
        now,
        "responsibility_ended",
        severity="action",
        link="/employee",
        owner=actor.name,
    )
    if reason == "expired":
        notify(
            tx,
            actor.business_id,
            delegation["granted_by"],
            now,
            "welcome_back",
            severity="action",
            link=f"/owner/report/{delegation_id}",
        )
    emit(tx, actor.business_id, "delegation.changed", now)
    return row


def tick(tx: Tx, business: Row, now: datetime) -> bool:
    """Apply everything time alone should cause. Runs before every request and on a timer."""
    changed = False
    actor = system_actor(business["id"])
    delegation = current(tx, business["id"])
    if delegation and delegation["status"] == "scheduled" and delegation["starts_at"] <= now:
        tx.update(
            "delegations", delegation["id"], status="active", activated_at=now, updated_at=now
        )
        audit(
            tx,
            actor,
            now,
            "delegation_started",
            entity_type="delegation",
            entity_id=delegation["id"],
            delegation_id=delegation["id"],
        )
        emit(tx, business["id"], "delegation.changed", now)
        delegation = current(tx, business["id"])
        changed = True
    changed = _run_scheduled(tx, business, delegation, now) or changed
    if delegation and delegation["status"] != "scheduled" and delegation["ends_at"] <= now:
        finish(tx, actor, delegation["id"], now, reason="expired")
        changed = True
    return changed


def _run_scheduled(tx: Tx, business: Row, delegation: Row | None, now: datetime) -> bool:
    """Execute payments the owner personally pre-authorised, on the day they fall due."""
    due = [
        o
        for o in tx.find("obligations", business_id=business["id"], status="scheduled")
        if o["scheduled_for"] < now.date() or (o["scheduled_for"] == now.date() and now.hour >= 10)
    ]
    for obligation in due:
        actor = system_actor(business["id"])
        fresh = tx.get("businesses", business["id"])
        assert fresh is not None
        if fresh["balance_paise"] < obligation["amount_paise"]:
            tx.update(
                "obligations",
                obligation["id"],
                status="open",
                scheduled_by=None,
                scheduled_for=None,
                updated_at=now,
            )
            audit(
                tx,
                actor,
                now,
                "scheduled_payment_failed",
                outcome="failed",
                entity_type="obligation",
                entity_id=obligation["id"],
                title=obligation["title"],
                amount_paise=obligation["amount_paise"],
                delegation_id=delegation["id"] if delegation else None,
            )
            notify(
                tx,
                business["id"],
                obligation["scheduled_by"],
                now,
                "scheduled_failed",
                severity="critical",
                link="/owner",
                title=obligation["title"],
                amount_paise=obligation["amount_paise"],
            )
            continue
        settle_obligation(
            tx,
            obligation,
            now,
            actor=actor,
            method="bank",
            source="scheduled",
            delegation_id=delegation["id"] if delegation else None,
        )
        audit(
            tx,
            actor,
            now,
            "scheduled_payment_done",
            entity_type="obligation",
            entity_id=obligation["id"],
            title=obligation["title"],
            amount_paise=obligation["amount_paise"],
            delegation_id=delegation["id"] if delegation else None,
        )
        emit(tx, business["id"], "money.changed", now)
    return bool(due)


_CATEGORY = {kinds.PAYROLL: "Salary", kinds.RENT: "Rent", kinds.UTILITY: "Bills"}


def settle_obligation(
    tx: Tx,
    obligation: Row,
    now: datetime,
    *,
    actor: Actor,
    method: str,
    source: str,
    amount_paise: int | None = None,
    delegation_id: str | None = None,
    payment_request_id: str | None = None,
) -> Row:
    """Pay one commitment in full and close everything that was waiting for it."""
    fresh = tx.lock("obligations", obligation["id"])
    if fresh is None or fresh["status"] == "paid":
        raise Conflict("already_paid", "This bill has already been paid")
    supplier = tx.get("suppliers", fresh["supplier_id"])
    title = supplier["name"] if supplier else fresh["title"]
    category = supplier["category"] if supplier else _CATEGORY.get(fresh["kind"], "Other")
    if fresh["kind"] == kinds.UTILITY:
        category = "Internet" if "internet" in fresh["title"].lower() else "Electricity"
    transaction = ledger.record(
        tx,
        fresh["business_id"],
        now,
        kind=fresh["kind"],
        category=category,
        amount_paise=amount_paise or fresh["amount_paise"],
        method=method,
        narration=f"SIMULATED/{title.upper()}/{fresh['invoice_number'] or 'COMMITMENT'}",
        counterparty=title,
        created_by=None if actor.role == "system" else actor.user_id,
        source=source,
        supplier_id=fresh["supplier_id"],
        obligation_id=fresh["id"],
        delegation_id=delegation_id,
        payment_request_id=payment_request_id,
    )
    tx.update(
        "obligations", fresh["id"], status="paid", transaction_id=transaction["id"], updated_at=now
    )
    for task in tx.find("tasks", business_id=fresh["business_id"], obligation_id=fresh["id"]):
        if task["status"] != "done":
            tx.update(
                "tasks",
                task["id"],
                status="done",
                completed_at=now,
                completed_by=None if actor.role == "system" else actor.user_id,
            )
    return transaction
