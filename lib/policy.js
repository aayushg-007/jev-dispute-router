// Routing policy: turns Jev's typed probabilities into an operational decision.
// Jev answers the questions; this code owns the risk decisions. Thresholds scale
// with the cost of being wrong (TypeSafe's "routing by probability" pattern).

export const THRESHOLDS = {
  yes: 0.7, // Noul >= 0.7 treated as yes (TypeSafe's suggested starting point)
  no: 0.3, // Noul <= 0.3 treated as no; the band in between is "unsure"
  autoRoute: 0.8, // category probability needed to route with no human check
  confirmRoute: 0.5, // between this and autoRoute: route, but agent confirms category
  autoFreeze: 0.9, // protective card freeze is high impact, so it needs a stricter bar
  scoreConfidence: 0.5, // below this, a Score is treated as unclear (confidence routing)
};

export const QUEUES = {
  unauthorized_transaction: "Fraud & Disputes",
  failed_transfer: "Payments Ops",
  refund_not_received: "Refunds & Chargebacks",
  duplicate_charge: "Refunds & Chargebacks",
  card_declined: "Cards",
  account_access: "Identity & Access",
  other: "General Support",
};

// Business rule, not a model judgment: amounts this large bump priority.
export const HIGH_VALUE = { USD: 1000, INR: 50000, EUR: 1000, GBP: 1000 };

const band = (p, t) => (p >= t.yes ? "yes" : p <= t.no ? "no" : "unsure");

export function decide(answers, context = {}, t = THRESHOLDS) {
  const cat = answers.category;
  const pTop = cat.probabilities[cat.choice] ?? 0;
  const n = (id) => answers[id]?.noul ?? 0;
  const reasons = [];
  const actions = [];
  let queue;
  let tier; // AUTO | CONFIRM | HUMAN

  const fraud = band(n("fraud_signal"), t);
  const compromise = band(n("account_compromise"), t);

  // 1. Safety first: any credible fraud or takeover signal overrides category routing.
  if (fraud === "yes" || compromise === "yes") {
    queue = QUEUES.unauthorized_transaction;
    const strongest = Math.max(n("fraud_signal"), n("account_compromise"));
    if (strongest >= t.autoFreeze) {
      tier = "AUTO";
      actions.push("Place a temporary hold on the card and open a fraud case");
      reasons.push(`Fraud or takeover signal ${pct(strongest)} clears the ${pct(t.autoFreeze)} bar for an automatic protective hold`);
    } else {
      tier = "CONFIRM";
      actions.push("Fraud analyst confirms before any hold is placed");
      reasons.push(`Fraud or takeover signal ${pct(strongest)} is likely but below the ${pct(t.autoFreeze)} auto-hold bar`);
    }
  } else if (fraud === "unsure" || compromise === "unsure") {
    queue = QUEUES.unauthorized_transaction;
    tier = "HUMAN";
    actions.push("Fraud analyst reviews: signal is ambiguous");
    reasons.push(`Fraud signal ${pct(n("fraud_signal"))} / takeover signal ${pct(n("account_compromise"))} sit in the unsure band`);
  } else if (n("is_payment_problem") <= t.no && cat.choice !== "other") {
    // 2. Companion Noul says no category really fits, even though Choice had to pick one.
    queue = QUEUES.other;
    tier = "HUMAN";
    reasons.push(`Jev picked "${cat.choice}" but says this is unlikely to be a payment problem (${pct(n("is_payment_problem"))}), so a person triages it`);
  } else {
    // 3. Normal category routing, gated by the category probability.
    queue = QUEUES[cat.choice] ?? QUEUES.other;
    if (pTop >= t.autoRoute) {
      tier = "AUTO";
      reasons.push(`Category "${label(cat.choice)}" at ${pct(pTop)} clears the ${pct(t.autoRoute)} auto-route bar`);
    } else if (pTop >= t.confirmRoute) {
      tier = "CONFIRM";
      const runnerUp = Object.entries(cat.probabilities).filter(([k]) => k !== cat.choice).sort((a, b) => b[1] - a[1])[0];
      reasons.push(`Category "${label(cat.choice)}" at ${pct(pTop)}; runner-up "${label(runnerUp?.[0])}" at ${pct(runnerUp?.[1] ?? 0)}, so an agent confirms`);
    } else {
      tier = "HUMAN";
      queue = "Manual Triage";
      reasons.push(`No category is clear (top is ${pct(pTop)}), so a person triages it`);
    }
  }

  // 4. Priority: composite score across dimensions, normalised and weighted in code.
  const urg = answers.urgency;
  const fru = answers.frustration;
  const urgN = urg.score / (Object.keys(urg.legend).length - 1);
  const fruN = fru.score / (Object.keys(fru.legend).length - 1);
  let priorityScore =
    0.5 * urgN + 0.2 * fruN + 0.15 * (n("repeat_contact") >= t.yes ? 1 : 0) + 0.15 * (n("escalation_threat") >= t.yes ? 1 : 0);
  const amount = Number(context.amount);
  const currency = String(context.currency ?? "").toUpperCase();
  const line = HIGH_VALUE[currency];
  if (line && Number.isFinite(amount) && amount >= line) {
    priorityScore += 0.1;
    reasons.push(`${currency} ${amount.toLocaleString("en-US")} is at or above the ${currency} ${line.toLocaleString("en-US")} high-value line, priority raised`);
  }
  if (fraud === "yes" || compromise === "yes") priorityScore = Math.max(priorityScore, 0.9);
  priorityScore = Math.min(1, priorityScore);
  const priority = priorityScore >= 0.75 ? "P0" : priorityScore >= 0.5 ? "P1" : priorityScore >= 0.25 ? "P2" : "P3";

  if (urg.confidence < t.scoreConfidence) {
    actions.push("Urgency is unclear: agent checks the customer's deadline on first reply");
  }
  if (n("wants_human") >= t.yes) actions.push("Skip the bot flow and hand straight to a human agent");
  if (n("repeat_contact") >= t.yes) actions.push("Pull previous tickets into the case before replying");
  if (n("escalation_threat") >= t.yes) actions.push("Notify the escalations / compliance lead");
  if (!actions.length) actions.push(`Send to ${queue} with the standard first-response template`);

  return { queue, tier, priority, priority_score: +priorityScore.toFixed(3), actions, reasons };
}

const pct = (p) => `${Math.round((p ?? 0) * 100)}%`;
export const label = (k) => (k ?? "").replace(/_/g, " ");
