// Eval harness: runs the labeled set through Jev and reports how well the
// thresholds trade automation (coverage) against accuracy, plus failure cases.
//   TYPESAFE_API_KEY=... node eval/run_eval.mjs     -> eval/results/report.md
//   JEV_MOCK=1 node eval/run_eval.mjs               -> pipeline check only (fake answers)
// Raw responses are cached in eval/results/raw-<model>.jsonl, so re-running only
// re-scores. Delete the file (or pass --fresh) to call Jev again.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { triage } from "../lib/triage.js";
import { decide, THRESHOLDS } from "../lib/policy.js";
import { CATEGORY_CRITERIA } from "../lib/questions.js";
import { isMockMode } from "../lib/jev.js";

const dir = new URL("./", import.meta.url);
const resultsDir = new URL("./results/", dir);
await mkdir(resultsDir, { recursive: true });

const MODEL = process.env.JEV_MODEL ?? "jev-latest";
const mock = isMockMode();
const tag = mock ? "MOCK" : MODEL;
const PRICE_PER_M = Number(process.env.PRICE_PER_M_INPUT ?? 0.04); // USD per 1M input tokens (listed price, check console)
const CONCURRENCY = Number(process.env.EVAL_CONCURRENCY ?? 4);
const fresh = process.argv.includes("--fresh");

const items = (await readFile(new URL("./dataset.jsonl", dir), "utf8")).trim().split("\n").map((l) => JSON.parse(l));
const cacheFile = new URL(`./raw-${tag}.jsonl`, resultsDir);
const cache = new Map();
if (!fresh && existsSync(cacheFile)) {
  for (const line of (await readFile(cacheFile, "utf8")).trim().split("\n").filter(Boolean)) {
    const r = JSON.parse(line);
    cache.set(r.id, r);
  }
}

// ---- run ----
const todo = items.filter((it) => !cache.has(it.id));
console.log(`${items.length} items, ${cache.size} cached, ${todo.length} to run against ${tag}`);
let i = 0;
async function worker() {
  while (i < todo.length) {
    const it = todo[i++];
    try {
      const r = await triage(it.message, it.context, { model: MODEL });
      cache.set(it.id, { id: it.id, answers: r.answers, usage: r.usage, latency_ms: r.latency_ms, model: r.model });
      process.stdout.write(".");
    } catch (e) {
      console.error(`\n${it.id} failed: ${e.message} ${JSON.stringify(e.detail ?? "")}`);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
await writeFile(cacheFile, [...cache.values()].map((r) => JSON.stringify(r)).join("\n") + "\n");
console.log("\nscoring…");

// ---- score ----
const rows = items.filter((it) => cache.has(it.id)).map((it) => {
  const r = cache.get(it.id);
  const cat = r.answers.category;
  return {
    it,
    r,
    pred: cat.choice,
    pTop: cat.probabilities[cat.choice],
    probs: cat.probabilities,
    fraudP: Math.max(r.answers.fraud_signal.noul, r.answers.account_compromise.noul),
    urg: r.answers.urgency.score,
    decision: decide(r.answers, it.context),
  };
});
const N = rows.length;
const labels = Object.keys(CATEGORY_CRITERIA);
const fmt = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1) + "%" : "n/a");

// Category accuracy + per-class P/R + confusion matrix
const correct = rows.filter((x) => x.pred === x.it.label.category).length;
const perClass = labels.map((c) => {
  const tp = rows.filter((x) => x.pred === c && x.it.label.category === c).length;
  const fp = rows.filter((x) => x.pred === c && x.it.label.category !== c).length;
  const fn = rows.filter((x) => x.pred !== c && x.it.label.category === c).length;
  const support = tp + fn;
  return { c, support, precision: tp / (tp + fp), recall: tp / (tp + fn) };
});
const confusion = labels.map((t) => labels.map((p) => rows.filter((x) => x.it.label.category === t && x.pred === p).length));

// Coverage vs accuracy sweep for the auto-route threshold
const sweep = [0.5, 0.6, 0.7, 0.8, 0.9, 0.95].map((t) => {
  const auto = rows.filter((x) => x.pTop >= t);
  const ok = auto.filter((x) => x.pred === x.it.label.category).length;
  return { t, coverage: auto.length / N, accuracy: ok / auto.length, errors: auto.length - ok };
});

// Fraud detection at different thresholds (max of fraud_signal and account_compromise)
const pos = rows.filter((x) => x.it.label.fraud === 1).length;
const fraudSweep = [0.3, 0.5, 0.7, 0.9].map((t) => {
  const flagged = rows.filter((x) => x.fraudP >= t);
  const tp = flagged.filter((x) => x.it.label.fraud === 1).length;
  return { t, flagged: flagged.length, precision: tp / flagged.length, recall: tp / pos, missed: pos - tp };
});

// Urgency: Score is continuous; compare the rounded level to the label
const urgExact = rows.filter((x) => Math.round(x.urg) === x.it.label.urgency).length / N;
const urgWithin1 = rows.filter((x) => Math.abs(x.urg - x.it.label.urgency) <= 1).length / N;
const urgMAE = rows.reduce((a, x) => a + Math.abs(x.urg - x.it.label.urgency), 0) / N;

// Policy tier mix with default thresholds, and errors that still auto-routed
const tiers = ["AUTO", "CONFIRM", "HUMAN"].map((t) => ({ t, n: rows.filter((x) => x.decision.tier === t).length }));
const autoWrong = rows.filter((x) => x.decision.tier === "AUTO" && x.pred !== x.it.label.category && !(x.it.label.fraud && x.decision.queue === "Fraud & Disputes"));

// Latency + cost
const lat = rows.map((x) => x.r.latency_ms).sort((a, b) => a - b);
const q = (p) => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))];
const avgIn = rows.reduce((a, x) => a + (x.r.usage?.input_tokens ?? 0), 0) / N;

// Failure analysis
const misses = rows.filter((x) => x.pred !== x.it.label.category).map((x) => {
  const runner = Object.entries(x.probs).filter(([k]) => k !== x.pred).sort((a, b) => b[1] - a[1])[0];
  return `| ${x.it.id} | ${x.it.label.category} | ${x.pred} (${fmt(x.pTop)}) | ${runner[0]} (${fmt(runner[1])}) | ${x.decision.tier} | ${x.it.message.replace(/\|/g, "/").slice(0, 90)}… |`;
});
const fraudMisses = rows.filter((x) => (x.it.label.fraud === 1) !== (x.fraudP >= THRESHOLDS.yes)).map(
  (x) => `| ${x.it.id} | ${x.it.label.fraud ? "fraud" : "not fraud"} | ${x.fraudP.toFixed(2)} | ${x.it.message.replace(/\|/g, "/").slice(0, 100)}… |`
);

const report = `# Jev Dispute Router: eval report

${mock ? "> **MOCK RUN.** These numbers come from keyword heuristics, not Jev. They only prove the pipeline works. Re-run with `TYPESAFE_API_KEY` set for real results.\n" : ""}
- Model: \`${tag}\` · Items scored: ${N} / ${items.length} · Generated: ${new Date().toISOString()}
- Dataset: synthetic complaints written for this demo (US + India, incl. Hinglish, sarcasm, hedged and multi-issue cases). Labels are the author's judgment.

## Headline

| Metric | Value |
|---|---|
| Category accuracy (top choice) | ${fmt(correct / N)} (${correct}/${N}) |
| Auto-routed at ${THRESHOLDS.autoRoute} threshold | ${fmt(sweep.find((s) => s.t === THRESHOLDS.autoRoute)?.coverage)} of tickets, ${fmt(sweep.find((s) => s.t === THRESHOLDS.autoRoute)?.accuracy)} accurate |
| Fraud recall / precision at ${THRESHOLDS.yes} | ${fmt(fraudSweep.find((s) => s.t === THRESHOLDS.yes)?.recall)} / ${fmt(fraudSweep.find((s) => s.t === THRESHOLDS.yes)?.precision)} |
| Urgency within 1 level | ${fmt(urgWithin1)} (exact ${fmt(urgExact)}, MAE ${urgMAE.toFixed(2)}) |
| Jev latency p50 / p95 | ${q(0.5)} ms / ${q(0.95)} ms |
| Avg input tokens per ticket (9 questions) | ${Math.round(avgIn)} |
| Est. cost per 1,000 tickets | $${((avgIn * 1000 * PRICE_PER_M) / 1e6).toFixed(4)} at $${PRICE_PER_M}/1M input tokens |

## Coverage vs accuracy (category auto-route threshold)

Higher threshold = fewer tickets auto-routed, but the ones that are should be right more often.

| Threshold | Auto-routed | Accuracy when auto-routed | Wrong auto-routes |
|---|---|---|---|
${sweep.map((s) => `| ${s.t} | ${fmt(s.coverage)} | ${fmt(s.accuracy)} | ${s.errors} |`).join("\n")}

## Fraud signal (max of fraud_signal, account_compromise)

${pos} labeled fraud/takeover cases. Missing fraud is far costlier than a false alarm, so recall matters most here.

| Threshold | Flagged | Precision | Recall | Missed fraud |
|---|---|---|---|---|
${fraudSweep.map((s) => `| ${s.t} | ${s.flagged} | ${fmt(s.precision)} | ${fmt(s.recall)} | ${s.missed} |`).join("\n")}

## Policy outcome with default thresholds

${tiers.map((t) => `- **${t.t}**: ${t.n} (${fmt(t.n / N)})`).join("\n")}
- Wrong category that still auto-routed (the failure that matters): **${autoWrong.length}**${autoWrong.length ? " → " + autoWrong.map((x) => x.it.id).join(", ") : ""}

## Per-category precision / recall

| Category | Support | Precision | Recall |
|---|---|---|---|
${perClass.map((p) => `| ${p.c} | ${p.support} | ${fmt(p.precision)} | ${fmt(p.recall)} |`).join("\n")}

## Confusion matrix (rows = label, columns = Jev)

| | ${labels.map((l) => l.split("_")[0]).join(" | ")} |
|---|${labels.map(() => "---").join("|")}|
${labels.map((t, i) => `| **${t}** | ${confusion[i].join(" | ")} |`).join("\n")}

## Failure analysis: category misses

| ID | Label | Jev top | Runner-up | Tier | Message |
|---|---|---|---|---|---|
${misses.join("\n") || "| none | | | | | |"}

## Failure analysis: fraud misses at ${THRESHOLDS.yes}

| ID | Label | Signal | Message |
|---|---|---|---|
${fraudMisses.join("\n") || "| none | | | |"}
`;

await writeFile(new URL(`./report-${tag}.md`, resultsDir), report);
console.log(report.split("## Coverage")[0]);
console.log(`Full report: eval/results/report-${tag}.md`);
