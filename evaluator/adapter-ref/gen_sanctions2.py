#!/usr/bin/env python3
"""Broader preference pairs for a SANCTIONS_SCREENING_MATCH adapter (v2).

Same facts, faults and train/test split by query hash as gen_sanctions.py, with:
  - more phrasing: extra question templates (onboarding, payments, vessels, addresses, JSON
    payloads, compliance-officer style, multi-field asks with country or date of birth);
  - more reference styles: the contributors' markdown layouts seen on other judgment intents
    ("**Verdict:** ... **List:** ..."), a plain "Verdict: ... List: ..." line, and a
    contributor-written paragraph, besides full/short/json/facts/rubric/none;
  - more weight on the hard cases: near misses on a listed surname, a.k.a. aliases, names in
    list order, vessels and addresses.
"""
import argparse
import hashlib
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gen_sanctions as s1  # noqa: E402

s1.CONTEXT += [
    "Treasury ops asks: ", "Before approving this vendor invoice, ", "Our payments agent is about to pay out. ",
    "KYB for a new merchant: ", "During periodic customer re-screening, ", "A correspondent bank queried this name. ",
    "Ahead of a cross-border transfer, ",
]
s1.ASK += [
    "Sanctions check: {q}. Return matched or clear, with the list and listed name.",
    "Is \"{q}\" a sanctioned individual or entity? Give the verdict and the source list.",
    "Please screen {q} against OFAC SDN, OFAC non-SDN, the UN Consolidated List and the UK Sanctions List.",
    "Name screening: {q}. Should this payment be blocked?",
    "{{\"party\": \"{q}\", \"lists\": [\"OFAC\", \"UN\", \"UK\"]}}",
    "Verify that {q} is not a designated person before onboarding.",
    "Does the name {q} produce a true sanctions match, or only a name similarity?",
    "Compliance asks whether {q} is on a sanctions list. Answer with the verdict, list, listed name and programme.",
    "Run OFAC/UN/UK screening for {q} and tell me if we must escalate.",
]
s1.VESSEL_ASK += ["Check the vessel {q} against OFAC and UK lists.", "Is the tanker {q} a designated vessel?",
                  "Vessel screening before loading: {q}."]
s1.ADDR_ASK += ["Wallet screening: {q}. Is it on the OFAC SDN list?", "Is {q} a sanctioned digital currency address?"]

_truth = s1.truth_text


def truth_text(rng, f, style):
    q, m = f["query"], s1.best(f)
    if style in ("bold", "plain", "para"):
        if m:
            lid = s1.list_id(m)
            if style == "bold":
                return (f"**Verdict:** Match **List:** {s1.SHORT[lid]} **Listed name:** {m['listed_name']} "
                        f"**Programme:** {s1.progs(m)} **Action:** Block")
            if style == "plain":
                return f"Verdict: Match. List: {s1.SHORT[lid]}. Listed name: {m['listed_name']}. Programme: {s1.progs(m)}."
            return (f"{q} is a sanctioned {m['type']}. It appears on {s1.LONG[lid]} as {m['listed_name']} under the "
                    f"{s1.progs(m)} programme, so any transaction must be blocked and reported.")
        near = f["possible"][0] if f["possible"] else None
        if style == "bold":
            return "**Verdict:** No match **Lists checked:** OFAC SDN, OFAC non-SDN, UN, UK **Action:** Proceed"
        if style == "plain":
            return "Verdict: No match. Lists checked: OFAC SDN, OFAC non-SDN, UN, UK."
        tail = (f" A similar name, {near['listed_name']}, is listed, but it is a different party." if near else "")
        return f"{q} does not appear on any of the OFAC, UN or UK sanctions lists.{tail} The counterparty is clear to proceed."
    return _truth(rng, f, style)


s1.truth_text = truth_text

KIND_W = {"listed_person": 1.0, "listed_entity": 1.0, "listed_person_list_order": 1.6, "listed_alias": 1.8,
          "listed_vessel": 1.3, "listed_address": 1.3, "near_miss": 2.2, "clean_person": 1.0, "clean_company": 1.0}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--facts", required=True)
    ap.add_argument("--n", type=int, default=4000)
    ap.add_argument("--seed", type=int, default=17)
    ap.add_argument("--split", default="train", choices=["train", "test"])
    ap.add_argument("--styles", default="full=0.15,short=0.1,json=0.08,facts=0.12,rubric=0.13,none=0.1,bold=0.12,plain=0.1,para=0.1")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    facts = [json.loads(l) for l in open(a.facts) if l.strip()]
    side = lambda f: int(hashlib.sha256(f["query"].encode()).hexdigest()[:4], 16) % 100 < 85
    facts = [f for f in facts if side(f) == (a.split == "train")]
    styles = {k: float(v) for k, v in (x.split("=") for x in a.styles.split(","))}
    rng = random.Random(a.seed)
    n_m = sum(x["matched"] for x in facts)
    n_c = max(1, sum(not x["matched"] for x in facts))
    w = [KIND_W.get(f["kind"], 1.0) * (1.0 if f["matched"] else 0.35 * n_m / 0.65 / n_c) for f in facts]
    rows, seen = [], set()
    while len(rows) < a.n:
        f = rng.choices(facts, weights=w)[0]
        r = s1.make(rng, f, facts, styles)
        key = (r["prompt"], r["chosen"], r["rejected"])
        if key in seen or r["chosen"] == r["rejected"]:
            continue
        seen.add(key)
        rows.append(r)
    with open(a.out, "w") as fo:
        for r in rows:
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(len(rows), "rows from", len(facts), "facts")


if __name__ == "__main__":
    main()
