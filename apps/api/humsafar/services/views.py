"""Read models for the owner and the employee. No figure here is typed in: all come from records."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

import pandas as pd

from humsafar.domain import kinds
from humsafar.domain.permissions import NEVER_GRANTABLE
from humsafar.intelligence import planner
from humsafar.intelligence.commitments import upcoming
from humsafar.intelligence.context import Analysis
from humsafar.intelligence.insights import anomalies
from humsafar.money import round_to
from humsafar.services import delegations
from humsafar.services.common import Actor, Row
from humsafar.services.payments import WAITING
from humsafar.store.base import Tx

_HIDDEN_AUDIT = frozenset({"plan_drafted", "memory_corrected", "memory_restored"})


def day_share(analysis: Analysis, moment: datetime) -> float:
    """Share of a normal day's sales that has happened by this time of day."""
    frame = analysis.frame
    recent = frame[
        (frame["kind"] == kinds.SALE)
        & (frame["day"] < analysis.today)
        & (frame["day"] >= analysis.today - timedelta(days=42))
    ]
    if recent.empty:
        return 0.5
    total = float(recent["amount"].sum())
    before = float(recent[recent["hour"] < moment.hour]["amount"].sum())
    within = float(recent[recent["hour"] == moment.hour]["amount"].sum()) * moment.minute / 60
    return (before + within) / total


def transaction_view(row: Row) -> Row:
    return {
        "id": row["id"],
        "at": row["occurred_at"].isoformat(),
        "direction": row["direction"],
        "kind": row["kind"],
        "category": row["category"],
        "amount_paise": row["amount_paise"],
        "method": row["method"],
        "counterparty": row["counterparty"],
        "narration": row["narration"],
        "reference": row["reference"],
        "source": row["source"],
        "confidence": row["confidence"],
        "delegated": bool(row["delegation_id"]),
    }


def request_view(tx: Tx, row: Row) -> Row:
    obligation = tx.get("obligations", row["obligation_id"])
    supplier = tx.get("suppliers", row["supplier_id"])
    employee = tx.get("users", row["requested_by"])
    last_paid = None
    if supplier:
        paid = [
            t
            for t in tx.find(
                "transactions", business_id=row["business_id"], supplier_id=supplier["id"]
            )
            if t["id"] != row["transaction_id"]
        ]
        if paid:
            last = max(paid, key=lambda t: t["occurred_at"])
            recent = sorted(paid, key=lambda t: t["occurred_at"])[-6:]
            last_paid = {
                "amount_paise": last["amount_paise"],
                "at": last["occurred_at"].isoformat(),
                "average_paise": sum(t["amount_paise"] for t in recent) // len(recent),
            }
    return {
        "id": row["id"],
        "beneficiary": row["beneficiary"],
        "amount_paise": row["amount_paise"],
        "status": row["status"],
        "reasons": row["reasons"],
        "note": row["note"],
        "method": row["method"],
        "thread": row["thread"],
        "created_at": row["created_at"].isoformat(),
        "decided_at": row["decided_at"].isoformat() if row["decided_at"] else None,
        "employee": employee["name"] if employee else "",
        "supplier_id": row["supplier_id"],
        "invoice_number": obligation["invoice_number"] if obligation else None,
        "due_on": obligation["due_on"].isoformat() if obligation else None,
        "bill_paise": obligation["amount_paise"] if obligation else None,
        "history": last_paid,
    }


def audit_view(row: Row) -> Row:
    return {
        "id": row["id"],
        "at": row["created_at"].isoformat(),
        "actor": row["actor_name"],
        "role": row["actor_role"],
        "action": row["action"],
        "outcome": row["outcome"],
        "params": row["params"],
    }


def audit_trail(
    tx: Tx, business_id: str, *, delegation_id: str | None = None, limit: int = 200
) -> list[Row]:
    scope: dict[str, Any] = {"business_id": business_id}
    if delegation_id:
        scope["delegation_id"] = delegation_id
    rows = [r for r in tx.find("audit_logs", **scope) if r["action"] not in _HIDDEN_AUDIT]
    order = {row["id"]: index for index, row in enumerate(rows)}
    rows.sort(key=lambda r: (r["created_at"], order[r["id"]]), reverse=True)
    return [audit_view(r) for r in rows[:limit]]


def _today(analysis: Analysis) -> Row:
    frame = analysis.frame[analysis.frame["day"] == analysis.today]
    received = frame[frame["kind"].isin(kinds.CASH_IN_KINDS)]
    spent = frame[frame["kind"].isin(kinds.EXPENSE_KINDS)]
    usual = float(analysis.sales.mid[0]) * day_share(analysis, analysis.now)
    return {
        "collected_paise": int(received["amount"].sum()),
        "collections": len(received),
        "expenses_paise": int(spent["amount"].sum()),
        "payments": len(spent),
        "usual_by_now_paise": round(usual / 100) * 100,
        "by_method": {m: int(a) for m, a in received.groupby("method")["amount"].sum().items()},
    }


def history(analysis: Analysis, days: int) -> list[Row]:
    """Daily money in, money out and closing balance."""
    frame = analysis.frame
    signed = (
        frame["amount"]
        .where(frame["direction"] == "in", -frame["amount"])
        .where(frame["direction"] != "none", 0)
    )
    start = analysis.today - timedelta(days=days - 1)
    index = [start + timedelta(days=i) for i in range(days)]

    def daily(mask: pd.Series) -> pd.Series:
        return frame[mask].groupby("day")["amount"].sum().reindex(index, fill_value=0)

    money_in = daily(frame["direction"] == "in")
    money_out = daily(frame["direction"] == "out")
    revenue = daily(frame["kind"].isin(kinds.REVENUE_KINDS))
    later = int(signed[frame["day"] >= start].sum())
    balance = analysis.balance - later
    rows = []
    for day in index:
        balance += int(money_in[day]) - int(money_out[day])
        rows.append(
            {
                "day": day.isoformat(),
                "in_paise": int(money_in[day]),
                "out_paise": int(money_out[day]),
                "revenue_paise": int(revenue[day]),
                "balance_paise": balance,
            }
        )
    return rows


def pending_requests(tx: Tx, business_id: str) -> list[Row]:
    rows = [
        r for r in tx.find("payment_requests", business_id=business_id) if r["status"] in WAITING
    ]
    return [request_view(tx, r) for r in sorted(rows, key=lambda r: r["created_at"])]


def delegation_view(tx: Tx, delegation: Row, now: datetime) -> Row:
    delegate = tx.get("employees", delegation["delegate_id"])
    plan = tx.get("absence_plans", delegation["plan_id"])
    assert delegate is not None
    assert plan is not None
    supplier_ids = delegations.suppliers_of(tx, delegation["id"])
    suppliers = [tx.get("suppliers", s) for s in supplier_ids]
    return {
        "id": delegation["id"],
        "status": delegation["status"],
        "delegate": {
            "id": delegate["id"],
            "name": delegate["name"],
            "role": delegate["role_title"],
            "phone": delegate["phone"],
        },
        "starts_at": delegation["starts_at"].isoformat(),
        "ends_at": delegation["ends_at"].isoformat(),
        "ended_at": delegation["ended_at"].isoformat() if delegation["ended_at"] else None,
        "end_reason": delegation["end_reason"],
        "destination": plan["destination"],
        "owner_note": delegation["owner_note"],
        "limits": {
            "per_payment": delegation["per_payment_limit_paise"],
            "daily": delegation["daily_limit_paise"],
            "total": delegation["total_limit_paise"],
            "reserve": delegation["reserve_paise"],
        },
        "allowance": delegations.allowance(tx, delegation, now),
        "permissions": delegations.permissions_of(tx, delegation["id"]),
        "supplier_ids": supplier_ids,
        "suppliers": [
            {"id": s["id"], "name": s["name"], "category": s["category"]} for s in suppliers if s
        ],
    }


def owner_home(tx: Tx, analysis: Analysis, days: int = 30) -> Row:
    now, today = analysis.now, analysis.today
    business = analysis.business
    horizon = today + timedelta(days=7)
    outlook = planner.build_outlook(analysis, today, horizon)
    routine = planner.routine_suppliers(analysis)
    cap = planner.recommend_limits(analysis, outlook)["per_payment"].value
    week = []
    for item in outlook.commitments:
        handling, _ = planner.suggest_handling(item, routine, cap)
        week.append({**item.as_dict(), "attention": handling != planner.DELEGATE or item.overdue})
    recent = sorted(
        tx.find("transactions", business_id=business["id"]), key=lambda t: t["occurred_at"]
    )[-8:]
    running = delegations.current(tx, business["id"])
    finished = [
        d
        for d in tx.find("delegations", business_id=business["id"])
        if d["ended_at"] and not d["acknowledged_at"]
    ]
    back = max(finished, key=lambda d: d["ended_at"], default=None)
    open_dues = [r for r in analysis.receivables if r["status"] == "open"]
    return {
        "now": now.isoformat(),
        "business": {"name": business["name"], "location": business["location"]},
        "balance_paise": analysis.balance,
        "today": _today(analysis),
        "week": {
            "items": week,
            "count": len(week),
            "total_paise": sum(c["amount"] for c in week),
            "attention": sum(bool(c["attention"]) for c in week),
        },
        "projection": {
            "in_seven_days_paise": int(outlook.projection.mid[-1]),
            "lowest_paise": outlook.projection.lowest_mid,
            "lowest_day": outlook.projection.lowest_day.isoformat(),
            "reserve_paise": outlook.reserve,
            "risk": outlook.projection.shortfall_risk,
            "timeline": planner.timeline(outlook),
        },
        "history": history(analysis, days),
        "dues": {"count": len(open_dues), "total_paise": sum(r["amount_paise"] for r in open_dues)},
        "requests": pending_requests(tx, business["id"]),
        "recent": [transaction_view(t) for t in reversed(recent)],
        "delegation": delegation_view(tx, running, now) if running else None,
        "welcome_back": back["id"] if back else None,
    }


def briefing_facts(analysis: Analysis) -> Row:
    today = _today(analysis)
    outlook = planner.build_outlook(analysis, analysis.today, analysis.today + timedelta(days=7))
    bills = [c for c in outlook.commitments if c.source == "invoice"] or outlook.commitments
    first = bills[0] if bills else None
    late = next((d for d in outlook.dues if d["overdue"]), None)
    return {
        "collected_today_paise": today["collected_paise"],
        "usual_by_now_paise": today["usual_by_now_paise"],
        "expenses_today_paise": today["expenses_paise"],
        "week_count": len(outlook.commitments),
        "week_total_paise": sum(c.amount for c in outlook.commitments),
        "balance_paise": analysis.balance,
        "lowest_paise": round_to(outlook.projection.lowest_mid, 100),
        "lowest_day": outlook.projection.lowest_day.isoformat(),
        "reserve_paise": outlook.reserve,
        "next_title": first.title if first else None,
        "next_amount_paise": first.amount if first else 0,
        "next_day": first.due_on.isoformat() if first else analysis.today.isoformat(),
        "late_name": late["customer"] if late else None,
        "late_amount_paise": late["amount_paise"] if late else 0,
    }


def _since(delegation: Row) -> datetime:
    since: datetime = delegation["activated_at"] or delegation["starts_at"]
    return since


def expected_until(tx: Tx, analysis: Analysis, delegation: Row, until: datetime) -> list[Row]:
    """Forecast versus actual revenue per day, fairly scaled for days that are only part done."""
    frame = analysis.frame
    since = _since(delegation)
    actual = (
        frame[
            frame["kind"].isin(kinds.REVENUE_KINDS)
            & (frame["occurred_at"] >= since)
            & (frame["occurred_at"] <= until)
        ]
        .groupby("day")["amount"]
        .sum()
    )
    rows = []
    for row in sorted(
        tx.find("forecasts", delegation_id=delegation["id"], kind="revenue"), key=lambda f: f["day"]
    ):
        day: date = row["day"]
        if day > until.date():
            break
        expected = float(row["mid_paise"])
        if day == until.date():
            first = day_share(analysis, since) if day == since.date() else 0.0
            done = day_share(analysis, until)
            expected *= max(0.0, (done - first) / max(0.01, 1 - first))
        rows.append(
            {
                "day": day.isoformat(),
                "expected_paise": round(expected / 100) * 100,
                "actual_paise": int(actual.get(day, 0)),
            }
        )
    return rows


def monitoring(tx: Tx, analysis: Analysis) -> Row | None:
    """Everything an owner on holiday needs, answerable at a glance. None when nobody is away."""
    delegation = delegations.current(tx, analysis.business["id"])
    if delegation is None:
        return None
    now, since = analysis.now, _since(delegation)
    frame = analysis.frame[analysis.frame["occurred_at"] >= since]
    by_day = expected_until(tx, analysis, delegation, now)
    tasks = tx.find("tasks", delegation_id=delegation["id"])
    bills = [t for t in tasks if t["kind"] == "pay_supplier"]
    window = upcoming(analysis, analysis.today, delegation["ends_at"].date())
    blocked = [
        a
        for a in tx.find("audit_logs", delegation_id=delegation["id"])
        if a["outcome"] == "blocked"
    ]
    requests = pending_requests(tx, analysis.business["id"])
    unusual = anomalies(analysis, 45, delegation_id=delegation["id"])
    paid = frame[frame["kind"].isin(kinds.EXPENSE_KINDS) & frame["obligation_id"].notna()]
    status = "needs_you" if requests else "check" if blocked or unusual else "calm"
    return {
        "now": now.isoformat(),
        "status": delegation["status"],
        "health": status,
        "delegation": delegation_view(tx, delegation, now),
        "balance_paise": analysis.balance,
        "revenue_paise": sum(r["actual_paise"] for r in by_day),
        "expected_paise": sum(r["expected_paise"] for r in by_day),
        "by_day": by_day,
        "expenses_paise": int(frame[frame["kind"].isin(kinds.EXPENSE_KINDS)]["amount"].sum()),
        "collected_dues_paise": int(frame[frame["kind"] == kinds.COLLECTION]["amount"].sum()),
        "done_count": len(paid),
        "remaining": [c.as_dict() for c in window],
        "tasks": {"done": sum(t["status"] == "done" for t in bills), "total": len(bills)},
        "requests": requests,
        "unusual": unusual,
        "blocked": [audit_view(b) for b in reversed(blocked[-5:])],
        "timeline": audit_trail(
            tx, analysis.business["id"], delegation_id=delegation["id"], limit=40
        ),
        "never": list(NEVER_GRANTABLE),
    }


def ledger_page(
    tx: Tx,
    business_id: str,
    *,
    direction: str | None,
    kind: str | None,
    query: str,
    offset: int,
    limit: int,
) -> Row:
    scope: dict[str, Any] = {"business_id": business_id}
    if direction:
        scope["direction"] = direction
    if kind:
        scope["kind"] = kind
    rows = tx.find("transactions", **scope)
    if needle := query.strip().lower():
        rows = [
            r
            for r in rows
            if needle in f"{r['counterparty']} {r['narration']} {r['category']}".lower()
        ]
    rows.sort(key=lambda r: r["occurred_at"], reverse=True)
    page = rows[offset : offset + limit]
    return {
        "items": [transaction_view(r) for r in page],
        "total": len(rows),
        "in_paise": sum(r["amount_paise"] for r in rows if r["direction"] == "in"),
        "out_paise": sum(r["amount_paise"] for r in rows if r["direction"] == "out"),
        "next_offset": offset + limit if offset + limit < len(rows) else None,
    }


# -- employee --------------------------------------------------------------------------------------


def task_view(tx: Tx, task: Row, *, invoices: bool) -> Row:
    obligation = tx.get("obligations", task["obligation_id"])
    return {
        "id": task["id"],
        "kind": task["kind"],
        "title": task["title"],
        "amount_paise": task["amount_paise"],
        "due_on": task["due_on"].isoformat(),
        "status": task["status"],
        "needs_approval": task["needs_approval"],
        "supplier_id": task["supplier_id"],
        "obligation_id": task["obligation_id"],
        "receivable_id": task["receivable_id"],
        "exact": bool(obligation and obligation["source"] == "invoice"),
        "invoice_number": obligation["invoice_number"] if obligation and invoices else None,
        "completed_at": task["completed_at"].isoformat() if task["completed_at"] else None,
    }


def employee_home(tx: Tx, actor: Actor, now: datetime) -> Row:
    """Only what the delegation allows. Owner balances, insights and forecasts never appear."""
    business = tx.get("businesses", actor.business_id)
    owner = tx.get(
        "users", tx.find("memberships", business_id=actor.business_id, role="owner")[0]["user_id"]
    )
    assert business is not None
    assert owner is not None
    base: Row = {
        "now": now.isoformat(),
        "business": business["name"],
        "owner": owner["name"],
        "me": actor.name,
        "access": "none",
        "delegation": None,
        "never": list(NEVER_GRANTABLE),
    }
    mine = tx.find("delegations", business_id=actor.business_id, delegate_id=actor.employee_id)
    latest = max(mine, key=lambda d: d["created_at"], default=None)
    if latest is None:
        return base
    base["access"] = latest["status"]
    base["starts_at"] = latest["starts_at"].isoformat()
    base["ended_at"] = latest["ended_at"].isoformat() if latest["ended_at"] else None
    if latest["status"] not in {"active", "paused"}:
        return base

    delegation = (
        delegations.require_active(tx, actor, now) if latest["status"] == "active" else latest
    )
    permissions = delegations.permissions_of(tx, delegation["id"])
    view = delegation_view(tx, delegation, now)
    view.pop("delegate")
    view["limits"].pop("reserve")
    allowance = view["allowance"]
    safe = max(0, business["balance_paise"] - delegation["reserve_paise"])
    if permissions["view_limited_balance"]:
        view["safe_balance_paise"] = min(safe, allowance["left_today_paise"])
    base["delegation"] = view
    if latest["status"] == "paused":
        return base

    tasks = []
    if permissions["view_tasks"]:
        rows = tx.find("tasks", delegation_id=delegation["id"])
        rows.sort(key=lambda t: (t["due_on"], t["kind"] != "pay_supplier", t["title"]))
        tasks = [task_view(tx, t, invoices=permissions["view_assigned_invoices"]) for t in rows]
    requests = sorted(
        tx.find("payment_requests", delegation_id=delegation["id"], requested_by=actor.user_id),
        key=lambda r: r["created_at"],
        reverse=True,
    )
    mine_only = [
        a
        for a in audit_trail(tx, actor.business_id, delegation_id=delegation["id"])
        if a["actor"] == actor.name
    ]
    base |= {
        "tasks": tasks,
        "requests": [
            {k: v for k, v in request_view(tx, r).items() if k != "history"} for r in requests
        ],
        "activity": mine_only[:12],
    }
    return base
