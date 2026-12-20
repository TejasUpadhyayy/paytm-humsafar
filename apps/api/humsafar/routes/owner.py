"""Owner-only routes outside the Away Mode flow."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Response
from pydantic import BaseModel, Field

from humsafar.ai.narrate import narrate
from humsafar.clock import at
from humsafar.domain.permissions import GRANTABLE, NEVER_GRANTABLE
from humsafar.errors import Invalid
from humsafar.intelligence.insights import anomalies
from humsafar.languages import Language
from humsafar.runtime import Context, Owner
from humsafar.services import memory, payments, plans, reports, views
from humsafar.services.common import Row
from humsafar.store.base import Tx

router = APIRouter(prefix="/owner")


class Decision(BaseModel):
    decision: Literal["approve", "reject", "clarify"]
    note: str = Field(default="", max_length=280)


class Correction(BaseModel):
    key: str = Field(max_length=120)
    action: Literal["confirm", "edit", "dismiss", "restore"]
    amount_paise: int | None = Field(default=None, gt=0, le=50_00_000_00)
    weekdays: list[Annotated[int, Field(ge=0, le=6)]] | None = Field(default=None, max_length=7)
    day: int | None = Field(default=None, ge=1, le=31)
    every_days: int | None = Field(default=None, ge=2, le=120)
    note: str = Field(default="", max_length=200)


@router.get("/home")
def home(ctx: Owner, days: Annotated[int, Query(ge=7, le=90)] = 30) -> Row:
    return ctx.run(lambda tx: views.owner_home(tx, ctx.analysis(tx), days))


@router.get("/briefing")
def briefing(ctx: Owner, lang: Language = "en") -> Row:
    key = ("briefing", ctx.actor.business_id, ctx.now.date(), ctx.now.hour, lang)
    facts = ctx.run(lambda tx: views.briefing_facts(ctx.analysis(tx)))
    if ctx.app.provider and key in ctx.app.memo:
        return dict(ctx.app.memo[key])
    narrative, engine = narrate("briefing", facts, lang, ctx.app.provider)
    result = {**narrative.model_dump(), "engine": engine.as_dict(), "as_of": ctx.now.isoformat()}
    if engine.mode == "live":
        ctx.app.memo[key] = result
    return result


@router.get("/monitoring")
def monitoring(ctx: Owner) -> Row | None:
    return ctx.run(lambda tx: views.monitoring(tx, ctx.analysis(tx)))


@router.get("/ledger")
def ledger(
    ctx: Owner,
    direction: Literal["in", "out"] | None = None,
    kind: str | None = None,
    q: Annotated[str, Query(max_length=60)] = "",
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 40,
) -> Row:
    return ctx.run(
        lambda tx: views.ledger_page(
            tx,
            ctx.actor.business_id,
            direction=direction,
            kind=kind,
            query=q,
            offset=offset,
            limit=limit,
        )
    )


@router.get("/activity")
def activity(ctx: Owner) -> Row:
    return ctx.run(
        lambda tx: {
            "items": views.audit_trail(tx, ctx.actor.business_id),
            "unusual": anomalies(ctx.analysis(tx)),
        }
    )


@router.get("/team")
def team(ctx: Owner) -> Row:
    def work(tx: Tx) -> Row:
        analysis = ctx.analysis(tx)
        return {
            "employees": [
                {
                    "id": e["id"],
                    "name": e["name"],
                    "role": e["role_title"],
                    "eligible": bool(e["can_be_delegate"] and e["user_id"]),
                    "since": e["joined_on"].isoformat(),
                }
                for e in analysis.employees.values()
            ],
            "suppliers": sorted(
                (
                    {
                        "id": s["id"],
                        "name": s["name"],
                        "category": s["category"],
                        "critical": s["is_critical"],
                    }
                    for s in analysis.suppliers.values()
                ),
                key=lambda s: s["name"],
            ),
            "grantable": list(GRANTABLE),
            "never": list(NEVER_GRANTABLE),
        }

    return ctx.run(work)


@router.get("/memory")
def business_memory(ctx: Owner) -> Row:
    return ctx.run(lambda tx: memory.overview(tx, ctx.analysis(tx)))


@router.post("/memory")
def correct_memory(body: Correction, ctx: Owner) -> Row:
    changes: dict[str, Any] = {
        k: v
        for k, v in body.model_dump(
            include={"amount_paise", "weekdays", "day", "every_days"}
        ).items()
        if v is not None
    }
    if body.action == "edit" and not changes:
        raise Invalid("bad_correction", "Change at least one detail")

    def work(tx: Tx) -> Row:
        memory.correct(
            tx,
            ctx.actor,
            ctx.analysis(tx),
            ctx.now,
            body.key,
            body.action,
            changes if body.action == "edit" else {},
            body.note,
        )
        return {"ok": True}

    return ctx.run(work)


@router.get("/evidence")
def evidence(ctx: Owner, ids: Annotated[str, Query(max_length=600)]) -> Row:
    return ctx.run(
        lambda tx: {
            "items": [
                views.transaction_view(r)
                for r in memory.evidence(tx, ctx.actor.business_id, ids.split(","))
            ]
        }
    )


@router.get("/simulate")
def simulate(
    ctx: Owner,
    start: date | None = None,
    days: Annotated[int, Query(ge=1, le=60)] = 7,
    end: date | None = None,
) -> Row:
    first = start or ctx.now.date()
    last = end or first + timedelta(days=days)
    return ctx.run(lambda tx: plans.simulate(ctx.analysis(tx), at(first, 9), at(last, 9)))


@router.get("/requests")
def requests(ctx: Owner) -> Row:
    def work(tx: Tx) -> Row:
        rows = sorted(
            tx.find("payment_requests", business_id=ctx.actor.business_id),
            key=lambda r: r["created_at"],
            reverse=True,
        )
        asked = [r for r in rows if r["reasons"]]
        return {
            "pending": [
                views.request_view(tx, r) for r in asked if r["status"] in payments.WAITING
            ],
            "decided": [
                views.request_view(tx, r) for r in asked if r["status"] not in payments.WAITING
            ][:20],
        }

    return ctx.run(work)


@router.post("/requests/{request_id}/decide")
def decide(request_id: str, body: Decision, ctx: Owner) -> Row:
    return ctx.run(
        lambda tx: views.request_view(
            tx,
            payments.decide(
                tx, ctx.actor, request_id, ctx.now, decision=body.decision, note=body.note
            ),
        )
    )


@router.post("/obligations/{obligation_id}/pay")
def pay(obligation_id: str, ctx: Owner) -> Row:
    ctx.limit("owner-pay", 20)
    return ctx.run(
        lambda tx: views.transaction_view(payments.owner_pay(tx, ctx.actor, obligation_id, ctx.now))
    )


# -- Welcome Back ----------------------------------------------------------------------------------


def _report(ctx: Context, delegation_id: str) -> Row:
    return ctx.run(lambda tx: reports.build(tx, ctx.analysis(tx), delegation_id))


def _summary(ctx: Context, report: Row, lang: Language) -> Row:
    facts = reports.summary_facts(report)
    key = ("summary", report["delegation"]["id"], lang, repr(sorted(facts.items(), key=str)))
    if key in ctx.app.memo:
        return dict(ctx.app.memo[key])
    narrative, engine = narrate("summary", facts, lang, ctx.app.provider)
    result = {**narrative.model_dump(), "engine": engine.as_dict()}
    if engine.mode == "live":  # After a busy moment the next visit asks the model again.
        ctx.app.memo[key] = result
    return dict(result)


@router.get("/reports/{delegation_id}")
def report(delegation_id: str, ctx: Owner) -> Row:
    return _report(ctx, delegation_id)


@router.get("/reports/{delegation_id}/summary")
def report_summary(delegation_id: str, ctx: Owner, lang: Language = "en") -> Row:
    return _summary(ctx, _report(ctx, delegation_id), lang)


@router.get("/reports/{delegation_id}/pdf")
def report_pdf(delegation_id: str, ctx: Owner, lang: Language = "en") -> Response:
    data = _report(ctx, delegation_id)
    business = ctx.run(ctx.business)
    pdf = reports.to_pdf(data, _summary(ctx, data, lang), business, lang)
    name = f"humsafar-report-{data['until'][:10]}.pdf"
    return Response(
        pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{name}"',
            "Cache-Control": "no-store",
        },
    )


@router.post("/reports/{delegation_id}/acknowledge")
def acknowledge(delegation_id: str, ctx: Owner) -> Row:
    _report(ctx, delegation_id)
    ctx.run(lambda tx: tx.update("delegations", delegation_id, acknowledged_at=ctx.now))
    return {"ok": True}
