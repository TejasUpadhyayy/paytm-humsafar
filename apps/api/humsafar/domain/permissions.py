"""What a delegate can and can never do. Enforced on the server for every employee request."""

from __future__ import annotations

from typing import Final

# Grantable by the owner, with the default Humsafar proposes.
GRANTABLE: Final[dict[str, bool]] = {
    "view_tasks": True,
    "view_limited_balance": True,
    "record_expense": True,
    "record_collection": True,
    "pay_approved_suppliers": True,
    "request_exception": True,
    "view_assigned_invoices": True,
    "upload_receipts": True,
}

# Never grantable. No plan, owner edit or AI output can switch these on.
NEVER_GRANTABLE: Final[tuple[str, ...]] = (
    "view_personal_accounts",
    "view_full_ledger",
    "change_credentials",
    "add_beneficiary",
    "change_limits",
    "change_permissions",
    "view_owner_insights",
)

# Without this, the delegate cannot do the job at all.
REQUIRED: Final[frozenset[str]] = frozenset({"view_tasks"})


def default_permissions() -> dict[str, bool]:
    return dict(GRANTABLE)


def clean_permissions(requested: dict[str, bool]) -> tuple[dict[str, bool], list[str]]:
    """Return a safe permission map plus the names of anything that had to be refused."""
    refused = [name for name, allowed in requested.items() if allowed and name not in GRANTABLE]
    clean = {name: bool(requested.get(name, False)) for name in GRANTABLE}
    for name in REQUIRED:
        clean[name] = True
    return clean, refused
