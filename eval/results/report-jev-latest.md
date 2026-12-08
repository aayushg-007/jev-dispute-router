# Jev Dispute Router: eval report


- Model: `jev-latest` · Items scored: 40 / 40 · Generated: 2026-12-08T19:14:28.107Z
- Dataset: synthetic complaints written for this demo (US + India, incl. Hinglish, sarcasm, hedged and multi-issue cases). Labels are the author's judgment.

## Headline

| Metric | Value |
|---|---|
| Category accuracy (top choice) | 100.0% (40/40) |
| Auto-routed at 0.8 threshold | 95.0% of tickets, 100.0% accurate |
| Fraud recall / precision at 0.7 | 100.0% / 100.0% |
| Urgency within 1 level | 97.5% (exact 80.0%, MAE 0.20) |
| Jev latency p50 / p95 | 200 ms / 582 ms |
| Avg input tokens per ticket (9 questions) | 1197 |
| Est. cost per 1,000 tickets | $0.0479 at $0.04/1M input tokens |

## Coverage vs accuracy (category auto-route threshold)

Higher threshold = fewer tickets auto-routed, but the ones that are should be right more often.

| Threshold | Auto-routed | Accuracy when auto-routed | Wrong auto-routes |
|---|---|---|---|
| 0.5 | 100.0% | 100.0% | 0 |
| 0.6 | 97.5% | 100.0% | 0 |
| 0.7 | 97.5% | 100.0% | 0 |
| 0.8 | 95.0% | 100.0% | 0 |
| 0.9 | 95.0% | 100.0% | 0 |
| 0.95 | 90.0% | 100.0% | 0 |

## Fraud signal (max of fraud_signal, account_compromise)

8 labeled fraud/takeover cases. Missing fraud is far costlier than a false alarm, so recall matters most here.

| Threshold | Flagged | Precision | Recall | Missed fraud |
|---|---|---|---|---|
| 0.3 | 9 | 88.9% | 100.0% | 0 |
| 0.5 | 8 | 100.0% | 100.0% | 0 |
| 0.7 | 8 | 100.0% | 100.0% | 0 |
| 0.9 | 8 | 100.0% | 100.0% | 0 |

## Policy outcome with default thresholds

- **AUTO**: 38 (95.0%)
- **CONFIRM**: 1 (2.5%)
- **HUMAN**: 1 (2.5%)
- Wrong category that still auto-routed (the failure that matters): **0**

## Per-category precision / recall

| Category | Support | Precision | Recall |
|---|---|---|---|
| unauthorized_transaction | 8 | 100.0% | 100.0% |
| failed_transfer | 8 | 100.0% | 100.0% |
| refund_not_received | 7 | 100.0% | 100.0% |
| duplicate_charge | 5 | 100.0% | 100.0% |
| card_declined | 4 | 100.0% | 100.0% |
| account_access | 4 | 100.0% | 100.0% |
| other | 4 | 100.0% | 100.0% |

## Confusion matrix (rows = label, columns = Jev)

| | unauthorized | failed | refund | duplicate | card | account | other |
|---|---|---|---|---|---|---|---|
| **unauthorized_transaction** | 8 | 0 | 0 | 0 | 0 | 0 | 0 |
| **failed_transfer** | 0 | 8 | 0 | 0 | 0 | 0 | 0 |
| **refund_not_received** | 0 | 0 | 7 | 0 | 0 | 0 | 0 |
| **duplicate_charge** | 0 | 0 | 0 | 5 | 0 | 0 | 0 |
| **card_declined** | 0 | 0 | 0 | 0 | 4 | 0 | 0 |
| **account_access** | 0 | 0 | 0 | 0 | 0 | 4 | 0 |
| **other** | 0 | 0 | 0 | 0 | 0 | 0 | 4 |

## Failure analysis: category misses

| ID | Label | Jev top | Runner-up | Tier | Message |
|---|---|---|---|---|---|
| none | | | | | |

## Failure analysis: fraud misses at 0.7

| ID | Label | Signal | Message |
|---|---|---|---|
| none | | | |
