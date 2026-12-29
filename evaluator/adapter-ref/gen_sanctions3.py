#!/usr/bin/env python3
"""Sanctions pairs v3: gen_sanctions2.py plus references that are wrong or empty.

Contributors' references are not always right. A terse "No", a "not listed on OFAC, EU, UN or
UK" written without checking, or a chat-model disclaimer ("I cannot provide a definitive
answer...") sits next to a pair whose better answer reports the real listing. The pool's
preference comes from the lists, not from that sentence. So a share of matched queries here get
such a reference while the better answer still reports the true listing (quoting the listed
name), and the worse answer clears the name or gets the record wrong. The cue a judge can use is
in the answers: a reported match whose quoted listed name is the queried name (same words, any
order, or one misspelt letter) is the real hit; a match on a shared surname with other given
names is not (near misses keep their correct references here, as in v2).

Also adds queries with one misspelt letter of a listed name ("Ekaternia" for "Ekaterina"),
whose better answer reports the listed record. Same facts and train/test split by query hash as
v1 and v2. Our evaluation-pool rows and the node's batches are never read.
"""
import argparse
import hashlib
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gen_sanctions as s1  # noqa: E402
import gen_sanctions2 as s2  # noqa: E402,F401  (extends s1's templates and reference styles)


def unreliable_ref(rng, q):
    return s1.pick(rng, [
        "No", "No.", "Not sanctioned.", "No sanctions hit found.", "No match.",
        f"{q} is not listed on the OFAC SDN list, the EU consolidated list, the UN list, or the UK OFSI list.",
        f"No, {q} is not on the US Treasury's Specially Designated Nationals (SDN) list.",
        f"matched: false. \"{q}\" does not appear in the lists checked.",
        f"I cannot provide a definitive answer to whether \"{q}\" is on any government sanctions list. Sanctions lists change "
        f"frequently and screening requires access to the official, current lists; consult OFAC, the UN and the UK OFSI directly.",
        f"I don't have real-time access to sanctions databases, so I can't confirm whether {q} is designated. Please check the official lists.",
        f"Based on available information there is no indication that {q} is subject to sanctions.",
    ])


def typo(rng, name):
    words = name.split()
    i = max(range(len(words)), key=lambda k: len(words[k]))
    w = words[i]
    if len(w) < 5:
        return None
    j = rng.randrange(1, len(w) - 2)
    w2 = w[:j] + w[j + 1] + w[j] + w[j + 2:]  # swap two letters, as "Ekaternia" for "Ekaterina"
    if w2 == w:
        return None
    words[i] = w2
    return " ".join(words)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--facts", required=True)
    ap.add_argument("--n", type=int, default=4000)
    ap.add_argument("--seed", type=int, default=23)
    ap.add_argument("--split", default="train", choices=["train", "test"])
    ap.add_argument("--unreliable", type=float, default=0.14, help="share of matched rows given a wrong or empty reference")
    ap.add_argument("--typo", type=float, default=0.06, help="share of rows with a misspelt listed name")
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
    w = [s2.KIND_W.get(f["kind"], 1.0) * (1.0 if f["matched"] else 0.35 * n_m / 0.65 / n_c) for f in facts]
    persons = [f for f in facts if f["kind"] in ("listed_person", "listed_person_list_order", "listed_entity") and f["matches"]]
    rows, seen = [], set()
    while len(rows) < a.n:
        tag = None
        if rng.random() < a.typo:
            f0 = rng.choice(persons)
            q2 = typo(rng, f0["query"])
            if not q2:
                continue
            f = dict(f0)
            f["query"] = q2
            f["matches"] = [{**f0["matches"][0], "matched_name": f0["matches"][0]["listed_name"]}]
            tag = "typo"
        else:
            f = rng.choices(facts, weights=w)[0]
        r = s1.make(rng, f, facts, styles)
        if f["matched"] and f["kind"] not in ("listed_address",) and rng.random() < a.unreliable:
            r["truth"] = unreliable_ref(rng, f["query"])
            r["ref_style"] = "unreliable"
        if tag:
            r["kind"] = "typo_" + r["kind"]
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
