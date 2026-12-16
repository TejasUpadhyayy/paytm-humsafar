"""The judge-facing journey, end to end, through the real HTTP API."""

from __future__ import annotations

import json

from tests.conftest import HINGLISH, World


def test_instruction_asks_one_question_then_plans(world: World) -> None:
    heard = world.owner.post("/owner/away/understand", {"text": HINGLISH}).json()
    assert heard["delegate_id"] == "emp_ramesh"
    assert heard["duration_days"] == 7
    assert heard["destination"] == "Goa"
    assert heard["question"]["code"] == "ask_start"
    assert heard["engine"]["mode"] == "fallback"
    refused = world.owner.post("/owner/plans", {"text": HINGLISH})
    assert refused.status_code == 422
    assert refused.json()["error"]["code"] == "needs_answer"


def test_full_journey(world: World) -> None:
    before = world.owner.get("/owner/home").json()
    plan = world.plan()
    print(json.dumps({k: plan[k] for k in ("limits", "score", "warnings")}, indent=1)[:2500])
    for c in plan["commitments"]:
        print(c["due_on"], c["title"], c["amount"] // 100, c["source"], c["handling"])
    assert plan["limits"]["per_payment"] < 28_000_00
    assert plan["limits"]["per_payment"] >= 4_500_00
    away = world.owner.post(f"/owner/plans/{plan['id']}/activate", {"demo_pin": "2580"}).json()
    assert away["status"] == "active"

    home = world.ramesh.get("/employee/home").json()
    assert home["access"] == "active"
    bakery = next(t for t in home["tasks"] if t["supplier_id"] == "sup_bakery")

    # Scenario A: inside every limit.
    paid = world.pay("sup_bakery", 4500, "scenario-a-1", obligation_id=bakery["obligation_id"])
    assert paid.status_code == 201, paid.text
    assert paid.json()["status"] == "completed"
    after = world.owner.get("/owner/home").json()
    assert after["balance_paise"] == before["balance_paise"] - 4_500_00

    # Scenario B: above the limit, so it waits.
    asked = world.pay("sup_oils", 28000, "scenario-b-1")
    assert asked.status_code == 202, asked.text
    assert "over_payment_limit" in asked.json()["reasons"]
    assert world.owner.get("/owner/home").json()["balance_paise"] == after["balance_paise"]
    watch = world.owner.get("/owner/monitoring").json()
    assert watch["health"] == "needs_you"
    request = watch["requests"][0]
    decided = world.owner.post(f"/owner/requests/{request['id']}/decide", {"decision": "approve"})
    assert decided.status_code == 200, decided.text
    assert world.owner.get("/owner/home").json()["balance_paise"] == (
        after["balance_paise"] - 28_000_00
    )

    # Scenario C: refused by the server and recorded.
    refused = world.ramesh.post(
        "/employee/payments",
        {"beneficiary": "Quick Traders", "amount_paise": 950000, "idempotency_key": "scen-c-001"},
    )
    assert refused.status_code == 403
    assert refused.json()["error"]["code"] == "unauthorised_beneficiary"
    assert world.ramesh.get("/employee/restricted/view_full_ledger").status_code == 403
    watch = world.owner.get("/owner/monitoring").json()
    assert len(watch["blocked"]) == 2

    # A week passes.
    moved = world.stage.post("/demo/advance", {"to": "end"})
    assert moved.status_code == 200, moved.text
    print(moved.json())
    assert world.ramesh.get("/employee/home").json()["access"] == "ended"
    assert world.pay("sup_bakery", 100, "after-end-1").json()["error"]["code"] == "expired"
    home = world.owner.get("/owner/home").json()
    report = world.owner.get(f"/owner/reports/{home['welcome_back']}").json()
    summary = world.owner.get(f"/owner/reports/{home['welcome_back']}/summary").json()
    print(summary)
    print(
        {
            k: report[k]
            for k in (
                "revenue_paise",
                "expected_revenue_paise",
                "expenses_paise",
                "net_paise",
                "actions",
                "follow_ups",
                "by_kind",
            )
        }
    )
    print(report["by_day"])
    assert report["net_paise"] == report["cash_in_paise"] - report["cash_out_paise"]
    assert report["closing_balance_paise"] == before["balance_paise"] + report["net_paise"]
    for lang in ("en", "hi", "hinglish"):
        pdf = world.owner.get(f"/owner/reports/{home['welcome_back']}/pdf?lang={lang}")
        assert pdf.content.startswith(b"%PDF")

    # And back to the first morning.
    assert world.stage.post("/demo/reset").status_code == 200
    assert world.owner.get("/owner/home").json()["balance_paise"] == before["balance_paise"]
