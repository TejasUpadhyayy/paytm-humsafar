"""Six months of raw bank and till records, generated so the books always balance.

Supplier invoices are derived from the goods actually sold since that supplier's last delivery, so
revenue, purchases and gross margin agree with each other. The generator emits raw narrations
only. Classification and supplier matching are done afterwards by the intelligence layer, and the
``truth`` map is kept apart purely to evaluate it.
"""

from __future__ import annotations

import random
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from humsafar.clock import at
from humsafar.domain import kinds
from humsafar.money import rupees
from humsafar.seed import business as biz
from humsafar.seed import demand

Record = dict[str, Any]
HISTORY_DAYS = 184
DEMO_HOUR, DEMO_MINUTE = 11, 10

PETTY = (
    ("AUTO FARE DELIVERY", "Transport", 60, 240),
    ("TEA AND SNACKS STAFF", "Refreshments", 80, 220),
    ("CLEANING SUPPLIES SHOP", "Cleaning", 120, 420),
    ("TEMPO CHARGES GODOWN", "Transport", 350, 900),
    ("BILL ROLLS STATIONERY", "Stationery", 150, 480),
    ("TUBELIGHT REPLACEMENT", "Repairs", 180, 520),
)


@dataclass
class History:
    transactions: list[Record] = field(default_factory=list)
    receivables: list[Record] = field(default_factory=list)
    obligations: list[Record] = field(default_factory=list)
    truth: dict[str, tuple[str, str, str | None]] = field(default_factory=dict)
    start: date = date(2000, 1, 1)
    now: datetime = datetime.min


class _Builder:
    def __init__(self, seed: int, anchor: date):
        self.rng = random.Random(f"{seed}:{anchor.isoformat()}")
        self.anchor = anchor
        self.now = at(anchor, DEMO_HOUR, DEMO_MINUTE)
        self.start = anchor - timedelta(days=HISTORY_DAYS)
        self.out = History(start=self.start, now=self.now)
        self.counter = 0
        self.balance = biz.OPENING_BALANCE_RUPEES

    def add(
        self,
        when: datetime,
        direction: str,
        kind: str,
        category: str,
        amount: int,
        method: str,
        narration: str,
        counterparty: str,
        *,
        supplier: str | None = None,
        customer: str | None = None,
        receivable: str | None = None,
        employee: str | None = None,
        flags: list[str] | None = None,
    ) -> str | None:
        if when > self.now:
            return None
        self.counter += 1
        self.balance += kinds.cash_effect(direction, amount)
        row_id = f"txn_{self.counter:06d}"
        known = direction != "out"  # Debits arrive unlabelled, exactly like a bank feed.
        self.out.transactions.append(
            {
                "id": row_id,
                "business_id": biz.BUSINESS_ID,
                "occurred_at": when,
                "direction": direction,
                "kind": kind if known else "unclassified",
                "category": category if known else "Unclassified",
                "amount_paise": rupees(amount),
                "method": method,
                "narration": narration,
                "counterparty": counterparty,
                "supplier_id": None,
                "customer_id": customer,
                "employee_id": None,
                "obligation_id": None,
                "receivable_id": receivable,
                "payment_request_id": None,
                "delegation_id": None,
                "created_by": biz.OWNER_USER,
                "source": "seed",
                "confidence": 1.0 if known else None,
                "reference": narration.split("/")[2] if narration.startswith("UPI/") else None,
                "flags": flags or [],
                "created_at": when,
            }
        )
        self.out.truth[row_id] = (kind, category, supplier or employee)
        return row_id

    def debit_text(self, alias: str, note: str) -> tuple[str, str]:
        ref = demand.reference(self.rng)
        if self.rng.random() < 0.72:
            return "upi", f"UPI/DR/{ref}/{alias}/{self.rng.choice(demand.BANKS)}/{note}"
        return "bank", f"NEFT DR-{ref[:9]}-{alias}-{note}"

    def build(self) -> History:
        rng = self.rng
        owed: dict[str, float] = {s.id: 0.0 for s in (*biz.SUPPLIERS, biz.IRREGULAR)}
        invoice = 1180
        day = self.start
        while day <= self.anchor:
            revenue = 0
            for event in demand.sales_for_day(rng, day, self.start):
                revenue += event.amount
                self.add(
                    event.at,
                    event.direction,
                    event.kind,
                    event.category,
                    event.amount,
                    event.method,
                    event.narration,
                    event.counterparty,
                )
            for event, customer in demand.credit_sales_for_day(rng, day):
                revenue += event.amount
                self._credit(event, customer, day)

            cost = revenue * (1 - biz.GROSS_MARGIN)
            for supplier in biz.SUPPLIERS:
                owed[supplier.id] += cost * supplier.share * rng.uniform(0.95, 1.05)
                if day < self.anchor and self._falls_due(supplier, day):
                    invoice += rng.randint(1, 6)
                    self._pay_supplier(supplier, owed[supplier.id], day, invoice)
                    owed[supplier.id] = 0.0
            owed[biz.IRREGULAR.id] += cost * biz.IRREGULAR.share
            if rng.random() < 0.075 and owed[biz.IRREGULAR.id] > 2500 and day < self.anchor:
                self._pay_supplier(biz.IRREGULAR, owed[biz.IRREGULAR.id], day, invoice + 4000)
                owed[biz.IRREGULAR.id] = 0.0

            self._overheads(day)
            day += timedelta(days=1)

        self._surprises()
        self._open_invoices(owed, invoice)
        self.out.transactions.sort(key=lambda row: (row["occurred_at"], row["id"]))
        return self.out

    def _falls_due(self, supplier: biz.SupplierSeed, day: date) -> bool:
        if supplier.weekdays:
            return day.weekday() in supplier.weekdays
        return (
            day - self.anchor
        ).days % supplier.every_days == supplier.phase % supplier.every_days

    def _pay_supplier(
        self, supplier: biz.SupplierSeed, amount: float, day: date, invoice: int
    ) -> None:
        paid_on = day + timedelta(days=1) if self.rng.random() < 0.06 else day
        if paid_on >= self.anchor:
            paid_on = day
        method, text = self.debit_text(self.rng.choice(supplier.aliases), f"INV {invoice}")
        self.add(
            at(paid_on, self.rng.randint(10, 17), self.rng.randint(0, 59)),
            "out",
            kinds.SUPPLIER_PAYMENT,
            supplier.category,
            max(500, round(amount / 10) * 10),
            method,
            text,
            "",
            supplier=supplier.id,
        )

    def _credit(self, event: demand.Event, customer: biz.CustomerSeed, day: date) -> None:
        if event.at > self.now:
            return
        receivable_id = f"rcv_{len(self.out.receivables) + 1:05d}"
        settled = demand.settle_date(self.rng, customer, day)
        paid = settled < self.anchor
        self.add(
            event.at,
            "none",
            event.kind,
            event.category,
            event.amount,
            "credit",
            event.narration,
            event.counterparty,
            customer=customer.id,
            receivable=receivable_id,
        )
        when = at(settled, self.rng.randint(10, 20), self.rng.randint(0, 59))
        self.out.receivables.append(
            {
                "id": receivable_id,
                "business_id": biz.BUSINESS_ID,
                "customer_id": customer.id,
                "amount_paise": rupees(event.amount),
                "issued_on": day,
                "due_on": day + timedelta(days=customer.terms),
                "status": "settled" if paid else "open",
                "settled_at": when if paid else None,
                "created_at": event.at,
            }
        )
        if paid:
            self.add(
                when,
                "in",
                kinds.COLLECTION,
                "Credit collected",
                event.amount,
                "upi",
                f"UPI/CR/{demand.reference(self.rng)}/{customer.name.upper()}/"
                f"{self.rng.choice(demand.BANKS)}/KHATA",
                customer.name,
                customer=customer.id,
                receivable=receivable_id,
            )

    def _overheads(self, day: date) -> None:
        rng = self.rng
        if day == self.anchor:
            return
        if day.day == 28:
            for person in biz.EMPLOYEES:
                self.add(
                    at(day, 18, rng.randint(0, 40)),
                    "out",
                    kinds.PAYROLL,
                    "Salary",
                    person.salary,
                    "bank",
                    f"NEFT DR-{demand.reference(rng)[:9]}-{person.name.upper()}-SALARY "
                    f"{day:%b}".upper(),
                    "",
                    employee=person.id,
                )
        rent_day = 1 + (day.month * 7 + day.year) % 3
        if day.day == rent_day:
            method, text = self.debit_text("M J PROPERTIES", f"SHOP RENT {day:%b}".upper())
            self.add(
                at(day, 11, rng.randint(0, 50)),
                "out",
                kinds.RENT,
                "Rent",
                biz.RENT_RUPEES,
                method,
                text,
                "",
            )
        if day.day == 12 + (day.month % 2):
            season = 1.22 if day.month in (4, 5, 6, 10) else 1.0
            method, text = self.debit_text("SUBURBAN POWER BILLDESK", "ELECTRICITY BILL")
            self.add(
                at(day, 12, rng.randint(0, 50)),
                "out",
                kinds.UTILITY,
                "Electricity",
                round(rng.gauss(8300, 420) * season / 10) * 10,
                method,
                text,
                "",
            )
        if day.day == 7:
            method, text = self.debit_text("GIGALINK BROADBAND", "INTERNET AUTOPAY")
            self.add(at(day, 9, 5), "out", kinds.UTILITY, "Internet", 1179, method, text, "")
        if day.day in (6, 20):
            method, text = self.debit_text("RAJESH SHARMA SELF", "TRANSFER TO SAVINGS")
            self.add(
                at(day, 21, rng.randint(0, 40)),
                "out",
                kinds.DRAWING,
                "Owner drawing",
                self._drawing(),
                method,
                text,
                "",
            )
        if rng.random() < 0.52:
            text, category, low, high = rng.choice(PETTY)
            self.add(
                at(day, rng.randint(9, 20), rng.randint(0, 59)),
                "out",
                kinds.EXPENSE,
                category,
                round(rng.randint(low, high) / 10) * 10,
                "cash",
                f"CASH/{text}",
                "",
            )

    def _drawing(self) -> int:
        """The family takes home what the shop can spare, never draining it."""
        spare = 0.45 * (self.balance - 130000)
        return int(min(64000, max(12000, spare)) // 1000) * 1000

    def _surprises(self) -> None:
        """Irregular events the intelligence layer has to cope with."""
        for days_ago, text, category, amount in (
            (52, "COOLCARE FRIDGE COMPRESSOR REPAIR", "Repairs", 7800),
            (97, "SHUTTER WELDING REPAIR WORK", "Repairs", 3400),
            (131, "SHOP LICENCE RENEWAL FEES", "Licences", 4250),
        ):
            day = self.anchor - timedelta(days=days_ago)
            method, narration = self.debit_text(text, "ONE TIME")
            self.add(at(day, 15, 20), "out", kinds.EXPENSE, category, amount, method, narration, "")
        # Same supplier, same amount, minutes apart. Two genuine invoices that look like a mistake.
        day = self.anchor - timedelta(days=19)
        for minute, number in ((10, 2291), (14, 2292)):
            self.add(
                at(day, 16, minute),
                "out",
                kinds.SUPPLIER_PAYMENT,
                "Packaged foods",
                6400,
                "upi",
                f"UPI/DR/{demand.reference(self.rng)}/METROLINE FMCG DIST/HDFC/INV {number}",
                "",
                supplier="sup_fmcg",
            )

    def _open_invoices(self, owed: dict[str, float], invoice: int) -> None:
        """Bills already in hand. Exact amounts, unlike the predicted ones."""
        bills = {s.id: s for s in biz.SUPPLIERS}
        for supplier_id, amount in (
            ("sup_bakery", 4500),
            ("sup_oils", 28000),
            ("sup_dairy", None),
        ):
            supplier = bills[supplier_id]
            day = self.anchor
            while not self._falls_due(supplier, day) or day == self.anchor:
                day += timedelta(days=1)
            if amount is None:
                cover = 7 / max(1, (self.anchor - self._last_due(supplier)).days)
                amount = round(owed[supplier_id] * cover / 10) * 10
            invoice += 7
            issued = self.now - timedelta(days=1, hours=3)
            self.out.obligations.append(
                {
                    "id": f"obl_{supplier_id[4:]}_open",
                    "business_id": biz.BUSINESS_ID,
                    "kind": kinds.SUPPLIER_PAYMENT,
                    "supplier_id": supplier_id,
                    "employee_id": None,
                    "title": supplier.name,
                    "amount_paise": rupees(amount),
                    "due_on": day,
                    "status": "open",
                    "source": "invoice",
                    "pattern_id": None,
                    "is_critical": supplier.critical,
                    "invoice_number": f"INV {invoice}",
                    "transaction_id": None,
                    "scheduled_by": None,
                    "scheduled_for": None,
                    "created_at": issued,
                    "updated_at": issued,
                }
            )

    def _last_due(self, supplier: biz.SupplierSeed) -> date:
        day = self.anchor - timedelta(days=1)
        while not self._falls_due(supplier, day):
            day -= timedelta(days=1)
        return day


def build_history(seed: int, anchor: date) -> History:
    return _Builder(seed, anchor).build()
