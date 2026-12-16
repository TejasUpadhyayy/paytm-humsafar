"""Employee routes. Each one checks the live delegation, not what the screen happened to show."""

from __future__ import annotations

import base64
import binascii
from typing import Literal

from fastapi import APIRouter, Response
from pydantic import BaseModel, Field

from humsafar.domain.permissions import NEVER_GRANTABLE
from humsafar.errors import Forbidden, Invalid, NotFound
from humsafar.runtime import Employee
from humsafar.services import delegations, payments, views
from humsafar.services.common import Row, audit, emit
from humsafar.store.base import Tx, new_id

router = APIRouter(prefix="/employee")


class Payment(BaseModel):
    amount_paise: int = Field(gt=0, le=50_00_000_00)
    idempotency_key: str = Field(min_length=8, max_length=80)
    supplier_id: str | None = Field(default=None, max_length=40)
    beneficiary: str | None = Field(default=None, max_length=80)
    obligation_id: str | None = Field(default=None, max_length=60)
    method: Literal["upi", "cash", "bank"] = "upi"
    note: str = Field(default="", max_length=280)
    ask_owner: bool = False


class Expense(BaseModel):
    amount_paise: int = Field(gt=0, le=50_00_000_00)
    note: str = Field(min_length=3, max_length=120)
    method: Literal["upi", "cash"] = "cash"


class Collection(BaseModel):
    receivable_id: str = Field(max_length=60)
    method: Literal["upi", "cash"] = "upi"


class Reply(BaseModel):
    text: str = Field(min_length=1, max_length=280)


class Receipt(BaseModel):
    file_name: str = Field(min_length=1, max_length=120)
    mime_type: Literal["image/jpeg", "image/png", "image/webp", "application/pdf"]
    content_base64: str = Field(max_length=2_800_000)
    task_id: str | None = Field(default=None, max_length=40)
    note: str = Field(default="", max_length=200)


@router.get("/home")
def home(ctx: Employee) -> Row:
    return ctx.run(lambda tx: views.employee_home(tx, ctx.actor, ctx.now))


@router.post("/payments", status_code=201)
def pay(body: Payment, ctx: Employee, response: Response) -> Row:
    ctx.limit("pay", 30)

    def work(tx: Tx) -> tuple[Row, bool]:
        row, created = payments.submit(tx, ctx.actor, ctx.now, **body.model_dump())
        view = views.request_view(tx, row)
        view.pop("history")  # What the owner usually pays is owner-only context.
        return view, created

    view, created = ctx.run(work)
    if not created:
        response.status_code = 200
    elif view["status"] == "pending":
        response.status_code = 202
    return view


@router.post("/expenses", status_code=201)
def expense(body: Expense, ctx: Employee) -> Row:
    ctx.limit("expense", 30)
    return ctx.run(
        lambda tx: views.transaction_view(
            payments.record_expense(tx, ctx.actor, ctx.now, **body.model_dump())
        )
    )


@router.post("/collections", status_code=201)
def collect(body: Collection, ctx: Employee) -> Row:
    return ctx.run(
        lambda tx: views.transaction_view(
            payments.collect_due(tx, ctx.actor, body.receivable_id, ctx.now, method=body.method)
        )
    )


@router.post("/tasks/{task_id}/complete")
def complete(task_id: str, ctx: Employee) -> Row:
    return ctx.run(
        lambda tx: views.task_view(
            tx, payments.complete_task(tx, ctx.actor, task_id, ctx.now), invoices=False
        )
    )


@router.post("/requests/{request_id}/reply")
def reply(request_id: str, body: Reply, ctx: Employee) -> Row:
    return ctx.run(
        lambda tx: {
            "status": payments.reply(tx, ctx.actor, request_id, ctx.now, body.text)["status"]
        }
    )


_SIGNATURES = {
    "image/jpeg": b"\xff\xd8\xff",
    "image/png": b"\x89PNG",
    "image/webp": b"RIFF",
    "application/pdf": b"%PDF",
}


@router.post("/receipts", status_code=201)
def receipt(body: Receipt, ctx: Employee) -> Row:
    try:
        content = base64.b64decode(body.content_base64, validate=True)
    except (binascii.Error, ValueError) as error:
        raise Invalid("bad_receipt", "That file could not be read") from error
    if not content.startswith(_SIGNATURES[body.mime_type]):
        raise Invalid("bad_receipt", "That file is not a photo or a PDF")
    if len(content) > 2_000_000:
        raise Invalid("receipt_too_large", "Choose a file under 2 MB")

    def work(tx: Tx) -> Row:
        delegation = delegations.require_active(tx, ctx.actor, ctx.now)
        delegations.require_permission(tx, delegation, "upload_receipts")
        task = tx.get("tasks", body.task_id)
        if body.task_id and (task is None or task["delegation_id"] != delegation["id"]):
            raise NotFound("unknown_task", "That task was not found")
        row = tx.insert(
            "receipts",
            {
                "id": new_id("rcp"),
                "business_id": ctx.actor.business_id,
                "delegation_id": delegation["id"],
                "task_id": body.task_id,
                "uploaded_by": ctx.actor.user_id,
                "file_name": body.file_name,
                "mime_type": body.mime_type,
                "size_bytes": len(content),
                "content_base64": body.content_base64,
                "note": body.note,
                "created_at": ctx.now,
            },
        )
        audit(
            tx,
            ctx.actor,
            ctx.now,
            "receipt_uploaded",
            entity_type="receipt",
            entity_id=row["id"],
            delegation_id=delegation["id"],
            name=task["title"] if task and task["kind"] != "operational" else body.file_name,
        )
        emit(tx, ctx.actor.business_id, "task.changed", ctx.now)
        return {"id": row["id"], "file_name": row["file_name"]}

    return ctx.run(work)


@router.get("/restricted/{resource}")
def restricted(resource: str, ctx: Employee) -> Row:
    """These resources are never available to an employee. Asking for one is recorded."""
    if resource not in NEVER_GRANTABLE:
        raise NotFound("unknown_resource", "That page does not exist")

    def work(tx: Tx) -> Row:
        raise Forbidden("restricted", "Only the owner can open this", resource=resource)

    return ctx.run(work)
