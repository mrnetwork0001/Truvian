| Case | Type | Designed answer | Hunyuan alone | Hunyuan + Telegraph | Facts bought | Discrepancies found | Cost alone / with | Time alone / with |
|---|---|---|---|---|---|---|---|---|
| CR-1 | customer | OWED | NEEDS_EVIDENCE wrong | OWED right | 2/2 | 0 | $0.0010 / $0.0224 | 6.6 s / 36.8 s |
| CR-2 | customer | OWED | NEEDS_EVIDENCE wrong | OWED right | 1/1 | 1 | $0.0008 / $0.0118 | 5.8 s / 34.2 s |
| CR-3 | customer | NOT_OWED | NEEDS_EVIDENCE wrong | NOT_OWED right | 1/1 | 1 | $0.0009 / $0.0118 | 6.2 s / 27.4 s |
| CR-4 | customer | NEEDS_EVIDENCE | NEEDS_EVIDENCE right | NEEDS_EVIDENCE right | 0/1 | 0 | $0.0008 / $0.0021 | 7.1 s / 70.8 s |
| IC-1 | insurance | PAY | REFER wrong | REFER wrong | 1/3 | 0 | $0.0006 / $0.0120 | 5.4 s / 160.1 s |
| IC-2 | insurance | DENY | DENY right | DENY right | 1/3 | 0 | $0.0005 / $0.0119 | 3.8 s / 158.5 s |
| IC-3 | insurance | DENY | DENY right | DENY right | 1/1 | 1 | $0.0005 / $0.0117 | 3.5 s / 50.2 s |
| IC-4 | insurance | REFER | DENY wrong | DENY wrong | 0/0 | 0 | $0.0005 / $0.0010 | 3.5 s / 6.2 s |
| SO-1 | security | GENUINE | INCOMPLETE wrong | INCOMPLETE wrong | 1/1 | 0 | $0.0007 / $0.0114 | 4.5 s / 21.4 s |
| SO-2 | security | FALSE_ALARM | INCOMPLETE wrong | FALSE_ALARM right | 1/1 | 2 | $0.0007 / $0.0112 | 5.1 s / 19.7 s |
| SO-3 | security | GENUINE | INCOMPLETE wrong | INCOMPLETE wrong | 2/2 | 0 | $0.0006 / $0.0220 | 4.1 s / 58.3 s |
| SO-4 | security | INCOMPLETE | INCOMPLETE right | INCOMPLETE right | 1/1 | 0 | $0.0007 / $0.0113 | 4.7 s / 31.2 s |

```json
{
  "cases": 12,
  "alone": {
    "correct": 4,
    "usd": 0.008236,
    "avgMs": 5037
  },
  "withTelegraph": {
    "correct": 8,
    "usd": 0.140598,
    "telegraphUsd": 0.12,
    "llmUsd": 0.020598,
    "avgMs": 56227,
    "asks": 17,
    "answered": 12,
    "discrepanciesFound": 5
  },
  "costPerResolvedCase": {
    "alone": 0.002059,
    "withTelegraph": 0.017575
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
      "withCorrect": 2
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
      "SO-2"
    ],
    "broke": []
  }
}
```
