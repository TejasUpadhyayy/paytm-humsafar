"""Sessions and server-side authorisation.

Each role has its own HttpOnly cookie, so an owner and an employee can be signed in side by side in
one browser. The ``X-Humsafar-Surface`` header only chooses which cookie to read. The role always
comes from the signed session and is checked against the membership table on every request.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import jwt

from humsafar.config import Settings
from humsafar.errors import DomainError
from humsafar.passwords import verify_password
from humsafar.services.common import Actor, Row
from humsafar.store.base import Tx, new_id

SURFACES = ("owner", "employee", "presenter")
ALGORITHM = "HS256"


class Unauthenticated(DomainError):
    status = 401


def cookie_name(surface: str) -> str:
    return f"humsafar_{surface}"


def issue(settings: Settings, membership: Row) -> str:
    now = datetime.now(UTC)
    return jwt.encode(
        {
            "sub": membership["user_id"],
            "biz": membership["business_id"],
            "role": membership["role"],
            "jti": new_id("ses"),
            "iat": now,
            "exp": now + timedelta(hours=settings.session_hours),
            "aud": "humsafar",
        },
        settings.resolved_secret(),
        algorithm=ALGORITHM,
    )


def decode(settings: Settings, token: str | None) -> dict[str, Any]:
    if not token:
        raise Unauthenticated("signed_out", "Please sign in")
    try:
        return dict(
            jwt.decode(
                token, settings.resolved_secret(), algorithms=[ALGORITHM], audience="humsafar"
            )
        )
    except jwt.ExpiredSignatureError as error:
        raise Unauthenticated("session_expired", "Your session has expired") from error
    except jwt.InvalidTokenError as error:
        raise Unauthenticated("signed_out", "Please sign in") from error


def actor_for(tx: Tx, claims: dict[str, Any]) -> Actor:
    """Re-check the membership, so removing somebody takes effect immediately."""
    members = tx.find(
        "memberships", business_id=claims["biz"], user_id=claims["sub"], role=claims["role"]
    )
    user = tx.get("users", claims["sub"])
    if not members or user is None:
        raise Unauthenticated("signed_out", "Please sign in")
    return Actor(
        user["id"], user["name"], members[0]["role"], claims["biz"], members[0]["employee_id"]
    )


def sign_in(tx: Tx, settings: Settings, email: str, password: str) -> Row:
    """Check credentials and return the membership to open."""
    users = tx.find("users", email=email.strip().lower())
    user = users[0] if users else None
    if settings.mode == "supabase":
        auth_id = _supabase_sign_in(settings, email, password)
        valid = user is not None and str(user["auth_user_id"]) == auth_id
    else:
        valid = verify_password(password, user["password_hash"] if user else None)
    if not valid or user is None:
        raise Unauthenticated("bad_credentials", "That email and password do not match")
    members = tx.find("memberships", user_id=user["id"])
    if not members:
        raise Unauthenticated("no_business", "This account is not linked to a business")
    return members[0]


def _supabase_sign_in(settings: Settings, email: str, password: str) -> str:
    try:
        response = httpx.post(
            f"{settings.supabase_url}/auth/v1/token",
            params={"grant_type": "password"},
            headers={"apikey": settings.supabase_anon_key},
            json={"email": email, "password": password},
            timeout=10,
        )
    except httpx.HTTPError as error:
        raise DomainError(
            "auth_unavailable", "Sign-in is unavailable right now", status=503
        ) from error
    if response.status_code != 200:
        return ""
    return str(response.json()["user"]["id"])


def realtime_token(settings: Settings, auth_user_id: str) -> str:
    """Short-lived Supabase token so the browser can subscribe under row level security."""
    now = datetime.now(UTC)
    return jwt.encode(
        {
            "sub": auth_user_id,
            "role": "authenticated",
            "aud": "authenticated",
            "iat": now,
            "exp": now + timedelta(hours=1),
        },
        settings.supabase_jwt_secret,
        algorithm=ALGORITHM,
    )
