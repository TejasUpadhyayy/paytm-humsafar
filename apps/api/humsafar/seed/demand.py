"""Customer demand for the fictional shop. Used for seeded history and for simulated days alike."""

from __future__ import annotations

import random
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from humsafar.clock import at
from humsafar.domain import kinds
from humsafar.seed.business import CUSTOMERS, CustomerSeed

BASE_DAILY_RUPEES = 25400
DAILY_TREND = 0.00035

WEEKDAY_FACTOR = (0.95, 0.96, 0.98, 0.99, 1.03, 1.15, 1.20)

# Days on which neighbourhood demand builds up. Shoppers stock up in the preceding days.
FESTIVALS: dict[date, tuple[str, float]] = {
    date(2025, 8, 27): ("Ganesh Chaturthi", 0.28),
    date(2025, 10, 20): ("Diwali", 0.42),
    date(2025, 12, 25): ("Christmas", 0.10),
    date(2026, 1, 14): ("Makar Sankranti", 0.12),
    date(2026, 3, 4): ("Holi", 0.18),
    date(2026, 3, 20): ("Eid", 0.16),
    date(2026, 8, 28): ("Raksha Bandhan", 0.14),
    date(2026, 9, 14): ("Ganesh Chaturthi", 0.28),
    date(2026, 10, 20): ("Dussehra", 0.18),
    date(2026, 11, 8): ("Diwali", 0.42),
    date(2026, 12, 25): ("Christmas", 0.10),
    date(2027, 1, 14): ("Makar Sankranti", 0.12),
    date(2027, 3, 10): ("Eid", 0.16),
    date(2027, 3, 22): ("Holi", 0.18),
    date(2027, 9, 4): ("Ganesh Chaturthi", 0.28),
    date(2027, 10, 29): ("Diwali", 0.42),
}

HOUR_WEIGHTS = {
    7: 2,
    8: 6,
    9: 9,
    10: 8,
    11: 6,
    12: 5,
    13: 3,
    14: 2,
    15: 2,
    16: 4,
    17: 7,
    18: 10,
    19: 12,
    20: 11,
    21: 7,
    22: 2,
}
OPEN_HOUR, CLOSE_HOUR = 7, 22

SHOPPERS = (
    "ANJALI S",
    "ROHAN M",
    "FATIMA K",
    "VIKAS P",
    "SNEHA D",
    "ARJUN N",
    "KAVITA R",
    "JOSEPH D",
    "NIKHIL B",
    "RUTUJA G",
    "IMTIAZ A",
    "PRIYA V",
    "MANISH T",
    "DEEPA I",
    "SAMEER Q",
    "GEETA L",
    "HARSH J",
    "LEENA F",
    "OMKAR W",
    "SWATI C",
    "YUSUF H",
    "NEHA U",
    "TANVI Z",
    "RAKESH O",
)
BANKS = ("HDFC", "SBIN", "ICIC", "UTIB", "KKBK", "BARB", "PYTM", "UBIN")


@dataclass(frozen=True)
class Event:
    at: datetime
    direction: str
    kind: str
    category: str
    amount: int  # rupees
    method: str
    narration: str
    counterparty: str
    customer_id: str | None = None


def festival_factor(day: date) -> float:
    boost = 0.0
    for when, (_, size) in FESTIVALS.items():
        lead = (when - day).days
        if 0 <= lead <= 5:
            boost = max(boost, size * (1 - abs(lead - 1.5) / 6))
    return 1 + boost


def demand_factor(day: date, origin: date) -> float:
    factor = WEEKDAY_FACTOR[day.weekday()] * festival_factor(day)
    factor *= 1 + DAILY_TREND * (day - origin).days
    if day.day <= 7:
        factor *= 1.09  # Salaries land, monthly shopping happens.
    elif day.day >= 24:
        factor *= 0.95
    if day.month == 7:
        factor *= 0.97
    return factor


def reference(rng: random.Random) -> str:
    return "".join(str(rng.randint(0, 9)) for _ in range(12))


def _moment(rng: random.Random, day: date) -> datetime:
    hour = rng.choices(list(HOUR_WEIGHTS), weights=list(HOUR_WEIGHTS.values()))[0]
    return at(day, hour, rng.randint(0, 59), rng.randint(0, 59))


def _basket(rng: random.Random, average: float) -> int:
    """Grocery baskets are log-normal: many small ones, a few monthly shops."""
    value = average * rng.lognormvariate(-0.18, 0.6)
    return max(20, round(value / 5) * 5 if rng.random() < 0.6 else round(value))


def sales_for_day(rng: random.Random, day: date, origin: date) -> list[Event]:
    target = BASE_DAILY_RUPEES * demand_factor(day, origin) * rng.gauss(1.0, 0.055)
    events: list[Event] = []

    upi_total = target * rng.uniform(0.48, 0.54)
    upi_count = max(12, round(rng.gauss(30, 3) * demand_factor(day, origin)))
    for _ in range(upi_count):
        name = rng.choice(SHOPPERS)
        events.append(
            Event(
                _moment(rng, day),
                "in",
                kinds.SALE,
                "Counter sales",
                _basket(rng, upi_total / upi_count),
                "upi",
                f"UPI/CR/{reference(rng)}/{name}/{rng.choice(BANKS)}/STORE QR",
                name.title(),
            )
        )

    card_count = rng.choice((1, 2, 2, 3, 3, 4))
    for _ in range(card_count):
        events.append(
            Event(
                _moment(rng, day),
                "in",
                kinds.SALE,
                "Counter sales",
                _basket(rng, 1150),
                "card",
                f"POS/CR/{reference(rng)[:8]}/CARD XX{rng.randint(1000, 9999)}",
                "Card payment",
            )
        )

    # The till is counted three times a day, so cash arrives in batches.
    cash_total = target * rng.uniform(0.31, 0.37)
    for hour, share in ((12, 0.36), (17, 0.22), (22, 0.42)):
        amount = round(cash_total * share * rng.uniform(0.9, 1.1) / 10) * 10
        events.append(
            Event(
                at(day, hour, rng.randint(2, 28)),
                "in",
                kinds.SALE,
                "Counter sales",
                amount,
                "cash",
                f"CASH SALES TILL 1 {day:%d%m}",
                "Cash till",
            )
        )
    events.sort(key=lambda e: e.at)
    return events


def credit_sales_for_day(rng: random.Random, day: date) -> list[tuple[Event, CustomerSeed]]:
    results: list[tuple[Event, CustomerSeed]] = []
    for _ in range(rng.choices((0, 1, 2), weights=(45, 42, 13))[0]):
        customer = rng.choices(CUSTOMERS, weights=[c.weight for c in CUSTOMERS])[0]
        amount = max(200, round(rng.gauss(customer.average, customer.average * 0.22) / 10) * 10)
        results.append(
            (
                Event(
                    at(day, rng.choice((9, 10, 11, 17, 18)), rng.randint(0, 59)),
                    "none",
                    kinds.CREDIT_SALE,
                    "Sold on credit",
                    amount,
                    "credit",
                    f"KHATA SALE {customer.name.upper()}",
                    customer.name,
                    customer.id,
                ),
                customer,
            )
        )
    return results


def settle_date(rng: random.Random, customer: CustomerSeed, issued: date) -> date:
    return issued + timedelta(days=max(1, customer.terms + rng.randint(*customer.delay)))
