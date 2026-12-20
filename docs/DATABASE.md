# Database

Optional. Demo mode does not use a database. The SQL in `supabase/` is for PostgreSQL on Supabase. The
schema and row level security have not yet been run against a live Supabase project.

| File | Purpose |
|---|---|
| `supabase/migrations/0001_schema.sql` | 25 tables, constraints and indexes |
| `supabase/migrations/0002_security.sql` | Row level security, append-only audit, realtime |
| `supabase/migrations/0003_more_languages.sql` | Allows the six regional languages |
| `supabase/seed/demo_seed.sql` | The synthetic shop. Regenerate with `npm run seed:sql` |
| `supabase/seed/link_auth_users.sql` | Only if you use Supabase Auth |

## Tables

| Group | Tables |
|---|---|
| People | `users`, `businesses`, `memberships`, `employees` |
| Money | `transactions`, `suppliers`, `customers`, `obligations`, `receivables` |
| What was learned | `recurring_patterns`, `business_insights`, `memory_corrections`, `forecasts`, `ai_recommendations` |
| Handover | `absence_plans`, `delegations`, `delegation_permissions`, `delegation_suppliers`, `tasks` |
| Approvals | `payment_requests`, `approval_decisions`, `receipts` |
| Record keeping | `notifications`, `audit_logs`, `realtime_events` |

## Conventions

- Amounts are whole paise in `*_paise` columns. Never a decimal.
- Ids are text with a prefix, such as `dlg_…` for a delegation.
- `payment_requests` carries an idempotency key, so a repeated tap cannot pay twice.

## Access

The API connects with a privileged role and enforces authority itself. Row level security is a second
wall for anyone holding a browser token: owners can read their own business, a delegate can read only
their tasks and requests, and nobody can write. `audit_logs` rejects updates.

## The synthetic shop

Sharma General Stores has 7,788 records over 184 days, always ending on the demo's "today". They follow
weekday patterns, month-end, festivals, supplier cycles, late customers and a few unusual payments.
Seed `20260` makes it repeatable. Names, accounts and amounts are invented.
