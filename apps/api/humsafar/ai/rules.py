"""Deterministic instruction reader for English, Hindi and Hinglish.

It does two jobs: it is the labelled fallback when no LLM is available, and it is an independent
check on the dates an LLM returns.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Any

from rapidfuzz import fuzz

from humsafar.ai.transliterate import fold, romanise

# Every key below is written in "folded" spelling: w becomes v, double letters collapse.
_NUMBER_WORDS = {
    "ek": 1,
    "do": 2,
    "tin": 3,
    "char": 4,
    "panch": 5,
    "che": 6,
    "chah": 6,
    "cha": 6,
    "sat": 7,
    "ath": 8,
    "nau": 9,
    "das": 10,
    "dus": 10,
    "gyarah": 11,
    "barah": 12,
    "terah": 13,
    "chaudah": 14,
    "pandrah": 15,
    "pandra": 15,
    "bis": 20,
    "ikis": 21,
    "pachis": 25,
    "tis": 30,
    "a": 1,
    "an": 1,
    "one": 1,
    "tvo": 2,
    "thre": 3,
    "thri": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "eleven": 11,
    "tvelve": 12,
    "fourtin": 14,
    "fiftin": 15,
    "tventy": 20,
    "thirty": 30,
}
_WEEKDAYS = {
    0: ("monday", "mon", "somvar", "somavar", "mande"),
    1: ("tuesday", "tue", "tues", "mangalvar", "mangal"),
    2: ("vednesday", "ved", "budhvar", "budh"),
    3: ("thursday", "thu", "thurs", "guruvar", "brihaspativar", "viravar"),
    4: ("friday", "fri", "shukravar", "shukrvar", "juma"),
    5: ("saturday", "shanivar", "shanichar"),
    6: ("sunday", "sun", "ravivar", "itvar", "sande"),
}
_MONTHS = {
    "january": 1,
    "jan": 1,
    "janvari": 1,
    "february": 2,
    "feb": 2,
    "farvari": 2,
    "march": 3,
    "mar": 3,
    "april": 4,
    "apr": 4,
    "may": 5,
    "mai": 5,
    "june": 6,
    "jun": 6,
    "july": 7,
    "jul": 7,
    "julai": 7,
    "august": 8,
    "aug": 8,
    "agast": 8,
    "september": 9,
    "sep": 9,
    "sept": 9,
    "sitambar": 9,
    "october": 10,
    "oct": 10,
    "aktubar": 10,
    "november": 11,
    "nov": 11,
    "navambar": 11,
    "december": 12,
    "dec": 12,
    "disambar": 12,
}
_PLACES = {
    "goa": "Goa",
    "gova": "Goa",
    "pune": "Pune",
    "delhi": "Delhi",
    "dili": "Delhi",
    "shirdi": "Shirdi",
    "lonavla": "Lonavala",
    "lonavala": "Lonavala",
    "mahabaleshvar": "Mahabaleshwar",
    "nashik": "Nashik",
    "nasik": "Nashik",
    "jaipur": "Jaipur",
    "udaipur": "Udaipur",
    "kerala": "Kerala",
    "keral": "Kerala",
    "manali": "Manali",
    "shimla": "Shimla",
    "kashmir": "Kashmir",
    "varanasi": "Varanasi",
    "banaras": "Varanasi",
    "lucknov": "Lucknow",
    "lakhnau": "Lucknow",
    "patna": "Patna",
    "indore": "Indore",
    "ahmedabad": "Ahmedabad",
    "surat": "Surat",
    "gujarat": "Gujarat",
    "rajasthan": "Rajasthan",
    "bangalore": "Bengaluru",
    "bengaluru": "Bengaluru",
    "hyderabad": "Hyderabad",
    "chenai": "Chennai",
    "kolkata": "Kolkata",
    "dubai": "Dubai",
    "vaishno": "Vaishno Devi",
    "tirupati": "Tirupati",
    "gaon": "Village",
    "ganv": "Village",
    "ganva": "Village",
    "village": "Village",
    "hometovn": "Hometown",
}
_TAKEOVER = (
    r"(?:sambhal\w*|sanbhal\w*|sambal\w*|dekh\w*|handle\w*|manage\w*|incharge|run|runs|luk|luks|"
    r"take|takes|cover\w*|chala\w*|jimedari|jimedar)"
)
_FILLER = frozenset(
    [
        "dukan",
        "shop",
        "store",
        "kam",
        "sab",
        "vil",
        "the",
        "my",
        "me",
        "mere",
        "mera",
        "meri",
        "pichhe",
        "piche",
        "everything",
        "busines",
        "vahi",
        "vo",
        "voh",
        "koi",
        "main",
        "mai",
        "hum",
        "ko",
        "ki",
        "ka",
        "ke",
        "se",
        "tak",
        "aur",
        "and",
        "he",
        "she",
        "they",
        "it",
        "can",
        "should",
        "please",
        "bhai",
        "ji",
        "hi",
        "counter",
        "gala",
        "someone",
        "to",
        "for",
        "din",
        "divas",
        "day",
        "days",
        "hafte",
        "hafta",
        "ja",
        "jana",
        "raha",
        "rahi",
        "hun",
        "hon",
        "hai",
        "par",
        "somebody",
        "else",
        "care",
        "after",
        "daily",
        "roj",
    ]
)


@dataclass
class Reading:
    start: date | None = None
    days: int | None = None
    delegate_id: str | None = None
    unknown_delegate: str | None = None
    candidates: list[str] = field(default_factory=list)
    destination: str | None = None
    per_payment_rupees: int | None = None
    daily_rupees: int | None = None
    restrictions: list[str] = field(default_factory=list)
    about_leaving: bool = False


def _number(token: str) -> int | None:
    return int(token) if token.isdigit() else _NUMBER_WORDS.get(token)


def _weekday(token: str) -> int | None:
    return next((i for i, names in _WEEKDAYS.items() if token in names), None)


def _coming(today: date, weekday: int) -> date:
    return today + timedelta(days=((weekday - today.weekday() - 1) % 7) + 1)


def _safe_date(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _on_day(today: date, day: int, month: int | None) -> date | None:
    """The next calendar date matching a day number, and month when given."""
    year, mon = today.year, month or today.month
    for _ in range(14):
        candidate = _safe_date(year, mon, day)
        if candidate and candidate >= today:
            return candidate
        if month:
            year += 1
        else:
            mon += 1
            if mon > 12:
                year, mon = year + 1, 1
    return None


# "divas" is the Marathi day, which arrives here romanised from Devanagari.
_UNIT = (
    r"(dino|dinon|din|divas|diwas|days|day|hafton|hafte|hafta|viks|vik"
    r"|mahine|mahina|months|month)\b"
)


def _duration(text: str) -> int | None:
    for match in re.finditer(rf"\b(\d{{1,2}}|[a-z]+)[\s-]+{_UNIT}", text):
        count = _number(match.group(1))
        if count is None:
            continue
        unit = match.group(2)
        if unit.startswith(("haft", "vik")):
            return count * 7
        if unit.startswith(("mahin", "month")):
            return count * 30
        return count
    if re.search(r"\b(hafte|hafta|vik) (bhar|ke liye|long)\b|\bfor the vik\b", text):
        return 7
    return None


_MONTH_RE = "|".join(sorted(_MONTHS, key=len, reverse=True))
_WEEKDAY_RE = "|".join(
    sorted({n for names in _WEEKDAYS.values() for n in names}, key=len, reverse=True)
)
_ORD = r"(?:st|nd|rd|th)?"


def _dates(text: str, today: date) -> tuple[date | None, date | None]:
    """Return (start, last day away)."""
    span = re.search(
        rf"\b(\d{{1,2}}){_ORD}\s*({_MONTH_RE})?(?:\s*(?:tarikh|tarik|ko))?\s*"
        rf"(?:se|to|-|til|until|through)\s*(\d{{1,2}}){_ORD}\s*({_MONTH_RE})?\b"
        r"(?!\s*(?:din|day|rup|haj|thous|k\b))",
        text,
    )
    if span:
        second = _MONTHS.get(span.group(4) or "")
        first = _MONTHS.get(span.group(2) or "") or second
        start = _on_day(today, int(span.group(1)), first)
        if start:
            return start, _on_day(start, int(span.group(3)), second)

    until = re.search(rf"\b({_WEEKDAY_RE})\s*tak\b|\b(?:til|until|to)\s+({_WEEKDAY_RE})\b", text)
    scan = text[: until.start()] + " " + text[until.end() :] if until else text
    start = _start_date(scan, today)
    last: date | None = None
    if start is None and re.search(r"\bvikend\b", scan):
        start = today if today.weekday() == 5 else _coming(today, 5)
        last = start + timedelta(days=1)
    if until and start:
        weekday = _weekday(until.group(1) or until.group(2))
        if weekday is not None:
            last = _coming(start, weekday)
    return start, last


def _start_date(scan: str, today: date) -> date | None:
    # Marathi arrives romanised: "aajpasun" is from today, "udya" is tomorrow.
    if re.search(r"\b(aj|ajapasun|ajpasun|today|tonight|abhi|right nov)\b", scan):
        return today
    if re.search(r"\b(parso|parson|paraso|parason|day after tomorov)\b", scan):
        return today + timedelta(days=2)
    if re.search(r"\b(kal|udya|tomorov)\b", scan):
        return today + timedelta(days=1)
    if found := re.search(rf"\b(\d{{1,2}}){_ORD}\s*({_MONTH_RE})\b", scan):
        return _on_day(today, int(found.group(1)), _MONTHS[found.group(2)])
    if found := re.search(rf"\b({_MONTH_RE})\s*(\d{{1,2}}){_ORD}\b", scan):
        return _on_day(today, int(found.group(2)), _MONTHS[found.group(1)])
    if found := re.search(rf"\b(\d{{1,2}}){_ORD}\s*(?:tarikh|tarik)\b", scan):
        return _on_day(today, int(found.group(1)), None)
    if found := re.search(rf"\b({_WEEKDAY_RE})\b", scan):
        weekday = _weekday(found.group(1))
        return _coming(today, weekday) if weekday is not None else None
    if re.search(r"\b(agle|next)\s+(hafte|hafta|vik)\b", scan):
        return _coming(today, 0)
    return None


def _amounts(text: str) -> tuple[int | None, int | None]:
    """Spending caps the owner states out loud, as (per payment, per day) in rupees."""
    per_payment = daily = None
    for match in re.finditer(r"(\d[\d,]*)\s*(k|hajar|thousand|lakh)?\b", text):
        value = int(match.group(1).replace(",", ""))
        value *= {"k": 1000, "hajar": 1000, "thousand": 1000, "lakh": 100000}.get(
            match.group(2) or "", 1
        )
        if value < 500:
            continue
        around = text[max(0, match.start() - 34) : match.end() + 34]
        if re.search(r"\b(roj|rojana|per day|a day|daily|ek din|har din|din ka|din me)\b", around):
            daily = value
        elif re.search(
            r"\b(jyada|max\w*|limit|upar|more than|above|over|tak|under|belov)\b", around
        ):
            per_payment = value
    return per_payment, daily


def _delegates(text: str, employees: list[dict[str, Any]]) -> tuple[list[str], str | None]:
    tokens = re.findall(r"[a-z]+", text)
    found: dict[str, list[int]] = {}
    for employee in employees:
        first = fold(employee["name"].split()[0])
        for index, token in enumerate(tokens):
            if len(token) >= 3 and (
                token == first or (len(token) >= 4 and fuzz.ratio(token, first) >= 84)
            ):
                found.setdefault(employee["id"], []).append(index)
    refused = {"nahi", "nahin", "not", "mat"}
    kept = {
        e: spots
        for e, spots in found.items()
        if not any(tokens[i + 1 : i + 2] and tokens[i + 1] in refused for i in spots)
    }
    found = kept or found
    if len(found) > 1:
        # Prefer the person standing next to a word like "sambhalega" or "will handle".
        marks = [i for i, t in enumerate(tokens) if re.fullmatch(_TAKEOVER, t)]
        near = [
            e for e, spots in found.items() if any(0 < m - i <= 4 for m in marks for i in spots)
        ]
        if len(near) == 1:
            return near, None
    if found:
        return list(found), None
    for index, token in enumerate(tokens):
        if not re.fullmatch(_TAKEOVER, token):
            continue
        for word in reversed(tokens[max(0, index - 4) : index]):
            if (
                len(word) >= 3
                and word not in _FILLER
                and word not in _PLACES
                and _number(word) is None
                and _weekday(word) is None
            ):
                return [], word
    return [], None


_RULE_WORDS = re.compile(
    r"\b(mat|nahi|nahin|don'?t|do not|never|no|only|sirf|bina|without|dhyan|dhyaan|yaad|make sure|"
    r"zaroor|jaroor|pakka)\b",
    re.IGNORECASE,
)


def _restrictions(original: str) -> list[str]:
    """Clauses that forbid or require something, kept in the owner's own words."""
    kept: list[str] = []
    for clause in re.split(r"[.\n;।]|,(?!\d)|\b(?:aur|and|but|lekin)\b", original):
        clause = clause.strip(" -")
        if len(clause) > 10 and _RULE_WORDS.search(romanise(clause)):
            kept.append(clause[0].upper() + clause[1:])
    return kept[:5]


_LEAVING = re.compile(
    r"\b(ja rah\w*|jana|jaunga|jaungi|chuti|leave|leaving|avay|holiday|vacation|break|shadi|"
    r"veding|going|travel\w*|trip|bahar)\b"
)


def read(text: str, employees: list[dict[str, Any]], today: date) -> Reading:
    folded = re.sub(r"\s+", " ", fold(text))
    reading = Reading()
    start, last = _dates(folded, today)
    reading.start = start
    if start and last and last >= start:
        reading.days = (last - start).days + 1
    reading.days = reading.days or _duration(folded)
    reading.candidates, unknown = _delegates(folded, employees)
    if len(reading.candidates) == 1:
        reading.delegate_id = reading.candidates[0]
    reading.unknown_delegate = unknown.title() if unknown else None
    reading.destination = next(
        (_PLACES[t] for t in re.findall(r"[a-z]+", folded) if t in _PLACES), None
    )
    if reading.destination is None:
        going = re.search(r"\b(?:going|go|travel\w*|trip|off) to ([A-Z][a-z]{2,})", text)
        reading.destination = going.group(1) if going else None
    reading.per_payment_rupees, reading.daily_rupees = _amounts(folded)
    reading.restrictions = _restrictions(text)
    reading.about_leaving = bool(
        reading.days or reading.destination or reading.candidates or _LEAVING.search(folded)
    )
    return reading
