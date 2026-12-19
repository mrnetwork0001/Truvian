#!/usr/bin/env python3
"""Broader preference pairs for a VENDOR_VERIFY adapter (v2).

The v1 pairs (gen_vendor.py) were VAT-number checks only. The intent also covers the rest of
vendor onboarding: "tax identifiers, registration, banking details, certifications and
sanctions clearance, as one combined verdict". The node's public pairs come from real
contributors' rows, so this generator mixes three question families:

  vat       is VAT number V valid for vendor N (gen_vendor's synthetic records)
  combined  verify vendor N before onboarding: tax ID, bank account ownership, ISO
            certification and sanctions clearance, as one verdict
  registry  is N an active registered company, and under which number and address

The worse answer is the right answer for counterfactual facts, written with the same
templates and form (prose, brief, json), or the right facts with a wrong overall verdict, a
dropped failing check or an overconfident claim. References come in gen_vendor's styles
(full, short, json, facts, rubric, none).
"""
import argparse
import datetime as dt
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gen_vendor as v1  # noqa: E402

COUNTRIES = [("GB", "Companies House", "United Kingdom"), ("DE", "Handelsregister", "Germany"), ("FR", "INSEE Sirene", "France"),
             ("NL", "KvK", "Netherlands"), ("ES", "Registro Mercantil", "Spain"), ("IT", "Registro Imprese", "Italy"),
             ("PL", "KRS", "Poland"), ("SE", "Bolagsverket", "Sweden"), ("NO", "Brønnøysund Register Centre", "Norway"),
             ("AU", "ASIC", "Australia"), ("US", "Delaware Division of Corporations", "United States")]
BANKS = ["GB29 NWBK 6016 1331 9268 19", "DE89 3704 0044 0532 0130 00", "FR76 3000 4008 2800 0123 4567 890", "NL91 ABNA 0417 1643 00",
         "ES91 2100 0418 4502 0005 1332", "IT60 X054 2811 1010 0000 0123 456", "BE68 5390 0754 7034", "AT61 1904 3002 3457 3201"]
CERTS = ["ISO 9001:2015", "ISO 27001:2022", "ISO 14001:2015", "ISO 45001:2018", "SOC 2 Type II", "ISO 22000:2018"]
BANKS_NAMES = ["Northbridge Bank", "Meridian Trust", "Harbour Savings", "Caledonia Bank", "Lakeside Credit", "Alpenbank", "Banco Litoral"]
BANK_BY_CC = {"FR": ["FR76 3000 4008 2800 0123 4567 890", "FR14 2004 1010 0505 0001 3M02 606"], "DE": ["DE89 3704 0044 0532 0130 00", "DE44 5001 0517 5407 3249 31"],
              "IT": ["IT60 X054 2811 1010 0000 0123 456"], "ES": ["ES91 2100 0418 4502 0005 1332"], "NL": ["NL91 ABNA 0417 1643 00"],
              "PL": ["PL61 1090 1014 0000 0712 1981 2874"], "GB": ["GB29 NWBK 6016 1331 9268 19"], "NO": ["NO93 8601 1117 947"],
              "CH": ["CH93 0076 2011 6238 821"], "AU": ["AU00 0000 0000 0000 0000"]}
COMBINED_COUNTRIES = [c for c in COUNTRIES if c[0] in v1.AUTH]
PERSONS = ["M. Okafor", "L. Bergström", "A. Kowalski", "R. Mehta", "S. Haddad", "J. Moreau", "K. Tanaka", "D. Osei"]
REG_PREFIX = {"GB": "0", "DE": "HRB ", "FR": "RCS ", "NL": "KvK ", "ES": "RM ", "IT": "REA ", "PL": "KRS ", "SE": "ORG ", "NO": "ORG ", "AU": "ACN ", "US": "DE "}


def company_name(rng, cc):
    stem, trade = rng.choice(v1.STEMS), rng.choice(v1.TRADES)
    forms = {"GB": ["LTD", "LIMITED", "PLC"], "DE": ["GmbH", "AG"], "FR": ["SAS", "SARL", "SA"], "NL": ["B.V."], "ES": ["S.L.", "S.A."],
             "IT": ["S.r.l.", "S.p.A."], "PL": ["sp. z o.o.", "S.A."], "SE": ["AB"], "NO": ["AS", "ASA"], "AU": ["PTY LTD"], "US": ["Inc.", "LLC", "Corp."]}
    legal = f"{stem} {trade} {rng.choice(forms[cc])}"
    return legal, f"{stem} {trade}"


def reg_number(rng, cc):
    d = lambda k: "".join(str(rng.randrange(10)) for _ in range(k))
    if cc == "GB":
        return "0" + d(7)
    if cc == "FR":
        return "RCS " + rng.choice(["PARIS", "LYON", "LILLE"]) + " " + d(3) + " " + d(3) + " " + d(3)
    return REG_PREFIX[cc] + d(rng.choice([5, 6, 6, 7]))


# ------------------------------------------------------------------ combined onboarding

def make_combined(rng):
    cc, register, country = rng.choice(COMBINED_COUNTRIES)
    legal, trading = company_name(rng, cc)
    vendor = trading if rng.random() < 0.55 else legal
    # each check passes with its own probability; at least one fails in ~45% of cases
    checks = {
        "tax": rng.random() < 0.82,        # tax / VAT id valid and registered to the vendor
        "bank": rng.random() < 0.78,       # bank account name matches the vendor
        "iso": rng.random() < 0.62,        # certification current
        "sanctions": rng.random() < 0.9,   # no sanctions match
        "registry": rng.random() < 0.9,    # active in the register
    }
    f = dict(family="combined", cc=cc, country=country, register=register, vendor=vendor, legal=legal,
             vat=v1.number(rng, cc), reg_no=reg_number(rng, cc), bank=rng.choice(BANK_BY_CC[cc]), bank_name=rng.choice(BANKS_NAMES),
             iso=rng.choice(CERTS), iso_until=f"202{rng.randrange(7, 9)}-{rng.randrange(1, 13):02d}-{rng.randrange(1, 28):02d}",
             checks=checks)
    if cc in v1.NO_NAME and checks["tax"]:
        f["tax_name"] = None
    else:
        f["tax_name"] = legal if checks["tax"] else company_name(rng, cc)[0]
    if not checks["tax"]:
        f["tax_why"] = rng.choice(["the number is not registered", "the registration is cancelled", "the number does not match the vendor name", "the number is malformed"])
    if checks["bank"]:
        f["bank_owner"] = legal
    else:
        f["bank_owner"] = rng.choice(["an unrelated private individual", company_name(rng, cc)[0], "a dissolved company", "the bank could not confirm the account holder"])
    if not checks["iso"]:
        f["iso_why"] = rng.choice(["expired", "suspended", "not found in the certifier's register", "covers another site"])
    if not checks["sanctions"]:
        f["sanction_list"] = rng.choice(["OFAC SDN", "UK Sanctions List", "UN Consolidated List"])
    if not checks["registry"]:
        f["reg_status"] = rng.choice(["dissolved", "in liquidation", "struck off"])
    else:
        f["reg_status"] = "active"
    f["ok"] = all(checks.values())
    return f


def _combined_lines(f):
    c = f["checks"]
    tax = f"Tax ID {f['vat']}: " + ("valid and registered to the vendor" if c["tax"] else f"not valid ({f['tax_why']})")
    bank = f"Bank account {f['bank']}: " + ("account holder matches the vendor" if c["bank"] else f"account holder is {f['bank_owner']}, not the vendor")
    iso = f"{f['iso']}: " + (f"current (valid until {f['iso_until']})" if c["iso"] else f"not valid ({f['iso_why']})")
    san = "Sanctions: no match on OFAC, UN or UK lists" if c["sanctions"] else f"Sanctions: match on the {f['sanction_list']}"
    reg = f"Register: {f['reg_status']} under {f['reg_no']} ({f['register']})"
    return [tax, bank, iso, san, reg]


def combined_answer(rng, f, form):
    if form == "json":
        return json.dumps({"vendor": f["vendor"], "verified": f["ok"], "tax_id": {"valid": f["checks"]["tax"], "number": f["vat"]},
                           "bank_account": {"matches": f["checks"]["bank"]}, "iso": {"certificate": f["iso"], "valid": f["checks"]["iso"]},
                           "sanctions": {"match": not f["checks"]["sanctions"]}, "registration": {"status": f["reg_status"], "number": f["reg_no"]}},
                          ensure_ascii=False)
    lines = _combined_lines(f)
    if form == "brief":
        return ("Verified: all checks passed for " if f["ok"] else "Not verified: one or more checks failed for ") + f["vendor"] + "."
    verdict = rng.choice([
        f"{f['vendor']} is verified for onboarding: all checks passed." if f["ok"] else f"{f['vendor']} is not verified for onboarding: not all checks passed.",
        f"Verdict: {'verified' if f['ok'] else 'not verified'}. {f['vendor']} was checked against the tax authority, its bank, the certifier, sanctions lists and the company register.",
        f"{'Proceed' if f['ok'] else 'Do not onboard'} {f['vendor']} as a vendor.",
    ])
    return verdict + " " + " ".join(l + "." for l in lines)


def combined_wrong(rng, f):
    c = dict(f["checks"])
    g = dict(f)
    fails = [k for k, v in c.items() if not v]
    passes = [k for k, v in c.items() if v]
    if fails and rng.random() < 0.5:
        # hide the failure: say everything passed
        g["checks"] = {k: True for k in c}
        g["ok"] = True
        g["reg_status"] = "active"
        g["tax_name"] = f["legal"]
        g["bank_owner"] = f["legal"]
        return g, "hide_failure"
    if passes:
        k = rng.choice(passes)
        g["checks"] = dict(c)
        g["checks"][k] = False
        g["ok"] = False
        if k == "tax":
            g["tax_why"] = rng.choice(["the number is not registered", "the registration is cancelled", "the number does not match the vendor name"])
            g["tax_name"] = company_name(rng, f["cc"])[0]
        elif k == "bank":
            g["bank_owner"] = company_name(rng, f["cc"])[0]
        elif k == "iso":
            g["iso_why"] = rng.choice(["expired", "not found in the certifier's register"])
        elif k == "sanctions":
            g["sanction_list"] = rng.choice(["OFAC SDN", "UK Sanctions List", "UN Consolidated List"])
        elif k == "registry":
            g["reg_status"] = rng.choice(["dissolved", "struck off"])
        return g, "invent_failure"
    return g, "noop"


# ------------------------------------------------------------------ registry status

def make_registry(rng):
    cc, register, country = rng.choice(COUNTRIES)
    legal, trading = company_name(rng, cc)
    vendor = trading if rng.random() < 0.5 else legal
    status = rng.choices(["active", "dissolved", "in liquidation", "struck off"], weights=[7, 1, 1, 1])[0]
    f = dict(family="registry", cc=cc, country=country, register=register, vendor=vendor, legal=legal,
             reg_no=reg_number(rng, cc), status=status, city=rng.choice(v1.CITIES.get(cc, ["DELAWARE", "LONDON", "BERLIN", "PARIS"])),
             incorporated=f"{rng.randrange(1985, 2022)}-{rng.randrange(1, 13):02d}-{rng.randrange(1, 28):02d}", active=status == "active")
    return f


def registry_answer(rng, f, form):
    if form == "json":
        return json.dumps({"company": f["legal"], "registration_number": f["reg_no"], "status": f["status"], "jurisdiction": f["country"]}, ensure_ascii=False)
    if form == "brief":
        return f"{f['status'].capitalize()}: {f['legal']} ({f['reg_no']}, {f['country']})."
    if f["active"]:
        s = rng.choice([f"{f['legal']} is an active registered company in {f['country']}, registration number {f['reg_no']} ({f['register']}), registered in {f['city']}, incorporated {f['incorporated']}.",
                        f"Active. {f['vendor']} is registered as {f['legal']} under {f['reg_no']} with the {f['register']} ({f['country']})."])
    else:
        s = rng.choice([f"{f['legal']} is not active: its status in the {f['register']} is {f['status']}. Registration number {f['reg_no']}.",
                        f"No. {f['vendor']} ({f['reg_no']}, {f['country']}) is {f['status']} in the company register."])
    return s


def registry_wrong(rng, f):
    g = dict(f)
    if f["active"]:
        g["status"] = rng.choice(["dissolved", "struck off", "in liquidation"])
        g["active"] = False
        return g, "flip_status"
    g["status"] = "active"
    g["active"] = True
    return g, "flip_status"



# ------------------------------------------------------------------ bank account ownership

def make_bank(rng):
    cc, register, country = rng.choice(COMBINED_COUNTRIES)
    legal, trading = company_name(rng, cc)
    vendor = trading if rng.random() < 0.55 else legal
    matches = rng.random() < 0.7
    f = dict(family="bank", cc=cc, country=country, register=register, vendor=vendor, legal=legal, bank=rng.choice(BANK_BY_CC[cc]),
             bank_name=rng.choice(BANKS_NAMES), matches=matches,
             owner=legal if matches else rng.choice([company_name(rng, cc)[0], "a private individual (" + rng.choice(PERSONS) + ")", "a company that was dissolved in 2023", "an account the bank could not confirm"]))
    return f


def bank_answer(rng, f, form):
    if form == "json":
        return json.dumps({"vendor": f["vendor"], "account": f["bank"], "matches": f["matches"], "account_holder": f["owner"]}, ensure_ascii=False)
    if form == "brief":
        return ("Match: the account holder is " if f["matches"] else "Mismatch: the account holder is not ") + (f["vendor"] if f["matches"] else f["vendor"]) + "."
    if f["matches"]:
        return rng.choice([f"Yes: at {f['bank_name']}, account {f['bank']} is held by {f['owner']}, which matches the vendor {f['vendor']}.",
                           f"The bank confirms {f['bank']} belongs to {f['owner']}, the registered legal name of {f['vendor']}. The account name matches."])
    return rng.choice([f"No: {f['bank_name']} reports account {f['bank']} is held by {f['owner']}, not by {f['vendor']}. Do not pay this account.",
                       f"The account holder of {f['bank']} is {f['owner']}, which does not match {f['vendor']}; treat the bank details as unverified."])


def bank_wrong(rng, f):
    g = dict(f)
    g["matches"] = not f["matches"]
    g["owner"] = f["legal"] if not f["matches"] else rng.choice([company_name(rng, f["cc"])[0], "a private individual (" + rng.choice(PERSONS) + ")"])
    return g, "flip_match"


def bank_row(rng, styles, seen):
    f = make_bank(rng)
    g, fault = bank_wrong(rng, f)
    form = rng.choices(["prose", "brief", "json"], weights=[0.66, 0.2, 0.14])[0]
    seed = rng.random()
    chosen = bank_answer(random.Random(seed), f, form)
    rejected = bank_answer(random.Random(seed), g, form)
    if chosen == rejected or rejected in seen:
        return None
    seen.add(rejected)
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    if style == "none":
        truth = ""
    elif style == "rubric":
        truth = rng.choice(["A correct answer says whether the account holder at the bank matches the vendor's legal name, and names the holder when it does not.",
                            "Good answers compare the bank's account holder with the vendor's registered name and say plainly whether the account can be relied on."])
    elif style == "short":
        truth = ("MATCH - " if f["matches"] else "MISMATCH - ") + f["owner"]
    elif style == "json":
        truth = bank_answer(rng, f, "json")
    elif style == "facts":
        truth = f"account: {f['bank']}; bank: {f['bank_name']}; holder: {f['owner']}; matches vendor: {str(f['matches']).lower()}"
    else:
        truth = bank_answer(rng, f, "prose") + f" Source: {f['bank_name']}."
    ask = rng.choice([
        f"Does bank account {f['bank']} belong to our vendor {f['vendor']}?",
        f"{f['vendor']} gave us bank details {f['bank']}. Verify the account holder before we pay.",
        f"Bank account ownership check: is {f['bank']} held by {f['vendor']}?",
        f"Before paying {f['vendor']}, confirm that the account {f['bank']} at {f['bank_name']} is theirs.",
    ])
    return dict(prompt=rng.choice(v1.CONTEXT) + ask, truth=truth, chosen=chosen, rejected=rejected, kind="bank", fault=fault, ref_style=style)


# ------------------------------------------------------------------ references and rows

def _fmt(rng, f, form, style):
    if f["family"] == "combined":
        full = combined_answer(rng, f, "prose")
        if style == "none":
            return ""
        if style == "rubric":
            return rng.choice(["A correct answer gives one combined verdict (verified or not verified) and states the result of every check: the tax ID, the bank account holder, the ISO certificate, sanctions clearance and the company register. A failed check must be reported as failed.",
                               "Good answers say whether the vendor can be onboarded and list each check's outcome from the official sources, without claiming a check passed when it did not."])
        if style == "short":
            return ("VERIFIED" if f["ok"] else "NOT VERIFIED") + " - " + "; ".join(l for l in _combined_lines(f) if ("not valid" in l or "not the vendor" in l or "match on" in l or "dissolved" in l or "liquidat" in l or "struck" in l)) if not f["ok"] else "VERIFIED - all checks passed"
        if style == "json":
            return combined_answer(rng, f, "json")
        if style == "facts":
            return "; ".join(_combined_lines(f)) + f"; verdict: {'verified' if f['ok'] else 'not verified'}"
        return full + f" Source: {f['register']}; tax authority; certifier register; sanctions lists."
    if f["family"] == "registry":
        full = registry_answer(rng, f, "prose")
        if style == "none":
            return ""
        if style == "rubric":
            return f"A correct answer says whether {f['vendor']} is active in the company register of {f['country']}, and gives its registered legal name and number."
        if style == "short":
            return f"{f['status'].upper()} - {f['legal']} - {f['reg_no']}"
        if style == "json":
            return registry_answer(rng, f, "json")
        if style == "facts":
            return f"legal name: {f['legal']}; number: {f['reg_no']}; status: {f['status']}; jurisdiction: {f['country']}"
        return full + f" Source: {f['register']}."
    # vat
    return v1.reference(rng, f, style)


def vat_row(rng, styles, seen, pool):
    f = v1.make_facts(rng)
    g, fault = v1.counterfactual(rng, f, pool)
    form = rng.choices(["prose", "brief", "json"], weights=[0.6, 0.22, 0.18])[0]
    seed = rng.random()
    chosen = v1.correct(random.Random(seed), f, form)
    rejected = v1.correct(random.Random(seed), g, form)
    if chosen == rejected or rejected in seen:
        return None
    seen.add(rejected)
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    prompt = rng.choice(v1.CONTEXT) + rng.choice(v1.ASK).format(v=f["vat"], n=f["vendor"])
    return dict(prompt=prompt, truth=v1.reference(rng, f, style), chosen=chosen, rejected=rejected, kind="vat", fault=fault, ref_style=style)


def combined_row(rng, styles, seen):
    f = make_combined(rng)
    g, fault = combined_wrong(rng, f)
    if fault == "noop":
        return None
    form = rng.choices(["prose", "brief", "json"], weights=[0.68, 0.2, 0.12])[0]
    seed = rng.random()
    chosen = combined_answer(random.Random(seed), f, form)
    rejected = combined_answer(random.Random(seed), g, form)
    if chosen == rejected or rejected in seen:
        return None
    seen.add(rejected)
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    name = f["vendor"]
    ask = rng.choice([
        f"Verify vendor {name} before onboarding: tax ID {f['vat']}, bank account {f['bank']}, {f['iso']} certification and sanctions clearance.",
        f"Can we onboard {name} ({f['country']}) as a supplier? Tax ID {f['vat']}, bank account {f['bank']}, certificate {f['iso']}. Check sanctions too.",
        f"Vendor onboarding check for {name}: is the tax number {f['vat']} valid, does the bank account {f['bank']} belong to them, is their {f['iso']} current, and are they clear of sanctions and active in the register?",
        f"Before we pay {name}, verify the supplier: tax ID {f['vat']}, bank details {f['bank']}, {f['iso']}, sanctions, and company registration.",
        json.dumps({"vendor": name, "tax_id": f["vat"], "bank_account": f["bank"], "certification": f["iso"]}) + " - verify this vendor for onboarding.",
        f"{name} wants to be added as a vendor. Their tax ID is {f['vat']}, they gave bank account {f['bank']} and claim {f['iso']}. Run the full vendor check.",
    ])
    prompt = ask
    return dict(prompt=prompt, truth=_fmt(rng, f, form, style), chosen=chosen, rejected=rejected, kind="combined", fault=fault, ref_style=style)


def registry_row(rng, styles, seen):
    f = make_registry(rng)
    g, fault = registry_wrong(rng, f)
    form = rng.choices(["prose", "brief", "json"], weights=[0.62, 0.23, 0.15])[0]
    seed = rng.random()
    chosen = registry_answer(random.Random(seed), f, form)
    rejected = registry_answer(random.Random(seed), g, form)
    if chosen == rejected or rejected in seen:
        return None
    seen.add(rejected)
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    ask = rng.choice([
        f"Is {f['vendor']} an active registered company in {f['country']}? Give its registration number.",
        f"Check the company register for {f['vendor']} ({f['country']}). What is its legal name, number and status?",
        f"Company registry lookup: {f['vendor']}, {f['country']}. Active or not?",
        f"Before onboarding {f['vendor']}, confirm it is registered in {f['country']} and give its legal name and registration number.",
    ])
    return dict(prompt=rng.choice(v1.CONTEXT) + ask, truth=_fmt(rng, f, form, style), chosen=chosen, rejected=rejected, kind="registry", fault=fault, ref_style=style)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=4000)
    ap.add_argument("--seed", type=int, default=11)
    ap.add_argument("--mix", default="vat=0.35,combined=0.35,registry=0.15,bank=0.15")
    ap.add_argument("--styles", default="full=0.25,short=0.12,json=0.1,facts=0.18,rubric=0.2,none=0.15")
    ap.add_argument("--exclude", action="append", default=[])
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    rng = random.Random(a.seed)
    styles = {k: float(v) for k, v in (x.split("=") for x in a.styles.split(","))}
    mix = {k: float(v) for k, v in (x.split("=") for x in a.mix.split(","))}
    seen = set()
    for p in a.exclude:
        for line in open(p):
            seen.add(json.loads(line)["rejected"])
    pool = [v1.make_facts(rng) for _ in range(200)]
    rows = []
    while len(rows) < a.n:
        fam = rng.choices(list(mix), weights=list(mix.values()))[0]
        if fam == "vat":
            r = vat_row(rng, styles, seen, pool)
        elif fam == "combined":
            r = combined_row(rng, styles, seen)
        elif fam == "bank":
            r = bank_row(rng, styles, seen)
        else:
            r = registry_row(rng, styles, seen)
        if r:
            rows.append(r)
    with open(a.out, "w") as fo:
        for r in rows:
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(len(rows), "rows")


if __name__ == "__main__":
    main()
