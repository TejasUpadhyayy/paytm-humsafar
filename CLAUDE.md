# Paytm Humsafar: notes for coding agents

Hackathon prototype. `apps/web` is Next.js 16 (port 3100), `apps/api` is FastAPI under uv (port 8100),
`supabase/` holds SQL only. See `docs/ARCHITECTURE.md` first.

## Commands

`npm run dev`, `build`, `demo`, `lint`, `typecheck`, `test:api`, `test:e2e`, `eval`, `seed:sql`.
Live model evaluation: `cd apps/api && uv run python -m humsafar.evaluation --live`.

- On Windows, `uvicorn --reload` can miss changes. Restart the API after editing Python.
- `npm run test:e2e` reuses servers already on 3100 and 8100, and resets the demo shop. For repeatable
  results let it start its own, which use the built-in rules.
- Read the matching guide in `node_modules/next/dist/docs/` before writing Next.js code.

## Rules that must not break

- Money is integer paise everywhere. Format only at the edge (`money.py`, `lib/format`).
- Authority is checked on the server in `services/payments.py` and `services/delegations.py`, inside a
  transaction that locks the delegation. Never rely on the screen hiding a button.
- The model never decides a permission, a limit, an amount or a date on its own. Numbers in its text
  are checked against what it was given (`ai/grounding.py`).
- Every AI result carries `engine`, so the screen can say who wrote it. Never present a fallback as live.
- Use the business clock (`ctx.now`), not `datetime.now()`. The demo moves time.
- Keys stay in the API's environment. The browser only calls `/api` on its own origin.
- Never ask for a real UPI PIN, and never claim a Paytm integration.
- New text needs `en`, `hi` and `hinglish`, plus an entry in each `lib/i18n/regional/*.json`. A test fails if one is missing.
- No emoji, no sparkle icons, no buttons that do nothing.
- Do not run migrations, seeds or `HUMSAFAR_MODE=supabase` without the project owner's say-so.
