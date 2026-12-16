"""Sign-in, session, realtime stream, notifications and speech."""

from __future__ import annotations

import hmac
import json
from collections.abc import AsyncIterator
from typing import Annotated, Literal

from fastapi import APIRouter, File, Response, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from humsafar import auth
from humsafar.ai.provider import AIUnavailable
from humsafar.errors import DomainError, Invalid, NotFound
from humsafar.runtime import AnyUser, App, Container, Owner
from humsafar.seed.loader import ACCOUNTS
from humsafar.services.common import Row
from humsafar.store.base import Tx

router = APIRouter()
Language = Literal["en", "hi", "hinglish"]


class Login(BaseModel):
    email: str = Field(min_length=5, max_length=120)
    password: str = Field(min_length=4, max_length=200)


class DemoLogin(BaseModel):
    user_id: str = Field(max_length=40)


class PresenterLogin(BaseModel):
    key: str = Field(min_length=1, max_length=200)


class LanguageChoice(BaseModel):
    language: Language


def _open(app: Container, response: Response, membership: Row) -> Row:
    role = membership["role"]
    response.set_cookie(
        auth.cookie_name(role),
        auth.issue(app.settings, membership),
        httponly=True,
        samesite="lax",
        secure=app.settings.cookie_secure,
        path="/",
        max_age=app.settings.session_hours * 3600,
    )
    return {
        "surface": role,
        "home": {"owner": "/owner", "employee": "/employee", "presenter": "/stage"}[role],
    }


@router.get("/health")
def health(app: App) -> Row:
    return {
        "ok": True,
        "mode": app.settings.mode,
        "demo_login": app.settings.demo_login,
        "ai": {"provider": app.provider.name, "model": app.provider.model}
        if app.provider
        else None,
    }


@router.get("/auth/accounts")
def accounts(app: App) -> Row:
    """Demo accounts for one-click access. The presenter is deliberately not listed."""
    if not app.settings.demo_login:
        return {"business": None, "accounts": []}
    with app.store.tx() as tx:
        business = tx.find("businesses")[0]
        items = []
        for account in ACCOUNTS:
            if account.role == "presenter":
                continue
            employee = tx.get("employees", account.employee_id)
            items.append(
                {
                    "user_id": account.user_id,
                    "name": account.name,
                    "role": account.role,
                    "title": employee["role_title"] if employee else "Owner",
                }
            )
    return {
        "business": {
            "id": business["id"],
            "name": business["name"],
            "location": business["location"],
            "industry": business["industry"],
        },
        "accounts": items,
    }


@router.post("/auth/login")
def login(body: Login, response: Response, app: App) -> Row:
    app.limiter.check(f"login:{body.email.lower()}", 8)
    with app.store.tx() as tx:
        membership = auth.sign_in(tx, app.settings, body.email, body.password)
    return _open(app, response, membership)


@router.post("/auth/demo")
def demo_login(body: DemoLogin, response: Response, app: App) -> Row:
    if not app.settings.demo_login:
        raise NotFound("demo_off", "Demo sign-in is turned off")
    with app.store.tx() as tx:
        rows = [m for m in tx.find("memberships", user_id=body.user_id) if m["role"] != "presenter"]
    if not rows:
        raise NotFound("unknown_account", "That demo account was not found")
    return _open(app, response, rows[0])


@router.post("/auth/presenter")
def presenter_login(body: PresenterLogin, response: Response, app: App) -> Row:
    app.limiter.check("presenter-login", 10)
    if not hmac.compare_digest(body.key.encode(), app.settings.presenter_key.encode()):
        raise auth.Unauthenticated("bad_credentials", "That presenter key is not right")
    with app.store.tx() as tx:
        membership = tx.find("memberships", role="presenter")[0]
    return _open(app, response, membership)


@router.post("/auth/logout")
def logout(ctx: AnyUser, response: Response) -> Row:
    response.delete_cookie(auth.cookie_name(ctx.actor.role), path="/")
    return {"ok": True}


@router.get("/auth/me")
def me(ctx: AnyUser) -> Row:
    with ctx.app.store.tx() as tx:
        user = tx.get("users", ctx.actor.user_id)
        business = ctx.business(tx)
    assert user is not None
    supabase = ctx.app.settings.mode == "supabase" and ctx.app.settings.supabase_jwt_secret
    return {
        "user": {"id": user["id"], "name": user["name"], "language": user["language"]},
        "role": ctx.actor.role,
        "business": {"id": business["id"], "name": business["name"]},
        "now": ctx.now.isoformat(),
        "realtime": {
            "kind": "supabase",
            "url": ctx.app.settings.supabase_url,
            "key": ctx.app.settings.supabase_anon_key,
            "token": auth.realtime_token(ctx.app.settings, str(user["auth_user_id"])),
        }
        if supabase
        else {"kind": "sse"},
        "ai": ctx.app.provider is not None,
    }


@router.post("/auth/language")
def language(body: LanguageChoice, ctx: AnyUser) -> Row:
    ctx.run(lambda tx: tx.update("users", ctx.actor.user_id, language=body.language))
    return {"language": body.language}


@router.get("/events")
async def events(ctx: AnyUser) -> StreamingResponse:
    async def stream() -> AsyncIterator[str]:
        async for event in ctx.app.hub.stream(
            ctx.actor.business_id, ctx.actor.role, ctx.actor.user_id
        ):
            yield f"data: {json.dumps(event)}\n\n"

    return StreamingResponse(
        stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "Content-Encoding": "none",
        },
    )


@router.get("/notifications")
def notifications(ctx: AnyUser) -> Row:
    with ctx.app.store.tx() as tx:
        rows = tx.find(
            "notifications", business_id=ctx.actor.business_id, user_id=ctx.actor.user_id
        )
    rows.sort(key=lambda r: r["created_at"], reverse=True)
    return {
        "unread": sum(r["read_at"] is None for r in rows),
        "items": [
            {
                "id": r["id"],
                "code": r["code"],
                "params": r["params"],
                "severity": r["severity"],
                "link": r["link"],
                "read": r["read_at"] is not None,
                "at": r["created_at"].isoformat(),
            }
            for r in rows[:40]
        ],
    }


@router.post("/notifications/read")
def read_notifications(ctx: AnyUser) -> Row:
    def work(tx: Tx) -> Row:
        for row in tx.find(
            "notifications",
            business_id=ctx.actor.business_id,
            user_id=ctx.actor.user_id,
            read_at=None,
        ):
            tx.update("notifications", row["id"], read_at=ctx.now)
        return {"ok": True}

    return ctx.run(work)


AUDIO_TYPES = ("audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/m4a")


@router.post("/speech")
def speech(ctx: Owner, audio: Annotated[UploadFile, File()]) -> Row:
    """Server transcription for browsers without built-in speech recognition."""
    ctx.limit("speech", 12)
    if ctx.app.provider is None:
        raise DomainError(
            "no_speech_provider", "Voice needs an AI key on this browser. Type instead.", status=503
        )
    kind = (audio.content_type or "").split(";")[0]
    if kind not in AUDIO_TYPES:
        raise Invalid("bad_audio", "That recording format is not supported")
    data = audio.file.read(6_000_001)
    if not 500 < len(data) <= 6_000_000:
        raise Invalid("bad_audio", "That recording is too short or too long")
    try:
        text = ctx.app.provider.transcribe(data, kind)
    except AIUnavailable as error:
        raise DomainError(
            "speech_failed", "Could not hear that. Type instead.", status=503
        ) from error
    return {"text": text[:600]}
