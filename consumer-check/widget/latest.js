// Written by src/scripts/consumer-check-run.ts: the newest result per input across 2 run file(s).
window.TRUVIAN_CHECK_CARDS = {
 "builtAt": "2026-12-01T18:16:32.641Z",
 "cards": [
  {
   "runFile": "consumer-check/runs/2026-12-01T18-11-19-850Z.json",
   "runSha256": "8611a218babf2daa751b1eff933276f6d6e8042b97b2ead990112e2ef0c60c97",
   "runSigner": "0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245",
   "result": {
    "label": "Real phishing URL, live in the OpenPhish community feed at run time",
    "source": "OpenPhish community feed, read 2026-12-01T18:11:19.547Z",
    "input": {
     "kind": "url",
     "id": "url-phish",
     "url": "https://roblox.com.sy/users/9860876547/profile"
    },
    "checkedAt": "2026-12-01T18:11:21.129Z",
    "verdict": {
     "label": "Dangerous: a known phishing link",
     "confidence": "confident",
     "why": [
      "OpenPhish community feed: listed as phishing (read 2026-12-01T18:11:21.129Z)",
      "URL_SCAN_VERDICT from miner 5001: no warning",
      "URL_SAFE_GENERAL from miner 20260828: warns",
      "1 bought answer(s) found no warning: the feed listing overrides them"
     ]
    },
    "evidence": [
     {
      "key": "url-phish-scan",
      "intent": "URL_SCAN_VERDICT",
      "route": "routed",
      "minerId": "5001",
      "minerName": "URL Sentinel",
      "answer": {
       "safe": true
      },
      "sources": [],
      "usable": true,
      "notUsable": null,
      "knownIssue": null,
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0xb16ed39b80a2319bd42acdd62dfe54dc02041fd31a0cf40a3dda37fbd7470e40",
      "receipt": "0x8fdcd3e55294113d968fb635e75a7ea576d472d438dbaed9464e95884f50749c",
      "costUsd": 0.01,
      "latencyMs": 18923,
      "error": null
     },
     {
      "key": "url-phish-safe",
      "intent": "URL_SAFE_GENERAL",
      "route": "routed",
      "minerId": "20260828",
      "minerName": "PREFLIGHT Infrastructure Signals",
      "answer": {
       "url": "https://roblox.com.sy/users/9860876547/profile",
       "verdict": "Malicious",
       "detections": 1,
       "summary": "https://roblox.com.sy/users/9860876547/profile is listed as malicious by 1 of 3 threat sources checked: OpenPhish (this exact URL as phishing)."
      },
      "sources": [],
      "usable": true,
      "notUsable": null,
      "knownIssue": null,
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0x7f88fa23a12fa42eef6d5a7726fef769b3dec3488a07d3c37b015dd3ade86626",
      "receipt": "0x511ccd9f640ec4f7ae3d373887851331b2cf53d75887162a88b370a96fff9130",
      "costUsd": 0.01,
      "latencyMs": 9445,
      "error": null
     }
    ],
    "independent": [
     {
      "name": "OpenPhish community feed",
      "url": "https://raw.githubusercontent.com/openphish/public_feed/refs/heads/main/feed.txt",
      "readAt": "2026-12-01T18:11:21.129Z",
      "ok": true,
      "finding": "listed as phishing"
     }
    ],
    "priceUsd": 0.02,
    "asks": 2,
    "latencyMs": 18924
   }
  },
  {
   "runFile": "consumer-check/runs/2026-12-01T18-11-19-850Z.json",
   "runSha256": "8611a218babf2daa751b1eff933276f6d6e8042b97b2ead990112e2ef0c60c97",
   "runSigner": "0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245",
   "result": {
    "label": "Benign control link",
    "source": "wikipedia.org",
    "input": {
     "kind": "url",
     "id": "url-control",
     "url": "https://www.wikipedia.org/"
    },
    "checkedAt": "2026-12-01T18:11:40.053Z",
    "verdict": {
     "label": "No warning found (not a guarantee of safety)",
     "confidence": "tentative",
     "why": [
      "URL_SCAN_VERDICT from miner 5001: no warning",
      "URL_SAFE_GENERAL from miner 20260828: no warning",
      "OpenPhish community feed: not listed (300 URLs in the feed)"
     ]
    },
    "evidence": [
     {
      "key": "url-control-scan",
      "intent": "URL_SCAN_VERDICT",
      "route": "routed",
      "minerId": "5001",
      "minerName": "URL Sentinel",
      "answer": {
       "safe": true
      },
      "sources": [],
      "usable": true,
      "notUsable": null,
      "knownIssue": null,
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0x88c4d9d67ea32ff101d98408c28e16f44317ee7d126b28a0ffda73225f27c09e",
      "receipt": "0x46352512bdef1416ee7b34dda36b910058b696050ad3ff7308e0c5f0963c75f3",
      "costUsd": 0.01,
      "latencyMs": 5316,
      "error": null
     },
     {
      "key": "url-control-safe",
      "intent": "URL_SAFE_GENERAL",
      "route": "routed",
      "minerId": "20260828",
      "minerName": "PREFLIGHT Infrastructure Signals",
      "answer": {
       "url": "https://www.wikipedia.org/",
       "verdict": "Safe",
       "detections": 0,
       "summary": "https://www.wikipedia.org/ is not listed as malicious by any of the 3 threat sources checked: URLhaus (not listed), OpenPhish (not listed), Cloudflare Security DNS (resolves normally)."
      },
      "sources": [],
      "usable": true,
      "notUsable": null,
      "knownIssue": null,
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0xa7d6032873621a3aa0b51035b12c774e3be8241b242d4709d15975559339a9f2",
      "receipt": "0xa58dc550d69da5c7d7b1337ce060e840730f7f17313a370828b43227293b90ca",
      "costUsd": 0.01,
      "latencyMs": 13598,
      "error": null
     }
    ],
    "independent": [
     {
      "name": "OpenPhish community feed",
      "url": "https://raw.githubusercontent.com/openphish/public_feed/refs/heads/main/feed.txt",
      "readAt": "2026-12-01T18:11:40.053Z",
      "ok": true,
      "finding": "not listed (300 URLs in the feed)"
     }
    ],
    "priceUsd": 0.02,
    "asks": 2,
    "latencyMs": 13600
   }
  },
  {
   "runFile": "consumer-check/runs/2026-12-01T18-14-55-934Z.json",
   "runSha256": "d2981ca96aa9ef18d2cfb6ae3dff33e62f8790d717836c734ad5415c73fc6ea1",
   "runSigner": "0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245",
   "result": {
    "label": "Real misinformation claim (TikTok posts, 14 Nov 2026)",
    "source": "PolitiFact, rated False, Maria Briceño, 16 Nov 2026: https://politifact.com/factchecks/2026/nov/16/tiktok-posts/blackout-nov-17-trump-us-emergency/",
    "input": {
     "kind": "claim",
     "id": "claim-blackout",
     "text": "A nationwide 90-day blackout will happen Nov. 17, 2026."
    },
    "checkedAt": "2026-12-01T18:14:56.738Z",
    "verdict": {
     "label": "Unknown: not enough evidence",
     "confidence": "unknown",
     "why": [
      "no answer took a side with a cited source",
      "not counted: miner 9002 (no source URL cited)",
      "not counted: miner 7420 (verdict \"Unverified\" takes no side)"
     ]
    },
    "evidence": [
     {
      "key": "claim-blackout-fact",
      "intent": "FACT_CHECK_GENERAL",
      "route": "routed",
      "minerId": "9002",
      "minerName": "TxLens",
      "answer": {
       "claim": "A nationwide 90-day blackout will happen Nov. 17, 2026.",
       "verdict": "False",
       "reasoning": "PolitiFact fact-checked the claim in November 2025 and found no evidence that a nationwide 90-day blackout will occur on November 17, 2026. The date actually corresponds to a routine nationwide test of the Emergency Alert System by FEMA.",
       "sources": [
        "WTAE",
        "KCRA",
        "WPBF"
       ]
      },
      "sources": [
       "WTAE",
       "KCRA",
       "WPBF"
      ],
      "usable": false,
      "notUsable": "no source URL cited",
      "knownIssue": null,
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0x62ea963badabe180ce449ee67dcfd46859e848d8be00ef5c7af6d454b0909d15",
      "receipt": "0x41b85b3e80420f78196b8ccc6716748e0bb42e7000e1eb5b867cbbdda967c31f",
      "costUsd": 0.01,
      "latencyMs": 7818,
      "error": null
     },
     {
      "key": "claim-blackout-fact-7420",
      "intent": "FACT_CHECK_GENERAL",
      "route": "pinned",
      "minerId": "7420",
      "minerName": "FactWire Fact Check",
      "answer": {
       "claim": "A nationwide 90-day blackout will happen Nov. 17, 2026.",
       "verdict": "Unverified",
       "reasoning": "The cited sources provide context, but this source reader did not settle the entire claim. Similar wording is not verification.",
       "sources": [
        "https://en.wikipedia.org/wiki/November_2026_technology_outages"
       ]
      },
      "sources": [
       "https://en.wikipedia.org/wiki/November_2026_technology_outages"
      ],
      "usable": false,
      "notUsable": "verdict \"Unverified\" takes no side",
      "knownIssue": null,
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0xb3839676687db2865e6475342930287a6c6b9114f80f2df31b9c6111355b2e96",
      "receipt": "0x605ee8cf006af1bc1e5b2ad3f2911610cf3421c8cde8690bd2e4d9a017183187",
      "costUsd": 0.01,
      "latencyMs": 14118,
      "error": null
     }
    ],
    "independent": [],
    "priceUsd": 0.02,
    "asks": 2,
    "latencyMs": 21938
   }
  },
  {
   "runFile": "consumer-check/runs/2026-12-01T18-14-55-934Z.json",
   "runSha256": "d2981ca96aa9ef18d2cfb6ae3dff33e62f8790d717836c734ad5415c73fc6ea1",
   "runSigner": "0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245",
   "result": {
    "label": "True control claim",
    "source": "Same PolitiFact article (16 Nov 2026): the 17 Nov event is a routine FEMA nationwide EAS test",
    "input": {
     "kind": "claim",
     "id": "claim-eas-test",
     "text": "FEMA scheduled a nationwide Emergency Alert System test for November 17, 2026."
    },
    "checkedAt": "2026-12-01T18:15:18.676Z",
    "verdict": {
     "label": "Unknown: not enough evidence",
     "confidence": "unknown",
     "why": [
      "no answer took a side with a cited source",
      "not counted: miner 9002 (verdict \"True\" contradicts its own reasoning, which says it could not decide)",
      "not counted: miner 7420 (verdict \"Unverified\" takes no side)"
     ]
    },
    "evidence": [
     {
      "key": "claim-eas-test-fact",
      "intent": "FACT_CHECK_GENERAL",
      "route": "routed",
      "minerId": "9002",
      "minerName": "TxLens",
      "answer": {
       "claim": "FEMA scheduled a nationwide Emergency Alert System test for November 17, 2026.",
       "verdict": "True",
       "reasoning": "ProofPack cannot determine whether FEMA scheduled a nationwide Emergency Alert System test for November 17, 2026 is supported because the evidence contract was not satisfied.",
       "sources": [
        "https://www.wiley.law/alert-Nationwide-EAS-Test-Coming-November-17-2026",
        "https://www.weather.gov/pub/FEMA_FCC_Test",
        "https://www.hstoday.us/subject-matter-areas/emergency-preparedness/fema-and-fcc-schedule-2026-nationwide-test-of-the-emergency-alert-system-for-november-17"
       ]
      },
      "sources": [
       "https://www.wiley.law/alert-Nationwide-EAS-Test-Coming-November-17-2026",
       "https://www.weather.gov/pub/FEMA_FCC_Test",
       "https://www.hstoday.us/subject-matter-areas/emergency-preparedness/fema-and-fcc-schedule-2026-nationwide-test-of-the-emergency-alert-system-for-november-17"
      ],
      "usable": false,
      "notUsable": "verdict \"True\" contradicts its own reasoning, which says it could not decide",
      "knownIssue": null,
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0x2fbe918e492fe686ce96b5246dd54d98595d8537b2e9ba802683074f9f9cd8d0",
      "receipt": "0x471aa0d8bf6b72fda81d2e19d50dff35e80593365a08e8857d397f6e054c42c9",
      "costUsd": 0.01,
      "latencyMs": 19485,
      "error": null
     },
     {
      "key": "claim-eas-test-fact-7420",
      "intent": "FACT_CHECK_GENERAL",
      "route": "pinned",
      "minerId": "7420",
      "minerName": "FactWire Fact Check",
      "answer": {
       "claim": "FEMA scheduled a nationwide Emergency Alert System test for November 17, 2026.",
       "verdict": "Unverified",
       "reasoning": "No usable source evidence was retrieved for a supported assertion. Missing coverage or retrieval failure does not establish falsity.",
       "sources": null
      },
      "sources": [],
      "usable": false,
      "notUsable": "verdict \"Unverified\" takes no side",
      "knownIssue": null,
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0xb3575ee390835bb908da2f5c6f639dfecf66562412697860980306e0a24559d0",
      "receipt": "0x3c447104f3a554c29a462f7485ee7fbd8f01b019a3ffb30d04f7d46a2959d7d4",
      "costUsd": 0.01,
      "latencyMs": 7305,
      "error": null
     }
    ],
    "independent": [],
    "priceUsd": 0.02,
    "asks": 2,
    "latencyMs": 26791
   }
  },
  {
   "runFile": "consumer-check/runs/2026-12-01T18-14-55-934Z.json",
   "runSha256": "d2981ca96aa9ef18d2cfb6ae3dff33e62f8790d717836c734ad5415c73fc6ea1",
   "runSigner": "0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245",
   "result": {
    "label": "EXAMPLE uncheckable private claim (written by us)",
    "source": "none: no public record is expected; the right answer is Unknown",
    "input": {
     "kind": "claim",
     "id": "claim-uncheckable",
     "text": "My neighbour's apple pie won first prize at our village fair in 1962."
    },
    "checkedAt": "2026-12-01T18:15:45.467Z",
    "verdict": {
     "label": "Unknown: not enough evidence",
     "confidence": "unknown",
     "why": [
      "no answer took a side with a cited source",
      "not counted: miner 9002 (verdict \"Unverified\" takes no side)",
      "not counted: miner 7420 (verdict \"Unverified\" takes no side)"
     ]
    },
    "evidence": [
     {
      "key": "claim-uncheckable-fact",
      "intent": "FACT_CHECK_GENERAL",
      "route": "routed",
      "minerId": "9002",
      "minerName": "TxLens",
      "answer": {
       "claim": "My neighbour's apple pie won first prize at our village fair in 1962.",
       "verdict": "Unverified",
       "reasoning": "The claim concerns a specific private event in 1962 that has no public record or source confirmation. No evidence exists to verify or refute the neighbor's victory at a village fair in that year.",
       "sources": [
        "https://chewandchat.com/2016/09/state-fair-apple-pie-winner.html",
        "https://archive.lakeminnetonkamag.com/minnesotan-apple-pie-excelsior%E2%80%99s-apple-day-baking-contest",
        "https://themercury.com/features/all-american-apple-pie-is-star-of-fair-contest/article_0fb2f02c-0539-56c4-a629-5d709af25388.html"
       ]
      },
      "sources": [
       "https://chewandchat.com/2016/09/state-fair-apple-pie-winner.html",
       "https://archive.lakeminnetonkamag.com/minnesotan-apple-pie-excelsior%E2%80%99s-apple-day-baking-contest",
       "https://themercury.com/features/all-american-apple-pie-is-star-of-fair-contest/article_0fb2f02c-0539-56c4-a629-5d709af25388.html"
      ],
      "usable": false,
      "notUsable": "verdict \"Unverified\" takes no side",
      "knownIssue": null,
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0x6612af008eee0e510988e55de4cf65bce0730b90dfd79a8832b42c8d71c872bd",
      "receipt": "0x1df966133fbbb3a03af4342d3bdd616aab8e79325ede6cac112c8040cf3fa34e",
      "costUsd": 0.01,
      "latencyMs": 5823,
      "error": null
     },
     {
      "key": "claim-uncheckable-fact-7420",
      "intent": "FACT_CHECK_GENERAL",
      "route": "pinned",
      "minerId": "7420",
      "minerName": "FactWire Fact Check",
      "answer": {
       "claim": "My neighbour's apple pie won first prize at our village fair in 1962.",
       "verdict": "Unverified",
       "reasoning": "No usable source evidence was retrieved for a supported assertion. Missing coverage or retrieval failure does not establish falsity.",
       "sources": null
      },
      "sources": [],
      "usable": false,
      "notUsable": "verdict \"Unverified\" takes no side",
      "knownIssue": null,
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0xc52257a45af09dc6174d8d2f8ae01b010e953d268c846e0bf8b97efec772f5fb",
      "receipt": "0xfb3d8c90114808401943257e2b892ade512fb73e2942d9ade2392ff77b7b5145",
      "costUsd": 0.01,
      "latencyMs": 7555,
      "error": null
     }
    ],
    "independent": [],
    "priceUsd": 0.02,
    "asks": 2,
    "latencyMs": 13378
   }
  },
  {
   "runFile": "consumer-check/runs/2026-12-01T18-11-19-850Z.json",
   "runSha256": "8611a218babf2daa751b1eff933276f6d6e8042b97b2ead990112e2ef0c60c97",
   "runSigner": "0x956aECB0b0DEfC2f2631C26ec0FF7366Ebb53245",
   "result": {
    "label": "Real product listing and price claim",
    "source": "https://thepihut.com/products/raspberry-pi-5?variant=42531604955331 (read live)",
    "input": {
     "kind": "product",
     "id": "product-pi5",
     "listing": "Raspberry Pi 5 8GB (SKU SC1432) sold by The Pi Hut for GBP 168.00",
     "price": 168,
     "currency": "GBP",
     "shopify": {
      "store": "thepihut.com",
      "handle": "raspberry-pi-5",
      "variantId": "42531604955331"
     }
    },
    "checkedAt": "2026-12-01T18:13:21.477Z",
    "verdict": {
     "label": "Price confirmed: GBP 168.00",
     "confidence": "tentative",
     "why": [
      "authenticity from miner 302: Authentic (context only: not checked against the item itself)",
      "store page (https://thepihut.com/products/raspberry-pi-5.js, read 2026-12-01T18:13:21.478Z): 168.00, available",
      "bought shelf price not counted: miner 20260828 has a known issue on LIVE_SHELF_PRICE_GENERAL (https://github.com/telegraphprotocol/bounties/issues/239)",
      "one source only"
     ]
    },
    "evidence": [
     {
      "key": "product-pi5-auth",
      "intent": "PRODUCT_AUTHENTICITY_GENERAL",
      "route": "routed",
      "minerId": "302",
      "minerName": "ChainSight — Universal Intelligence & Data Oracle",
      "answer": {
       "product": "Raspberry Pi 5 8GB (SKU SC1432) sold by The Pi Hut for GBP 168.00",
       "verdict": "Authentic",
       "authentic": true,
       "evidence": [
        "The Pi Hut is an authorized Raspberry Pi distributor and the price (£168) matches the official retail price for the Raspberry Pi 5 8 GB, indicating this listing is for a legitimate product."
       ]
      },
      "sources": [
       "The Pi Hut is an authorized Raspberry Pi distributor and the price (£168) matches the official retail price for the Raspberry Pi 5 8 GB, indicating this listing is for a legitimate product."
      ],
      "usable": true,
      "notUsable": null,
      "knownIssue": null,
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0x50431fe5d5574a856b90ab3caa77ff6b4dcd0c02e0ab153f8f4c67ec9525b0fc",
      "receipt": "0x27b1357aa6ca7da75e594ba83655dc12a9265e040c8f7ea0e81bddd6767d53ae",
      "costUsd": 0.01,
      "latencyMs": 33727,
      "error": null
     },
     {
      "key": "product-pi5-price",
      "intent": "LIVE_SHELF_PRICE_GENERAL",
      "route": "routed",
      "minerId": "20260828",
      "minerName": "PREFLIGHT Infrastructure Signals",
      "answer": {
       "price": 168,
       "currency": "GBP",
       "product": "Raspberry Pi 5 - 8GB",
       "store": "thepihut.com",
       "date": "2026-12-01"
      },
      "sources": [],
      "usable": false,
      "notUsable": "miner 20260828 has a known issue on LIVE_SHELF_PRICE_GENERAL (https://github.com/telegraphprotocol/bounties/issues/239)",
      "knownIssue": {
       "minerId": "20260828",
       "slug": "a1-preflight",
       "intent": "LIVE_SHELF_PRICE_GENERAL",
       "issue": "priced the 1GB variant (GBP 43.20) for an 8GB Raspberry Pi 5 variant URL; the answer did not say which variant it priced",
       "source": "https://github.com/telegraphprotocol/bounties/issues/239",
       "reportedOn": "2026-11-26",
       "status": "a reply on the issue (29 Nov) says Shopify variant links are now priced per variant and the answer carries variant_id and sku; not independently re-checked by that report"
      },
      "signal": "https://devnode.telegraphprotocol.com/engine/v1/signal/0x3e6f80df0c72f49f35ba51b8c8e621a043d5eaa0e65c6e310086b8760bb5606a",
      "receipt": "0x5e165aa61395152eb0f01acbb4555cef8f7f5537df99323cd52108bb78855546",
      "costUsd": 0.01,
      "latencyMs": 45426,
      "error": null
     }
    ],
    "independent": [
     {
      "name": "store product feed",
      "url": "https://thepihut.com/products/raspberry-pi-5.js",
      "readAt": "2026-12-01T18:13:21.478Z",
      "ok": true,
      "finding": "8GB 168.00, available"
     }
    ],
    "priceUsd": 0.02,
    "asks": 2,
    "latencyMs": 45434
   }
  }
 ]
};
