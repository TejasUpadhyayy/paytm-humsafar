"""Hallucination guard: every number in generated text must exist in the supplied facts."""

from __future__ import annotations

import re
from typing import Any

from humsafar.ai.transliterate import romanise
from humsafar.money import inr

_NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")


def _numbers(text: str) -> set[str]:
    return {
        m.group().replace(",", "").rstrip(".").lstrip("0") or "0"
        for m in _NUMBER.finditer(romanise(text))
    }


def present(facts: Any) -> Any:
    """Turn raw facts into what the model sees: paise become formatted rupees."""
    if isinstance(facts, dict):
        return {
            (k.removesuffix("_paise")): (
                inr(v) if k.endswith("_paise") and isinstance(v, int) else present(v)
            )
            for k, v in facts.items()
        }
    if isinstance(facts, list):
        return [present(v) for v in facts]
    return facts


def allowed_numbers(facts: Any) -> set[str]:
    allowed: set[str] = set()

    def walk(value: Any) -> None:
        if isinstance(value, dict):
            for item in value.values():
                walk(item)
        elif isinstance(value, list):
            allowed.add(str(len(value)))
            for item in value:
                walk(item)
        elif isinstance(value, bool) or value is None:
            return
        elif isinstance(value, (int, float)):
            allowed.update(_numbers(str(abs(value))))
        else:
            allowed.update(_numbers(str(value)))

    walk(present(facts))
    return allowed


def ungrounded(text: str, facts: Any) -> list[str]:
    """Numbers that appear in ``text`` but nowhere in ``facts``."""
    return sorted(_numbers(text) - allowed_numbers(facts))
