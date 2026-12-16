# API

Base path `/api`. While the API runs, interactive reference: http://localhost:8100/docs.

- Amounts are whole paise: `450000` is ₹4,500.
- Sessions are HttpOnly cookies. Send `X-Humsafar-Surface: owner`, `employee` or `presenter` to say which
  one to use. It grants nothing by itself.
- Errors look like `{"error": {"code": "…", "message": "…", "details": {}}}`. `code` is stable.
  401 not signed in, 403 not allowed, 404 not found, 409 conflict, 422 invalid, 429 too many attempts.

## Everyone

| Method and path | Does |
|---|---|
| GET `/health` | Mode and AI provider in use |
| GET `/auth/accounts` | Demo people for one-tap sign-in |
| POST `/auth/login` | `{email, password}` |
| POST `/auth/demo` | `{user_id}`, if demo sign-in is on |
| POST `/auth/presenter` | `{key}` |
| POST `/auth/logout`, GET `/auth/me`, POST `/auth/language` | Session |
| GET `/events?surface=owner` | Realtime hints, as server-sent events |
| GET `/notifications`, POST `/notifications/read` | Notifications |
| POST `/speech` | Audio to text. Needs a configured model |

## Owner

| Method and path | Does |
|---|---|
| GET `/owner/home`, `/owner/briefing` | Today, and the written briefing |
| GET `/owner/monitoring` | The shop while away. `null` when nobody is away |
| GET `/owner/ledger`, `/owner/activity`, `/owner/team` | Records, audit trail, staff |
| GET, POST `/owner/memory` | What was learned. POST `{key, action}`: `confirm`, `edit`, `dismiss`, `restore` |
| GET `/owner/evidence` | The payments behind a finding |
| GET `/owner/simulate` | Try dates without saving anything |
| POST `/owner/away/understand` | `{text, answers?}`. What was understood, and at most one question |
| POST `/owner/plans` | Make a plan from the sentence |
| GET, PATCH `/owner/plans/{id}` | Read or edit it |
| GET `/owner/plans/{id}/narrative` | The explanation |
| POST `/owner/plans/{id}/activate` | `{demo_pin}`. Hand over |
| PATCH `/owner/delegations/{id}` | Change limits, permissions or suppliers while away |
| POST `/owner/delegations/{id}/{action}` | `pause`, `resume`, `revoke` or `return` |
| GET `/owner/requests` | Approval requests |
| POST `/owner/requests/{id}/decide` | `{decision, note?}`: `approve`, `reject`, `clarify` |
| POST `/owner/obligations/{id}/pay` | Pay a bill as the owner (simulated) |
| GET `/owner/reports/{id}`, `/summary`, `/pdf` | The return report. `{id}` is the delegation |
| POST `/owner/reports/{id}/acknowledge` | Mark it read |

## Employee

All of these need an active handover, except `home`, which explains that there is none.

| Method and path | Does |
|---|---|
| GET `/employee/home` | Tasks, allowance and suppliers shared with this person |
| POST `/employee/payments` | Pay, or ask the owner when above a limit |
| POST `/employee/expenses`, `/employee/collections` | Record cash spent or dues collected |
| POST `/employee/tasks/{id}/complete` | Finish a task |
| POST `/employee/requests/{id}/reply` | Answer the owner's question |
| POST `/employee/receipts` | Upload a photo or PDF |
| GET `/employee/restricted/{resource}` | Always refused and recorded |

```json
POST /api/employee/payments
{"amount_paise": 450000, "supplier_id": "…", "idempotency_key": "a-unique-value"}
```

Reuse the same `idempotency_key` when retrying. The first result is returned and nothing is paid twice.

## Presenter

| Method and path | Does |
|---|---|
| GET `/demo/state` | Clock, balance and recent audit entries |
| POST `/demo/reset` | Start the shop over |
| POST `/demo/advance` | `{to, amount?}`: `hours`, `next_day`, `days`, `start`, `end` |
| POST `/demo/trigger` | `{event}`: `customers`, `routine_payment`, `large_payment`, `expense`, `restricted`, `low_balance` |
| POST `/demo/end-away` | The owner returns early |
