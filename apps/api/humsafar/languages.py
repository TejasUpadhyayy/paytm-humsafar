"""The languages Humsafar speaks.

English, Hindi and Hinglish are written into the code. The regional languages keep their text in
locales/<code>.json: weekday and month names, the fallback sentences and the PDF report labels.
"""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any, Literal, get_args

Language = Literal["en", "hi", "hinglish", "mr", "gu", "bn", "ta", "te", "kn"]
Regional = Literal["mr", "gu", "bn", "ta", "te", "kn"]

LANGUAGES: tuple[Language, ...] = get_args(Language)
REGIONAL: tuple[Regional, ...] = get_args(Regional)

# What the model is told to write in.
NAMES: dict[Regional, tuple[str, str]] = {
    "mr": ("Marathi", "Devanagari"),
    "gu": ("Gujarati", "Gujarati"),
    "bn": ("Bengali", "Bengali"),
    "ta": ("Tamil", "Tamil"),
    "te": ("Telugu", "Telugu"),
    "kn": ("Kannada", "Kannada"),
}

# Unicode blocks, to tell text in a regional script from names, digits and amounts.
SCRIPT_CHARS: dict[str, str] = {
    "mr": "\u0900-\u097f",
    "gu": "\u0a80-\u0aff",
    "bn": "\u0980-\u09ff",
    "ta": "\u0b80-\u0bff",
    "te": "\u0c00-\u0c7f",
    "kn": "\u0c80-\u0cff",
}

LOCALES = Path(__file__).resolve().parent / "locales"


def is_regional(language: str) -> bool:
    return language in REGIONAL


@cache
def locale(language: str) -> dict[str, Any]:
    data: dict[str, Any] = json.loads((LOCALES / f"{language}.json").read_text(encoding="utf-8"))
    return data
