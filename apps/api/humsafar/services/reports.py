"""Welcome Back: what happened during an absence, in numbers, words and a downloadable report."""

from __future__ import annotations

import re
from datetime import date, datetime
from pathlib import Path
from typing import Any

from fpdf import FPDF
from fpdf.enums import XPos, YPos

from humsafar.ai.narrate import day_text, short_day
from humsafar.domain import kinds
from humsafar.errors import NotFound
from humsafar.intelligence.context import Analysis
from humsafar.intelligence.insights import anomalies
from humsafar.languages import SCRIPT_CHARS, Language, is_regional, locale
from humsafar.money import inr
from humsafar.services import views
from humsafar.services.common import Row
from humsafar.services.payments import WAITING
from humsafar.store.base import Tx

FONTS = Path(__file__).resolve().parent.parent / "assets"


def build(tx: Tx, analysis: Analysis, delegation_id: str) -> Row:
    delegation = tx.get("delegations", delegation_id)
    if delegation is None or delegation["business_id"] != analysis.business["id"]:
        raise NotFound("unknown_delegation", "That handover was not found")
    if delegation["activated_at"] is None:
        raise NotFound("never_started", "This handover never started, so there is no report")
    since: datetime = delegation["activated_at"]
    until: datetime = delegation["ended_at"] or analysis.now
    frame = analysis.frame
    period = frame[(frame["occurred_at"] >= since) & (frame["occurred_at"] <= until)]
    by_day = views.expected_until(tx, analysis, delegation, until)

    expenses = int(period[period["kind"].isin(kinds.EXPENSE_KINDS)]["amount"].sum())
    cash_in = int(period[period["direction"] == "in"]["amount"].sum())
    cash_out = int(period[period["direction"] == "out"]["amount"].sum())
    by_kind = {
        str(k): int(v)
        for k, v in period[period["direction"] == "out"].groupby("kind")["amount"].sum().items()
    }

    transactions = [tx.get("transactions", i) for i in period["id"]]
    paid = [
        views.transaction_view(t) for t in transactions if t and t["kind"] == kinds.SUPPLIER_PAYMENT
    ]
    other = [
        views.transaction_view(t)
        for t in transactions
        if t and t["direction"] == "out" and t["kind"] != kinds.SUPPLIER_PAYMENT
    ]
    collected = [
        views.transaction_view(t) for t in transactions if t and t["kind"] == kinds.COLLECTION
    ]

    trail = views.audit_trail(tx, analysis.business["id"], delegation_id=delegation_id)
    delegate = tx.get("employees", delegation["delegate_id"])
    assert delegate is not None
    actions: dict[str, int] = {}
    for entry in trail:
        if entry["role"] == "employee":
            actions[entry["action"]] = actions.get(entry["action"], 0) + 1
    waiting = [
        views.request_view(tx, r)
        for r in tx.find("payment_requests", delegation_id=delegation_id)
        if r["status"] in WAITING
    ]
    pending = [
        views.task_view(tx, t, invoices=True)
        for t in tx.find("tasks", delegation_id=delegation_id)
        if t["status"] in {"open", "handed_back"}
        and t["due_on"] <= until.date()
        and t["kind"] != "operational"
    ]
    pending.sort(key=lambda t: t["due_on"])
    blocked = [e for e in trail if e["outcome"] == "blocked"]
    revenue = sum(r["actual_paise"] for r in by_day)
    expected = sum(r["expected_paise"] for r in by_day)
    return {
        "delegation": views.delegation_view(tx, delegation, min(until, analysis.now)),
        "since": since.isoformat(),
        "until": until.isoformat(),
        "finished": delegation["ended_at"] is not None,
        "acknowledged": delegation["acknowledged_at"] is not None,
        "days": max(1, len(by_day)),
        "revenue_paise": revenue,
        "expected_revenue_paise": expected,
        "expenses_paise": expenses,
        "cash_in_paise": cash_in,
        "cash_out_paise": cash_out,
        "net_paise": cash_in - cash_out,
        "closing_balance_paise": analysis.balance,
        "by_day": by_day,
        "by_kind": by_kind,
        "payments": paid,
        "other_payments": other,
        "collections": collected,
        "collected_paise": sum(c["amount_paise"] for c in collected),
        "actions": actions,
        "pending": pending,
        "waiting": waiting,
        "blocked": blocked,
        "unusual": anomalies(
            analysis, (analysis.today - since.date()).days + 1, delegation_id=delegation_id
        ),
        "follow_ups": _follow_ups(waiting, pending, blocked),
        "timeline": trail,
    }


def _follow_ups(waiting: list[Row], pending: list[Row], blocked: list[Row]) -> list[Row]:
    result: list[Row] = []

    def add(code: str, link: str, **params: Any) -> None:
        result.append({"code": code, "link": link, "params": params})

    for item in waiting[:2]:
        add(
            "follow.decide",
            "/owner/requests",
            name=item["beneficiary"],
            amount=item["amount_paise"],
        )
    for item in [p for p in pending if p["kind"] == "pay_supplier"][:2]:
        add("follow.pay", "/owner", name=item["title"], amount=item["amount_paise"])
    dues = [p for p in pending if p["kind"] == "collect_due"]
    if dues:
        add(
            "follow.collect",
            "/owner/ledger",
            name=dues[0]["title"],
            count=len(dues),
            amount=sum(d["amount_paise"] for d in dues),
        )
    if blocked:
        add("follow.blocked", "/owner/activity", count=len(blocked))
    if not result:
        add("follow.none", "/owner")
    return result


def summary_facts(report: Row) -> Row:
    """The facts an executive summary may use. Nothing else reaches the model."""
    biggest = max(report["payments"], key=lambda p: p["amount_paise"], default=None)
    return {
        "delegate": report["delegation"]["delegate"]["name"],
        "days": report["days"],
        "revenue_paise": report["revenue_paise"],
        "expected_revenue_paise": report["expected_revenue_paise"],
        "expenses_paise": report["expenses_paise"],
        "net_paise": report["net_paise"],
        "closing_balance_paise": report["closing_balance_paise"],
        "paid_count": sum(report["actions"].get(k, 0) for k in ("payment_made",))
        + sum(1 for e in report["timeline"] if e["action"] == "request_approved"),
        "collected_paise": report["collected_paise"],
        "waiting_count": len(report["waiting"]),
        "pending_count": len(report["pending"]),
        "blocked_count": len(report["blocked"]),
        "largest_payment_name": biggest["counterparty"] if biggest else None,
        "largest_payment_paise": biggest["amount_paise"] if biggest else 0,
    }


# -- PDF -------------------------------------------------------------------------------------------

NAVY, INK, MUTED, LINE = (0, 41, 112), (16, 24, 40), (102, 112, 133), (228, 231, 236)

_PDF_TEXT: dict[str, dict[str, str]] = {
    "en": {
        "title": "While you were away",
        "revenue": "Revenue",
        "forecast": "Forecast",
        "expenses": "Expenses",
        "net": "Net cash movement",
        "closing": "Closing balance",
        "dues": "Dues collected",
        "paid": "Supplier payments",
        "other": "Other payments",
        "pending": "Still to do",
        "waiting": "Waiting for your decision",
        "audit": "Activity record",
        "none": "Nothing to show",
        "note": "Synthetic demonstration data. All payments are simulated. Hackathon prototype, "
        "not an official Paytm document.",
    },
    "hi": {
        "title": "आपके पीछे क्या हुआ",
        "revenue": "बिक्री",
        "forecast": "अनुमान",
        "expenses": "ख़र्च",
        "net": "कैश में बदलाव",
        "closing": "आख़िरी बैलेंस",
        "dues": "उधारी वसूली",
        "paid": "सप्लायर पेमेंट",
        "other": "बाकी पेमेंट",
        "pending": "बाकी काम",
        "waiting": "आपके फ़ैसले का इंतज़ार",
        "audit": "पूरा रिकॉर्ड",
        "none": "कुछ नहीं",
        "note": "यह डेमो डेटा है। सभी पेमेंट नकली हैं। हैकाथॉन प्रोटोटाइप, Paytm का आधिकारिक दस्तावेज़ नहीं।",
    },
    "hinglish": {
        "title": "Aapke peeche kya hua",
        "revenue": "Bikri",
        "forecast": "Andaza",
        "expenses": "Kharcha",
        "net": "Cash mein badlav",
        "closing": "Aakhri balance",
        "dues": "Udhaar wapas aaya",
        "paid": "Supplier payments",
        "other": "Baaki payments",
        "pending": "Baaki kaam",
        "waiting": "Aapke faisle ka wait",
        "audit": "Poora record",
        "none": "Kuch nahi",
        "note": "Yeh demo data hai. Saare payments simulated hain. Hackathon prototype, Paytm ka "
        "official document nahi.",
    },
}


# Mukta covers Latin and Devanagari. Each other script gets its Noto Sans face, with Mukta behind
# it for names, digits and the rupee sign.
_SCRIPT_FONTS: dict[str, str] = {
    "gu": "NotoSansGujarati",
    "bn": "NotoSansBengali",
    "ta": "NotoSansTamil",
    "te": "NotoSansTelugu",
    "kn": "NotoSansKannada",
}


def _labels(language: Language) -> dict[str, str]:
    if is_regional(language):
        labels: dict[str, str] = locale(language)["pdf"]
        return labels
    return _PDF_TEXT[language]


class _Document(FPDF):
    note = ""
    body_font = "mukta"

    def footer(self) -> None:
        self.set_y(-14)
        self.set_font(self.body_font, size=7.5)
        self.set_text_color(*MUTED)
        self.cell(0, 5, self.note, align="L")
        self.set_y(-14)
        self.cell(0, 5, f"{self.page_no()}", align="R")


def to_pdf(report: Row, narrative: Row, business: Row, language: Language) -> bytes:
    t = _labels(language)
    pdf = _Document(format="A4")
    pdf.note = t["note"]
    pdf.add_font("mukta", "", str(FONTS / "Mukta-Regular.ttf"))
    pdf.add_font("mukta", "B", str(FONTS / "Mukta-SemiBold.ttf"))
    if face := _SCRIPT_FONTS.get(language):
        pdf.add_font("script", "", str(FONTS / f"{face}-Regular.ttf"))
        pdf.add_font("script", "B", str(FONTS / f"{face}-SemiBold.ttf"))
        pdf.body_font = "script"
        pdf.set_fallback_fonts(["mukta"], exact_match=False)
    pdf.set_text_shaping(True)
    pdf.set_auto_page_break(True, margin=20)
    pdf.set_margins(18, 18, 18)
    pdf.add_page()

    def line(
        text: str,
        size: float = 10,
        style: str = "",
        color: tuple[int, int, int] = INK,
        height: float = 5.6,
    ) -> None:
        pdf.set_font(pdf.body_font, style, size)
        pdf.set_text_color(*color)
        pdf.multi_cell(0, height, text, new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def rule() -> None:
        pdf.set_draw_color(*LINE)
        pdf.line(18, pdf.get_y(), 192, pdf.get_y())

    def section(title: str) -> None:
        pdf.ln(6)
        if pdf.get_y() > 250:
            pdf.add_page()
        line(title, 12, "B", NAVY, 7)
        rule()
        pdf.ln(1.5)

    script = re.compile(f"[{SCRIPT_CHARS[language]}]") if language in _SCRIPT_FONTS else None

    def cell(width: float, text: str, color: tuple[int, int, int], **options: Any) -> None:
        # Each cell picks its own face. fpdf2 2.9 mis-draws a cell that leans on fallback fonts
        # after another cell in the same row, so names and amounts never take the fallback path.
        pdf.set_font(pdf.body_font if script and script.search(text) else "mukta", "", 9.5)
        pdf.set_text_color(*color)
        pdf.cell(width, 6, text, **options)

    def pair(left: str, right: str, muted: str = "") -> None:
        cell(112, left[:64], INK)
        cell(32, muted, MUTED)
        cell(30, right, INK, align="R", new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    start, end = date.fromisoformat(report["since"][:10]), date.fromisoformat(report["until"][:10])
    line(business["name"], 9.5, "", MUTED)
    line(t["title"], 22, "B", NAVY, 11)
    line(
        f"{day_text(start.isoformat(), language)} - {day_text(end.isoformat(), language)}  |  "
        f"{report['delegation']['delegate']['name']}",
        10,
        "",
        MUTED,
    )
    pdf.ln(4)
    line(narrative["headline"], 13, "B", INK, 7)
    line(narrative["body"], 10.5)
    for point in narrative["points"]:
        line(f"-  {point}", 10)

    section(t["title"])
    for label, value in (
        (t["revenue"], report["revenue_paise"]),
        (t["forecast"], report["expected_revenue_paise"]),
        (t["expenses"], report["expenses_paise"]),
        (t["net"], report["net_paise"]),
        (t["dues"], report["collected_paise"]),
        (t["closing"], report["closing_balance_paise"]),
    ):
        pair(label, inr(value))

    for title, rows in ((t["paid"], report["payments"]), (t["other"], report["other_payments"])):
        section(title)
        for row in rows:
            pair(row["counterparty"], inr(row["amount_paise"]), short_day(row["at"], language))
        if not rows:
            line(t["none"], 9.5, "", MUTED)
    for title, rows, key in (
        (t["waiting"], report["waiting"], "beneficiary"),
        (t["pending"], report["pending"], "title"),
    ):
        section(title)
        for row in rows:
            due = row.get("due_on")
            pair(row[key], inr(row["amount_paise"] or 0), short_day(due, language) if due else "")
        if not rows:
            line(t["none"], 9.5, "", MUTED)
    section(t["audit"])
    for entry in report["timeline"]:
        moment = datetime.fromisoformat(entry["at"])
        amount = entry["params"].get("amount_paise")
        name = (
            entry["params"].get("name")
            or entry["params"].get("title")
            or entry["params"].get("beneficiary")
            or ""
        )
        pair(
            f"{entry['actor']}: {entry['action'].replace('_', ' ')} {name}".strip(),
            inr(amount) if amount else "",
            f"{moment:%d %b %H:%M}",
        )
    return bytes(pdf.output())
