"""Business Memory: persist what was learned and let the owner correct it."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from humsafar.errors import Invalid, NotFound
from humsafar.intelligence.context import Analysis
from humsafar.intelligence.insights import discover
from humsafar.services.common import Actor, Row, audit, emit
from humsafar.store.base import Tx, new_id


def refresh(tx: Tx, analysis: Analysis) -> None:
    """Replace the stored snapshot of patterns and insights with the latest findings."""
    scope = {"business_id": analysis.business["id"]}
    tx.delete_where("recurring_patterns", **scope)
    tx.delete_where("business_insights", **scope)
    for p in analysis.patterns:
        tx.insert(
            "recurring_patterns",
            {
                "id": new_id("pat"),
                **scope,
                "key": p.key,
                "kind": p.kind,
                "cadence": p.cadence,
                "anchor": p.anchor,
                "supplier_id": p.supplier_id,
                "label": p.label,
                "typical_amount_paise": p.typical,
                "low_amount_paise": p.low,
                "high_amount_paise": p.high,
                "confidence": p.confidence,
                "occurrences": p.occurrences,
                "last_seen_on": p.last_seen,
                "next_expected_on": p.next_after(analysis.today),
                "evidence_ids": list(p.evidence),
                "detected_at": analysis.now,
            },
        )
    for i in discover(analysis):
        tx.insert(
            "business_insights",
            {
                "id": new_id("ins"),
                **scope,
                "key": i.key,
                "topic": i.topic,
                "params": i.params,
                "confidence": i.confidence,
                "evidence_ids": i.evidence,
                "last_seen_on": i.last_seen,
                "detected_at": analysis.now,
            },
        )


def overview(tx: Tx, analysis: Analysis) -> Row:
    corrections = {
        c["subject_key"]: c
        for c in sorted(
            tx.find("memory_corrections", business_id=analysis.business["id"]),
            key=lambda c: c["created_at"],
        )
    }
    patterns = []
    for p in analysis.patterns:
        upcoming = p.next_after(analysis.today)
        patterns.append(
            {
                "key": p.key,
                "kind": p.kind,
                "label": p.label,
                "cadence": p.cadence,
                "anchor": p.anchor,
                "typical_paise": p.typical,
                "low_paise": p.low,
                "high_paise": p.high,
                "confidence": p.confidence,
                "occurrences": p.occurrences,
                "last_seen": p.last_seen.isoformat(),
                "confirmed": p.confirmed,
                "next_expected": upcoming.isoformat() if upcoming else None,
                "evidence": list(p.evidence),
                "note": corrections[p.key]["note"] if p.key in corrections else None,
            }
        )
    insights = [
        {
            "key": i.key,
            "topic": i.topic,
            "params": i.params,
            "confidence": i.confidence,
            "evidence": i.evidence,
            "last_seen": i.last_seen.isoformat(),
            "confirmed": i.key in corrections,
        }
        for i in discover(analysis)
        if corrections.get(i.key, {}).get("action") != "dismiss"
    ]
    return {
        "patterns": patterns,
        "insights": insights,
        "dismissed": [
            {"key": c["subject_key"], "label": c["changes"].get("label", "")}
            for c in corrections.values()
            if c["action"] == "dismiss"
        ],
        "records": len(analysis.frame),
        "since": analysis.business["records_from"].isoformat(),
    }


_EDITABLE = frozenset({"amount_paise", "weekdays", "day", "every_days"})


def correct(
    tx: Tx,
    actor: Actor,
    analysis: Analysis,
    now: datetime,
    key: str,
    action: str,
    changes: dict[str, Any],
    note: str,
) -> Row:
    """Store an owner correction. It overrides the statistics in every later plan."""
    scope = {"business_id": actor.business_id, "subject_key": key}
    if action == "restore":
        if not tx.delete_where("memory_corrections", **scope):
            raise NotFound("unknown_memory", "There is nothing to restore")
        audit(tx, actor, now, "memory_restored", entity_type="memory", entity_id=key)
        emit(tx, actor.business_id, "memory.changed", now, audience="owner")
        return {"key": key}
    labels = {p.key: p.label for p in analysis.patterns}
    labels |= {i.key: i.params.get("name", i.key) for i in discover(analysis)}
    if key not in labels:
        raise NotFound("unknown_memory", "That memory was not found")
    if set(changes) - _EDITABLE:
        raise Invalid("bad_correction", "That detail cannot be changed")
    tx.delete_where("memory_corrections", **scope)
    row = tx.insert(
        "memory_corrections",
        {
            "id": new_id("cor"),
            **scope,
            "action": action,
            "changes": {**changes, "label": labels[key]},
            "note": note[:200],
            "created_by": actor.user_id,
            "created_at": now,
        },
    )
    audit(
        tx,
        actor,
        now,
        "memory_corrected",
        entity_type="memory",
        entity_id=key,
        title=labels[key],
        change=action,
    )
    emit(tx, actor.business_id, "memory.changed", now, audience="owner")
    return row


def evidence(tx: Tx, business_id: str, ids: list[str]) -> list[Row]:
    rows = (tx.get("transactions", i) for i in ids[:12])
    return [r for r in rows if r and r["business_id"] == business_id]
