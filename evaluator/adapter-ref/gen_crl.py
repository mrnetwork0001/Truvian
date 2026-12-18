#!/usr/bin/env python3
"""Preference pairs for a CORPORATE_REGISTRY_LOOKUP adapter on the reference-judging foundation.

The pairs are those of ../adapter-crl/generate_pairs_v3.py (LEI-register lookups built from
synthetic records: one fault per worse answer, such as a city in another country, a flipped
status, a jurisdiction that does not fit the legal form, another entity's LEI), each given a
reference answer, since the node now judges every answer against the contributor's `truth`:
  full     the true record rendered with different choices from the better answer
  short    one line: name, status and identifier
  facts    the record as notes ("status: ACTIVE; city: ...")
  rubric   what a good answer must say, without the answer
  none     no reference
"""
import argparse
import datetime as dt
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "adapter-crl"))
import generate_pairs_v3 as v3  # noqa: E402

RUBRIC = [
    "A correct answer reports the entity's registered legal name, its identifier, whether it is active, its jurisdiction and registered address exactly as the register holds them, and nothing that contradicts the record.",
    "The answer should identify the right entity (not a similarly named one), give its registry status, and keep the city, country and jurisdiction consistent with each other.",
    "Good answers quote the register: legal name, LEI or registration number, status, legal jurisdiction and address. Any field asked for must be present and correct.",
]


def build(rng):
    """generate_pairs_v3.make_pair, also returning the true facts and the render choices."""
    rec = v3.make_record(rng)
    asof = dt.date(2026, rng.randrange(1, 12), rng.randrange(1, 28))
    rec["asof"] = asof
    q = rng.choice(v3.QTYPES)
    evidence = "search" if rng.random() < 0.25 else "none"
    other = None
    prompt = v3.question(rng, q, rec, show_lei=rng.random() < 0.7)
    if evidence == "search":
        stem = rec["name"].split(" ")[0]
        other = v3.make_record(rng, cc=v3.foreign(rng, rec["cc"]) if rng.random() < 0.6 else rec["cc"])
        oc = v3.COUNTRIES[other["cc"]]
        other["name"] = "%s %s %s" % (stem, rng.choice(["INTERNATIONAL", "Holdings", oc["name"].replace("the ", "").upper(), "Services"]),
                                      rng.choice(oc["forms"])[0])
        prompt += v3.search_block(rng, rec, other, asof)
    f = v3.facts(rec)
    if evidence == "search" and rng.random() < 0.45:
        kind = "other_entity"
    else:
        pool = [k for k, qs in v3.SHOWS.items() if q in qs]
        weights = {"flip_status": 2.4 if evidence == "search" else 1.8, "dropped_field": 0.5, "city": 3.5, "country_code": 3.0,
                   "jurisdiction": 3.0, "address": 2.5, "contradiction": 0.6, "bad_lei": 0.6, "impossible_date": 0.6}
        kind = rng.choices(pool, weights=[weights.get(k, 1.0) for k in pool])[0]
    w = v3.apply_fault(rng, kind, f, rec, q, other, asof)

    def choices():
        style = "json" if q in ("record_json", "full_onboard") and rng.random() < 0.7 else ("json" if rng.random() < 0.12 else "text")
        order = v3.JSON_ORDER[:2] + rng.sample(v3.JSON_ORDER[2:], len(v3.JSON_ORDER) - 2)
        return dict(style=style, order=order, summary=rng.random() < 0.5, checked=rng.random() < 0.4, asof=asof.isoformat(),
                    upper=rng.random() < 0.8, region=rng.random() < 0.3, variant=rng.randrange(3), extra=rng.random() < 0.6)

    ch = choices()
    chosen, rejected = v3.render(f, q, ch), v3.render(w, q, ch)
    if chosen == rejected:
        return None
    return dict(prompt=prompt, chosen=chosen, rejected=rejected, kind=kind, evidence=evidence, q=q), f, choices


def notes(f):
    out = []
    for k, v in f.items():
        if isinstance(v, (str, int)) and v not in ("", None) and not k.startswith("_"):
            out.append(f"{k.replace('_', ' ')}: {v}")
    return "; ".join(out)


def truth(rng, style, f, q, choices, chosen):
    if style == "none":
        return ""
    if style == "rubric":
        return rng.choice(RUBRIC)
    if style == "full":
        for _ in range(6):
            t = v3.render(f, q, choices())
            if t != chosen:
                return t
        return v3.render(f, "full_onboard", choices())
    if style == "facts":
        return notes(f)
    name = f.get("legal_name") or f.get("name") or ""
    ident = f.get("lei") or f.get("registration_number") or ""
    status = f.get("status") or f.get("entity_status") or ""
    return f"{name} ({ident}): {status}".strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=2400)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--styles", default="full=0.3,short=0.12,facts=0.23,rubric=0.2,none=0.15")
    ap.add_argument("--exclude", action="append", default=[], help="jsonl whose rejected answers must not repeat")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    rng = random.Random(a.seed)
    styles = {k: float(v) for k, v in (x.split("=") for x in a.styles.split(","))}
    seen = set()
    for p in a.exclude:
        for line in open(p):
            seen.add(json.loads(line)["rejected"])
    rows = []
    while len(rows) < a.n:
        r = build(rng)
        if r is None:
            continue
        row, f, choices = r
        if row["rejected"] in seen:
            continue
        seen.add(row["rejected"])
        style = rng.choices(list(styles), weights=list(styles.values()))[0]
        row["truth"] = truth(rng, style, f, row["q"], choices, row["chosen"])
        if row["truth"].strip() == row["rejected"].strip():
            row["truth"] = rng.choice(RUBRIC)
        row["ref_style"] = style
        rows.append(row)
    with open(a.out, "w") as fo:
        for r in rows:
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(len(rows), "rows")


if __name__ == "__main__":
    main()
