"""Away Mode: understand, plan, edit, confirm, run and return."""

from __future__ import annotations

import hmac
import json
import logging
from collections.abc import Iterator
from typing import Literal

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from humsafar.ai.instruction import Answers, Understanding, understand
from humsafar.ai.narrate import Language
from humsafar.domain.permissions import GRANTABLE, NEVER_GRANTABLE
from humsafar.errors import DomainError, Forbidden, Invalid
from humsafar.runtime import Context, Owner
from humsafar.services import delegations, plans, views
from humsafar.services.common import Row
from humsafar.store.base import Tx

router = APIRouter(prefix="/owner")
log = logging.getLogger("humsafar.away")


class Instruction(BaseModel):
    text: str = Field(min_length=3, max_length=600)
    answers: Answers = Answers()
    language: Language = "en"


class LimitChanges(BaseModel):
    per_payment: int | None = Field(default=None, gt=0, le=50_00_000_00)
    daily: int | None = Field(default=None, gt=0, le=50_00_000_00)
    total: int | None = Field(default=None, gt=0, le=50_00_000_00)
    reserve: int | None = Field(default=None, ge=0, le=50_00_000_00)

    def given(self) -> dict[str, int]:
        return {k: v for k, v in self.model_dump().items() if v is not None}


class PlanChanges(BaseModel):
    limits: LimitChanges | None = None
    permissions: dict[str, bool] | None = None
    supplier_ids: list[str] | None = Field(default=None, max_length=60)
    delegate_id: str | None = Field(default=None, max_length=40)
    owner_note: str | None = Field(default=None, max_length=500)
    handling: dict[str, Literal["delegate", "ask_me", "schedule", "owner"]] | None = None


class Activation(BaseModel):
    demo_pin: str = Field(min_length=4, max_length=4, pattern=r"^\d{4}$")


class AccessChanges(BaseModel):
    limits: LimitChanges | None = None
    permissions: dict[str, bool] | None = None
    supplier_ids: list[str] | None = Field(default=None, max_length=60)


def _understand(ctx: Context, body: Instruction) -> Understanding:
    with ctx.app.store.tx() as tx:
        employees = [
            {
                "id": e["id"],
                "name": e["name"],
                "eligible": bool(e["can_be_delegate"] and e["user_id"]),
            }
            for e in tx.find("employees", business_id=ctx.actor.business_id)
        ]
    key = (
        "heard",
        ctx.actor.business_id,
        ctx.now.date(),
        body.text,
        body.answers.model_dump_json(),
    )
    if key in ctx.app.memo:
        return Understanding.model_validate(ctx.app.memo[key])
    # The network call happens outside any transaction.
    heard = understand(body.text, employees, ctx.now.date(), ctx.app.provider, body.answers)
    if heard.engine["mode"] == "live":
        ctx.app.memo[key] = heard.model_dump()
    return heard


@router.post("/away/understand")
def read_instruction(body: Instruction, ctx: Owner) -> Understanding:
    ctx.limit("ai", 30)
    return _understand(ctx, body)


@router.post("/plans")
def create_plan(body: Instruction, ctx: Owner) -> StreamingResponse:
    """Stream one JSON line per real analysis stage, ending with the plan id."""
    ctx.limit("ai", 30)
    heard = _understand(ctx, body)
    if heard.question:
        raise Invalid(
            "needs_answer",
            "One detail is still missing",
            question=heard.question.model_dump(mode="json"),
        )

    def stream() -> Iterator[str]:
        try:
            for event in plans.build(
                ctx.app.store, ctx.actor, heard, ctx.now, body.language, ctx.app.provider
            ):
                yield json.dumps(event) + "\n"
        except DomainError as error:
            yield (
                json.dumps({"stage": "error", "code": error.code, "message": error.message}) + "\n"
            )
        except Exception:
            log.exception("Plan generation failed")
            yield (
                json.dumps(
                    {
                        "stage": "error",
                        "code": "plan_failed",
                        "message": "The plan could not be prepared",
                    }
                )
                + "\n"
            )

    return StreamingResponse(
        stream(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-cache, no-transform"},
    )


def _plan_view(ctx: Context, tx: Tx, plan: Row) -> Row:
    analysis = ctx.analysis(tx)
    employee = analysis.employees[plan["delegate_id"]]
    score = next(w["params"] for w in plan["warnings"] if w["code"] == "score")
    return {
        "id": plan["id"],
        "status": plan["status"],
        "instruction": plan["instruction"],
        "parsed": plan["parsed"],
        "starts_at": plan["starts_at"].isoformat(),
        "ends_at": plan["ends_at"].isoformat(),
        "destination": plan["destination"],
        "days": (plan["ends_at"].date() - plan["starts_at"].date()).days,
        "owner_note": plan["owner_note"],
        "delegate": {
            "id": employee["id"],
            "name": employee["name"],
            "role": employee["role_title"],
            "phone": employee["phone"],
            "since": employee["joined_on"].isoformat(),
        },
        "limits": plan["limits"],
        "recommended": plan["recommended"],
        "permissions": plan["permissions"],
        "supplier_ids": plan["supplier_ids"],
        "commitments": plan["commitments"],
        "forecast": plan["forecast"],
        "facts": plan["facts"],
        "warnings": [w for w in plan["warnings"] if w["code"] != "score"],
        "score": score,
        "catalogue": {
            "grantable": list(GRANTABLE),
            "never": list(NEVER_GRANTABLE),
            "suppliers": sorted(
                (
                    {"id": s["id"], "name": s["name"], "category": s["category"]}
                    for s in analysis.suppliers.values()
                ),
                key=lambda s: s["name"],
            ),
            "delegates": [
                {"id": e["id"], "name": e["name"], "role": e["role_title"]}
                for e in analysis.employees.values()
                if e["can_be_delegate"] and e["user_id"]
            ],
        },
    }


@router.get("/plans/{plan_id}")
def read_plan(plan_id: str, ctx: Owner) -> Row:
    return ctx.run(lambda tx: _plan_view(ctx, tx, plans.get(tx, ctx.actor.business_id, plan_id)))


@router.get("/plans/{plan_id}/narrative")
def plan_narrative(plan_id: str, ctx: Owner, lang: Language = "en") -> Row:
    analysis = ctx.run(ctx.analysis)
    return plans.narrative_for(
        ctx.app.store, ctx.actor.business_id, plan_id, analysis, lang, ctx.app.provider
    )


@router.patch("/plans/{plan_id}")
def edit_plan(plan_id: str, body: PlanChanges, ctx: Owner) -> Row:
    changes = body.model_dump(exclude_none=True)
    if body.limits:
        changes["limits"] = body.limits.given()
    return ctx.run(
        lambda tx: _plan_view(
            ctx, tx, plans.edit(tx, ctx.actor, plan_id, ctx.now, ctx.analysis(tx), changes)
        )
    )


@router.post("/plans/{plan_id}/activate")
def activate(plan_id: str, body: Activation, ctx: Owner) -> Row:
    ctx.limit("pin", 10)
    # A fixed, published demo PIN. Anything else is refused, so a real PIN is never useful here.
    if not hmac.compare_digest(body.demo_pin, ctx.app.settings.demo_pin):
        raise Forbidden("wrong_demo_pin", "Use the demo PIN shown on this screen")

    def work(tx: Tx) -> Row:
        plan = tx.lock("absence_plans", plan_id)
        plan = plans.get(tx, ctx.actor.business_id, plan["id"] if plan else plan_id)
        row = delegations.activate(tx, ctx.actor, plan, ctx.now)
        return views.delegation_view(tx, row, ctx.now)

    return ctx.run(work)


@router.patch("/delegations/{delegation_id}")
def change_access(delegation_id: str, body: AccessChanges, ctx: Owner) -> Row:
    return ctx.run(
        lambda tx: views.delegation_view(
            tx,
            delegations.change(
                tx,
                ctx.actor,
                delegation_id,
                ctx.now,
                limits=body.limits.given() if body.limits else None,
                permissions=body.permissions,
                supplier_ids=body.supplier_ids,
            ),
            ctx.now,
        )
    )


@router.post("/delegations/{delegation_id}/{action}")
def control(
    delegation_id: str, action: Literal["pause", "resume", "revoke", "return"], ctx: Owner
) -> Row:
    def work(tx: Tx) -> Row:
        if action in {"pause", "resume"}:
            row = delegations.pause(tx, ctx.actor, delegation_id, ctx.now, paused=action == "pause")
        else:
            reason = "revoked" if action == "revoke" else "returned"
            row = delegations.finish(tx, ctx.actor, delegation_id, ctx.now, reason=reason)
        return {
            "id": row["id"],
            "status": row["status"],
            "has_report": row["activated_at"] is not None,
        }

    return ctx.run(work)
