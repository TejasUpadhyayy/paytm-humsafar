"""LLM provider abstraction. Keys stay on the server and every reply is schema-validated."""

from __future__ import annotations

import base64
import json
import time
from dataclasses import asdict, dataclass
from typing import Any, Protocol

import httpx

from humsafar.config import Settings

Json = dict[str, Any]


class AIUnavailable(Exception):
    """The provider could not produce a usable answer. ``reason`` is shown to the user."""

    def __init__(self, reason: str, detail: str = ""):
        super().__init__(detail or reason)
        self.reason = reason


@dataclass(frozen=True)
class Engine:
    """Provenance label attached to everything the AI layer returns."""

    mode: str  # live | fallback
    provider: str
    model: str
    reason: str = ""

    def as_dict(self) -> dict[str, str]:
        return asdict(self)


def fallback_engine(reason: str) -> Engine:
    return Engine("fallback", "humsafar", "rules", reason)


class Provider(Protocol):
    name: str
    model: str

    def generate_json(self, system: str, prompt: str, schema: Json) -> Json: ...

    def transcribe(self, audio: bytes, mime_type: str) -> str: ...


TRANSCRIBE_PROMPT = (
    "Transcribe this shopkeeper's speech exactly. It may be Hindi, English or Hinglish. "
    "Write Hinglish in Roman script. Return only the words spoken."
)


class _Http:
    def __init__(self, timeout: float, transport: httpx.BaseTransport | None = None):
        self._client = httpx.Client(timeout=timeout, transport=transport)

    def post(self, url: str, **kwargs: Any) -> Json:
        for attempt in range(3):
            try:
                response = self._client.post(url, **kwargs)
            except httpx.TimeoutException as error:
                raise AIUnavailable("timeout", str(error)) from error
            except httpx.HTTPError as error:
                raise AIUnavailable("network", str(error)) from error
            if response.status_code in {429, 500, 502, 503} and attempt < 2:
                time.sleep(0.5 * 2**attempt)
                continue
            if response.status_code == 429:
                raise AIUnavailable("rate_limited")
            if response.status_code in {401, 403}:
                raise AIUnavailable("bad_credentials")
            if response.status_code >= 400:
                raise AIUnavailable("provider_error", f"HTTP {response.status_code}")
            try:
                return dict(response.json())
            except ValueError as error:
                raise AIUnavailable("bad_output") from error
        raise AIUnavailable("provider_error")


def _loads(text: str) -> Json:
    try:
        value = json.loads(text)
    except ValueError as error:
        raise AIUnavailable("bad_output") from error
    if not isinstance(value, dict):
        raise AIUnavailable("bad_output")
    return value


class GeminiProvider:
    name = "gemini"
    base = "https://generativelanguage.googleapis.com/v1beta/models"

    def __init__(
        self, key: str, model: str, timeout: float, transport: httpx.BaseTransport | None = None
    ):
        self.model = model
        self._headers = {"x-goog-api-key": key}
        self._http = _Http(timeout, transport)

    def _call(self, body: Json) -> str:
        data = self._http.post(
            f"{self.base}/{self.model}:generateContent", headers=self._headers, json=body
        )
        try:
            parts = data["candidates"][0]["content"]["parts"]
            return "".join(p.get("text", "") for p in parts if not p.get("thought"))
        except (KeyError, IndexError, TypeError) as error:
            raise AIUnavailable("bad_output") from error

    def generate_json(self, system: str, prompt: str, schema: Json) -> Json:
        return _loads(
            self._call(
                {
                    "systemInstruction": {"parts": [{"text": system}]},
                    "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                    "generationConfig": {
                        "temperature": 0.2,
                        "responseMimeType": "application/json",
                        "responseJsonSchema": schema,
                    },
                }
            )
        )

    def transcribe(self, audio: bytes, mime_type: str) -> str:
        encoded = base64.b64encode(audio).decode()
        return self._call(
            {
                "contents": [
                    {
                        "role": "user",
                        "parts": [
                            {"text": TRANSCRIBE_PROMPT},
                            {"inlineData": {"mimeType": mime_type.split(";")[0], "data": encoded}},
                        ],
                    }
                ]
            }
        ).strip()


class OpenAIProvider:
    name = "openai"
    base = "https://api.openai.com/v1"

    def __init__(
        self,
        key: str,
        model: str,
        stt_model: str,
        timeout: float,
        transport: httpx.BaseTransport | None = None,
    ):
        self.model = model
        self._stt_model = stt_model
        self._headers = {"Authorization": f"Bearer {key}"}
        self._http = _Http(timeout, transport)

    def generate_json(self, system: str, prompt: str, schema: Json) -> Json:
        data = self._http.post(
            f"{self.base}/responses",
            headers=self._headers,
            json={
                "model": self.model,
                "instructions": system,
                "input": prompt,
                "store": False,
                "text": {
                    "format": {
                        "type": "json_schema",
                        "name": "result",
                        "schema": schema,
                        "strict": True,
                    }
                },
            },
        )
        texts = [
            part.get("text", "")
            for item in data.get("output", [])
            if item.get("type") == "message"
            for part in item.get("content", [])
            if part.get("type") == "output_text"
        ]
        if not texts:
            raise AIUnavailable("bad_output")
        return _loads("".join(texts))

    def transcribe(self, audio: bytes, mime_type: str) -> str:
        clean = mime_type.split(";")[0]
        extension = clean.split("/")[-1].replace("mpeg", "mp3")
        data = self._http.post(
            f"{self.base}/audio/transcriptions",
            headers=self._headers,
            files={"file": (f"speech.{extension}", audio, clean)},
            data={"model": self._stt_model},
        )
        return str(data.get("text", "")).strip()


def build_provider(
    settings: Settings, transport: httpx.BaseTransport | None = None
) -> Provider | None:
    """Return the configured provider, or None when the labelled fallback should run."""
    wanted = settings.ai_provider
    timeout = settings.ai_timeout_seconds
    if wanted in {"auto", "gemini"} and settings.gemini_api_key:
        return GeminiProvider(settings.gemini_api_key, settings.gemini_model, timeout, transport)
    if wanted in {"auto", "openai"} and settings.openai_api_key:
        return OpenAIProvider(
            settings.openai_api_key,
            settings.openai_model,
            settings.openai_stt_model,
            timeout,
            transport,
        )
    return None
