"""Transaction classification for debits.

A supplier match settles most rows. Everything else goes to a character n-gram model trained on a
synthetic corpus whose names never appear in the demo business, so its accuracy there is a fair
test rather than memorisation.
"""

from __future__ import annotations

import random
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline, make_pipeline

from humsafar.domain import kinds
from humsafar.intelligence.entities import parse_narration, resolve

Row = dict[str, Any]

_PEOPLE = ("SUNIL JADHAV", "ASHA MORE", "VIJAY SINGH", "REKHA NAIR", "DINESH GUPTA", "SALMA SHEIKH")
_TEMPLATES: dict[tuple[str, str], tuple[str, ...]] = {
    (kinds.PAYROLL, "Salary"): (
        "{p} SALARY {m}",
        "{p} STAFF SALARY",
        "{p} WAGES {m}",
        "{p} SALARY ADVANCE",
        "{p} PAGAR",
    ),
    (kinds.RENT, "Rent"): (
        "{p} PROPERTIES SHOP RENT {m}",
        "{p} ESTATES RENT",
        "{p} GALA RENT {m}",
        "{p} SHOP RENT",
        "GODOWN RENT {p}",
    ),
    (kinds.UTILITY, "Electricity"): (
        "STATE POWER BOARD ELECTRICITY BILL",
        "CITY ELECTRIC SUPPLY BILLDESK",
        "POWER BILLPAY",
        "ELECTRICITY BILL PAYMENT",
        "BIJLI BILL POWER COMPANY",
    ),
    (kinds.UTILITY, "Internet"): (
        "FASTNET BROADBAND AUTOPAY",
        "FIBRE INTERNET BILL",
        "BROADBAND INTERNET RECHARGE",
        "WIFI INTERNET MONTHLY",
        "NETLINK BROADBAND",
    ),
    (kinds.DRAWING, "Owner drawing"): (
        "{p} SELF TRANSFER TO SAVINGS",
        "{p} SELF",
        "SELF TRANSFER SAVINGS ACCOUNT",
        "TRANSFER TO SAVINGS OWN ACCOUNT",
        "{p} SELF PERSONAL",
    ),
    (kinds.EXPENSE, "Transport"): (
        "AUTO FARE",
        "TEMPO CHARGES",
        "RICKSHAW FARE MARKET",
        "TEMPO GODOWN DELIVERY",
        "DELIVERY PETROL",
        "TRANSPORT CHARGES",
        "AUTO FARE BANK",
    ),
    (kinds.EXPENSE, "Refreshments"): (
        "TEA AND SNACKS",
        "CHAI NASHTA STAFF",
        "STAFF TEA",
        "SNACKS FOR STAFF",
        "LUNCH STAFF",
        "CHAI PAANI",
    ),
    (kinds.EXPENSE, "Cleaning"): (
        "CLEANING SUPPLIES",
        "PHENYL AND MOP CLEANING",
        "SWEEPER CLEANING CHARGES",
        "SHOP CLEANING",
        "PEST CONTROL CLEANING",
    ),
    (kinds.EXPENSE, "Stationery"): (
        "BILL ROLLS",
        "STATIONERY BILL BOOK",
        "PRINTER ROLLS STATIONERY",
        "REGISTER STATIONERY",
        "PEN AND BILL ROLLS",
    ),
    (kinds.EXPENSE, "Repairs"): (
        "FRIDGE REPAIR",
        "AC REPAIR WORK",
        "BULB REPLACEMENT",
        "SHUTTER REPAIR WORK",
        "WEIGHING SCALE REPAIR",
        "PLUMBER REPAIR",
        "COMPRESSOR REPAIR",
        "FAN REPLACEMENT",
        "TUBELIGHT FITTING",
        "INVERTER BATTERY REPLACEMENT",
    ),
    (kinds.EXPENSE, "Licences"): (
        "TRADE LICENCE FEES",
        "FSSAI LICENCE RENEWAL",
        "SHOP ACT RENEWAL FEES",
        "LICENCE RENEWAL CHARGES",
    ),
}


@dataclass(frozen=True)
class Label:
    kind: str
    category: str
    supplier_id: str | None
    confidence: float


@lru_cache(maxsize=1)
def model() -> Pipeline:
    rng = random.Random(7)
    texts: list[str] = []
    labels: list[str] = []
    for (kind, category), templates in _TEMPLATES.items():
        for template in templates:
            for _ in range(5):
                texts.append(
                    template.format(
                        p=rng.choice(_PEOPLE), m=rng.choice(("JAN", "MAR", "JUN", "SEP", "NOV"))
                    )
                )
                labels.append(f"{kind}|{category}")
    pipeline = make_pipeline(
        TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 5), sublinear_tf=True),
        LogisticRegression(alpha=1 / 30, max_iter=600),
    )
    pipeline.fit(texts, labels)
    return pipeline


def classify_text(text: str) -> Label:
    probabilities = model().predict_proba([text.upper()])[0]
    best = int(probabilities.argmax())
    kind, category = str(model().classes_[best]).split("|")
    return Label(kind, category, None, round(float(probabilities[best]), 3))


def classify_debit(narration: str, suppliers: Iterable[Row]) -> Label:
    parsed = parse_narration(narration)
    suppliers = list(suppliers)
    match = resolve(parsed.party, suppliers)
    if match.supplier_id and parsed.channel != "cash":
        category = next(s["category"] for s in suppliers if s["id"] == match.supplier_id)
        return Label(kinds.SUPPLIER_PAYMENT, category, match.supplier_id, match.confidence)
    return classify_text(f"{parsed.party} {parsed.note}")


def label_feed(rows: list[Row], suppliers: list[Row], employees: list[Row]) -> list[Row]:
    """Label every unclassified debit in a raw feed. Rows already labelled pass through."""
    cache: dict[str, Label] = {}
    staff = {e["name"].upper(): e["id"] for e in employees}
    names = {s["id"]: s["name"] for s in suppliers}
    labelled: list[Row] = []
    for row in rows:
        if row["kind"] != "unclassified":
            labelled.append(row)
            continue
        parsed = parse_narration(row["narration"])
        key = f"{parsed.channel}|{parsed.party}|{parsed.note if 'INV' not in parsed.note else ''}"
        label = cache.get(key) or classify_debit(row["narration"], suppliers)
        cache[key] = label
        employee = staff.get(parsed.party.upper()) if label.kind == kinds.PAYROLL else None
        labelled.append(
            {
                **row,
                "kind": label.kind,
                "category": label.category,
                "supplier_id": label.supplier_id,
                "employee_id": employee,
                "confidence": label.confidence,
                "counterparty": names.get(label.supplier_id or "", parsed.party.title()),
            }
        )
    return labelled
