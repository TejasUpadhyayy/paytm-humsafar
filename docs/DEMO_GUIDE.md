# Demo guide

## Before you go on

1. `npm run demo`, then open http://localhost:3100/stage on the laptop, full screen, at least 1280 px wide.
2. Enter the presenter key `humsafar-stage`. Press **Start the demo over**.
3. At the bottom of the middle column, check that the AI line names the Gemini model.
4. Do one full run, then press **Start the demo over** again.

**Online instead:** open https://paytm-humsafar.vercel.app/stage. Its presenter key is set on the
server and is not the one above; the team has it. Open
https://humsafar-api-abgs.onrender.com/api/health two or three minutes before, because the free server
sleeps when idle and takes about a minute to wake. Keep the laptop version ready in case the network
fails.

The left phone is Rajesh, the owner. The right phone is Ramesh, his manager. Both are the real app,
signed in separately. The middle column only triggers events. It cannot bypass any rule.

## The 90 seconds

| Time | Do | Say |
|---|---|---|
| 0:00 | Nothing yet | "Rajesh opened his shop to be his own boss. He hasn't taken a holiday in four years, because the shop stops when he does." |
| 0:15 | **Open on Rajesh's phone**. The sentence is already typed. **Make my plan** | "He just says it. Goa, seven days, Ramesh is in charge." |
| 0:25 | While it works, point at the steps | "It is reading six months of payments: which bills are coming, what is normal, how much cash he'll have." |
| 0:35 | Show the score and limits. **Check what Ramesh can do**, then **Review and confirm**. PIN `2580` | "Every limit has a reason, and Rajesh can change it. The AI suggests. Only he can hand over." |
| 0:50 | Point at the right phone. **Pay ₹4,500** | "Ramesh's phone just came alive. Usual bill, inside his limit, done. Rajesh isn't disturbed." |
| 1:00 | **Ask for ₹28,000**. On the left phone, **Approve and pay** | "Above his limit, so Rajesh decides. One tap from the beach." |
| 1:12 | **Try it** | "Something he may never do is refused by the server, not just hidden." |
| 1:18 | **Go to the last day**, then **Show the summary** | "Seven days pass. His access has ended by itself, and Rajesh knows exactly what happened." |
| 1:30 | Stop on the report | "Ab aap chhutti le sakte hain." |

"Four years" is part of the story about a fictional shopkeeper. Don't present it as a statistic.

## If there is time

- **Balance runs low** or **Fridge breaks down**: an unplanned event reaches the right person.
- **Rajesh returns early**: access closes at once.
- **Memory** tab: open a learned fact, see the payments behind it, and correct it.
- **Chhutti Simulator**: try different dates before deciding.
- Switch the language to Hindi. The AI's own text changes too.

## If something goes wrong

| Problem | Do |
|---|---|
| The AI is slow or the network drops | Carry on. Built-in rules answer after at most about 12 seconds, and the screen says so. |
| You want no network risk at all | Put `HUMSAFAR_AI_PROVIDER=none` in `.env` and restart. |
| The story is out of step | **Start the demo over**. It takes a few seconds. |
| Voice does not start | Type it. The microphone needs `localhost` or HTTPS, and browser permission. |

## Questions judges may ask

**Is this real AI or a script?** Gemini reads the sentence and writes the explanations. Forecasting,
pattern detection and classification are statistical models running on the shop's records. Type a
different sentence, person or date and the plan changes.

**What if the AI is wrong?** It cannot grant access, set a limit or move money. A date counts only when
the model and the rules agree; otherwise it asks. Text with a number it was not given is thrown away.

**Isn't this UPI Circle?** UPI Circle lets someone pay from your account within a cap. With full
delegation, NPCI's 2024 launch limits were ₹5,000 a payment and ₹15,000 a month. Humsafar shares the job,
not just a limit: which bills are due, which suppliers are approved, how much cash to keep, when access
ends and what happened. A real version could use UPI Circle for small payments.

**Can Ramesh cheat?** Limits are checked on the server in one locked transaction. A test fires ten
payments at the same moment and the daily limit still holds.

**Is it connected to Paytm?** No. Payments and the shop are simulated. A real version would need
Paytm's merchant, payment and settlement APIs, and consent from the owner and the employee.

**How accurate is it?** See the table in [AI_ENGINE.md](AI_ENGINE.md), and say that it is synthetic data.
