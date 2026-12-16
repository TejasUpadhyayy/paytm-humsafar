"""Planning, memory, forecasting, and how the AI layer behaves when a provider misbehaves."""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

import httpx
import pytest

from humsafar.ai.grounding import ungrounded
from humsafar.ai.provider import AIUnavailable, build_provider
from humsafar.evaluation import run_all
from humsafar.money import inr, round_to, rupees
from tests.conftest import HINGLISH, World, make_settings


def test_money_is_exact_and_indian() -> None:
    assert inr(124_500_00) == "₹1,24,500"
    assert inr(18_750_00) == "₹18,750"
    assert inr(-1_00_00_000_50) == "-₹1,00,00,000.50"
    assert rupees("0.29") + rupees("0.01") == 30
    assert round_to(12_301_00, 500, up=True) == 12_500_00


def test_corrections_change_the_next_plan(world: World) -> None:
    key = "supplier:sup_beverages"
    edit = {"key": key, "action": "edit", "amount_paise": 9_000_00, "weekdays": [4]}
    assert world.owner.post("/owner/memory", edit).status_code == 200
    plan = world.plan()
    drinks = [c for c in plan["commitments"] if c["supplier_id"] == "sup_beverages"]
    assert [(c["due_on"], c["amount"]) for c in drinks] == [("2026-12-18", 9_000_00)]
    world.owner.post("/owner/memory", {"key": key, "action": "dismiss"})
    plan = world.plan()
    assert not [c for c in plan["commitments"] if c["supplier_id"] == "sup_beverages"]
    world.owner.post("/owner/memory", {"key": key, "action": "restore"})
    assert any(p["key"] == key for p in world.owner.get("/owner/memory").json()["patterns"])


def test_simulator_explains_its_score(world: World) -> None:
    scores = {}
    for days in (1, 3, 7, 14, 30):
        result = world.owner.get(f"/owner/simulate?days={days}").json()
        assert sum(f["out_of"] for f in result["factors"]) == 100
        assert sum(f["points"] for f in result["factors"]) == result["score"]
        assert all(0 <= f["points"] <= f["out_of"] for f in result["factors"])
        assert len([t for t in result["timeline"] if t["away"]]) == days
        assert result["score_if_prepared"] >= result["score"]
        scores[days] = result["score"]
    assert scores[30] < scores[3]


def test_dashboard_figures_come_from_the_ledger(world: World) -> None:
    home = world.owner.get("/owner/home?days=90").json()
    page = world.owner.get("/owner/ledger?limit=100").json()
    today = home["now"][:10]
    received = sum(
        t["amount_paise"] for t in page["items"] if t["at"][:10] == today and t["direction"] == "in"
    )
    assert home["today"]["collected_paise"] == received
    assert home["history"][-1]["balance_paise"] == home["balance_paise"]


def test_owner_edits_are_validated(world: World) -> None:
    plan = world.plan()
    path = f"/owner/plans/{plan['id']}"
    bad = world.owner.patch(path, {"limits": {"daily": 1000_00}})
    assert bad.json()["error"]["code"] == "payment_over_daily"
    grains = next(c for c in plan["commitments"] if c["supplier_id"] == "sup_grains")
    edited = world.owner.patch(path, {"handling": {grains["key"]: "delegate"}}).json()
    same = next(c for c in edited["commitments"] if c["key"] == grains["key"])
    assert same["handling"] == "ask_me"  # Not an approved supplier, so it cannot be routine.


def test_spoken_limits_beat_statistics(world: World) -> None:
    text = "Kal se 5 din Pune jaa raha hoon, Ramesh sambhalega, 8000 se zyada payment mat karna"
    plan = world.plan(text, start_date="2026-12-17")
    assert plan["limits"]["per_payment"] == 8_000_00
    assert plan["recommended"]["per_payment"]["reason_key"] == "why.ownerCap"
    assert "8000 se zyada" in plan["owner_note"]


class FakeProvider:
    name, model = "fake", "fake-1"

    def __init__(self, reply: Callable[[str, dict[str, Any]], dict[str, Any]]):
        self.reply = reply
        self.calls = 0

    def generate_json(self, system: str, prompt: str, schema: dict[str, Any]) -> dict[str, Any]:
        self.calls += 1
        return self.reply("parse" if "owner_said" in prompt else "narrate", json.loads(prompt))

    def transcribe(self, audio: bytes, mime_type: str) -> str:
        return "Ramesh sambhalega"


def reading(**changes: Any) -> dict[str, Any]:
    return {
        "is_absence_request": True,
        "start_date": None,
        "duration_days": 7,
        "delegate_name": "Ramesh",
        "destination": "Goa",
        "per_payment_cap_rupees": None,
        "daily_cap_rupees": None,
        "restrictions": [],
        **changes,
    }


def understand(world: World, text: str = HINGLISH) -> dict[str, Any]:
    return dict(world.owner.post("/owner/away/understand", {"text": text}).json())


def test_live_model_output_is_labelled(make_world: Callable[..., World]) -> None:
    heard = understand(make_world(FakeProvider(lambda kind, _: reading())))
    assert heard["engine"]["mode"] == "live"
    assert heard["question"]["code"] == "ask_start"


def test_model_cannot_invent_a_date_or_an_employee(make_world: Callable[..., World]) -> None:
    world = make_world(FakeProvider(lambda kind, _: reading(start_date="2026-12-18")))
    heard = understand(world)
    assert heard["start_date"] is None
    assert heard["question"]["code"] == "confirm_start"
    world = make_world(FakeProvider(lambda kind, _: reading(delegate_name="Vikram")))
    heard = understand(world)
    assert heard["delegate_id"] is None
    assert heard["question"]["code"] == "unknown_delegate"


@pytest.mark.parametrize("failure", ["timeout", "rate_limited", "bad_output"])
def test_provider_failure_falls_back_with_a_label(
    make_world: Callable[..., World], failure: str
) -> None:
    def fail(kind: str, prompt: dict[str, Any]) -> dict[str, Any]:
        raise AIUnavailable(failure)

    world = make_world(FakeProvider(fail))
    heard = understand(world)
    assert heard["engine"] == {
        "mode": "fallback",
        "provider": "humsafar",
        "model": "rules",
        "reason": failure,
    }
    assert heard["delegate_id"] == "emp_ramesh"
    assert world.owner.get("/owner/briefing").json()["engine"]["reason"] == failure


def test_hallucinated_numbers_never_reach_the_owner(make_world: Callable[..., World]) -> None:
    lie = {"headline": "All good", "body": "You will earn ₹9,99,999 this week.", "points": []}
    provider = FakeProvider(lambda kind, _: lie)
    briefing = make_world(provider).owner.get("/owner/briefing").json()
    assert provider.calls == 2  # One retry with the violation named, then the template.
    assert briefing["engine"]["reason"] == "ungrounded"
    assert "9,99,999" not in briefing["body"]


def test_grounding_reads_every_script() -> None:
    facts = {"total_paise": 28_000_00, "count": 3, "day": "2026-12-21"}
    assert not ungrounded("3 payments, ₹28,000 by 21 December", facts)
    assert not ungrounded("३ पेमेंट, ₹२८,०००", facts)
    assert ungrounded("4 payments worth ₹28,500", facts) == ["28500", "4"]


def test_provider_requests_and_errors() -> None:
    seen: list[httpx.Request] = []

    def gemini(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        part = {"text": json.dumps({"ok": True})}
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [part]}}]})

    provider = build_provider(make_settings(gemini_api_key="k"), httpx.MockTransport(gemini))
    assert provider is not None
    assert provider.generate_json("s", "p", {"type": "object"}) == {"ok": True}
    config = json.loads(seen[0].content)["generationConfig"]
    assert config["responseMimeType"] == "application/json"
    assert "k" not in str(seen[0].url)

    def openai(request: httpx.Request) -> httpx.Response:
        content = [{"type": "output_text", "text": '{"ok": true}'}]
        return httpx.Response(200, json={"output": [{"type": "message", "content": content}]})

    provider = build_provider(make_settings(openai_api_key="k"), httpx.MockTransport(openai))
    assert provider is not None
    assert provider.generate_json("s", "p", {}) == {"ok": True}

    denied = httpx.MockTransport(lambda _: httpx.Response(401))
    provider = build_provider(make_settings(gemini_api_key="k"), denied)
    assert provider is not None
    with pytest.raises(AIUnavailable) as caught:
        provider.generate_json("s", "p", {})
    assert caught.value.reason == "bad_credentials"


def test_evaluation_meets_its_targets() -> None:
    for result in run_all():
        assert result.score >= result.target, (result.name, result.score, result.failures[:5])


def test_model_gets_checked_sentences_not_raw_fields(make_world: Callable[..., World]) -> None:
    seen: list[dict[str, Any]] = []

    def busy(kind: str, prompt: dict[str, Any]) -> dict[str, Any]:
        seen.append(prompt)
        raise AIUnavailable("provider_error")

    owner = make_world(FakeProvider(busy)).owner
    first = owner.get("/owner/briefing").json()
    assert first["body"] == seen[0]["draft"]["body"]
    assert not any("paise" in key for key in json.loads(json.dumps(seen[0])))
    owner.get("/owner/briefing")
    assert len(seen) == 2  # A fallback is never kept: the next visit asks the model again.
