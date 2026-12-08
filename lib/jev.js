// Minimal Jev client: raw fetch against the System One API, with backoff on 429/529.
// Raw HTTP instead of the SDK keeps the demo dependency-free and pins the wire format.

const DEFAULT_BASE_URL = "https://api.typesafe.ai";
const RETRYABLE = new Set([429, 529, 502, 503, 504]);

export class JevError extends Error {
  constructor(message, status, detail) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

export function isMockMode() {
  return process.env.JEV_MOCK === "1" || process.env.JEV_MOCK === "true";
}

export async function callJev({ state, questions, model }, opts = {}) {
  if (isMockMode()) return mockJev({ state, questions });

  const apiKey = opts.apiKey ?? process.env.TYPESAFE_API_KEY;
  if (!apiKey) {
    throw new JevError(
      "TYPESAFE_API_KEY is not set. Add it to your environment (or set JEV_MOCK=1 to try the UI with fake answers).",
      500
    );
  }
  const baseUrl = (opts.baseUrl ?? process.env.TYPESAFE_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/$/, "");
  const body = JSON.stringify({ model: model ?? process.env.JEV_MODEL ?? "jev-latest", state, questions });
  const maxAttempts = opts.maxAttempts ?? 4;

  for (let attempt = 1; ; attempt++) {
    const started = performance.now();
    const res = await fetch(`${baseUrl}/v1/systemone`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15000),
    });
    const latencyMs = Math.round(performance.now() - started);

    if (res.ok) {
      const data = await res.json();
      return { ...data, latency_ms: latencyMs, mock: false };
    }
    let detail;
    try {
      detail = await res.json();
    } catch {
      detail = await res.text().catch(() => "");
    }
    if (RETRYABLE.has(res.status) && attempt < maxAttempts) {
      const wait = Math.min(8000, 400 * 2 ** (attempt - 1)) + Math.random() * 200;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    throw new JevError(`Jev request failed with HTTP ${res.status}`, res.status, detail);
  }
}

// ---------------------------------------------------------------------------
// MOCK MODE. Keyword heuristics that return answers in Jev's response shape so
// the UI and pipeline can be exercised without an API key. These are NOT Jev
// outputs and every mock response is flagged with mock: true.
// ---------------------------------------------------------------------------
function mockJev({ state, questions }) {
  const text = JSON.stringify(state).toLowerCase();
  const has = (...words) => words.some((w) => text.includes(w));
  const answers = {};

  for (const [id, q] of Object.entries(questions)) {
    if (q.type === "choice") {
      const keys = Object.keys(q.criteria);
      const hits = {
        unauthorized_transaction: has("didn't make", "did not make", "not me", "unauthori", "never made", "don't recognise", "don't recognize", "fraud"),
        failed_transfer: has("transfer", "upi", "not credited", "not received by", "pending", "bounced", "payout", "wire"),
        refund_not_received: has("refund", "returned", "cancelled", "canceled", "reversal"),
        duplicate_charge: has("twice", "double", "charged two", "duplicate", "extra charge"),
        card_declined: has("declined", "blocked", "card got rejected", "payment failed at"),
        account_access: has("login", "log in", "locked", "otp", "password", "pin"),
      };
      const raw = Object.fromEntries(keys.map((k) => [k, hits[k] ? 3 : k === "other" ? 0.6 : 0.2]));
      const total = Object.values(raw).reduce((a, b) => a + b, 0);
      const probabilities = Object.fromEntries(keys.map((k) => [k, +(raw[k] / total).toFixed(3)]));
      const choice = keys.reduce((a, b) => (probabilities[a] >= probabilities[b] ? a : b));
      answers[id] = { type: "choice", choice, confidence: +Math.min(1, probabilities[choice] * 1.25).toFixed(3), probabilities };
    } else if (q.type === "noul") {
      const map = {
        is_payment_problem: has("charge", "transfer", "refund", "card", "login", "upi", "payment", "money", "otp") ? 0.92 : 0.2,
        fraud_signal: has("didn't make", "did not make", "not me", "unauthori", "never made", "don't recognise", "don't recognize") ? 0.9 : 0.06,
        account_compromise: has("otp i didn't", "didn't request", "stolen", "lost my", "someone logged", "new device", "asked for my") ? 0.88 : 0.05,
        wants_human: has("real person", "human", "agent", "call me", "speak to") ? 0.93 : 0.08,
        repeat_contact: has("again", "already", "third time", "second time", "ticket", "last week") ? 0.85 : 0.1,
        escalation_threat: has("rbi", "ombudsman", "lawyer", "sue", "chargeback", "twitter", "media", "cfpb") ? 0.9 : 0.04,
      };
      answers[id] = { type: "noul", noul: map[id] ?? 0.5 };
    } else if (q.type === "score") {
      const n = q.criteria.length;
      let level = 1;
      if (id === "urgency") level = has("right now", "still going", "draining", "today") ? 3 : has("rent", "bills", "salary", "payroll", "tomorrow", "deadline", "urgent", "asap") ? 2 : has("?") && !has("charge", "transfer") ? 0 : 1;
      if (id === "frustration") level = has("sue", "rbi", "ombudsman", "close my account", "twitter") ? 3 : has("!!", "ridiculous", "pathetic", "worst") ? 2 : has("again", "still") ? 1 : 0;
      const probs = Array.from({ length: n }, (_, i) => (i === level ? 0.7 : Math.abs(i - level) === 1 ? 0.12 : 0.03));
      const s = probs.reduce((a, b) => a + b, 0);
      const probabilities = Object.fromEntries(probs.map((p, i) => [String(i), +(p / s).toFixed(3)]));
      const score = +Object.entries(probabilities).reduce((a, [k, p]) => a + Number(k) * p, 0).toFixed(3);
      answers[id] = {
        type: "score",
        score,
        confidence: 0.62,
        probabilities,
        legend: Object.fromEntries(q.criteria.map((c, i) => [String(i), c])),
      };
    }
  }
  return {
    model: "MOCK (not Jev)",
    answers,
    usage: { input_tokens: Math.round(text.length / 3.5) + 900, output_tokens: 0 },
    latency_ms: 0,
    mock: true,
  };
}
