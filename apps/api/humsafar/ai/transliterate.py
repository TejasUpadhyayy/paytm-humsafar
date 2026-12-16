"""Rough Devanagari to Roman conversion, so one set of rules reads Hindi and Hinglish."""

from __future__ import annotations

import re

_CONSONANTS = {
    "क": "k",
    "ख": "kh",
    "ग": "g",
    "घ": "gh",
    "ङ": "n",
    "च": "ch",
    "छ": "chh",
    "ज": "j",
    "झ": "jh",
    "ञ": "n",
    "ट": "t",
    "ठ": "th",
    "ड": "d",
    "ढ": "dh",
    "ण": "n",
    "त": "t",
    "थ": "th",
    "द": "d",
    "ध": "dh",
    "न": "n",
    "प": "p",
    "फ": "ph",
    "ब": "b",
    "भ": "bh",
    "म": "m",
    "य": "y",
    "र": "r",
    "ल": "l",
    "व": "v",
    "श": "sh",
    "ष": "sh",
    "स": "s",
    "ह": "h",
    "ळ": "l",
}
_VOWELS = {
    "अ": "a",
    "आ": "aa",
    "इ": "i",
    "ई": "ee",
    "उ": "u",
    "ऊ": "oo",
    "ए": "e",
    "ऐ": "ai",
    "ओ": "o",
    "औ": "au",
    "ऋ": "ri",
    "ऑ": "o",
}
_SIGNS = {
    "ा": "aa",
    "ि": "i",
    "ी": "ee",
    "ु": "u",
    "ू": "oo",
    "े": "e",
    "ै": "ai",
    "ो": "o",
    "ौ": "au",
    "ृ": "ri",
    "ॉ": "o",
}
_DIGITS = {ord(d): str(i) for i, d in enumerate("०१२३४५६७८९")}
_NUKTA = "़"


def _word(word: str) -> str:
    out: list[str] = []
    word = word.replace(_NUKTA, "")
    for index, char in enumerate(word):
        following = word[index + 1] if index + 1 < len(word) else ""
        if char in _CONSONANTS:
            out.append(_CONSONANTS[char])
            if following and following not in _SIGNS and following != "्":
                out.append("a")
        elif char in _SIGNS:
            out.append(_SIGNS[char])
        elif char in _VOWELS:
            out.append(_VOWELS[char])
        elif char in "ंँ":
            out.append("n")
    return "".join(out)


def romanise(text: str) -> str:
    text = text.translate(_DIGITS).replace("।", ". ")
    return re.sub(r"[ऀ-ॿ]+", lambda m: _word(m.group()), text)


def fold(text: str) -> str:
    """Collapse spelling variety: 'saat', 'sat' and 'सात' all become 'sat'."""
    text = romanise(text).lower()
    for long, short in (
        ("aa", "a"),
        ("ee", "i"),
        ("oo", "u"),
        ("chh", "ch"),
        ("ph", "f"),
        ("w", "v"),
        ("z", "j"),
    ):
        text = text.replace(long, short)
    return re.sub(r"([bcdfghjklmnpqrstvxyz])\1", r"\1", text)
