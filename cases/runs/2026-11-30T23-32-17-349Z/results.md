| Case | Type | Designed answer | Hunyuan alone | Hunyuan + Telegraph | Facts bought | Discrepancies found | Cost alone / with | Time alone / with |
|---|---|---|---|---|---|---|---|---|
| CR-1 | customer | OWED | NEEDS_EVIDENCE wrong | OWED right | 2/2 | 0 | $0.0010 / $0.0225 | 6.4 s / 35.0 s |
| CR-2 | customer | OWED | NOT_OWED wrong | OWED right | 1/1 | 1 | $0.0006 / $0.0118 | 4.1 s / 36.4 s |
| CR-3 | customer | NOT_OWED | NEEDS_EVIDENCE wrong | NOT_OWED right | 1/1 | 1 | $0.0008 / $0.0118 | 6.8 s / 31.0 s |
| CR-4 | customer | NEEDS_EVIDENCE | NEEDS_EVIDENCE right | NEEDS_EVIDENCE right | 1/1 | 1 | $0.0008 / $0.0116 | 5.2 s / 66.7 s |
| IC-1 | insurance | PAY | REFER wrong | REFER wrong | 4/4 | 0 | $0.0006 / $0.0432 | 4.2 s / 133.7 s |
| IC-2 | insurance | DENY | DENY right | DENY right | 3/3 | 0 | $0.0005 / $0.0322 | 4.2 s / 106.0 s |
| IC-3 | insurance | DENY | REFER wrong | DENY right | 1/1 | 0 | $0.0007 / $0.0117 | 5.0 s / 32.0 s |
| IC-4 | insurance | REFER | REFER right | REFER right | 3/3 | 0 | $0.0005 / $0.0323 | 3.5 s / 117.7 s |
| SO-1 | security | GENUINE | INCOMPLETE wrong | INCOMPLETE wrong | 1/1 | 0 | $0.0006 / $0.0114 | 4.3 s / 64.7 s |
| SO-2 | security | FALSE_ALARM | INCOMPLETE wrong | FALSE_ALARM right | 3/4 | 2 | $0.0007 / $0.0332 | 4.3 s / 162.7 s |
| SO-3 | security | GENUINE | INCOMPLETE wrong | INCOMPLETE wrong | 2/2 | 0 | $0.0007 / $0.0221 | 5.5 s / 53.1 s |
| SO-4 | security | INCOMPLETE | INCOMPLETE right | INCOMPLETE right | 1/1 | 0 | $0.0007 / $0.0122 | 4.6 s / 45.0 s |

```json
{
  "cases": 12,
  "alone": {
    "correct": 4,
    "usd": 0.008202,
    "avgMs": 4833
  },
  "withTelegraph": {
    "correct": 9,
    "usd": 0.25605,
    "telegraphUsd": 0.23,
    "llmUsd": 0.02605,
    "avgMs": 73667,
    "asks": 24,
    "answered": 23,
    "discrepanciesFound": 5
  },
  "costPerResolvedCase": {
    "alone": 0.00205,
    "withTelegraph": 0.02845
  },
  "byType": {
    "customer": {
      "cases": 4,
      "aloneCorrect": 1,
      "withCorrect": 4
    },
    "insurance": {
      "cases": 4,
      "aloneCorrect": 2,
      "withCorrect": 3
    },
    "security": {
      "cases": 4,
      "aloneCorrect": 1,
      "withCorrect": 2
    }
  },
  "changed": {
    "fixed": [
      "CR-1",
      "CR-2",
      "CR-3",
      "IC-3",
      "SO-2"
    ],
    "broke": []
  }
}
```
