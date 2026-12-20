# Deployment

The demo runs online at **https://paytm-humsafar.vercel.app**, deployed with the steps below:

| Part | Where | Address |
|---|---|---|
| Web | Vercel, root `apps/web` | https://paytm-humsafar.vercel.app |
| API | Render free plan, from `render.yaml` | https://humsafar-api-abgs.onrender.com |

The whole browser journey has passed against it, with Gemini live. The Supabase steps further down
have **not been tried live**. For a pitch, keep `npm run demo` on the laptop as the backup.

To check the deployed site end to end (this resets its demo shop):

```bash
cd apps/web
BASE_URL=https://paytm-humsafar.vercel.app HUMSAFAR_PRESENTER_KEY=<the key set on Render> npx playwright test e2e/journey.spec.ts
```

## Put it online in demo mode

The web app goes to Vercel and the API to Render. No database is needed. Both redeploy by themselves
when `main` is pushed.

**1. API on Render.** Click **New**, then **Blueprint**, and pick this repository. It reads
`render.yaml`. Fill in:

| Variable | Value |
|---|---|
| `GEMINI_API_KEY` | Your key |
| `HUMSAFAR_PRESENTER_KEY` | A new secret. Do not keep the published one. |
| `HUMSAFAR_ALLOWED_ORIGINS` | Your web address, such as `https://your-app.vercel.app` |

Check `https://<api>/api/health`. Keep a single instance and a single worker. Free instances sleep, and
demo data resets when they restart.

If the name is taken, Render adds a suffix, such as `humsafar-api-abgs.onrender.com`. Copy the address
from the service page. Do not guess it.

**2. Web on Vercel.** Import the repository and choose the `apps/web` directory, not `apps/api`. Skip
the Supabase integration. Add `API_URL` with the Render address, without a trailing slash. `API_URL` is
read during the build, so redeploy after changing it. To get a readable address, add one under
**Settings**, then **Domains**, such as `your-name.vercel.app`, and put the same address in
`HUMSAFAR_ALLOWED_ORIGINS` on Render.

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
   uv run python -c "import pathlib, psycopg; from humsafar.config import get_settings; c = psycopg.connect(get_settings().database_url, autocommit=True); [c.execute(pathlib.Path('../../supabase', f).read_text(encoding='utf-8')) for f in ('migrations/0001_schema.sql', 'migrations/0002_security.sql', 'migrations/0003_more_languages.sql', 'seed/demo_seed.sql')]; print('done')"
   ```
5. `npm run dev`.

Leave `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_JWT_SECRET` empty to keep the demo sign-in and
realtime. To use Supabase Auth, fill in all three, create the people listed in
`supabase/seed/link_auth_users.sql`, then run that file.

## Settings

Every setting is explained in `.env.example`. `.env` is ignored by git. If a key has been shared in a
chat or a screen recording, replace it.
