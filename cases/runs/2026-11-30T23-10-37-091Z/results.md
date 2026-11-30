| Case | Type | Designed answer | Hunyuan alone | Hunyuan + Telegraph | Facts bought | Discrepancies found | Cost alone / with | Time alone / with |
|---|---|---|---|---|---|---|---|---|
| CR-1 | customer | OWED | NEEDS_EVIDENCE wrong | OWED right | 2/2 | 0 | $0.0009 / $0.0222 | 6.4 s / 30.2 s |
| CR-2 | customer | OWED | NEEDS_EVIDENCE wrong | OWED right | 1/1 | 1 | $0.0008 / $0.0117 | 5.9 s / 29.0 s |
| CR-3 | customer | NOT_OWED | NEEDS_EVIDENCE wrong | NOT_OWED right | 1/1 | 1 | $0.0008 / $0.0116 | 6.6 s / 23.2 s |
| CR-4 | customer | NEEDS_EVIDENCE | NEEDS_EVIDENCE right | NEEDS_EVIDENCE right | 1/1 | 1 | $0.0008 / $0.0115 | 6.0 s / 61.0 s |
| IC-1 | insurance | PAY | PAY right | REFER wrong | 1/1 | 2 | $0.0004 / $0.0113 | 3.2 s / 43.4 s |
| IC-2 | insurance | DENY | DENY right | REFER wrong | 1/1 | 1 | $0.0005 / $0.0112 | 3.7 s / 60.2 s |
| IC-3 | insurance | DENY | REFER wrong | REFER wrong | 0/0 | 0 | $0.0007 / $0.0014 | 5.9 s / 8.9 s |
| IC-4 | insurance | REFER | DENY wrong | REFER right | 1/1 | 1 | $0.0005 / $0.0112 | 4.3 s / 31.3 s |
| SO-1 | security | GENUINE | INCOMPLETE wrong | INCOMPLETE wrong | 1/1 | 1 | $0.0006 / $0.0117 | 6.4 s / 22.8 s |
| SO-2 | security | FALSE_ALARM | FALSE_ALARM right | FALSE_ALARM right | 1/1 | 2 | $0.0004 / $0.0111 | 3.3 s / 20.7 s |
| SO-3 | security | GENUINE | INCOMPLETE wrong | INCOMPLETE wrong | 1/1 | 0 | $0.0006 / $0.0111 | 4.9 s / 38.5 s |
| SO-4 | security | INCOMPLETE | INCOMPLETE right | INCOMPLETE right | 1/1 | 0 | $0.0005 / $0.0113 | 4.8 s / 27.0 s |

```json
{
  "cases": 12,
  "alone": {
    "correct": 5,
    "usd": 0.007524,
    "avgMs": 5113
  },
  "withTelegraph": {
    "correct": 7,
    "usd": 0.137467,
    "telegraphUsd": 0.12,
    "llmUsd": 0.017467,
    "avgMs": 33017,
    "asks": 12,
    "answered": 12,
    "discrepanciesFound": 10
  },
  "costPerResolvedCase": {
    "alone": 0.001505,
    "withTelegraph": 0.019638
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
      "withCorrect": 1
    },
    "security": {
      "cases": 4,
      "aloneCorrect": 2,
      "withCorrect": 2
    }
  },
  "changed": {
    "fixed": [
      "CR-1",
      "CR-2",
      "CR-3",
      "IC-4"
    ],
    "broke": [
      "IC-1",
      "IC-2"
    ]
  }
}
```
