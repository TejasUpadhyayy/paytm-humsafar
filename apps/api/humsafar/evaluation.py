"""Evaluation suite for the intelligence layer: ``python -m humsafar.evaluation``.

By default it grades the deterministic layer. Add ``--live`` to grade the configured LLM on the
same instruction set. Data comes from several demo dates, so no result depends on a lucky day.
"""

from __future__ import annotations

import json
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Any

from humsafar.ai.grounding import ungrounded
from humsafar.ai.instruction import understand
from humsafar.ai.narrate import TEMPLATES
from humsafar.ai.provider import Provider, build_provider
from humsafar.clock import at
from humsafar.config import get_settings
from humsafar.domain.permissions import GRANTABLE, NEVER_GRANTABLE, clean_permissions
from humsafar.intelligence import planner
from humsafar.intelligence.context import Analysis, analyse
from humsafar.languages import LANGUAGES, Language
from humsafar.seed import business as biz
from humsafar.seed.history import build_history
from humsafar.seed.loader import load
from humsafar.services import views
from humsafar.store.memory import MemoryStore

DATASET = Path(__file__).resolve().parent / "assets" / "instruction_eval.json"
ANCHORS = (date(2026, 12, 16), date(2027, 1, 9), date(2027, 2, 1), date(2026, 10, 5))
SEED = 20260


@dataclass
class Result:
    name: str
    score: float
    target: float
    cases: int
    failures: list[str] = field(default_factory=list)
    detail: str = ""


@lru_cache(maxsize=8)
def _analysis(anchor: date) -> Analysis:
    store = MemoryStore()
    with store.tx() as tx:
        business = load(tx, SEED, anchor)
        return analyse(tx, business, at(anchor, 11, 10))


def instructions(provider: Provider | None = None) -> list[Result]:
    """Hinglish understanding, date recognition, employee identification and safe questions."""
    cases = json.loads(DATASET.read_text(encoding="utf-8"))
    employees = [{"id": e.id, "name": e.name, "eligible": e.delegate} for e in biz.EMPLOYEES]
    scores: dict[str, list[bool]] = defaultdict(list)
    failures: dict[str, list[str]] = defaultdict(list)
    for case in cases:
        today = date.fromisoformat(case.get("today", "2026-12-16"))
        heard = understand(case["text"], employees, today, provider)
        got: dict[str, Any] = {
            "start": heard.start_date.isoformat() if heard.start_date else None,
            "days": heard.duration_days,
            "delegate": heard.delegate_id,
            "destination": heard.destination,
            "cap": heard.per_payment_cap_rupees,
            "daily": heard.daily_cap_rupees,
            "question": heard.question.code if heard.question else None,
        }
        for key, expected in case["expect"].items():
            group = {
                "start": "Date recognition",
                "days": "Date recognition",
                "delegate": "Employee identification",
                "question": "Asks instead of guessing",
            }.get(key, "Details and spoken limits")
            ok = got[key] == expected
            scores[group].append(ok)
            if not ok:
                failures[group].append(f"{case['text']!r} {key}: {got[key]} != {expected}")
    return [
        Result(name, sum(v) / len(v), 0.95, len(v), failures[name]) for name, v in scores.items()
    ]


def classification() -> list[Result]:
    """Category and supplier matching against the generator's hidden truth."""
    right = matched = total = suppliers = 0
    failures: list[str] = []
    for anchor in ANCHORS:
        truth = build_history(SEED, anchor).truth
        analysis = _analysis(anchor)
        for row in analysis.frame[analysis.frame["direction"] == "out"].to_dict("records"):
            kind, category, supplier = truth[str(row["id"])]
            ok = (row["kind"], row["category"]) == (kind, category)
            right += ok
            total += 1
            if kind == "supplier_payment":
                suppliers += 1
                matched += row["supplier_id"] == supplier
            if not ok:
                failures.append(f"{row['id']}: {row['category']} != {category}")
    return [
        Result("Transaction classification", right / total, 0.97, total, failures),
        Result("Supplier matching", matched / suppliers, 0.97, suppliers),
    ]


def recurring() -> Result:
    """Detected rhythms against the schedule the generator actually used."""
    ok = total = 0
    failures: list[str] = []
    for anchor in ANCHORS:
        found = {p.supplier_id: p for p in _analysis(anchor).patterns if p.supplier_id}
        for supplier in biz.SUPPLIERS:
            total += 1
            pattern = found.get(supplier.id)
            if supplier.weekdays:
                good = bool(
                    pattern
                    and pattern.cadence == "weekly"
                    and pattern.anchor["weekdays"] == sorted(supplier.weekdays)
                )
            else:
                due = anchor + timedelta(days=supplier.phase or supplier.every_days)
                upcoming = pattern.next_after(anchor) if pattern else None
                good = bool(upcoming and abs((upcoming - due).days) <= 4)
            ok += good
            if not good:
                failures.append(f"{anchor} {supplier.name}: {pattern and pattern.anchor}")
        total += 1
        irregular = biz.IRREGULAR.id not in found
        ok += irregular
        if not irregular:
            failures.append(f"{anchor}: irregular supplier mistaken for a habit")
    return Result("Recurring payment prediction", ok / total, 0.93, total, failures)


def forecasting() -> Result:
    """One minus the mean absolute daily error, from each forecast's own backtest."""
    errors = [_analysis(a).sales.mape for a in ANCHORS]
    baseline = [_analysis(a).sales.baseline_mape for a in ANCHORS]
    return Result(
        "Forecast accuracy",
        1 - sum(errors) / len(errors),
        0.87,
        len(errors) * 28,
        detail=f"error {sum(errors) / len(errors):.1%}, same-weekday baseline "
        f"{sum(baseline) / len(baseline):.1%}",
    )


def permissions() -> Result:
    """Plans must be internally valid and can never carry an owner-only permission."""
    checks: list[tuple[str, bool]] = []
    for anchor in ANCHORS:
        analysis = _analysis(anchor)
        for days in (1, 3, 7, 14, 30):
            outlook = planner.build_outlook(analysis, anchor, anchor + timedelta(days=days))
            limits = {k: v.value for k, v in planner.recommend_limits(analysis, outlook).items()}
            routine = planner.routine_suppliers(analysis)
            label = f"{anchor} {days}d"
            checks += [
                (f"{label} order", 0 < limits["per_payment"] <= limits["daily"] <= limits["total"]),
                (f"{label} covers a routine bill", limits["per_payment"] >= 4500_00),
                (f"{label} stops a large bill", limits["per_payment"] < 28000_00),
            ]
            for item in outlook.commitments:
                handling, _ = planner.suggest_handling(item, routine, limits["per_payment"])
                if item.kind != "supplier_payment":
                    checks.append((f"{label} {item.title}", handling != planner.DELEGATE))
    for name in NEVER_GRANTABLE:
        clean, refused = clean_permissions({**GRANTABLE, name: True})
        checks.append((name, name not in clean and refused == [name]))
    failed = [name for name, good in checks if not good]
    return Result(
        "Permission recommendations", 1 - len(failed) / len(checks), 1.0, len(checks), failed
    )


def hallucination() -> Result:
    """Templates must be fully grounded, and planted false numbers must always be caught."""
    checks: list[tuple[str, bool]] = []
    languages: tuple[Language, ...] = LANGUAGES
    for anchor in ANCHORS:
        facts = views.briefing_facts(_analysis(anchor))
        for language in languages:
            text = TEMPLATES["briefing"](facts, language)
            whole = " ".join([text.headline, text.body, *text.points])
            checks.append((f"{anchor} {language} clean", not ungrounded(whole, facts)))
            for lie in ("₹7,77,777", "₹२३,४५६", "83 percent"):
                checks.append(
                    (f"{anchor} {language} {lie}", bool(ungrounded(f"{whole} {lie}", facts)))
                )
    failed = [name for name, good in checks if not good]
    return Result(
        "Hallucination prevention", 1 - len(failed) / len(checks), 1.0, len(checks), failed
    )


def run_all(provider: Provider | None = None) -> list[Result]:
    return [
        *instructions(provider),
        *classification(),
        recurring(),
        forecasting(),
        permissions(),
        hallucination(),
    ]


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[union-attr]
    provider = build_provider(get_settings()) if "--live" in sys.argv else None
    if "--live" in sys.argv and provider is None:
        print("No AI key configured. Set GEMINI_API_KEY or OPENAI_API_KEY to grade a live model.")
        return 2
    results = run_all(provider)
    print(f"Instruction reader: {provider.model if provider else 'deterministic rules'}\n")
    for r in results:
        mark = "pass" if r.score >= r.target else "FAIL"
        print(
            f"{mark}  {r.name:<30} {r.score:6.1%}  target {r.target:.0%}  ({r.cases} checks) "
            f"{r.detail}"
        )
        for failure in r.failures[:6]:
            print(f"        {failure}")
    return 0 if all(r.score >= r.target for r in results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
