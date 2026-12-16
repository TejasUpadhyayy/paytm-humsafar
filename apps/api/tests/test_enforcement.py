"""Authority is enforced by the server, under concurrency, retries and expiry."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from typing import Any

import pytest

from humsafar.domain.limits import Limits, Usage, check, remaining
from humsafar.domain.permissions import NEVER_GRANTABLE
from tests.conftest import World

LIMITS = {"limits": {"per_payment": 5_000_00, "daily": 12_000_00, "total": 40_000_00}}


def code(response: Any) -> str:
    return str(response.json()["error"]["code"])


def balance(world: World) -> int:
    return int(world.owner.get("/owner/home").json()["balance_paise"])


def ledger_sum(world: World) -> int:
    container = world.client.app.state.container  # type: ignore[attr-defined]
    with container.store.tx() as tx:
        business = tx.find("businesses")[0]
        sign = {"in": 1, "out": -1, "none": 0}
        moved = sum(sign[t["direction"]] * t["amount_paise"] for t in tx.find("transactions"))
        assert business["balance_paise"] == business["opening_balance_paise"] + moved
        return int(business["balance_paise"])


def test_limit_arithmetic() -> None:
    limits = Limits(per_payment=100, daily=250, total=600)
    assert check(100, limits, Usage(150, 150), balance=1000, reserve=0).within_limits
    assert check(101, limits, Usage(0, 0), balance=1000, reserve=0).reasons == [
        "over_payment_limit"
    ]
    assert check(100, limits, Usage(151, 151), balance=1000, reserve=0).reasons == [
        "over_daily_limit"
    ]
    assert check(100, limits, Usage(0, 501), balance=1000, reserve=0).reasons == [
        "over_total_limit"
    ]
    assert check(100, limits, Usage(0, 0), balance=1000, reserve=950).reasons == ["below_reserve"]
    assert remaining(limits, Usage(200, 200), balance=1000, reserve=0) == 50


def test_simultaneous_payments_cannot_beat_the_daily_limit(world: World) -> None:
    world.go_away(LIMITS)
    before = balance(world)
    with ThreadPoolExecutor(max_workers=12) as pool:
        replies = list(
            pool.map(lambda i: world.pay("sup_fmcg", 3000 + i, f"race-{i:04d}"), range(12))
        )
    done = [r.json() for r in replies if r.status_code == 201]
    waiting = [r for r in replies if r.status_code == 202]
    spent = sum(r["amount_paise"] for r in done)
    assert len(done) == 3  # Three payments of about 3,000 fit under 12,000.
    assert len(waiting) == 9
    assert spent <= 12_000_00
    assert balance(world) == before - spent
    ledger_sum(world)


def test_same_request_twice_pays_once(world: World) -> None:
    world.go_away()
    before = balance(world)
    with ThreadPoolExecutor(max_workers=8) as pool:
        replies = list(pool.map(lambda _: world.pay("sup_eggs", 900, "tap-tap-tap"), range(8)))
    assert sorted({r.status_code for r in replies}) == [200, 201]
    assert len({r.json()["id"] for r in replies}) == 1
    assert balance(world) == before - 900_00
    assert code(world.pay("sup_eggs", 901, "tap-tap-tap")) == "idempotency_mismatch"


def test_paying_again_with_a_new_key_is_caught(world: World) -> None:
    world.go_away()
    assert world.pay("sup_bakery", 4500, "first-key-1").status_code == 201
    again = world.pay("sup_bakery", 4500, "second-key-1")
    assert again.status_code == 202
    assert "possible_duplicate" in again.json()["reasons"]
    obligation = "obl_bakery_open"
    paid = world.pay("sup_bakery", 4500, "third-key-01", obligation_id=obligation)
    assert code(paid) == "already_paid"


def test_wrong_amount_on_an_invoice_needs_the_owner(world: World) -> None:
    world.go_away()
    reply = world.pay("sup_bakery", 4400, "short-pay-1", obligation_id="obl_bakery_open")
    assert reply.status_code == 202
    assert reply.json()["reasons"] == ["amount_differs"]


def test_rejection_keeps_the_money_and_reopens_the_bill(world: World) -> None:
    world.go_away()
    before = balance(world)
    asked = world.pay("sup_oils", 28000, "oil-request-1").json()
    assert code(world.pay("sup_oils", 28000, "oil-request-2")) == "already_requested"
    path = f"/owner/requests/{asked['id']}/decide"
    assert world.ramesh.post(path, {"decision": "approve"}).status_code == 403
    assert world.owner.post(path, {"decision": "reject", "note": "Next week"}).status_code == 200
    assert code(world.owner.post(path, {"decision": "approve"})) == "already_decided"
    assert balance(world) == before
    home = world.ramesh.get("/employee/home").json()
    assert home["requests"][0]["status"] == "rejected"
    oil = next(t for t in home["tasks"] if t["obligation_id"] == "obl_oils_open")
    assert oil["status"] == "open"


def test_owner_can_ask_a_question(world: World) -> None:
    world.go_away()
    asked = world.pay("sup_oils", 28000, "oil-question-1").json()
    path = f"/owner/requests/{asked['id']}/decide"
    assert code(world.owner.post(path, {"decision": "clarify"})) == "question_required"
    world.owner.post(path, {"decision": "clarify", "note": "How many tins?"})
    reply = world.ramesh.post(f"/employee/requests/{asked['id']}/reply", {"text": "Fourteen"})
    assert reply.json()["status"] == "pending"
    pending = world.owner.get("/owner/requests").json()["pending"][0]
    assert [m["text"] for m in pending["thread"]] == ["How many tins?", "Fourteen"]


def test_simultaneous_approvals_pay_once(world: World) -> None:
    world.go_away()
    before = balance(world)
    asked = world.pay("sup_oils", 28000, "oil-race-1").json()
    path = f"/owner/requests/{asked['id']}/decide"
    with ThreadPoolExecutor(max_workers=6) as pool:
        replies = list(
            pool.map(lambda _: world.owner.post(path, {"decision": "approve"}), range(6))
        )
    assert [r.status_code for r in replies].count(200) == 1
    assert balance(world) == before - 28_000_00


def test_revoke_pause_and_resume_apply_immediately(world: World) -> None:
    away = world.go_away()
    base = f"/owner/delegations/{away['id']}"
    assert world.owner.post(f"{base}/pause").status_code == 200
    assert code(world.pay("sup_eggs", 500, "while-paused")) == "paused"
    assert world.owner.post(f"{base}/resume").status_code == 200
    assert world.pay("sup_eggs", 500, "after-resume").status_code == 201
    assert world.owner.post(f"{base}/revoke").status_code == 200
    assert code(world.pay("sup_eggs", 600, "after-revoke")) == "revoked"
    home = world.ramesh.get("/employee/home").json()
    assert home["access"] == "revoked"
    assert home["delegation"] is None
    assert "tasks" not in home


def test_expiry_is_checked_at_the_moment_of_payment(world: World) -> None:
    world.go_away(duration_days=1)
    container = world.client.app.state.container  # type: ignore[attr-defined]
    assert world.pay("sup_eggs", 500, "before-expiry").status_code == 201
    with container.store.tx() as tx:
        business = tx.find("businesses")[0]
        offset = business["clock_offset_seconds"] + int(timedelta(hours=22).total_seconds())
        tx.update("businesses", business["id"], clock_offset_seconds=offset)
    assert code(world.pay("sup_eggs", 700, "past-expiry-1")) == "expired"


def test_reduced_limits_apply_to_the_next_payment(world: World) -> None:
    away = world.go_away()
    assert world.pay("sup_eggs", 2000, "before-cut-1").status_code == 201
    change = world.owner.patch(f"/owner/delegations/{away['id']}", LIMITS)
    assert change.json()["limits"]["daily"] == 12_000_00
    assert world.pay("sup_fmcg", 6000, "after-cut-01").status_code == 202


def test_permissions_can_be_withdrawn_but_never_widened_past_the_line(world: World) -> None:
    away = world.go_away()
    path = f"/owner/delegations/{away['id']}"
    for name in NEVER_GRANTABLE:
        assert code(world.owner.patch(path, {"permissions": {name: True}})) == "never_grantable"
    world.owner.patch(path, {"permissions": {"record_expense": False}})
    refused = world.ramesh.post("/employee/expenses", {"amount_paise": 10000, "note": "Chai"})
    assert code(refused) == "not_permitted"
    world.owner.patch(path, {"supplier_ids": ["sup_dairy"]})
    assert code(world.pay("sup_eggs", 500, "off-the-list")) == "unauthorised_beneficiary"


def test_expenses_share_the_allowance(world: World) -> None:
    world.go_away(LIMITS)
    assert world.pay("sup_fmcg", 5000, "share-one-1").status_code == 201
    spend = {"amount_paise": 4_000_00, "note": "Fridge repair"}
    made = world.ramesh.post("/employee/expenses", spend)
    assert made.status_code == 201
    assert made.json()["category"] == "Repairs"
    assert code(world.ramesh.post("/employee/expenses", spend)) == "duplicate_expense"
    spend["note"] = "Another repair"
    assert code(world.ramesh.post("/employee/expenses", spend)) == "over_limit"


@pytest.mark.parametrize(
    "path",
    ["/owner/home", "/owner/ledger", "/owner/memory", "/owner/activity", "/demo/state"],
)
def test_employee_cannot_open_owner_or_presenter_pages(world: World, path: str) -> None:
    assert world.ramesh.get(path).status_code == 403


def test_employee_payloads_never_contain_owner_figures(world: World) -> None:
    world.go_away()
    home = world.owner.get("/owner/home").json()
    text = world.ramesh.get("/employee/home").text
    assert str(home["balance_paise"]) not in text
    for word in ('balance_paise":' + str(home["balance_paise"]), "forecast", "reserve", "history"):
        assert word not in text


def test_demo_controls_are_presenter_only(world: World) -> None:
    assert world.ramesh.post("/demo/reset").status_code == 403
    assert world.owner.post("/demo/reset").status_code == 403
    client = world.client
    assert client.post("/api/auth/presenter", json={"key": "guess"}).status_code == 401
    listed = client.post("/api/auth/demo", json={"user_id": "usr_presenter"})
    assert listed.status_code == 404


def test_signed_out_and_forged_sessions_are_refused(world: World) -> None:
    world.client.cookies.clear()
    assert world.owner.get("/owner/home").status_code == 401
    world.client.cookies.set("humsafar_owner", "eyJhbGciOiJub25lIn0.e30.")
    assert world.owner.get("/owner/home").status_code == 401


def test_wrong_pin_and_second_handover_are_refused(world: World) -> None:
    plan = world.plan()
    path = f"/owner/plans/{plan['id']}/activate"
    assert code(world.owner.post(path, {"demo_pin": "1111"})) == "wrong_demo_pin"
    assert world.ramesh.get("/employee/home").json()["access"] == "none"
    assert world.owner.post(path, {"demo_pin": "2580"}).status_code == 200
    assert world.owner.post(path, {"demo_pin": "2580"}).status_code == 409


def test_scheduled_handover_starts_on_its_day(world: World) -> None:
    away = world.go_away(start_date="2026-12-21")
    assert away["status"] == "scheduled"
    assert code(world.pay("sup_eggs", 500, "too-early-01")) == "not_started"
    assert world.stage.post("/demo/advance", {"to": "start"}).status_code == 200
    assert world.ramesh.get("/employee/home").json()["access"] == "active"


def test_owner_scheduled_payments_run_on_their_day(world: World) -> None:
    plan = world.plan(duration_days=14)
    salaries = next(c for c in plan["commitments"] if c["kind"] == "payroll")
    assert salaries["handling"] == "schedule"
    world.owner.post(f"/owner/plans/{plan['id']}/activate", {"demo_pin": "2580"})
    world.stage.post("/demo/advance", {"to": "days", "amount": 13})
    log = world.owner.get("/owner/activity").json()["items"]
    done = [e for e in log if e["action"] == "scheduled_payment_done"]
    assert any(e["params"]["title"] == "Staff salaries" for e in done)
    ledger_sum(world)


def test_every_presenter_trigger_uses_real_rules(world: World) -> None:
    assert code(world.stage.post("/demo/trigger", {"event": "large_payment"})) == "not_away"
    world.go_away()
    for event in ("customers", "routine_payment", "large_payment", "expense", "restricted"):
        reply = world.stage.post("/demo/trigger", {"event": event})
        assert reply.status_code == 200, (event, reply.text)
    assert len(world.owner.get("/owner/requests").json()["pending"]) == 1
    world.stage.post("/demo/trigger", {"event": "low_balance"})
    assert world.pay("sup_eggs", 4000, "low-cash-01").json()["reasons"] == ["below_reserve"]
    ledger_sum(world)


def test_receipts_must_be_real_files(world: World) -> None:
    import base64

    world.go_away()
    body = {"file_name": "bill.png", "mime_type": "image/png"}
    fake = base64.b64encode(b"<script>alert(1)</script>").decode()
    assert code(world.ramesh.post("/employee/receipts", {**body, "content_base64": fake})) == (
        "bad_receipt"
    )
    real = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 64).decode()
    assert (
        world.ramesh.post("/employee/receipts", {**body, "content_base64": real}).status_code == 201
    )
