# Project plan

## Done and tested

- [x] Synthetic shop: 184 days, 7,788 records, repeatable
- [x] Forecast, recurring bills, classification, supplier matching, cash risk
- [x] Instruction reader in three languages, with live Gemini and a labelled fallback
- [x] Handover plan: limits, suppliers, bills, dues, score, reasons, editing
- [x] Delegation: activate, change, pause, resume, revoke, early return, expiry
- [x] Simulated payments with limits, approvals, questions and idempotency
- [x] Employee view with only what was shared
- [x] Realtime updates between owner, employee and presenter
- [x] Return report with AI summary and PDF
- [x] Business Memory with evidence and corrections
- [x] Chhutti Simulator, ledger, activity, unusual payments, briefing
- [x] Presenter view with the full story and time travel
- [x] English, Hindi and Hinglish, on sizes from 320 px phones to desktop
- [x] Marathi, Gujarati, Bengali, Tamil, Telugu and Kannada on every screen, in the AI text and in the PDF report
- [x] 50 API tests, 17 browser tests on the production build, evaluation with the live model

## Built, not yet tested live

- [ ] Supabase: PostgreSQL store, row level security, Supabase Auth and Realtime
- [ ] Hosting on Render and Vercel
- [ ] Voice with a real microphone, and transcription through the API
- [ ] OpenAI as the provider

## Needed before real shops

- [ ] Payment partner APIs, and consent from owner and employee
- [ ] Real identity checks and device binding
- [ ] Evaluation on real, consented data that was never used for tuning
- [ ] Security review, shared rate limits, monitoring
- [ ] Trials with shopkeepers, especially of trust and wording
