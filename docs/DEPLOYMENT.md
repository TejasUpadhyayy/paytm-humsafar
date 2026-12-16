# Deployment

For a live pitch, run it on the laptop with `npm run demo`. It is the only setup that has been tested.
The Supabase, Render and Vercel steps below are written from the code but have **not been tried live**.

## Put it online in demo mode

The web app goes to Vercel and the API to Render. No database is needed.

**1. API on Render.** Create a Blueprint from this repository. It reads `render.yaml`. Fill in:

| Variable | Value |
|---|---|
| `GEMINI_API_KEY` | Your key |
| `HUMSAFAR_PRESENTER_KEY` | A new secret. Do not keep the published one. |
| `HUMSAFAR_ALLOWED_ORIGINS` | Your web address, such as `https://your-app.vercel.app` |

Check `https://<api>/api/health`. Keep a single instance and a single worker. Free instances sleep, and
demo data resets when they restart.

**2. Web on Vercel.** Import the repository, set the root directory to `apps/web`, and add `API_URL` with
the Render address, without a trailing slash. `API_URL` is read during the build, so redeploy after
changing it.

Anyone with the address can use the demo accounts, and every visitor shares the same shop and your AI
quota. Set `HUMSAFAR_DEMO_LOGIN=false` to remove one-tap sign-in, and take it offline after the event.
Check on the deployed site that an approval appears by itself: some proxies hold back realtime messages.

## Use Supabase instead of the built-in store

1. Create a project at supabase.com. Under **Connect**, copy the **Session pooler** connection string.
2. Add to `.env`:

   ```ini
   HUMSAFAR_MODE=supabase
   DATABASE_URL=postgresql://...
   HUMSAFAR_SESSION_SECRET=...
   ```

   Generate the secret with `python -c "import secrets; print(secrets.token_urlsafe(48))"`.
3. Run `npm run seed:sql`, so the records end today.
4. Create the tables and load the shop. **This writes to your database.** Use a new, empty project.

   ```bash
   cd apps/api
   uv run python -c "import pathlib, psycopg; from humsafar.config import get_settings; c = psycopg.connect(get_settings().database_url, autocommit=True); [c.execute(pathlib.Path('../../supabase', f).read_text(encoding='utf-8')) for f in ('migrations/0001_schema.sql', 'migrations/0002_security.sql', 'seed/demo_seed.sql')]; print('done')"
   ```
5. `npm run dev`.

Leave `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_JWT_SECRET` empty to keep the demo sign-in and
realtime. To use Supabase Auth, fill in all three, create the people listed in
`supabase/seed/link_auth_users.sql`, then run that file.

## Settings

Every setting is explained in `.env.example`. `.env` is ignored by git. If a key has been shared in a
chat or a screen recording, replace it.
