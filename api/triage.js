// Vercel serverless function: POST /api/triage
// The TypeSafe key stays server-side (TYPESAFE_API_KEY env var); the browser never sees it.
import { triage, MAX_MESSAGE_CHARS } from "../lib/triage.js";
import { JevError } from "../lib/jev.js";

// Best-effort per-instance rate limit so a public demo link can't be hammered.
const hits = new Map();
const LIMIT = Number(process.env.RATE_LIMIT_PER_MIN ?? 20);

function rateLimited(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > LIMIT;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Use POST" });
  }
  const ip = (req.headers["x-forwarded-for"] ?? "").split(",")[0].trim() || "local";
  if (rateLimited(ip)) return res.status(429).json({ error: "Too many requests, try again in a minute." });

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return res.status(400).json({ error: "Body must be JSON" });
    }
  }
  const message = String(body?.message ?? "").trim();
  if (!message) return res.status(400).json({ error: "message is required" });
  if (message.length > MAX_MESSAGE_CHARS) {
    return res.status(400).json({ error: `message must be under ${MAX_MESSAGE_CHARS} characters` });
  }
  const context = {};
  for (const k of ["amount", "currency", "merchant", "channel", "days_since_transaction"]) {
    if (body?.context?.[k] !== undefined) context[k] = String(body.context[k]).slice(0, 200);
  }
  if (context.amount !== undefined && Number.isFinite(Number(context.amount))) context.amount = Number(context.amount);

  try {
    const result = await triage(message, context);
    return res.status(200).json(result);
  } catch (err) {
    const status = err instanceof JevError && err.status ? err.status : 500;
    console.error("triage failed", status, err.detail ?? err.message);
    return res.status(status >= 400 && status < 600 ? status : 500).json({
      error: err.message,
      detail: status === 401 ? "Check TYPESAFE_API_KEY" : err.detail,
    });
  }
}
