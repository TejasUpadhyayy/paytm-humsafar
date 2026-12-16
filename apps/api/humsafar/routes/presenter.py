"""Presenter-only demo controls. Owner and employee sessions are refused by role."""

from __future__ import annotations

from datetime import timedelta
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field

from humsafar.clock import at, business_now
from humsafar.errors import Conflict, NotFound
from humsafar.runtime import Context, Presenter
from humsafar.seed.loader import anchor_date, load
from humsafar.services import delegations, memory, views
from humsafar.services.common import Row, emit
from humsafar.services.simulator import Simulator
from humsafar.store.base import Tx

router = APIRouter(prefix="/demo")


class Advance(BaseModel):
    to: Literal["hours", "next_day", "days", "start", "end"]
    amount: int = Field(default=1, ge=1, le=14)


class Trigger(BaseModel):
    event: Literal[
        "customers", "routine_payment", "large_payment", "expense", "restricted", "low_balance"
    ]


def _simulator(ctx: Context) -> Simulator:
    if ctx.app.settings.mode != "demo" and not ctx.app.settings.demo_login:
        raise NotFound("demo_off", "Demo controls are turned off")
    return Simulator(ctx.app.store, ctx.actor.business_id, ctx.app.settings.seed)


@router.get("/state")
def state(ctx: Presenter) -> Row:
    def work(tx: Tx) -> Row:
        business = ctx.business(tx)
        running = delegations.current(tx, business["id"])
        started = [
            d for d in tx.find("delegations", business_id=business["id"]) if d["activated_at"]
        ]
        latest = max(started, key=lambda d: d["activated_at"], default=None)
        trail = (
            tx.find("audit_logs", business_id=business["id"], delegation_id=latest["id"])
            if latest
            else []
        )
        return {
            "latest": {"id": latest["id"], "status": latest["status"]} if latest else None,
            "seen": sorted({entry["action"] for entry in trail}),
            "now": ctx.now.isoformat(),
            "balance_paise": business["balance_paise"],
            "records": len(tx.find("transactions", business_id=business["id"])),
            "delegation": views.delegation_view(tx, running, ctx.now) if running else None,
            "pending": len(views.pending_requests(tx, business["id"])),
            "ai": {"provider": ctx.app.provider.name, "model": ctx.app.provider.model}
            if ctx.app.provider
            else None,
            "timeline": views.audit_trail(tx, business["id"], limit=14),
        }

    return ctx.run(work)


@router.post("/reset")
def reset(ctx: Presenter) -> Row:
    """Back to the first morning: original records, no handover, nothing pending."""

    def work(tx: Tx) -> Row:
        business = load(tx, ctx.app.settings.seed, anchor_date(ctx.app.settings.demo_date))
        emit(tx, business["id"], "demo.reset", business_now(business["clock_offset_seconds"]))
        return {"ok": True, "balance_paise": business["balance_paise"]}

    result = ctx.run(work)
    ctx.app.memo.clear()
    ctx.app.analyses.clear()
    return result


@router.post("/advance")
def advance(body: Advance, ctx: Presenter) -> Row:
    simulator = _simulator(ctx)
    now = ctx.now
    with ctx.app.store.tx() as tx:
        running = delegations.current(tx, ctx.actor.business_id)
    if body.to == "hours":
        target = now + timedelta(hours=body.amount)
    elif body.to == "next_day":
        target = at(now.date() + timedelta(days=1), 9, 30)
    elif body.to == "days":
        target = now + timedelta(days=body.amount)
    elif running is None:
        raise Conflict("not_away", "Start Away Mode first")
    elif body.to == "start":
        if running["starts_at"] <= now:
            raise Conflict("already_started", "The handover has already started")
        target = running["starts_at"] + timedelta(hours=2)
    else:
        target = running["ends_at"] + timedelta(minutes=2)
    counts = simulator.advance(now, target)
    with ctx.app.store.tx() as tx:
        business = ctx.business(tx)
        memory.refresh(tx, ctx.app.analyses.get(tx, business, target))
    return {"now": target.isoformat(), **counts}


@router.post("/trigger")
def trigger(body: Trigger, ctx: Presenter) -> Row:
    simulator = _simulator(ctx)
    if body.event == "customers":
        return {"amount_paise": simulator.customers(ctx.now)}
    if body.event == "restricted":
        return simulator.restricted_attempt(ctx.now)
    if body.event == "low_balance":
        return {"amount_paise": simulator.low_balance(ctx.now)["amount_paise"]}
    if body.event == "expense":
        return {"amount_paise": simulator.unexpected_expense(ctx.now)["amount_paise"]}
    row = simulator.supplier_payment(ctx.now, large=body.event == "large_payment")
    return {"amount_paise": row["amount_paise"], "status": row["status"]}


@router.post("/end-away")
def end_away(ctx: Presenter) -> Row:
    simulator = _simulator(ctx)

    def work(tx: Tx) -> Row:
        running = delegations.current(tx, ctx.actor.business_id)
        if running is None:
            raise Conflict("not_away", "Away Mode is not running")
        row = delegations.finish(tx, simulator.owner(tx), running["id"], ctx.now, reason="returned")
        return {"id": row["id"], "status": row["status"]}

    return ctx.run(work)
