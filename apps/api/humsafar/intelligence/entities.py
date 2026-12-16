"""Supplier entity resolution: bank narrations in, known suppliers out."""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

from rapidfuzz import fuzz

NOISE = re.compile(
    r"\b(PVT|LTD|LLP|PRIVATE|LIMITED|AND|THE|CO|COMPANY|INV|BILL)\b|[^A-Z ]+", re.IGNORECASE
)
MATCH_THRESHOLD = 84.0
REVIEW_THRESHOLD = 72.0


@dataclass(frozen=True)
class Narration:
    channel: str
    party: str
    note: str


@dataclass(frozen=True)
class Match:
    supplier_id: str | None
    score: float
    runner_up: float

    @property
    def confidence(self) -> float:
        """High only when the best match is both strong and clearly ahead of the next one."""
        margin = min(1.0, max(0.0, self.score - self.runner_up) / 20)
        return round((self.score / 100) * (0.8 + 0.2 * margin), 3)


def parse_narration(text: str) -> Narration:
    parts = text.split("/")
    if parts[0] == "UPI" and len(parts) >= 4:
        return Narration("upi", parts[3], parts[5] if len(parts) > 5 else "")
    if text.startswith("NEFT DR-"):
        pieces = text.split("-", 3)
        return Narration(
            "bank", pieces[2] if len(pieces) > 2 else text, pieces[3] if len(pieces) > 3 else ""
        )
    if parts[0] in {"CASH", "POS"}:
        return Narration(parts[0].lower(), parts[-1], "")
    return Narration("other", text, "")


def normalise(name: str) -> str:
    return " ".join(NOISE.sub(" ", name.upper()).split())


def similarity(left: str, right: str) -> float:
    a, b = normalise(left), normalise(right)
    if not a or not b:
        return 0.0
    return 0.6 * fuzz.token_sort_ratio(a, b) + 0.4 * fuzz.WRatio(a, b)


def resolve(name: str, suppliers: Iterable[dict[str, Any]]) -> Match:
    scored: list[tuple[float, str]] = []
    for supplier in suppliers:
        names = [supplier["name"], *(supplier["aliases"] or [])]
        scored.append((max(similarity(name, n) for n in names), supplier["id"]))
    scored.sort(reverse=True)
    if not scored:
        return Match(None, 0.0, 0.0)
    best, best_id = scored[0]
    second = scored[1][0] if len(scored) > 1 else 0.0
    return Match(best_id if best >= MATCH_THRESHOLD else None, round(best, 1), round(second, 1))
