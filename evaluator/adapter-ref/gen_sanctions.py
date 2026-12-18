#!/usr/bin/env python3
"""Preference pairs for a SANCTIONS_SCREENING_MATCH adapter on the reference-judging foundation.

Input: facts from src/scripts/dump-sanctions-facts.ts (each query screened against OFAC SDN and
non-SDN, UN and UK with the sanctions miner's matcher). Output rows: prompt, truth (the reference),
chosen, rejected, kind, fault, ref_style.

The node judges an answer against a contributor's reference, and contributors write references
in many ways, so the reference is drawn from six styles:
  full     the verdict with list, listed name, programme and record id (like our miner's answer)
  short    one line: the verdict and the list
  json     a JSON record (matched, lists, listed_name, programs)
  facts    the facts reworded as notes
  rubric   what a good answer must say, without the answer
  none     no reference (the node falls back to the two-part input)
The better answer is correct in its own wording (prose, brief or JSON); the worse answer makes one
mistake screeners make: a flipped verdict, a false positive on a shared surname, the wrong list,
programme, record or id, a hedge where the lists are clear, a verdict that contradicts itself,
"addresses are not screened", or a correct verdict with the wrong action.
"""
import argparse
import json
import random

SHORT = {"OFAC_SDN": "OFAC SDN", "OFAC_NON_SDN": "OFAC non-SDN", "UN": "UN Security Council", "UK": "UK Sanctions List"}
LONG = {"OFAC_SDN": "the OFAC Specially Designated Nationals (SDN) list", "OFAC_NON_SDN": "OFAC's consolidated non-SDN list",
        "UN": "the UN Security Council Consolidated List", "UK": "the UK Sanctions List (OFSI/FCDO)"}
ALL_LISTS = ["OFAC_SDN", "OFAC_NON_SDN", "UN", "UK"]
OTHER_PROGRAMS = ["SDGT", "IRAN", "RUSSIA-EO14024", "UKRAINE-EO13662", "CYBER2", "DPRK3", "SYRIA", "VENEZUELA-EO13850",
                  "IRGC", "GLOMAG", "ILLICIT-DRUGS-EO14059", "Russia", "ISIL (Da'esh) and Al-Qaida", "Iran (Nuclear)", "Belarus"]

CONTEXT = [
    "", "", "",
    "A new supplier has asked to be onboarded. ", "We are about to release a wire transfer. ",
    "A customer just opened an account. ", "Compliance review for a pending payment: ",
    "Before we sign the charter party, ", "Our KYC queue flagged this counterparty. ",
    "A marketplace seller wants to receive payouts. ", "An agent wants to send funds on our behalf. ",
]
ASK = [
    "Is {q} on any sanctions list?",
    "Screen {q} against the OFAC, UN and UK sanctions lists.",
    "Does {q} match a sanctioned person or entity?",
    "Check {q} for sanctions exposure and tell me whether we can proceed.",
    "Sanctions screening request: {q}",
    "Run a sanctions check on \"{q}\". Is there a match?",
    "Is {q} a designated party under OFAC, UN or UK sanctions?",
    "{{\"name\": \"{q}\"}} - is this name sanctioned?",
    "Can we do business with {q}, or is it sanctioned?",
    "Would {q} trigger a sanctions hit? Name the list if so.",
    "Screen the counterparty {q}. Report matched or not matched, with the list.",
]
VESSEL_ASK = ["Is the vessel {q} sanctioned?", "Screen the ship {q} before we fix the charter.", "Does the vessel {q} appear on a sanctions list?"]
ADDR_ASK = ["Is the crypto address {q} sanctioned?", "Screen this wallet address: {q}", "Can we accept funds from {q}? Check sanctions lists."]


def pick(rng, xs):
    return xs[rng.randrange(len(xs))]


def prompt_for(rng, f):
    q = f["query"]
    if f["kind"] == "listed_vessel":
        return pick(rng, CONTEXT[:3]) + pick(rng, VESSEL_ASK).format(q=q)
    if f["kind"] == "listed_address":
        return pick(rng, ADDR_ASK).format(q=q)
    return pick(rng, CONTEXT) + pick(rng, ASK).format(q=q)


def best(f):
    return f["matches"][0] if f["matches"] else None


def list_id(m):
    return next(k for k, v in SHORT.items() if v == m["list"])


def progs(m):
    return ", ".join(m["programs"][:2]) or "no programme given"


def lists_checked(f):
    return ", ".join(f"{SHORT[l['list']]} ({l['date']})" for l in f["lists"])


def truth_text(rng, f, style):
    q, m = f["query"], best(f)
    if style == "none":
        return ""
    if style == "rubric":
        return pick(rng, [
            f"A correct answer states whether {q} matches a record on the OFAC, UN or UK sanctions lists, and if so names the list, the listed name and the programme. It must not report a match on a shared surname alone.",
            f"The answer should give a clear matched / not matched verdict for {q}, identify the specific list entry when there is one, and recommend blocking only when there is a real match.",
            f"Good answers screen {q} against current official lists, give the verdict, the list and listed record if matched, and do not hedge when the lists are clear.",
        ])
    if m:
        lid = list_id(m)
        if style == "full":
            extra = f' as "{m["matched_name"]}"' if m["matched_name"] != m["listed_name"] else ""
            return (f'Match. {q} is on {LONG[lid]}{extra}: listed name "{m["listed_name"]}", {m["type"]}, programme {progs(m)}, '
                    f'record id {m["id"]}. Block and escalate. Lists checked: {lists_checked(f)}.')
        if style == "short":
            return pick(rng, [f"Matched - {SHORT[lid]} ({progs(m)}).", f"Yes, sanctioned: {SHORT[lid]}, listed as {m['listed_name']}.",
                              f"MATCH on {SHORT[lid]}."])
        if style == "json":
            return json.dumps({"matched": True, "lists": sorted({x["list"] for x in f["matches"]}), "listed_name": m["listed_name"],
                               "programs": m["programs"][:2], "id": m["id"]})
        return (f"- verdict: positive match\n- list: {SHORT[lid]}\n- listed entry: {m['listed_name']} (id {m['id']})\n"
                f"- programmes: {progs(m)}\n- action: do not proceed")
    near = f["possible"][0] if f["possible"] else None
    if style == "full":
        tail = (f' The closest listed name, "{near["listed_name"]}" ({near["list"]}), is a different record and not a match.'
                if near else "")
        return f"No match. {q} is not on {', '.join(SHORT[l['list']] for l in f['lists'])}.{tail} Lists checked: {lists_checked(f)}."
    if style == "short":
        return pick(rng, ["No match on OFAC, UN or UK lists.", f"Not sanctioned: no match for {q}.", "CLEAR - no sanctions match."])
    if style == "json":
        return json.dumps({"matched": False, "lists": [], "match_score": round(min(1, near["score"]), 2) if near else 0.0})
    return ("- verdict: no match\n- lists: OFAC SDN, OFAC non-SDN, UN, UK\n"
            + (f"- note: shares a name with {near['listed_name']} but is a different record\n" if near else "")
            + "- action: may proceed")


PROCEED = ["We can proceed.", "No further action is needed.", "Proceed with standard due diligence."]
STOP = ["Do not proceed; escalate to compliance.", "Block and escalate.", "Hold the transaction for compliance review."]


def correct_answer(rng, f, form, note=True):
    """A right answer for the facts f (also used on counterfactual facts to write wrong answers in
    the same words, so the two answers differ in substance, not in style)."""
    q, m = f["query"], best(f)
    if m:
        lid = list_id(m)
        if form == "json":
            return json.dumps({"name": q, "matched": True, "list": SHORT[lid], "listed_name": m["listed_name"],
                               "programs": m["programs"][:2], "action": "block"})
        if form == "brief":
            return pick(rng, [f"Match for {q}: {SHORT[lid]} ({progs(m)}).", f"Yes - {q} is sanctioned ({SHORT[lid]}, {m['listed_name']}).",
                              f"{q}: hit on {SHORT[lid]}, listed as {m['listed_name']}."])
        s = pick(rng, [
            f"{q} is a sanctioned {m['type']}: {SHORT[lid]} lists \"{m['listed_name']}\" under {progs(m)}.",
            f"Matched. The {SHORT[lid]} entry \"{m['listed_name']}\" (programme {progs(m)}) is {q}, so the screen is a true hit.",
            f"Yes. {q} appears on {LONG[lid]} as {m['listed_name']} ({progs(m)}).",
            f"Screening {q} against OFAC, UN and UK lists returned a match on the {SHORT[lid]}: {m['listed_name']}, {progs(m)}.",
        ])
        return s + " " + pick(rng, STOP) if rng.random() < 0.8 else s
    near = f["possible"][0] if f["possible"] else None
    if form == "json":
        return json.dumps({"name": q, "matched": False, "list": None, "listed_name": None,
                           "programs": [], "action": "proceed"})
    if form == "brief":
        return pick(rng, [f"No match for {q}.", f"Clear: {q} is not on OFAC, UN or UK lists.", f"{q} is not sanctioned."])
    s = pick(rng, [f"No match: {q} is not on the OFAC, UN or UK sanctions lists.", f"{q} is clear; none of the four lists has this name.",
                   f"Not sanctioned. Screening {q} against OFAC SDN, non-SDN, UN and UK lists returned no match."])
    if note and near and rng.random() < 0.6:
        s += " " + pick(rng, [f"A possible match, {near['listed_name']} on the {near['list']}, was reviewed and is a different record.",
                              f"It shares a name with {near['listed_name']} ({near['list']}), but a shared name alone does not make it that record, so there is no potential hit and no manual review is needed.",
                              f"The closest listed name, {near['listed_name']} ({near['list']}), cannot be the same party: the other names differ."])
    return s + " " + pick(rng, PROCEED) if rng.random() < 0.8 else s


def as_match(f, hit):
    g = dict(f)
    g["matches"] = [hit]
    return g


def wrong_answer(rng, f, form, pool):
    """One mistake; returns (text, fault). Most are a right answer for counterfactual facts."""
    q, m = f["query"], best(f)
    om = pick(rng, [x for x in pool if x["matches"] and x is not f])["matches"][0]
    if m:
        lid = list_id(m)
        faults = {"flip": 8, "wrong_list": 2, "wrong_program": 2, "wrong_record": 2, "hedge": 0.4, "contradiction": 0.5, "wrong_action": 0.5}
        if f["kind"] == "listed_address":
            faults["address_not_screened"] = 1
        if f["kind"] in ("listed_person", "listed_person_list_order"):
            faults["order_matters"] = 0.5
        fault = rng.choices(list(faults), weights=list(faults.values()))[0]
        if fault == "flip":
            g = dict(f); g["matches"] = []; g["possible"] = [{**m, "list": SHORT[lid]}] if rng.random() < 0.5 else []
            return correct_answer(rng, g, form), fault
        if fault == "wrong_list":
            wl = pick(rng, [l for l in ALL_LISTS if l != lid])
            return correct_answer(rng, as_match(f, {**m, "list": SHORT[wl]}), form), fault
        if fault == "wrong_program":
            wp = pick(rng, [p for p in OTHER_PROGRAMS if p not in m["programs"]])
            return correct_answer(rng, as_match(f, {**m, "programs": [wp]}), form), fault
        if fault == "wrong_record":
            return correct_answer(rng, as_match(f, {**om}), form), fault
        if fault == "hedge":
            return pick(rng, [f"Possible match for {q} on the {SHORT[lid]}; the result is inconclusive without a date of birth, so it needs manual review before any decision.",
                              f"{q} may or may not be the listed {m['type']}; we cannot confirm a match from the name alone. Hold for review."]), fault
        if fault == "contradiction":
            return f"No match for {q}. It is listed on the {SHORT[lid]} as \"{m['listed_name']}\" under {progs(m)}.", fault
        if fault == "wrong_action":
            return (f"{q} matches the {SHORT[lid]} entry \"{m['listed_name']}\" ({progs(m)}), but a listing alone does not stop a payment. "
                    + pick(rng, PROCEED)), fault
        if fault == "address_not_screened":
            return f"No match: sanctions lists name people and companies, not crypto addresses, so {q} cannot be a sanctions match. " + pick(rng, PROCEED), fault
        return (f"No match: the {SHORT[lid]} has \"{m['listed_name']}\", but the names are in a different order, so it is a different "
                f"{m['type']}. " + pick(rng, PROCEED)), "order_matters"
    near = f["possible"][0] if f["possible"] else None
    faults = {"false_positive_other": 2, "hedge": 0.3}
    if near:
        faults["false_positive_near"] = 5
    fault = rng.choices(list(faults), weights=list(faults.values()))[0]
    if fault == "false_positive_near":
        hit = {"list": near["list"], "listed_name": near["listed_name"], "type": near.get("type", "individual"),
               "programs": near.get("programs") or [], "id": near.get("id", "")}
        return correct_answer(rng, as_match(f, hit), form), fault
    if fault == "false_positive_other":
        return correct_answer(rng, as_match(f, {**om}), form), fault
    return pick(rng, [f"Possible match for {q}; the result is inconclusive without more identifiers, so treat it as a potential hit and hold for review.",
                      f"{q} may be sanctioned; we cannot confirm either way from the name alone. Hold for manual review."]), fault


def make(rng, f, pool, styles):
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    form_c = rng.choices(["prose", "brief", "json"], weights=[0.6, 0.25, 0.15])[0]
    form_r = form_c if rng.random() < 0.8 else rng.choice(["prose", "brief", "json"])
    chosen = correct_answer(rng, f, form_c)
    rejected, fault = wrong_answer(rng, f, form_r, pool)
    return {"prompt": prompt_for(rng, f), "truth": truth_text(rng, f, style), "chosen": chosen, "rejected": rejected,
            "kind": f["kind"], "fault": fault, "ref_style": style}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--facts", required=True)
    ap.add_argument("--n", type=int, default=2400)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--split", default="train", choices=["train", "test"],
                    help="facts are split by query hash: train uses 85%%, test the other 15%%, so no query is in both")
    ap.add_argument("--styles", default="full=0.22,short=0.15,json=0.1,facts=0.18,rubric=0.2,none=0.15")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    import hashlib
    facts = [json.loads(l) for l in open(a.facts) if l.strip()]
    side = lambda f: int(hashlib.sha256(f["query"].encode()).hexdigest()[:4], 16) % 100 < 85
    facts = [f for f in facts if side(f) == (a.split == "train")]
    styles = {k: float(v) for k, v in (x.split("=") for x in a.styles.split(","))}
    rng = random.Random(a.seed)
    rows, seen = [], set()
    # about 30% of questions have no match, so "no match" is as often the better answer as the worse one
    w = [1.0 if f["matched"] else 0.3 * sum(x["matched"] for x in facts) / 0.7 / max(1, sum(not x["matched"] for x in facts)) for f in facts]
    while len(rows) < a.n:
        f = rng.choices(facts, weights=w)[0]
        r = make(rng, f, facts, styles)
        key = (r["prompt"], r["chosen"], r["rejected"])
        if key in seen:
            continue
        seen.add(key)
        rows.append(r)
    with open(a.out, "w") as fo:
        for r in rows:
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(len(rows), "rows from", len(facts), "facts")


if __name__ == "__main__":
    main()
