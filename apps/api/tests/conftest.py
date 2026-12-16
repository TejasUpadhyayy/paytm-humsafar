from __future__ import annotations

from collections.abc import Callable, Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from humsafar.config import Settings
from humsafar.main import create_app

DEMO_DATE = "2026-12-16"  # A Wednesday.
HINGLISH = "Main saat din ke liye Goa jaa raha hoon. Ramesh dukaan sambhalega."


def make_settings(**overrides: Any) -> Settings:
    # Keys are blanked so tests never reach a real AI provider, whatever the machine's .env says.
    values: dict[str, Any] = {
        "persist": False,
        "demo_date": DEMO_DATE,
        "gemini_api_key": "",
        "openai_api_key": "",
        **overrides,
    }
    return Settings(_env_file=None, **values)


class Session:
    """A browser signed in as one person."""

    def __init__(self, client: TestClient, surface: str):
        self.client = client
        self.headers = {"x-humsafar-surface": surface}

    def get(self, path: str, **kwargs: Any) -> Any:
        return self.client.get(f"/api{path}", headers=self.headers, **kwargs)

    def post(self, path: str, body: Any = None, **kwargs: Any) -> Any:
        return self.client.post(f"/api{path}", json=body or {}, headers=self.headers, **kwargs)

    def patch(self, path: str, body: Any) -> Any:
        return self.client.patch(f"/api{path}", json=body, headers=self.headers)


class World:
    def __init__(self, client: TestClient):
        self.client = client
        assert client.post("/api/auth/demo", json={"user_id": "usr_rajesh"}).status_code == 200
        assert client.post("/api/auth/demo", json={"user_id": "usr_ramesh"}).status_code == 200
        key = client.post("/api/auth/presenter", json={"key": "humsafar-stage"})
        assert key.status_code == 200
        self.owner = Session(client, "owner")
        self.ramesh = Session(client, "employee")
        self.stage = Session(client, "presenter")

    def plan(self, text: str = HINGLISH, **answers: Any) -> dict[str, Any]:
        answers.setdefault("start_date", DEMO_DATE)
        response = self.owner.post("/owner/plans", {"text": text, "answers": answers})
        assert response.status_code == 200, response.text
        import json

        events = [json.loads(line) for line in response.text.splitlines()]
        assert events[-1]["stage"] == "ready", events[-1]
        return dict(self.owner.get(f"/owner/plans/{events[-1]['plan_id']}").json())

    def go_away(self, changes: dict[str, Any] | None = None, **answers: Any) -> dict[str, Any]:
        plan = self.plan(**answers)
        if changes:
            assert self.owner.patch(f"/owner/plans/{plan['id']}", changes).status_code == 200
        response = self.owner.post(f"/owner/plans/{plan['id']}/activate", {"demo_pin": "2580"})
        assert response.status_code == 200, response.text
        return dict(response.json())

    def pay(self, supplier: str, rupees: int, key: str, **extra: Any) -> Any:
        return self.ramesh.post(
            "/employee/payments",
            {
                "supplier_id": supplier,
                "amount_paise": rupees * 100,
                "idempotency_key": key,
                **extra,
            },
        )


@pytest.fixture
def make_world() -> Iterator[Callable[..., World]]:
    opened: list[TestClient] = []

    def build(provider: Any = None, **overrides: Any) -> World:
        client = TestClient(create_app(make_settings(**overrides), provider))
        client.__enter__()
        opened.append(client)
        return World(client)

    yield build
    for client in opened:
        client.__exit__(None, None, None)


@pytest.fixture
def world(make_world: Callable[..., World]) -> World:
    return make_world()
