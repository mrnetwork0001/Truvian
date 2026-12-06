#!/usr/bin/env python3
"""
Training pairs for a SMART_CONTRACT_AUDIT evaluator adapter, version 7: the
reference-judging foundation (4 Dec 2026).

Since 4 Dec 2026 the node's foundation is a MiniCheck fine-tuned to judge an
answer against a reference, and every input is

    ### Task:\\n<question, first 400 chars>\\n\\n### Reference:\\n<reference, first 700 chars>\\n\\n### Answer:\\n<answer>

The reference is the pool row's `truth`. Rows uploaded before the change have
none, and the node supplies one itself; how it writes them is not published.
So v7 keeps v3's three kinds of pair (access-control JSON, Solidity 0.4 audits
with line numbers, audits by address: generate_pairs_v3.py has the details),
adds three more (single-function audits, free-form contract audits, questions
about standards: extra_kinds_v7.py), and
gives each row a reference in one of four styles, so the adapter does well
whichever the node uses:

  copy     the better answer itself (a contributor's truth may match chosen)
  facts    the facts a good answer must contain, worded differently from it
  rubric   what a good answer does, without the answer (a generic reference)
  none     no reference: the node then falls back to "### Task / ### Answer"

No pool row is copied: every contract, modifier, path and name is generated.

    python3 generate_pairs_v7.py --out pairs-v7.jsonl --n 2400 --seed 71
"""
from __future__ import annotations

import argparse
import json
import random
import re

import extra_kinds_v7 as xk
import generate_pairs_v3 as v3

RUBRIC = {
    "access": [
        "A correct answer returns JSON with the target function and, quoted from the pinned source, the exact modifier definition or require statement that restricts who may call it.",
        "The answer should name the target and quote the authorization check that actually guards this function in its own codebase: the modifier it applies, or the require on msg.sender in its body.",
        "Quote the caller restriction this function really enforces, from the same contract and repository, as JSON with target and authorization_check. A check from another function or another project is wrong.",
        "Identify the access control on the target operation: the modifier it names, resolved to its definition, or the first require that checks msg.sender.",
    ],
    "legacy": [
        "A correct audit gives a verdict, names the vulnerability class the code actually contains with the exact line number and the quoted statement, rates the severity and proposes a concrete fix.",
        "The answer should identify the real exploitable flaw in this contract, point to the line where it occurs, and explain the fix. Calling the contract safe, or naming a flaw it does not have, is wrong.",
        "Report each vulnerability with its type, line, severity and fix. Line numbers count from the first line of the code.",
        "A good review finds the weakness an attacker could exploit, cites the offending line and code, and recommends how to remove it.",
    ],
    **xk.RUBRIC,
    "address": [
        "A correct answer identifies the contract deployed at this address, says whether its source is verified, and describes its real privileges and risks. Claims that contracts cannot be audited are false.",
        "The answer should describe what this specific contract is and does, from its verified source, with its admin powers and risk level.",
        "Audit the named contract: what it is, whether the source is verified, which privileged roles it has, and the residual risk.",
    ],
}

FACTS_ACCESS = [
    "The caller restriction on {target} is {check}",
    "{fn} is guarded by: {check}",
    "Authorization check: {check}",
    "{check}",
    "Only the authorized caller may run {fn}; the check is {check}",
]


def facts_ref(rng: random.Random, row: dict) -> str:
    task, chosen = row["task"], row["chosen"]
    if task == "access":
        a = json.loads(chosen)
        target = a["target"]
        return rng.choice(FACTS_ACCESS).format(target=target, fn=target.split("::")[-1], check=a["authorization_check"])
    if task == "legacy":
        m = re.match(r"Verdict: vulnerable\. Highest severity: (\w+)\. Finding 1: (.+?) \((\w+)\), line (\d+): `(.+?)` .*?Fix: (.+)$", chosen)
        if m:
            sev, title, _, line, snip, fix = m.groups()
            return rng.choice([
                f"Vulnerable ({sev}): {title} at line {line}, `{snip}`. Fix: {fix}",
                f"{title}, line {line} (`{snip}`), severity {sev}. {fix}",
                f"The flaw is {title.lower()} on line {line}. Severity {sev}. Remedy: {fix}",
            ])
        m = re.match(r"Verdict: not vulnerable\. No exploitable vulnerability was found in (\w+)", chosen)
        if m:
            return rng.choice([f"{m.group(1)} has no exploitable vulnerability.",
                               f"Not vulnerable: nothing in {m.group(1)} can be exploited."])
    if task == "address":
        # the first two sentences carry the contract's identity and the verified source
        parts = re.split(r"(?<=\.) ", chosen)
        return " ".join(parts[:3])
    if task in ("function", "freeform", "concept"):
        # the first sentence or two carry the finding; reword the opening so it is not a copy
        parts = re.split(r"(?<=\.) ", chosen)
        return rng.choice(["", "Expected: ", "Key point: "]) + " ".join(parts[:2])
    return chosen


def with_truth(rng: random.Random, row: dict, style: str) -> dict:
    if style == "copy":
        truth = row["chosen"]
    elif style == "facts":
        truth = facts_ref(rng, row)
    elif style == "rubric":
        truth = rng.choice(RUBRIC[row["task"]])
    else:
        truth = ""
    if truth.strip() == row["rejected"].strip():
        truth = rng.choice(RUBRIC[row["task"]])
    return {"prompt": row["prompt"], "truth": truth, "chosen": row["chosen"], "rejected": row["rejected"],
            "task": row["task"], "ref_style": style}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--n", type=int, default=2400)
    ap.add_argument("--seed", type=int, default=71)
    ap.add_argument("--mix", default="access=0.42,legacy=0.24,address=0.14,function=0.1,freeform=0.08,concept=0.02")
    ap.add_argument("--styles", default="copy=0.25,facts=0.3,rubric=0.3,none=0.15")
    ap.add_argument("--exclude", action="append", default=[], help="jsonl whose prompts must not repeat")
    a = ap.parse_args()
    rng = random.Random(a.seed)
    mix = {k: float(v) for k, v in (x.split("=") for x in a.mix.split(","))}
    styles = {k: float(v) for k, v in (x.split("=") for x in a.styles.split(","))}
    build = {"access": v3.access_pair, "legacy": v3.legacy_pair, "address": v3.address_pair,
             "function": xk.function_pair, "freeform": xk.freeform_pair, "concept": xk.concept_pair}
    seen = set()
    for path in a.exclude:
        for line in open(path):
            seen.add(json.loads(line)["prompt"])
    rows, counts = [], {}
    while len(rows) < a.n:
        task = rng.choices(list(mix), weights=list(mix.values()))[0]
        row = build[task](rng)
        if row["prompt"] in seen or row["chosen"] == row["rejected"]:
            continue
        seen.add(row["prompt"])
        style = rng.choices(list(styles), weights=list(styles.values()))[0]
        rows.append(with_truth(rng, row, style))
        counts[f"{task}/{style}"] = counts.get(f"{task}/{style}", 0) + 1
    with open(a.out, "w") as f:
        for r in rows:
            f.write(json.dumps(r) + "\n")
    print(json.dumps({"rows": len(rows), "by": dict(sorted(counts.items()))}))


if __name__ == "__main__":
    main()
