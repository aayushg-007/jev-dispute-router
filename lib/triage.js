import { buildQuestions, buildState } from "./questions.js";
import { callJev } from "./jev.js";
import { decide, THRESHOLDS } from "./policy.js";

export const MAX_MESSAGE_CHARS = 4000;

// One complaint in, one Jev call, one routing decision out.
export async function triage(message, context = {}, opts = {}) {
  const state = buildState(message, context);
  const jev = await callJev({ state, questions: buildQuestions() }, opts);
  const decision = decide(jev.answers, context, opts.thresholds ?? THRESHOLDS);
  return {
    decision,
    answers: jev.answers,
    model: jev.model,
    usage: jev.usage,
    latency_ms: jev.latency_ms,
    mock: jev.mock,
  };
}
