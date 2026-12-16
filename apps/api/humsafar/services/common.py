"""Shared helpers: the acting user, audit trail, notifications and realtime hints."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any

from humsafar.store.base import Tx, new_id

Row = dict[str, Any]


@dataclass(frozen=True)
class Actor:
    user_id: str
    name: str
    role: str  # owner | employee | presenter | system
    business_id: str
    employee_id: str | None = None

    def named(self, name: str) -> Actor:
        return Actor(self.user_id, name, self.role, self.business_id, self.employee_id)


def system_actor(business_id: str) -> Actor:
    return Actor("system", "Humsafar", "system", business_id)


def audit(
    tx: Tx,
    actor: Actor,
    now: datetime,
    action: str,
    *,
    outcome: str = "ok",
    entity_type: str | None = None,
    entity_id: str | None = None,
    delegation_id: str | None = None,
    **params: Any,
) -> Row:
    return tx.insert(
        "audit_logs",
        {
            "id": new_id("aud"),
            "business_id": actor.business_id,
            "actor_id": None if actor.role == "system" else actor.user_id,
            "actor_role": actor.role,
            "actor_name": actor.name,
            "action": action,
            "outcome": outcome,
            "entity_type": entity_type,
            "entity_id": entity_id,
            "delegation_id": delegation_id,
            "params": params,
            "created_at": now,
        },
    )


def notify(
    tx: Tx,
    business_id: str,
    user_id: str,
    now: datetime,
    code: str,
    *,
    severity: str = "info",
    link: str | None = None,
    **params: Any,
) -> None:
    tx.insert(
        "notifications",
        {
            "id": new_id("ntf"),
            "business_id": business_id,
            "user_id": user_id,
            "code": code,
            "params": params,
            "severity": severity,
            "link": link,
            "read_at": None,
            "created_at": now,
        },
    )


def emit(tx: Tx, business_id: str, event_type: str, now: datetime, audience: str = "all") -> None:
    """Record and broadcast a hint once the transaction commits."""
    tx.insert(
        "realtime_events",
        {
            "id": new_id("evt"),
            "business_id": business_id,
            "audience": audience,
            "type": event_type,
            "payload": {},
            "created_at": now,
        },
    )
    tx.after_commit(
        {
            "business_id": business_id,
            "audience": audience,
            "type": event_type,
            "at": now.isoformat(),
        }
    )


def owner_user_id(tx: Tx, business_id: str) -> str:
    return str(tx.find("memberships", business_id=business_id, role="owner")[0]["user_id"])
