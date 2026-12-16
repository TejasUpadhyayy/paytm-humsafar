"""FastAPI entry point: ``uvicorn humsafar.main:app``."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from humsafar.ai.provider import Provider
from humsafar.config import Settings, get_settings
from humsafar.errors import DomainError
from humsafar.intelligence.classify import model
from humsafar.routes import account, away, employee, owner, presenter
from humsafar.runtime import Container

log = logging.getLogger("humsafar")
TICK_SECONDS = 5


async def _ticker(container: Container) -> None:
    """Expire and start delegations on time even when nobody is looking."""
    while True:
        await asyncio.sleep(TICK_SECONDS)
        try:
            await run_in_threadpool(container.tick_all)
        except Exception:
            log.exception("Background tick failed")


def create_app(settings: Settings | None = None, provider: Provider | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        container = await run_in_threadpool(Container, settings, provider)
        container.hub.bind(asyncio.get_running_loop())
        app.state.container = container
        await run_in_threadpool(model)  # Train the classifier before the first request.
        ticker = asyncio.create_task(_ticker(container))
        try:
            yield
        finally:
            ticker.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await ticker
            await run_in_threadpool(container.close)

    app = FastAPI(
        title="Paytm Humsafar API",
        version="0.1.0",
        lifespan=lifespan,
        description="Hackathon prototype. Every payment is simulated and all data is synthetic.",
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["content-type", "x-humsafar-surface"],
    )

    @app.exception_handler(DomainError)
    async def domain_error(_: Request, error: DomainError) -> JSONResponse:
        details = {k: v for k, v in error.details.items() if k != "resource"}
        return JSONResponse(
            {
                "error": {
                    "code": error.code,
                    "message": error.message,
                    "details": details,
                }
            },
            status_code=error.status,
        )

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, error: RequestValidationError) -> JSONResponse:
        # Field names only. Submitted values are never echoed back or logged.
        fields = [".".join(str(p) for p in e["loc"][1:]) for e in error.errors()]
        return JSONResponse(
            {
                "error": {
                    "code": "invalid_input",
                    "message": "Please check the details and try again",
                    "details": {"fields": fields},
                }
            },
            status_code=422,
        )

    for router in (account.router, owner.router, away.router, employee.router, presenter.router):
        app.include_router(router, prefix="/api")
    return app


app = create_app()
