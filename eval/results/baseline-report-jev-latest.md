# Jev Dispute Router: eval report


- Model: `jev-latest` · Items scored: 40 / 40 · Generated: 2026-12-08T19:11:45.450Z
- Dataset: synthetic complaints written for this demo (US + India, incl. Hinglish, sarcasm, hedged and multi-issue cases). Labels are the author's judgment.

## Headline

| Metric | Value |
|---|---|
| Category accuracy (top choice) | 95.0% (38/40) |
| Auto-routed at 0.8 threshold | 92.5% of tickets, 97.3% accurate |
| Fraud recall / precision at 0.7 | 100.0% / 88.9% |
| Urgency within 1 level | 97.5% (exact 70.0%, MAE 0.36) |
| Jev latency p50 / p95 | 201 ms / 341 ms |
| Avg input tokens per ticket (9 questions) | 1119 |
| Est. cost per 1,000 tickets | $0.0448 at $0.04/1M input tokens |

## Coverage vs accuracy (category auto-route threshold)

Higher threshold = fewer tickets auto-routed, but the ones that are should be right more often.

| Threshold | Auto-routed | Accuracy when auto-routed | Wrong auto-routes |
|---|---|---|---|
| 0.5 | 100.0% | 95.0% | 2 |
| 0.6 | 97.5% | 94.9% | 2 |
| 0.7 | 95.0% | 94.7% | 2 |
| 0.8 | 92.5% | 97.3% | 1 |
| 0.9 | 90.0% | 97.2% | 1 |
| 0.95 | 87.5% | 97.1% | 1 |

## Fraud signal (max of fraud_signal, account_compromise)

8 labeled fraud/takeover cases. Missing fraud is far costlier than a false alarm, so recall matters most here.

| Threshold | Flagged | Precision | Recall | Missed fraud |
|---|---|---|---|---|
| 0.3 | 9 | 88.9% | 100.0% | 0 |
| 0.5 | 9 | 88.9% | 100.0% | 0 |
| 0.7 | 9 | 88.9% | 100.0% | 0 |
| 0.9 | 8 | 100.0% | 100.0% | 0 |

## Policy outcome with default thresholds

- **AUTO**: 37 (92.5%)
- **CONFIRM**: 3 (7.5%)
- **HUMAN**: 0 (0.0%)
- Wrong category that still auto-routed (the failure that matters): **1** → c40

## Per-category precision / recall

| Category | Support | Precision | Recall |
|---|---|---|---|
| unauthorized_transaction | 8 | 100.0% | 100.0% |
| failed_transfer | 8 | 100.0% | 75.0% |
| refund_not_received | 7 | 100.0% | 100.0% |
| duplicate_charge | 5 | 100.0% | 100.0% |
| card_declined | 4 | 80.0% | 100.0% |
| account_access | 4 | 100.0% | 100.0% |
| other | 4 | 80.0% | 100.0% |

## Confusion matrix (rows = label, columns = Jev)

| | unauthorized | failed | refund | duplicate | card | account | other |
|---|---|---|---|---|---|---|---|
| **unauthorized_transaction** | 8 | 0 | 0 | 0 | 0 | 0 | 0 |
| **failed_transfer** | 0 | 6 | 0 | 0 | 1 | 0 | 1 |
| **refund_not_received** | 0 | 0 | 7 | 0 | 0 | 0 | 0 |
| **duplicate_charge** | 0 | 0 | 0 | 5 | 0 | 0 | 0 |
| **card_declined** | 0 | 0 | 0 | 0 | 4 | 0 | 0 |
| **account_access** | 0 | 0 | 0 | 0 | 0 | 4 | 0 |
| **other** | 0 | 0 | 0 | 0 | 0 | 0 | 4 |

## Failure analysis: category misses

| ID | Label | Jev top | Runner-up | Tier | Message |
|---|---|---|---|---|---|
| c11 | failed_transfer | other (74.0%) | failed_transfer (14.0%) | CONFIRM | I sent 15k to the wrong account number by mistake, one digit off. Can you pull it back?… |
| c40 | failed_transfer | card_declined (96.0%) | failed_transfer (4.0%) | AUTO | Payment to the insurance company failed and now my policy might lapse tonight. I already t… |

## Failure analysis: fraud misses at 0.7

| ID | Label | Signal | Message |
|---|---|---|---|
| c38 | not fraud | 0.76 | I don't recognise a $59 charge from 'AMZN Mktp'. Actually wait, it might be my wife's order. Can you… |
