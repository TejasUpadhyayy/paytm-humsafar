"""Application container and the per-request context used by every route."""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Any, cast

from fastapi import Depends, Request

from humsafar import auth
from humsafar.ai.provider import Provider, build_provider
from humsafar.clock import business_now
from humsafar.config import Settings
from humsafar.errors import DomainError, Forbidden
from humsafar.intelligence.context import Analysis, AnalysisCache
from humsafar.realtime import Hub
from humsafar.seed.loader import anchor_date, load
from humsafar.services import delegations, payments
from humsafar.services.common import Actor, Row
from humsafar.store.base import Store, Tx
from humsafar.store.memory import MemoryStore


class RateLimiter:
    """Sliding window, per process. Enough to blunt abuse of sign-in, AI and payment routes."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str, limit: int, window: float = 60.0) -> None:
        now = time.monotonic()
        with self._lock:
            hits = self._hits[key]
            while hits and now - hits[0] > window:
                hits.popleft()
            if len(hits) >= limit:
                raise DomainError(
                    "too_many_requests", "Please wait a moment and try again", status=429
                )
            hits.append(now)


class Container:
    def __init__(self, settings: Settings, provider: Provider | None = None):
        self.settings = settings
        self.hub = Hub()
        self.limiter = RateLimiter()
        self.provider = provider or build_provider(settings)
        self.store: Store = self._open_store()
        self.analyses = AnalysisCache(self.store)
        self.memo: dict[tuple[Any, ...], Any] = {}

    def _open_store(self) -> Store:
        if self.settings.mode == "supabase":
            from humsafar.store.postgres import PostgresStore

            return PostgresStore(self.settings.database_url, self.hub.publish)
        snapshot = self.settings.data_dir / "demo-state.json" if self.settings.persist else None
        store = MemoryStore(self.hub.publish, snapshot)
        if not store.load():
            with store.tx() as tx:
                load(tx, self.settings.seed, anchor_date(self.settings.demo_date))
        return store

    def close(self) -> None:
        self.store.close()

    def tick_all(self) -> None:
        with self.store.tx() as tx:
            for business in tx.find("businesses"):
                delegations.tick(tx, business, business_now(business["clock_offset_seconds"]))


# Refusals worth telling the owner about, as opposed to honest mistakes in a form.
_REPORTABLE = frozenset(
    {
        "unauthorised_beneficiary",
        "not_permitted",
        "not_assigned",
        "owner_only",
        "restricted",
    }
)


@dataclass
class Context:
    app: Container
    actor: Actor
    now: datetime

    def run[T](self, work: Callable[[Tx], T]) -> T:
        """Run one transaction. Refused employee attempts are audited after the rollback."""
        try:
            with self.app.store.tx() as tx:
                return work(tx)
        except Forbidden as error:
            if self.actor.role == "employee" and error.code in _REPORTABLE:
                with self.app.store.tx() as tx:
                    payments.blocked(tx, self.actor, self.now, error.code, error.details)
            raise

    def business(self, tx: Tx) -> Row:
        row = tx.get("businesses", self.actor.business_id)
        assert row is not None
        return row

    def analysis(self, tx: Tx) -> Analysis:
        return self.app.analyses.get(tx, self.business(tx), self.now)

    def limit(self, name: str, count: int) -> None:
        self.app.limiter.check(f"{name}:{self.actor.user_id}", count)


def container(request: Request) -> Container:
    return cast(Container, request.app.state.container)


def surface_of(request: Request) -> str:
    chosen = request.headers.get("x-humsafar-surface")
    if chosen is None and request.method == "GET":
        # EventSource and file downloads cannot set headers.
        chosen = request.query_params.get("surface")
    if chosen not in auth.SURFACES:
        raise auth.Unauthenticated("signed_out", "Please sign in")
    return chosen


def context(request: Request) -> Context:
    app = container(request)
    token = request.cookies.get(auth.cookie_name(surface_of(request)))
    claims = auth.decode(app.settings, token)
    with app.store.tx() as tx:
        actor = auth.actor_for(tx, claims)
        business = tx.get("businesses", actor.business_id)
        assert business is not None
        now = business_now(business["clock_offset_seconds"])
        delegations.tick(tx, business, now)
    return Context(app, actor, now)


def _only(role: str) -> Callable[..., Context]:
    def dependency(request: Request, ctx: Annotated[Context, Depends(context)]) -> Context:
        if ctx.actor.role == role:
            return ctx
        resource = request.url.path.removeprefix("/api/")

        def refuse(tx: Tx) -> None:
            raise Forbidden(
                "owner_only" if role == "owner" else "wrong_role",
                "This account cannot open that",
                resource=resource,
            )

        ctx.run(refuse)
        raise AssertionError("unreachable")

    return dependency


AnyUser = Annotated[Context, Depends(context)]
Owner = Annotated[Context, Depends(_only("owner"))]
Employee = Annotated[Context, Depends(_only("employee"))]
Presenter = Annotated[Context, Depends(_only("presenter"))]
App = Annotated[Container, Depends(container)]
