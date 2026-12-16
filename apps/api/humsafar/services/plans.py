"""Absence plans: drafted by the intelligence layer, edited by the owner, validated by rules."""

from __future__ import annotations

import time
from collections.abc import Iterator
from dataclasses import asdict
from datetime import datetime
from typing import Any

from humsafar.ai import narrate as narration
from humsafar.ai.instruction import Understanding
from humsafar.ai.narrate import Language
from humsafar.ai.provider import Provider
from humsafar.clock import at
from humsafar.domain import kinds
from humsafar.domain.permissions import clean_permissions, default_permissions
from humsafar.errors import Conflict, Invalid, NotFound
from humsafar.intelligence import planner
from humsafar.intelligence.context import Analysis, analyse
from humsafar.intelligence.planner import Outlook, Recommendation
from humsafar.money import round_to
from humsafar.services import delegations, memory
from humsafar.services.common import Actor, Row, audit
from humsafar.store.base import Store, Tx, new_id

Event = dict[str, Any]


def build(
    store: Store,
    actor: Actor,
    heard: Understanding,
    now: datetime,
    language: Language,
    provider: Provider | None,
) -> Iterator[Event]:
    """Draft a plan, yielding one event as each real stage starts and finishes."""
    assert heard.start_date
    assert heard.duration_days
    assert heard.delegate_id
    clock = time.perf_counter()

    def done(stage: str, **params: Any) -> Event:
        nonlocal clock
        elapsed, clock = time.perf_counter() - clock, time.perf_counter()
        return {"stage": stage, "status": "done", "ms": round(elapsed * 1000), "params": params}

    def running(stage: str) -> Event:
        return {"stage": stage, "status": "running"}

    yield running("history")
    with store.tx() as tx:
        if delegations.current(tx, actor.business_id):
            raise Conflict("already_away", "Another handover is already running")
        business = tx.get("businesses", actor.business_id)
        assert business is not None
        analysis = analyse(tx, business, now)
    yield done(
        "history",
        records=len(analysis.frame),
        days=(analysis.today - business["records_from"]).days,
    )

    yield running("commitments")
    start = heard.start_date
    starts_at = now if start == analysis.today else at(start, 7)
    ends_at = planner.ends_at_for(at(start, 9), heard.duration_days)
    outlook = planner.build_outlook(analysis, start, ends_at.date())
    yield done(
        "commitments",
        patterns=len(analysis.patterns),
        count=len(outlook.commitments),
        total_paise=sum(c.amount for c in outlook.commitments),
    )

    yield running("liquidity")
    yield done(
        "liquidity",
        lowest_paise=outlook.projection.lowest_mid,
        day=outlook.projection.lowest_day.isoformat(),
        error=round(analysis.sales.mape * 100),
        risk=outlook.projection.shortfall_risk,
    )

    yield running("permissions")
    recommended = _apply_owner_caps(planner.recommend_limits(analysis, outlook), heard)
    routine = planner.routine_suppliers(analysis)
    per_payment = recommended["per_payment"].value
    commitments = []
    for item in outlook.commitments:
        handling, reason = planner.suggest_handling(item, routine, per_payment)
        commitments.append({**item.as_dict(), "handling": handling, "reason_key": reason})
    yield done(
        "permissions",
        suppliers=len(routine),
        per_payment_paise=per_payment,
        daily_paise=recommended["daily"].value,
    )

    yield running("handover")
    plan: Row = {
        "id": new_id("pln"),
        "business_id": actor.business_id,
        "created_by": actor.user_id,
        "status": "draft",
        "instruction": heard.text,
        "parsed": heard.model_dump(mode="json"),
        "delegate_id": heard.delegate_id,
        "starts_at": starts_at,
        "ends_at": ends_at,
        "destination": heard.destination,
        "owner_note": ". ".join(heard.restrictions),
        "limits": {k: recommended[k].value for k in ("per_payment", "daily", "total", "reserve")},
        "recommended": {k: asdict(v) for k, v in recommended.items()},
        "permissions": default_permissions(),
        "supplier_ids": routine,
        "commitments": commitments,
        "forecast": {
            "timeline": planner.timeline(outlook),
            "model": analysis.sales.model,
            "error": analysis.sales.mape,
            "risk": outlook.projection.shortfall_risk,
            "lowest_paise": outlook.projection.lowest_mid,
            "lowest_day": outlook.projection.lowest_day.isoformat(),
            "lowest_low_paise": outlook.projection.lowest_low,
        },
        "facts": {
            "dues": outlook.dues,
            "revenue_paise": outlook.revenue,
            "cash_in_paise": outlook.cash_in,
            "cash_out_paise": outlook.cash_out,
            "opening_paise": outlook.opening,
        },
        "created_at": now,
        "updated_at": now,
    }
    plan["warnings"] = review(analysis, outlook, plan)
    narrative, engine = narration.narrate(
        "handover", handover_facts(analysis, plan), language, provider
    )
    plan["narrative"] = {language: {**narrative.model_dump(), "engine": engine.as_dict()}}
    with store.tx() as tx:
        for old in tx.find("absence_plans", business_id=actor.business_id, status="draft"):
            tx.update("absence_plans", old["id"], status="discarded", updated_at=now)
        tx.insert("absence_plans", plan)
        for advice in recommended.values():
            tx.insert(
                "ai_recommendations",
                {
                    "id": new_id("rec"),
                    "business_id": actor.business_id,
                    "plan_id": plan["id"],
                    "kind": advice.kind,
                    "value": advice.value,
                    "reason_key": advice.reason_key,
                    "params": advice.params,
                    "confidence": advice.confidence,
                    "evidence_ids": advice.evidence,
                    "engine": {"mode": "analytics"},
                    "created_at": now,
                },
            )
        memory.refresh(tx, analysis)
        audit(
            tx,
            actor,
            now,
            "plan_drafted",
            entity_type="plan",
            entity_id=plan["id"],
            days=heard.duration_days,
            name=heard.delegate_name,
        )
    yield done("handover", engine=engine.as_dict())
    yield {"stage": "ready", "status": "done", "plan_id": plan["id"]}


def _apply_owner_caps(
    found: dict[str, Recommendation], heard: Understanding
) -> dict[str, Recommendation]:
    """A limit the owner said out loud always beats the statistics."""
    result = dict(found)

    def cap(key: str, value: int) -> None:
        result[key] = Recommendation(
            key, value, "why.ownerCap", {"suggested": found[key].value}, 1.0
        )

    if heard.daily_cap_rupees:
        cap("daily", heard.daily_cap_rupees * 100)
    if heard.per_payment_cap_rupees:
        cap("per_payment", heard.per_payment_cap_rupees * 100)
    single, daily = result["per_payment"].value, result["daily"].value
    if single > daily:
        # Respect whichever number the owner actually said.
        if heard.daily_cap_rupees:
            cap("per_payment", daily)
        else:
            cap("daily", single)
    if result["daily"].value > result["total"].value:
        cap("total", result["daily"].value)
    return result


def review(analysis: Analysis, outlook: Outlook, plan: Row) -> list[Row]:
    """Validate the plan against business rules and collect what the owner should know."""
    limits, recommended = plan["limits"], plan["recommended"]
    commitments, permissions = plan["commitments"], plan["permissions"]
    notes: list[Row] = []

    def warn(code: str, severity: str = "warning", **params: Any) -> None:
        notes.append({"code": code, "severity": severity, "params": params})

    projection = outlook.projection
    if projection.lowest_mid < limits["reserve"]:
        warn(
            "warn.belowReserve",
            "critical",
            lowest=projection.lowest_mid,
            reserve=limits["reserve"],
            day=projection.lowest_day.isoformat(),
        )
    elif projection.shortfall_risk >= 0.15:
        warn(
            "warn.shortfallRisk",
            risk=round(projection.shortfall_risk * 100),
            day=projection.lowest_day.isoformat(),
        )
    for key in ("per_payment", "daily"):
        if limits[key] > 1.5 * recommended[key]["value"]:
            warn("warn.limitHigh", limit=limits[key], suggested=recommended[key]["value"])
    available = outlook.opening + outlook.cash_in - limits["reserve"]
    if limits["total"] > available:
        warn("warn.totalOverCash", total=limits["total"], available=max(0, available))

    by = {name: [c for c in commitments if c["handling"] == name] for name in planner.HANDLINGS}
    if by["owner"]:
        warn("warn.unassigned", count=len(by["owner"]), title=by["owner"][0]["title"])
    if by["delegate"] and not permissions["pay_approved_suppliers"]:
        warn("warn.cannotPay", "critical")
    if by["ask_me"] and not permissions["request_exception"]:
        warn("warn.cannotAsk")
    tight = [c for c in by["delegate"] if c["amount"] > limits["per_payment"]]
    if tight:
        warn("warn.limitTooLow", title=tight[0]["title"], amount=tight[0]["amount"])
    if outlook.days > 14:
        warn("warn.longForecast", "info", days=outlook.days)
    shaky = [c for c in commitments if c["confidence"] < 0.7]
    if shaky:
        warn(
            "warn.unsure",
            "info",
            title=shaky[0]["title"],
            confidence=round(shaky[0]["confidence"] * 100),
        )

    factors = planner.continuity_score(
        analysis,
        outlook,
        {c["key"]: c["handling"] for c in commitments},
        limits,
        analysis.employees.get(plan["delegate_id"]),
    )
    score = sum(f.points for f in factors)
    notes.append(
        {
            "code": "score",
            "severity": "info",
            "params": {
                "score": score,
                "band": planner.band(score),
                "factors": [asdict(f) for f in factors],
            },
        }
    )
    return notes


def handover_facts(analysis: Analysis, plan: Row) -> Row:
    by = {
        name: [c for c in plan["commitments"] if c["handling"] == name]
        for name in planner.HANDLINGS
    }
    largest = max(by["ask_me"], key=lambda c: c["amount"], default=None)
    return {
        "delegate": analysis.employees[plan["delegate_id"]]["name"],
        "days": (plan["ends_at"].date() - plan["starts_at"].date()).days,
        "back_on": plan["ends_at"].date().isoformat(),
        "destination": plan["destination"],
        "per_payment_limit_paise": plan["limits"]["per_payment"],
        "daily_limit_paise": plan["limits"]["daily"],
        "reserve_paise": plan["limits"]["reserve"],
        "expected_revenue_paise": plan["facts"]["revenue_paise"],
        "delegate_count": len(by["delegate"]),
        "ask_count": len(by["ask_me"]),
        "schedule_count": len(by["schedule"]),
        "owner_count": len(by["owner"]),
        "largest_ask_title": largest["title"] if largest else None,
        "largest_ask_paise": largest["amount"] if largest else 0,
        "lowest_paise": round_to(plan["forecast"]["lowest_paise"], 100),
        "lowest_day": plan["forecast"]["lowest_day"],
    }


def get(tx: Tx, business_id: str, plan_id: str) -> Row:
    plan = tx.get("absence_plans", plan_id)
    if plan is None or plan["business_id"] != business_id:
        raise NotFound("unknown_plan", "That plan was not found")
    return plan


def edit(
    tx: Tx, actor: Actor, plan_id: str, now: datetime, analysis: Analysis, changes: dict[str, Any]
) -> Row:
    """Apply owner edits, then re-run every rule. Unsafe permissions are refused outright."""
    tx.lock("absence_plans", plan_id)
    plan = dict(get(tx, actor.business_id, plan_id))
    if plan["status"] != "draft":
        raise Conflict("plan_not_draft", "This plan can no longer be edited")
    if limits := changes.get("limits"):
        plan["limits"] = {**plan["limits"], **limits}
        delegations.check_limits(plan["limits"])
    if (permissions := changes.get("permissions")) is not None:
        clean, refused = clean_permissions({**plan["permissions"], **permissions})
        if refused:
            raise Invalid("never_grantable", "This access can never be given", actions=refused)
        plan["permissions"] = clean
    if (suppliers := changes.get("supplier_ids")) is not None:
        if not set(suppliers) <= set(analysis.suppliers):
            raise Invalid("unknown_supplier", "One of those suppliers does not exist")
        plan["supplier_ids"] = list(dict.fromkeys(suppliers))
    if delegate_id := changes.get("delegate_id"):
        employee = analysis.employees.get(delegate_id)
        if employee is None or not employee["can_be_delegate"]:
            raise Invalid("not_eligible", "This employee cannot take responsibility")
        plan["delegate_id"] = delegate_id
    if (note := changes.get("owner_note")) is not None:
        plan["owner_note"] = note.strip()[:500]
    if handling := changes.get("handling"):
        plan["commitments"] = [_rehandle(c, handling.get(c["key"])) for c in plan["commitments"]]
    # Routine handling needs an approved supplier. Anything else falls back to asking the owner.
    plan["commitments"] = [
        {**c, "handling": planner.ASK_ME, "reason_key": "handle.notApproved"}
        if c["handling"] == planner.DELEGATE and c["supplier_id"] not in plan["supplier_ids"]
        else c
        for c in plan["commitments"]
    ]
    outlook = planner.build_outlook(
        analysis, max(plan["starts_at"].date(), analysis.today), plan["ends_at"].date()
    )
    plan["warnings"] = review(analysis, outlook, plan)
    if {"limits", "handling", "supplier_ids", "delegate_id"} & {
        k for k, v in changes.items() if v is not None
    }:
        plan["narrative"] = {}  # The words described the old numbers.
    fields = (
        "limits",
        "permissions",
        "supplier_ids",
        "delegate_id",
        "owner_note",
        "commitments",
        "warnings",
        "narrative",
    )
    return tx.update("absence_plans", plan_id, updated_at=now, **{f: plan[f] for f in fields})


def _rehandle(item: Row, wanted: str | None) -> Row:
    if wanted is None or wanted == item["handling"]:
        return item
    if wanted not in planner.HANDLINGS:
        raise Invalid("bad_handling", "Unknown way to handle a payment")
    if wanted == planner.DELEGATE and item["kind"] != kinds.SUPPLIER_PAYMENT:
        raise Invalid("owner_only_payment", "Salaries, rent and bills need your approval")
    return {**item, "handling": wanted, "reason_key": "handle.owner"}


def narrative_for(
    store: Store,
    business_id: str,
    plan_id: str,
    analysis: Analysis,
    language: Language,
    provider: Provider | None,
) -> Row:
    """Explain the plan in the requested language, writing it once and reusing it."""
    with store.tx() as tx:
        plan = get(tx, business_id, plan_id)
    if cached := (plan["narrative"] or {}).get(language):
        return dict(cached)
    narrative, engine = narration.narrate(
        "handover", handover_facts(analysis, plan), language, provider
    )
    result = {**narrative.model_dump(), "engine": engine.as_dict()}
    if provider and engine.mode != "live":
        return result  # The model was busy. Ask it again next time instead of keeping this text.
    with store.tx() as tx:
        fresh = get(tx, business_id, plan_id)
        if fresh["updated_at"] == plan["updated_at"]:
            tx.update(
                "absence_plans", plan_id, narrative={**(fresh["narrative"] or {}), language: result}
            )
    return result


def simulate(
    analysis: Analysis, start: datetime, end: datetime, delegate_id: str | None = None
) -> Row:
    """What happens if the owner takes these days off, with nothing prepared yet."""
    if end.date() <= start.date():
        raise Invalid("bad_range", "The return date must be after the first day away")
    if start.date() < analysis.today:
        raise Invalid("bad_range", "The first day away cannot be in the past")
    if (end.date() - analysis.today).days > 70:
        raise Invalid("too_far", "Choose dates within the next ten weeks")
    outlook = planner.build_outlook(analysis, start.date(), end.date())
    limits = {k: v.value for k, v in planner.recommend_limits(analysis, outlook).items()}
    routine = planner.routine_suppliers(analysis)
    delegate = analysis.employees.get(delegate_id or "") or planner.best_delegate(analysis)
    # As things stand, salaries, rent and bills have nobody authorised to pay them.
    prepared = {
        c.key: planner.suggest_handling(c, routine, limits["per_payment"])[0]
        for c in outlook.commitments
    }
    unprepared = {k: planner.OWNER if v == planner.SCHEDULE else v for k, v in prepared.items()}
    before = planner.continuity_score(analysis, outlook, unprepared, limits, delegate)
    after = planner.continuity_score(analysis, outlook, prepared, limits, delegate)
    score, improved = sum(f.points for f in before), sum(f.points for f in after)
    p = outlook.projection
    booked = [c for c in outlook.commitments if prepared[c.key] == planner.SCHEDULE]
    asks = [c for c in outlook.commitments if prepared[c.key] == planner.ASK_ME]
    return {
        "start": start.date().isoformat(),
        "end": end.date().isoformat(),
        "days": outlook.days,
        "delegate": {"id": delegate["id"], "name": delegate["name"]} if delegate else None,
        "opening_paise": outlook.opening,
        "revenue_paise": outlook.revenue,
        "cash_in_paise": outlook.cash_in,
        "cash_out_paise": outlook.cash_out,
        "reserve_paise": outlook.reserve,
        "lowest_paise": p.lowest_mid,
        "lowest_low_paise": p.lowest_low,
        "lowest_day": p.lowest_day.isoformat(),
        "shortfall_risk": p.shortfall_risk,
        "timeline": planner.timeline(outlook),
        "commitments": [
            {**c.as_dict(), "handling": unprepared[c.key]} for c in outlook.commitments
        ],
        "approvals": len(asks),
        "unassigned": len(booked),
        "dues": outlook.dues,
        "score": score,
        "band": planner.band(score),
        "score_if_prepared": improved,
        "factors": [asdict(f) for f in before],
        "advice": _advice(outlook, booked, asks),
        "model": {
            "name": analysis.sales.model,
            "error": analysis.sales.mape,
            "baseline_error": analysis.sales.baseline_mape,
            "history_days": analysis.sales.history_days,
        },
    }


def _advice(outlook: Outlook, booked: list[Any], asks: list[Any]) -> list[Row]:
    p = outlook.projection
    advice: list[Row] = []

    def add(code: str, **params: Any) -> None:
        advice.append({"code": code, "params": params})

    if booked:
        add(
            "advice.schedule",
            count=len(booked),
            amount=sum(c.amount for c in booked),
            title=booked[0].title,
        )
    short = max(outlook.reserve - p.lowest_mid, outlook.reserve - p.lowest_low)
    if short > 0 and p.shortfall_risk >= 0.1:
        add("advice.cash", amount=-(-short // 50_000) * 50_000, day=p.lowest_day.isoformat())
    if asks:
        big = max(asks, key=lambda c: c.amount)
        add("advice.prepay", title=big.title, amount=big.amount, day=big.due_on.isoformat())
    overdue = [d for d in outlook.dues if d["overdue"]]
    if overdue:
        add(
            "advice.collect",
            name=overdue[0]["customer"],
            count=len(overdue),
            amount=sum(d["amount_paise"] for d in overdue),
        )
    if outlook.days > 14:
        add("advice.checkIn", days=outlook.days)
    return advice
