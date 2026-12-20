# Paytm Humsafar

**Ab aap chhutti le sakte hain.** An AI second-in-command for Indian shop owners.

Millions of Indians started their own businesses to become independent. Ironically, their businesses
cannot function independently of them. Humsafar's **Away Mode** changes that. The owner says one
sentence:

> "Main saat din ke liye Goa jaa raha hoon. Ramesh dukaan sambhalega."

Humsafar studies six months of the shop's payments, writes a handover plan, and gives Ramesh a
limited, expiring share of the owner's authority. Usual bills get paid. Anything above the limit asks
the owner. When the owner is back, Ramesh's access ends and a report explains the whole week.

A prototype for the Paytm Build for India AI Hackathon, Mumbai Edition. **The shop, its people and
every transaction are synthetic. No real money moves, and this is not connected to or endorsed by
Paytm.** The app never asks for a real UPI PIN.

**Try it online: [paytm-humsafar.vercel.app](https://paytm-humsafar.vercel.app).** Tap **Rajesh** for the
owner or **Ramesh** for the employee, and open them in two windows to watch approvals arrive. The
server sleeps when idle, so the first visit can take about a minute. Every visitor shares the same
demo shop.

## Run it

You need Node 20.9 or later and [uv](https://docs.astral.sh/uv/) (it installs Python 3.12 for you).

```bash
npm run setup     # install everything
npm run build     # build the web app once
npm run demo      # API on :8100, web on http://localhost:3100
```

For development with live reload, use `npm run dev` instead of the last two.

It needs no database and no keys. For live AI, copy `.env.example` to `.env`, set `GEMINI_API_KEY`,
and restart. Without a key, or when the model is busy, built-in rules take over and the screen says so.

| Open | To see |
|---|---|
| http://localhost:3100 | The app. Tap a person to sign in. |
| http://localhost:3100/stage | The presenter view: both phones side by side. Key: `humsafar-stage` |

Demo accounts (password `chhutti-demo`): `rajesh@sharmastores.example` is the owner. `ramesh@`,
`amit@` and `pooja@` are staff. The demo PIN is `2580`.

## What works

- **Away Mode**, by voice or text, in English, Hindi and Hinglish. It asks one question when unsure.
- **Nine languages on every screen**: English, Hindi, Hinglish, Marathi, Gujarati, Bengali, Tamil, Telugu and Kannada, including the AI text and the PDF report.
- **Handover plan** with limits, suppliers, bills, customer dues, cash forecast and a readiness score.
  Every recommendation shows its reason, and the owner can edit it.
- **Staff view** that shows only what was shared, with payments, expenses, collections and receipts.
- **Realtime approvals**: approve, reject or ask a question. The owner can pause or end access at once.
- **Return**: access expires on time, then a report compares the week with the forecast. PDF included.
- **Business Memory**: what Humsafar learned, the payments behind it, and a way to correct it.
- **Chhutti Simulator**, ledger, unusual-payment checks, morning briefing, full audit trail.

## Check it

```bash
npm run lint && npm run typecheck
npm run test:api     # 50 tests
npm run test:e2e     # 17 browser tests. First time: npx playwright install chromium
npm run eval         # accuracy of the intelligence
```

Stop `npm run demo` before the browser tests. They start their own servers, with the built-in rules.

To run the whole journey against a deployed site instead (this resets its demo shop):

```bash
cd apps/web
BASE_URL=https://your-site HUMSAFAR_PRESENTER_KEY=your-key npx playwright test e2e/journey.spec.ts
```

## Read more

| | |
|---|---|
| [Pitch deck](Paytm-Humsafar-Pitch.pdf) | The ten-slide story |
| [Demo guide](docs/DEMO_GUIDE.md) | The 90-second script and answers for judges |
| [Architecture](docs/ARCHITECTURE.md) | How the pieces fit and where safety is enforced |
| [AI engine](docs/AI_ENGINE.md) | Models, guards and measured accuracy |
| [API](docs/API.md) · [Database](docs/DATABASE.md) | Reference |
| [Deployment](docs/DEPLOYMENT.md) | Supabase, Render and Vercel |
| [Project plan](docs/PROJECT_PLAN.md) | What is done, and what is not |
