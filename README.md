# Jev Dispute Router

Fintech complaint triage built on [Jev](https://docs.typesafe.ai/introduction), TypeSafe AI's System One model.

**Live demo:** https://jev-dispute-router.vercel.app (the hosted demo runs Jev via [OpenRouter](https://openrouter.ai), model `typesafe/jev-1.14`)

A customer writes in about a payment problem. One Jev request answers nine typed questions about the message, and a small routing policy in code turns those probabilities into an operational decision: **auto-route**, **route but have an agent confirm**, or **hand to a human**, plus a priority and next actions.

The point of the demo is the part between the model and the action: picking thresholds by the cost of being wrong, and measuring the trade-off with an eval.

## Why Jev fits this problem

Support triage is a stack of small, bounded judgments (which queue? is this fraud? is the customer about to escalate?). A chat LLM can answer them, but it writes text you then have to parse, it is slow, and it gives you no calibrated probability to threshold on. Jev returns typed answers with probabilities in a single fast call, so the routing logic can be plain, testable code.

## What Jev is asked (one request, 9 questions)

| Question | Type | Used for |
|---|---|---|
| `category` | Choice, 7 options | Which queue |
| `is_payment_problem` | Noul (companion) | Detects when no category really fits |
| `fraud_signal` | Noul | Customer says the transaction was not theirs |
| `account_compromise` | Noul | Unknown logins, unrequested OTPs, stolen card |
| `wants_human` | Noul | Skip the bot flow |
| `repeat_contact` | Noul | Pull prior tickets, raise priority |
| `escalation_threat` | Noul | Chargeback, regulator, legal, media |
| `urgency` | Score, 4 levels | Priority |
| `frustration` | Score, 4 levels | Priority |

Score levels describe situations ("money is stuck and needed soon for rent, bills, payroll") rather than degrees ("moderately urgent"), following TypeSafe's guidance.

## Routing policy (`lib/policy.js`)

Thresholds scale with risk:

| Decision | Bar |
|---|---|
| Noul counts as yes / no | ≥ 0.70 / ≤ 0.30, with an explicit **unsure** band between |
| Auto-route a category | category probability ≥ 0.80 |
| Route but agent confirms | 0.50 to 0.80 |
| Automatic protective card hold | fraud or takeover signal ≥ 0.90 |
| Score treated as unclear | Score confidence < 0.50 |

Order of operations: fraud and takeover signals override everything; an unsure fraud signal goes to an analyst; a low companion Noul sends the ticket to a person even if the Choice picked a category; otherwise the category probability decides the tier. Priority is a weighted composite of urgency, frustration, repeat contact, escalation threat, and a currency-aware high-value rule.

## Run it locally

Requires Node 20+. No dependencies.

```bash
# real Jev (key from console.typesafe.ai)
export TYPESAFE_API_KEY=...        # keep this in your shell or a .env file, never in git
npm run dev                        # http://localhost:3000

# no key? try the UI with clearly-labelled fake answers
npm run dev:mock
```

Using OpenRouter instead of a TypeSafe key: set `TYPESAFE_BASE_URL=https://openrouter.ai/api`, `TYPESAFE_API_KEY=<openrouter key>` and `JEV_MODEL=typesafe/jev-1.14`.

## Evaluate it

```bash
npm run eval          # calls Jev once per item, caches raw answers, writes eval/results/report-<model>.md
```

`eval/dataset.jsonl` holds 40 synthetic complaints (US and India, including Hinglish, sarcasm, hedged and multi-issue cases), each labeled with category, fraud yes/no and urgency level. The report covers:

- category accuracy, per-class precision/recall and a confusion matrix
- **coverage vs accuracy** as the auto-route threshold moves from 0.5 to 0.95
- fraud precision/recall at 0.3, 0.5, 0.7, 0.9 (recall matters most: a missed fraud costs far more than a false alarm)
- urgency agreement, latency p50/p95, tokens and estimated cost per 1,000 tickets
- a failure table of every miss with Jev's runner-up, for tuning question wording

Re-running re-scores from cache; add `--fresh` to call Jev again after changing questions.

## Deploy to Vercel

1. Push this folder to a GitHub repo.
2. In Vercel: **Add New → Project**, import the repo. No framework preset and no build command are needed: `index.html` is served statically and `api/triage.js` becomes a serverless function.
3. In **Settings → Environment Variables** add `TYPESAFE_API_KEY`. Optionally `JEV_MODEL` and `RATE_LIMIT_PER_MIN` (default 20 per IP).
4. Deploy. The key stays on the server; the browser only talks to `/api/triage`.

## Files

```
index.html          UI (vanilla JS, no build step)
api/triage.js       Vercel function: validation, rate limit, calls triage()
lib/questions.js    the Jev question set and state builder
lib/jev.js          raw HTTP client for POST /v1/systemone with backoff, plus mock mode
lib/policy.js       thresholds and routing decision
lib/triage.js       glue: one complaint in, one decision out
server.mjs          local server running the same handler
eval/               labeled dataset and eval harness
```

## Limits and next steps

- Labels are one person's judgment on synthetic data; a real deployment should label a sample of production tickets.
- Next: compare against a frontier LLM with structured output on the same set (accuracy, latency, cost), add a Jev "verify" step before any outbound customer reply, and tune thresholds per queue from the coverage curve.
