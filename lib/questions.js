// The full Jev question set for one complaint.
// Every question goes in ONE request ("speculative fan-out"): Jev evaluates them
// in parallel and independently, so extra questions add tokens but little latency.

export const CATEGORY_CRITERIA = {
  unauthorized_transaction:
    "The customer says a charge, transfer, withdrawal, or account change happened that they did not make or approve.",
  failed_transfer:
    "Money the customer sent, paid, or expected to receive (bank transfer, UPI, ACH, wire, payout, or a bill or premium payment not made by card) did not arrive, did not go through, is pending too long, bounced back, or went to the wrong account and needs to be recalled.",
  refund_not_received:
    "The customer cancelled or returned something, or was promised a refund or reversal, and has not received the money.",
  duplicate_charge:
    "The customer made a purchase they recognise but was charged more than once for it, or charged the wrong amount.",
  card_declined:
    "The customer's card was declined, blocked, or rejected by the issuer when they tried to pay with it, or the card itself is blocked.",
  account_access:
    "The customer cannot log in, is locked out, or has a problem with OTP, password, PIN, or identity verification.",
  other:
    "A general question, feedback, or request that does not describe one of the problems above.",
};

export const URGENCY_LEVELS = [
  "Informational: no payment is affected; a general question or feedback.",
  "Inconvenience: a payment is delayed, pending, or wrong, but nothing needs to be paid or received in the next few days.",
  "Time-sensitive: money is stuck or missing and needed within days for rent, bills, or a stated deadline.",
  "Critical today: money is leaving without permission, someone may be taking over the account, or funds or a payment are needed today (payroll due today, a policy lapsing tonight, stranded without money).",
];

export const FRUSTRATION_LEVELS = [
  "Calm and polite, even if the problem is serious.",
  "Annoyed or impatient, but still cooperative.",
  "Angry: strong language, capital letters, or demands.",
  "Escalating: says they will close the account, sue, complain to a regulator, or go public.",
];

export function buildQuestions() {
  return {
    category: {
      type: "choice",
      instructions: "What is the main problem the customer is reporting?",
      criteria: CATEGORY_CRITERIA,
    },
    // Companion Noul: lets code detect when none of the categories really fits.
    is_payment_problem: {
      type: "noul",
      instructions:
        "Does the message describe a specific problem with a payment, transfer, charge, refund, card, or account access?",
    },
    fraud_signal: {
      type: "noul",
      instructions: "Does the customer say they did not make or authorise a transaction?",
      criteria: {
        true: "Says a charge, transfer, or withdrawal was not theirs, not approved, or happened without their knowledge, including use by a family member without permission.",
        false: "Recognises the transaction, or thinks it may be theirs or a household member's and only wants details, even if it failed, was duplicated, or was refunded late.",
      },
    },
    account_compromise: {
      type: "noul",
      instructions:
        "Does the message suggest someone else may have access to the customer's account, card, or credentials?",
      criteria: {
        true: "Mentions an unknown login, an OTP or password reset they did not request, a lost or stolen card or phone, or someone asking for their details.",
        false: "No sign that anyone else has access.",
      },
    },
    wants_human: {
      type: "noul",
      instructions: "Is the customer asking to speak to a human agent?",
    },
    repeat_contact: {
      type: "noul",
      instructions: "Has the customer contacted support about this problem before?",
      criteria: {
        true: "Mentions a previous ticket, call, chat, or that they have already asked.",
        false: "No sign of a previous contact.",
      },
    },
    escalation_threat: {
      type: "noul",
      instructions:
        "Does the customer threaten a chargeback, legal action, a regulator or ombudsman complaint, or going to the media?",
    },
    urgency: {
      type: "score",
      instructions: "How urgent is the customer's situation?",
      criteria: URGENCY_LEVELS,
    },
    frustration: {
      type: "score",
      instructions: "How frustrated is the customer?",
      criteria: FRUSTRATION_LEVELS,
    },
  };
}

// State can be a string or an object. Structured context helps Jev and keeps
// the free-text message clearly separated from system data.
export function buildState(message, context = {}) {
  const ctx = {};
  for (const [k, v] of Object.entries(context || {})) {
    if (v !== undefined && v !== null && String(v).trim() !== "") ctx[k] = v;
  }
  return Object.keys(ctx).length
    ? { customer_message: message, account_context: ctx }
    : { customer_message: message };
}
