# Architecture

```mermaid
flowchart LR
  O[Owner's phone] --> W
  E[Employee's phone] --> W
  P[Presenter view] --> W
  W[Next.js web app :3100] -- /api --> A[FastAPI :8100]
  A --> S[Services: plans, delegations, payments, reports]
  S --> I[Intelligence: forecast, patterns, planner]
  S --> L[AI layer] --> G[Gemini or OpenAI]
  S --> D[(Demo store or PostgreSQL)]
  A -. realtime hints .-> W
```

| Folder | Holds |
|---|---|
| `apps/web/src/app` | Pages |
| `apps/web/src/components` | `away`, `owner`, `employee`, `stage` and shared UI |
| `apps/web/src/lib/i18n` | English, Hindi and Hinglish text; `regional/` holds Marathi, Gujarati, Bengali, Tamil, Telugu and Kannada |
| `apps/api/humsafar/routes` | HTTP: who is asking, is the input valid |
| `apps/api/humsafar/services` | Business actions, each in one transaction |
| `apps/api/humsafar/domain` | Limits and permissions as pure functions |
| `apps/api/humsafar/intelligence` | Analysis, with no writes |
| `apps/api/humsafar/ai` | Language model, rules and guards |
| `apps/api/humsafar/store` | One contract, two stores |

## Two storage modes

**Demo** (default) keeps everything inside the API process, with a snapshot in `apps/api/.data`.
**Supabase** uses PostgreSQL through the same contract. Services cannot tell which is in use. Demo mode
needs exactly one API process, because its data and realtime connections live in that process.

## A payment by an employee

1. Read the role from the signed session, then check membership in the store.
2. Start a transaction and lock the delegation.
3. Check that it is active by the business clock. Expiry needs no background job: an expired
   delegation fails here even if nothing has marked it yet.
4. Return the earlier result if this request was already made (idempotency key).
5. Check the supplier, the bill, the permission, three limits and the owner's reserve.
6. Pay, ask the owner, or refuse. Write the audit entry in the same transaction.
7. After commit, send a realtime hint.

Locking makes simultaneous payments wait for each other, so together they cannot pass a limit.

## Realtime

The server sends small events such as "a request changed", with no financial detail. The browser then
refetches what its role may see. Connections use server-sent events and reconnect by themselves.

## Sign-in

Owner, employee and presenter each have an HttpOnly cookie, so all three can be open in one browser.
A header says which screen is asking. It only chooses the cookie. The role comes from the signed
session and is checked on every request.

## Time

The shop has its own clock in Asia/Kolkata. The presenter can move it forward. Simulated days call the
same services as real requests, so they are limited and refused in the same way.

## Security summary

- Keys live only in the API. Model replies are validated against a schema.
- Seven permissions can never be granted, including the full ledger and adding a payee.
- The PIN is a fixed, published demo value. Any other value is refused, so a real PIN is never useful.
- Audit entries are append-only.
- In Supabase mode, row level security lets a browser read only its role's rows and write nothing.
- Before any real use: rate limits shared between servers, a security review, real identity checks, and
  a payment partner.
