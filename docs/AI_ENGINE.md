# AI engine

The language model handles language. Statistics handle numbers. The owner handles authority.

| Job | Done by | Where |
|---|---|---|
| Read the owner's sentence | LLM, cross-checked by rules | `ai/instruction.py`, `ai/rules.py` |
| Write briefings, plans and reports | LLM, from checked sentences | `ai/narrate.py` |
| Forecast sales | Ridge regression or weekday average, whichever did better on the last four weeks | `intelligence/forecast.py` |
| Cash range and shortage risk | 600 simulated paths | `intelligence/liquidity.py` |
| Find recurring bills | Dates and amounts, at least four occurrences | `intelligence/recurring.py` |
| Classify payments | Supplier match, then TF-IDF with logistic regression | `intelligence/classify.py` |
| Match supplier names | Fuzzy matching | `intelligence/entities.py` |
| Limits, who handles what, readiness | Transparent formulas with a reason for each | `intelligence/planner.py` |

## Providers

`ai/provider.py` supports Gemini and OpenAI behind one interface. `HUMSAFAR_AI_PROVIDER` is `auto`,
`gemini`, `openai` or `none`. The default model is `gemini-3.5-flash-lite`: it answered in about two
seconds, while larger Flash models often took more than the 12-second limit when we tried them. Only
Gemini has been tested live.

A busy or failing call is tried up to three times. A timeout is not retried. Then the built-in rules
answer, and the result is labelled with the reason. Fallback text is not kept, so the next visit asks
the model again.

## Guards

1. **Dates**: a start date is accepted only if the model and the rules agree. Otherwise the owner is asked.
2. **People**: the model proposes a name. Only a real, eligible employee can be chosen.
3. **Numbers**: the model receives finished, correct sentences rather than raw fields, and every number
   in its answer must appear there. One retry, then the template. This catches invented numbers. It
   cannot catch every wrong word around a correct number, which is why raw fields are not sent.
4. **Authority**: no AI output can grant a permission. Seven permissions can never be granted by anyone.
5. **Injection**: names, notes and the owner's sentence are passed as data, and the guards above hold
   whatever the model says.

## Measured results

`npm run eval` runs offline. Add `--live` (see CLAUDE.md) to test the configured model. Results on
16 December 2026 with `gemini-3.5-flash-lite`:

| Check | Result | Target |
|---|---|---|
| Dates and durations | 100% of 56 | 95% |
| Employee | 100% of 30 | 95% |
| Destination and spoken limits | 100% of 16 | 95% |
| Asks instead of guessing | 100% of 30 | 95% |
| Payment classification | 100% of 1,645 | 97% |
| Supplier matching | 100% of 995 | 97% |
| Recurring bills | 100% of 44 | 93% |
| Sales forecast | 90.5% (9.5% error; same-weekday baseline 11.8%) | 87% |
| Permission recommendations | 100% of 98 | 100% |
| Invented numbers caught | 100% of 48 | 100% |

**Read these with care.** All data is synthetic. The prompts and rules were improved using these same
cases, so this is not a held-out test, and real shops will be harder. Live answers vary: two earlier
runs of this evaluation, before the last prompt changes, missed a few cases.

## Voice

The browser's own speech recognition is used where it exists, and that may send audio to the browser's
maker. Otherwise the recording goes to the API, which asks the configured model to transcribe it.
Neither path has been tested with a real microphone in a noisy shop.

## What the progress steps show

While a plan is made, the screen reveals the server's stages one after another so people can follow
them. The figures and timings shown are the server's own. The work itself finishes sooner.
