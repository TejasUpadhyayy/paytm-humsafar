"""Presenter controls. Simulated days run through exactly the same services as real requests.

Nothing here writes a payment directly. The stand-in for Ramesh calls ``payments.submit`` and is
refused, limited or asked to wait just like the person would be.
"""

from __future__ import annotations

import random
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from functools import partial
from typing import Any

from humsafar.clock import at
from humsafar.domain import kinds
from humsafar.errors import Conflict, DomainError, Forbidden, Invalid
from humsafar.intelligence.commitments import upcoming
from humsafar.intelligence.context import analyse
from humsafar.seed import demand
from humsafar.services import delegations, ledger, payments
from humsafar.services.common import Actor, Row, audit, emit
from humsafar.store.base import Store, Tx, new_id

Step = tuple[datetime, Callable[[Tx, datetime], Any]]


class Simulator:
    def __init__(self, store: Store, business_id: str, seed: int):
        self.store = store
        self.business_id = business_id
        self.seed = seed

    # -- people --------------------------------------------------------------------------------

    def owner(self, tx: Tx) -> Actor:
        member = tx.find("memberships", business_id=self.business_id, role="owner")[0]
        user = tx.get("users", member["user_id"])
        assert user is not None
        return Actor(user["id"], user["name"], "owner", self.business_id)

    def _delegate(self, tx: Tx) -> Actor:
        delegation = delegations.current(tx, self.business_id)
        if delegation is None or delegation["status"] != "active":
            raise Conflict("not_away", "Start Away Mode first")
        employee = tx.get("employees", delegation["delegate_id"])
        assert employee is not None
        return Actor(
            employee["user_id"], employee["name"], "employee", self.business_id, employee["id"]
        )

    # -- clock ---------------------------------------------------------------------------------

    def set_clock(self, tx: Tx, now: datetime) -> None:
        offset = int((now - datetime.now(UTC)).total_seconds())
        tx.update("businesses", self.business_id, clock_offset_seconds=offset)

    def advance(self, now: datetime, target: datetime) -> dict[str, int]:
        """Live through every hour between now and the target."""
        if target <= now:
            raise Invalid("bad_target", "Time can only move forward")
        counts = {"events": 0, "refused": 0}
        day = now.date()
        while day <= target.date():
            for moment, step in self._day(day, now, target):
                try:
                    with self.store.tx() as tx:
                        business = tx.get("businesses", self.business_id)
                        assert business is not None
                        delegations.tick(tx, business, moment)
                        step(tx, moment)
                    counts["events"] += 1
                except DomainError:
                    counts["refused"] += 1  # A real refusal, e.g. the allowance is used up.
            day += timedelta(days=1)
        with self.store.tx() as tx:
            self.set_clock(tx, target)
            business = tx.get("businesses", self.business_id)
            assert business is not None
            delegations.tick(tx, business, target)
            emit(tx, self.business_id, "clock.changed", target)
        return counts

    def _day(self, day: date, now: datetime, target: datetime) -> list[Step]:
        rng = random.Random(f"{self.seed}:{day.isoformat()}:live-b")
        with self.store.tx() as tx:
            business = tx.get("businesses", self.business_id)
            assert business is not None
            origin = business["records_from"]
        steps: list[Step] = []
        for event in demand.sales_for_day(rng, day, origin):
            steps.append((event.at, partial(self._sale, event=event)))
        for event, customer in demand.credit_sales_for_day(rng, day):
            steps.append((event.at, partial(self._credit, event=event, terms=customer.terms)))
        steps.append((at(day, 8, 5), partial(self._invoices_arrive, rng=rng)))
        for hour, minute in ((11, 40), (15, 20), (18, 45)):
            steps.append((at(day, hour, minute), self._work(rng)))
        steps.append((at(day, 21, 45), self._close_shop))
        steps = [s for s in steps if now < s[0] <= target]
        return sorted(steps, key=lambda s: s[0])

    # -- the neighbourhood -----------------------------------------------------------------------

    def _sale(self, tx: Tx, now: datetime, event: demand.Event) -> None:
        delegation = delegations.current(tx, self.business_id)
        running = delegation["id"] if delegation and delegation["status"] == "active" else None
        ledger.record(
            tx,
            self.business_id,
            now,
            kind=event.kind,
            category=event.category,
            amount_paise=event.amount * 100,
            method=event.method,
            narration=event.narration,
            counterparty=event.counterparty,
            created_by=None,
            source="simulator",
            delegation_id=running,
        )

    def _credit(self, tx: Tx, now: datetime, event: demand.Event, terms: int) -> None:
        receivable = new_id("rcv")
        tx.insert(
            "receivables",
            {
                "id": receivable,
                "business_id": self.business_id,
                "customer_id": event.customer_id,
                "amount_paise": event.amount * 100,
                "issued_on": now.date(),
                "due_on": now.date() + timedelta(days=terms),
                "status": "open",
                "created_at": now,
            },
        )
        ledger.record(
            tx,
            self.business_id,
            now,
            kind=event.kind,
            category=event.category,
            amount_paise=event.amount * 100,
            method="credit",
            narration=event.narration,
            counterparty=event.counterparty,
            created_by=None,
            source="simulator",
            customer_id=event.customer_id,
            receivable_id=receivable,
        )

    def _invoices_arrive(self, tx: Tx, now: datetime, rng: random.Random) -> None:
        """Predicted bills become real invoices, rarely for exactly the predicted amount."""
        for bill in tx.find(
            "obligations", business_id=self.business_id, status="open", source="predicted"
        ):
            if bill["due_on"] != now.date() or not bill["supplier_id"]:
                continue
            amount = round(bill["amount_paise"] * rng.gauss(0.98, 0.04) / 1000) * 1000
            tx.update(
                "obligations",
                bill["id"],
                source="invoice",
                amount_paise=amount,
                invoice_number=f"INV {rng.randint(1900, 4999)}",
                updated_at=now,
            )
            for task in tx.find("tasks", business_id=self.business_id, obligation_id=bill["id"]):
                tx.update("tasks", task["id"], amount_paise=amount)

    # -- whoever is in charge ------------------------------------------------------------------

    def _work(self, rng: random.Random) -> Callable[[Tx, datetime], None]:
        def step(tx: Tx, now: datetime) -> None:
            delegation = delegations.current(tx, self.business_id)
            if delegation and delegation["status"] == "active":
                self._delegate_works(tx, now, rng)
            elif delegation is None or delegation["status"] == "scheduled":
                self._owner_works(tx, now, rng)

        return step

    def _delegate_works(self, tx: Tx, now: datetime, rng: random.Random) -> None:
        actor = self._delegate(tx)
        delegation = delegations.require_active(tx, actor, now)
        tasks = [
            t
            for t in tx.find("tasks", delegation_id=delegation["id"], status="open")
            if t["due_on"] <= now.date()
        ]
        for task in sorted(tasks, key=lambda t: (t["due_on"], t["id"])):
            try:
                if task["kind"] == "pay_supplier":
                    # Once refused by the owner, a person would not keep asking every few hours.
                    asked = tx.find(
                        "payment_requests",
                        delegation_id=delegation["id"],
                        obligation_id=task["obligation_id"],
                    )
                    if any(r["status"] == "rejected" for r in asked):
                        continue
                    payments.submit(
                        tx,
                        actor,
                        now,
                        amount_paise=task["amount_paise"],
                        idempotency_key=new_id("sim"),
                        obligation_id=task["obligation_id"],
                    )
                elif task["kind"] == "collect_due" and rng.random() < 0.55:
                    payments.collect_due(tx, actor, task["receivable_id"], now, method="upi")
                elif task["kind"] == "operational" and task["title"] == "check_stock":
                    payments.complete_task(tx, actor, task["id"], now)
            except DomainError:
                continue
        if rng.random() < 0.3:
            note, low, high = rng.choice((("Chai nashta staff", 90, 180), ("Auto fare", 80, 220)))
            payments.record_expense(
                tx, actor, now, amount_paise=rng.randint(low, high) * 100, note=note
            )

    def _owner_works(self, tx: Tx, now: datetime, rng: random.Random) -> None:
        """With no handover running, Rajesh pays whatever is due, as he always does."""
        business = tx.get("businesses", self.business_id)
        assert business is not None
        owner = self.owner(tx)
        analysis = analyse(tx, business, now)
        today = now.date()
        for item in upcoming(analysis, today, today + timedelta(days=1)):
            if item.status == "scheduled":
                continue
            obligation_id = item.obligation_id
            if obligation_id is None:
                obligation_id = new_id("obl")
                tx.insert(
                    "obligations",
                    {
                        "id": obligation_id,
                        "business_id": self.business_id,
                        "kind": item.kind,
                        "supplier_id": item.supplier_id,
                        "title": item.title,
                        "amount_paise": item.amount,
                        "due_on": item.due_on,
                        "status": "open",
                        "source": "predicted",
                        "pattern_id": item.pattern_key,
                        "is_critical": item.critical,
                        "created_at": now,
                        "updated_at": now,
                    },
                )
            payments.owner_pay(tx, owner, obligation_id, now)
        for due in analysis.receivables:
            if (
                due["status"] == "open"
                and analysis.expected_receipt(due) <= today + timedelta(days=1)
                and rng.random() < 0.5
            ):
                ledger.settle_receivable(
                    tx,
                    self.business_id,
                    due["id"],
                    now,
                    method="upi",
                    created_by=owner.user_id,
                    source="simulator",
                )

    def _close_shop(self, tx: Tx, now: datetime) -> None:
        delegation = delegations.current(tx, self.business_id)
        if not delegation or delegation["status"] != "active":
            return
        actor = self._delegate(tx)
        for task in tx.find(
            "tasks", delegation_id=delegation["id"], status="open", kind="operational"
        ):
            if task["due_on"] <= now.date():
                payments.complete_task(tx, actor, task["id"], now)

    # -- single triggers -----------------------------------------------------------------------

    def customers(self, now: datetime, count: int = 5) -> int:
        """A short rush at the counter."""
        rng = random.Random()
        total = 0
        with self.store.tx() as tx:
            for _ in range(count):
                name = rng.choice(demand.SHOPPERS)
                event = demand.Event(
                    now,
                    "in",
                    kinds.SALE,
                    "Counter sales",
                    rng.randint(14, 160) * 5,
                    "upi",
                    f"UPI/CR/{demand.reference(rng)}/{name}/{rng.choice(demand.BANKS)}/STORE QR",
                    name.title(),
                )
                self._sale(tx, now, event)
                total += event.amount * 100
            emit(tx, self.business_id, "money.changed", now)
        return total

    def supplier_payment(self, now: datetime, *, large: bool) -> Row:
        """Ramesh pays a routine bill, or tries one that is above his limit."""
        with self.store.tx() as tx:
            actor = self._delegate(tx)
            delegation = delegations.require_active(tx, actor, now)
            tasks = [
                t
                for t in tx.find(
                    "tasks", delegation_id=delegation["id"], status="open", kind="pay_supplier"
                )
                if bool(t["needs_approval"]) == large
            ]
            # Bills that have arrived come before ones only expected from past habits.

            def expected(task: Row) -> bool:
                bill = tx.get("obligations", task["obligation_id"] or "")
                return bill is None or bill["source"] != "invoice"

            tasks.sort(key=lambda t: (expected(t), t["due_on"]))
            if tasks:
                row, _ = payments.submit(
                    tx,
                    actor,
                    now,
                    amount_paise=tasks[0]["amount_paise"],
                    idempotency_key=new_id("sim"),
                    obligation_id=tasks[0]["obligation_id"],
                )
                return row
            if not large:
                raise Conflict("nothing_due", "Every routine bill is already paid")
            supplier_id = delegations.suppliers_of(tx, delegation["id"])[0]
            row, _ = payments.submit(
                tx,
                actor,
                now,
                amount_paise=max(28000_00, delegation["per_payment_limit_paise"] + 1000_00),
                idempotency_key=new_id("sim"),
                supplier_id=supplier_id,
                note="Extra stock for the weekend",
            )
            return row

    def unexpected_expense(self, now: datetime) -> Row:
        with self.store.tx() as tx:
            actor = self._delegate(tx)
            return payments.record_expense(
                tx,
                actor,
                now,
                amount_paise=6_800_00,
                method="cash",
                note="Fridge compressor repair",
            )

    def restricted_attempt(self, now: datetime) -> Row:
        """Scenario C: pay somebody the owner never approved. Always refused by the server."""
        with self.store.tx() as tx:
            actor = self._delegate(tx)
        try:
            with self.store.tx() as tx:
                payments.submit(
                    tx,
                    actor,
                    now,
                    amount_paise=9_500_00,
                    idempotency_key=new_id("sim"),
                    beneficiary="Quick Traders",
                )
        except Forbidden as error:
            with self.store.tx() as tx:
                payments.blocked(tx, actor, now, error.code, error.details)
            return {"blocked": True, "code": error.code}
        raise AssertionError("An unauthorised payment must never succeed")

    def low_balance(self, now: datetime) -> Row:
        """The owner moves money to savings, leaving the shop short."""
        with self.store.tx() as tx:
            business = tx.lock("businesses", self.business_id)
            assert business is not None
            amount = business["balance_paise"] - 18_500_00
            if amount <= 0:
                raise Conflict("already_low", "The balance is already low")
            owner = self.owner(tx)
            row = ledger.record(
                tx,
                self.business_id,
                now,
                kind=kinds.DRAWING,
                category="Owner drawing",
                amount_paise=amount,
                method="bank",
                narration="SIMULATED/RAJESH SHARMA SELF/TRANSFER TO SAVINGS",
                counterparty="Transfer to savings",
                created_by=owner.user_id,
                source="owner",
            )
            audit(
                tx,
                owner,
                now,
                "owner_withdrew",
                entity_type="transaction",
                entity_id=row["id"],
                amount_paise=amount,
            )
            emit(tx, self.business_id, "money.changed", now)
            return row
