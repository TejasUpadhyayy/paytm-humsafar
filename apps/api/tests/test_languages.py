"""Every language the screen offers, on the server: fallback sentences, dates and the PDF report."""

from __future__ import annotations

import re
from typing import Any

import pytest

from humsafar.ai.narrate import day_text
from humsafar.languages import LANGUAGES, REGIONAL, locale
from humsafar.languages import SCRIPT_CHARS as SCRIPTS
from tests.conftest import World

# Each fallback sentence and the facts it must carry. A missing or misspelt one fails here.
NARRATION = {
    "briefing.head_tight": set(),
    "briefing.head_ok": set(),
    "briefing.body": {"today", "usual", "count", "total"},
    "briefing.low": {"low_day", "low"},
    "briefing.next": {"title", "amount", "day"},
    "briefing.late": {"name", "amount"},
    "handover.head": {"first", "days"},
    "handover.body": {"first", "daily", "single"},
    "handover.alone": {"alone", "first"},
    "handover.ask": {"ask", "big", "amount"},
    "handover.booked": {"booked"},
    "handover.low": {"low_day", "low"},
    "summary.head": set(),
    "summary.body_up": {"revenue", "expected", "spent", "net"},
    "summary.body_down": {"revenue", "expected", "spent", "net"},
    "summary.paid": {"name", "paid"},
    "summary.waiting": {"waiting"},
    "summary.pending": {"pending"},
    "summary.blocked": {"blocked"},
}
PDF = {
    "title", "revenue", "forecast", "expenses", "net", "closing", "dues",
    "paid", "other", "pending", "waiting", "audit", "none", "note",
}  # fmt: skip
LEFTOVER = re.compile(r"\{\w*\}|None|undefined")


@pytest.mark.parametrize("code", REGIONAL)
def test_each_regional_language_has_every_sentence(code: str) -> None:
    words = locale(code)
    assert len(words["days"]) == 7
    assert len(words["months"]) == 12
    assert set(words["narration"]) == set(NARRATION)
    for key, needs in NARRATION.items():
        assert set(re.findall(r"\{(\w+)\}", words["narration"][key])) == needs, key
    assert set(words["pdf"]) == PDF
    assert all(text.strip() for text in words["pdf"].values())
    assert re.search(f"[{SCRIPTS[code]}]", day_text("2026-12-21", code))


def _sentences(narrative: dict[str, Any]) -> str:
    return " ".join([narrative["headline"], narrative["body"], *narrative["points"]])


def test_every_language_explains_the_whole_journey(world: World) -> None:
    plan = world.plan()
    assert (
        world.owner.post(f"/owner/plans/{plan['id']}/activate", {"demo_pin": "2580"}).status_code
        == 200
    )
    briefings = {lang: world.owner.get(f"/owner/briefing?lang={lang}") for lang in LANGUAGES}
    handovers = {
        lang: world.owner.get(f"/owner/plans/{plan['id']}/narrative?lang={lang}")
        for lang in LANGUAGES
    }
    assert world.stage.post("/demo/advance", {"to": "end"}).status_code == 200
    back = world.owner.get("/owner/home").json()["welcome_back"]

    for lang in LANGUAGES:
        summary = world.owner.get(f"/owner/reports/{back}/summary?lang={lang}")
        for kind, response in (
            ("briefing", briefings[lang]),
            ("handover", handovers[lang]),
            ("summary", summary),
        ):
            assert response.status_code == 200, (lang, kind, response.text)
            body = response.json()
            narrative = body.get(lang, body) if kind == "handover" else body
            text = _sentences(narrative)
            assert not LEFTOVER.search(text), (lang, kind, text)
            assert narrative["engine"]["mode"] == "fallback"
            if lang in SCRIPTS:
                assert re.search(f"[{SCRIPTS[lang]}]", text), (lang, kind, text)
        pdf = world.owner.get(f"/owner/reports/{back}/pdf?lang={lang}")
        assert pdf.status_code == 200, (lang, pdf.text)
        assert pdf.content.startswith(b"%PDF")


def test_an_unknown_language_is_refused(world: World) -> None:
    assert world.owner.get("/owner/briefing?lang=xx").status_code == 422
    assert world.owner.post("/auth/language", {"language": "ta"}).status_code == 200
    assert world.owner.get("/auth/me").json()["user"]["language"] == "ta"
