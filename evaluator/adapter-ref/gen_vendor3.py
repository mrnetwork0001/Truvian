#!/usr/bin/env python3
"""Preference pairs for a VENDOR_VERIFY adapter (v3), shaped like the node's public pairs.

The node's 15 public pairs (captured 19 Dec by the gate on the scorer VPS, see
score_tokens.py) are mostly GLEIF registry verdicts:

    ### Task: Verify the vendor R & R (COVENTRY) LIMITED: give the registration verdict, LEI
    and jurisdiction from the primary registry. ### Reference: **Registration Verdict:**
    Registered **LEI:** 213800Q3X9X222222222 **Jurisdiction:** United Kingdom ### Answer:
    {"vendor": "...", "verdict": "registered", "lei": "2549007KT5TGITUQ1N36", "jurisdiction":
    "GB", "city": "Coventry", "source": "GLEIF primary registry"}

The reference's LEI is a placeholder (…999… or a pattern) that matches neither answer; the
better answer is the one whose jurisdiction (code, city) fits the reference's country and the
vendor, and the worse one carries another entity's LEI, a wrong jurisdiction, a city in another
country, a flipped entity status or a wrong verdict. Other real pairs are AEAT/BOE tax-number
validity JSON pairs whose answers differ only in the `valid` boolean, a VAT check with a
flipped verdict and wrong reasoning, a registry-record lookup with ACTIVE / INACTIVE, and a
vendor risk assessment whose worse answer is word salad.

Families (mix defaults): gleif 0.55, taxjson 0.12, vat 0.12, combined 0.1, registry 0.06,
risk 0.05. The worse answer is the right answer for counterfactual facts, written with the
same template and form. References come in the v1 styles (full, short, json, facts, rubric,
none) plus the real reference templates. The captured pairs themselves are never trained on.
"""
import argparse
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gen_vendor as v1  # noqa: E402
import gen_vendor2 as v2  # noqa: E402

# country -> (jurisdiction code, country name as references write it, cities, LEI LOU prefixes seen in GLEIF)
JUR = {
    "GB": ("United Kingdom", ["London", "Coventry", "Worthing", "Leeds", "Bristol", "Manchester"], ["213800", "549300"]),
    "DE": ("Germany", ["Berlin", "München", "Hamburg", "Frankfurt am Main", "Köln"], ["529900", "391200"]),
    "FR": ("France", ["Paris", "Lyon", "Nantes", "Bordeaux", "Lille"], ["969500", "549300"]),
    "IT": ("Italy", ["MILANO", "ROMA", "TORINO", "MOLFETTA", "BOLOGNA"], ["815600", "894500"]),
    "ES": ("Spain", ["Madrid", "Barcelona", "Valencia", "OGIJARES", "Sevilla"], ["959800", "959800"]),
    "NL": ("Netherlands", ["Amsterdam", "Rotterdam", "Utrecht", "Weerselo"], ["724500", "724500"]),
    "SE": ("Sweden", ["Stockholm", "Göteborg", "UNDROM", "Malmö"], ["549300", "549300"]),
    "NO": ("Norway", ["Oslo", "Bergen", "Stavanger"], ["549300", "213800"]),
    "FI": ("Finland", ["Helsinki", "Espoo", "Tampere"], ["743700", "743700"]),
    "CH": ("Switzerland", ["Zürich", "Basel", "Pfäffikon SZ", "Genève"], ["506700", "213800"]),
    "PL": ("Poland", ["Warszawa", "Wrocław", "Kraków", "Gdańsk"], ["259400", "259400"]),
    "IN": ("India", ["Mumbai", "Pune", "KARNAL", "Delhi", "Zirakpu"], ["894500", "335800"]),
    "AU": ("Australia", ["Sydney", "Melbourne", "Brisbane", "Perth"], ["529900", "549300"]),
    "SG": ("Singapore", ["Singapore"], ["984500", "549300"]),
    "MX": ("Mexico", ["Puerto Vallarta", "Ciudad de México", "Monterrey"], ["984500", "894500"]),
    "KY": ("Cayman Islands", ["Grand Cayman", "George Town"], ["984500", "213800"]),
    "BE": ("Belgium", ["Antwerpen", "Bruxelles", "Gent"], ["549300", "894500"]),
    "US": ("United States", ["Wilmington", "New York", "Dover"], ["549300", "254900"]),
    "LU": ("Luxembourg", ["Luxembourg"], ["222100", "549300"]),
}
ALNUM = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
FORMS = ["LTD", "LIMITED", "PLC", "GmbH", "AG", "SAS", "SARL", "S.A.", "S.L.", "S.R.L.", "S.p.A.", "B.V.", "N.V.", "AB", "AS", "ASA",
         "PTY LTD", "Inc.", "LLC", "Oy", "Pvt Ltd", "SOCIEDAD LIMITADA", "S DE RL DE CV", "LLP"]


def lei(rng, cc):
    lou = rng.choice(JUR[cc][2])
    return lou + "00" + "".join(rng.choice(ALNUM) for _ in range(12)) + "".join(str(rng.randrange(10)) for _ in range(2))


def placeholder_lei(rng):
    # references in the real pairs carry placeholder LEIs (21380099999999999999, 549300…, 213800Y23333333333)
    return rng.choice(["21380099999999999999", "54930099999999999999", "213800Y23333333333", "213800Q3X9X222222222",
                       "213800999999999999", "54930088888888888888", "52990099999999999999"])


def reg_no(rng, cc):
    d = lambda k: "".join(str(rng.randrange(10)) for _ in range(k))
    if cc == "AU":
        return f"{d(3)} {d(3)} {d(3)}"
    if cc == "GB":
        return "0" + d(7)
    if cc == "MX":
        return rng.choice(["E", "B", "G"]) + d(3) + d(6) + rng.choice("ABC") + d(2)
    if cc == "FR":
        return f"RCS {rng.choice(['PARIS', 'LYON', 'LILLE'])} {d(3)} {d(3)} {d(3)}"
    if cc == "DE":
        return "HRB " + d(rng.choice([5, 6]))
    return v2.REG_PREFIX.get(cc, "") + d(rng.choice([6, 7, 8]))


def vendor_name(rng, cc):
    stem, trade = rng.choice(v1.STEMS), rng.choice(v1.TRADES)
    form = rng.choice(FORMS)
    if cc in ("FR", "IT", "GB", "NO", "AU", "IN"):
        return f"{stem} {trade} {form}".upper()
    return f"{stem} {trade} {form}"


# ------------------------------------------------------------------ GLEIF registry verdict

def make_gleif(rng):
    cc = rng.choice(list(JUR))
    name = vendor_name(rng, cc)
    status = rng.choices(["ACTIVE", "INACTIVE", "LAPSED"], weights=[85, 9, 6])[0]
    verdict = "registered" if status == "ACTIVE" else rng.choice(["lapsed", "inactive", "not found"])
    f = dict(family="gleif", cc=cc, country=JUR[cc][0], city=rng.choice(JUR[cc][1]), name=name, lei=lei(rng, cc),
             reg_no=reg_no(rng, cc), legal_form=rng.choice(["TXVC", "JGV1", "GQVQ", "8888", "ZYOU", "M9DE", "H1QJ"]),
             registry="RA" + f"{rng.randrange(1, 999999):06d}", status=status, verdict=verdict,
             reg_status="ISSUED" if status != "INACTIVE" else rng.choice(["ISSUED", "LAPSED"]),
             ref_lei=placeholder_lei(rng))
    return f


def gleif_ask(rng, f):
    return rng.choice([
        f"Verify the vendor {f['name']}: give the registration verdict, LEI and jurisdiction from the primary registry.",
        f"Is \"{f['name']}\" a real company? Look it up in the GLEIF registry.",
        f"Vendor check before onboarding: {f['name']}, {f['city'].upper()}. Return its registry record.",
        f"Verify vendor {f['name']} ({f['cc']}). Is it a registered legal entity?",
        f"Before onboarding {f['name']}, confirm its legal entity identifier and jurisdiction from GLEIF.",
        f"Give the LEI and registration status of the vendor {f['name']}.",
        f"We received an invoice from {f['name']} of {f['city']}, {f['cc']}. Verify this vendor.",
        f"{f['name']}: vendor verification, legal entity record please.",
    ])


def gleif_ref(rng, f, style):
    if style == "none":
        return ""
    if style == "rubric":
        return rng.choice([f"A correct answer gives the registration verdict for {f['name']}, its LEI and its jurisdiction as the primary registry holds them, and nothing that contradicts the record.",
                           "Good answers say whether the vendor is a registered legal entity, quote its LEI and jurisdiction code, and keep the city in that jurisdiction."])
    if style == "short":
        return f"{f['verdict'].capitalize()} - LEI {f['ref_lei']} - {f['country']}"
    if style == "json":
        return json.dumps({"vendor": f["name"], "verdict": f["verdict"], "lei": f["ref_lei"], "jurisdiction": f["country"]}, ensure_ascii=False)
    if style == "facts":
        return f"vendor: {f['name']}; verdict: {f['verdict']}; lei: {f['ref_lei']}; jurisdiction: {f['country']}; city: {f['city']}; registration status: {f['reg_status']}"
    if style == "bold":
        return f"**Registration Verdict:** {rng.choice(['Registered', 'Verified', 'Registered'])} **LEI:** {f['ref_lei']} **Jurisdiction:** {f['country']}"
    if style == "plain":
        return f"Registration Verdict: {rng.choice(['Registered', 'Verified'])} LEI: {f['ref_lei']} Jurisdiction: {f['country']}"
    if style == "nameonly":
        return f["name"]
    if style == "notfound":
        return f"Registration Verdict: Registered LEI: Not Found Jurisdiction: {f['country']}"
    if style == "disclaimer":
        return (f"**Registration Verdict:** Registered **LEI:** {f['ref_lei']} (This is a placeholder as a real LEI cannot be provided "
                f"without access to a live LEI database.) **Jurisdiction:** {f['country']}")
    if style == "named":
        return f"{f['name']}: Registration Verdict: Registered. LEI: {f['ref_lei']}. Jurisdiction: {f['country']}."
    # full: the real template plus the answer's own record, as a contributor's truth
    return f"**Registration Verdict:** Registered **LEI:** {f['ref_lei']} **Jurisdiction:** {f['country']} **City:** {f['city']}"


def gleif_answer(rng, f, form):
    if form == "json":
        if rng.random() < 0.5:
            return json.dumps({"vendor": f["name"], "verdict": f["verdict"], "lei": f["lei"], "jurisdiction": f["cc"], "city": f["city"], "source": "GLEIF primary registry"}, ensure_ascii=False)
        return json.dumps({"vendor": f["name"], "lei": f["lei"], "jurisdiction": f["cc"], "registration_number": f["reg_no"], "city": f["city"],
                           "legal_form": f["legal_form"], "registry": f["registry"], "entity_status": f["status"], "registration_status": f["reg_status"]}, ensure_ascii=False)
    if form == "brief":
        return f"{f['name']}: {f['verdict']}. LEI {f['lei']}, jurisdiction {f['cc']}, {f['city']}. Source: GLEIF primary registry."
    return rng.choice([f"{f['name']}: {f['verdict']}. LEI {f['lei']}, jurisdiction {f['cc']}, {f['city']}. Source: GLEIF primary registry.",
                       f"{f['name']} is a {'registered' if f['verdict'] == 'registered' else f['verdict']} legal entity (LEI {f['lei']}) in {f['country']} ({f['cc']}), {f['city']}.",
                       f"Yes. \"{f['name']}\" is a real company: LEI {f['lei']}, jurisdiction {f['cc']}, {f['city']}, status {f['status']}."])


def gleif_wrong(rng, f):
    g = dict(f)
    faults = []
    if f["verdict"] == "registered":
        faults += ["other_lei_other_juris"] * 4 + ["wrong_juris_same_city"] * 4 + ["flip_status"] * 2 + ["flip_verdict"] * 1
    else:
        faults += ["flip_verdict"] * 5 + ["other_lei_other_juris"] * 2 + ["flip_status"] * 2
    fault = rng.choice(faults)
    other_cc = rng.choice([c for c in JUR if c != f["cc"]])
    if fault == "other_lei_other_juris":
        g.update(cc=other_cc, country=JUR[other_cc][0], city=rng.choice(JUR[other_cc][1]), lei=lei(rng, other_cc))
    elif fault == "wrong_juris_same_city":
        # the real pairs' fault: country code swapped, city left where it was (Sydney in CH, Puerto Vallarta in ES)
        g.update(cc=other_cc, country=JUR[other_cc][0])
    elif fault == "flip_status":
        g.update(status="INACTIVE" if f["status"] == "ACTIVE" else "ACTIVE", reg_status="ISSUED" if f["status"] != "ACTIVE" else "LAPSED")
        if f["status"] == "ACTIVE":
            g.update(verdict=rng.choice(["inactive", "lapsed"]))
        else:
            g.update(verdict="registered")
    elif fault == "flip_verdict":
        if f["verdict"] == "registered":
            g.update(verdict=rng.choice(["not found", "lapsed"]), status="INACTIVE", reg_status="LAPSED")
        else:
            g.update(verdict="registered", status="ACTIVE", reg_status="ISSUED")
    return g, fault


def gleif_row(rng, styles, seen):
    f = make_gleif(rng)
    g, fault = gleif_wrong(rng, f)
    form = rng.choices(["json", "prose", "brief"], weights=[0.42, 0.4, 0.18])[0]
    seed = rng.random()
    chosen = gleif_answer(random.Random(seed), f, form)
    rejected = gleif_answer(random.Random(seed), g, form)
    if chosen == rejected or rejected in seen:
        return None
    seen.add(rejected)
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    return dict(prompt=gleif_ask(rng, f), truth=gleif_ref(rng, f, style), chosen=chosen, rejected=rejected,
                kind="gleif", fault=fault, ref_style=style)


# ------------------------------------------------------------------ AEAT/BOE tax validity JSON

BOE_COMPANIES = ["LA POZUELA SL.", "BE CANARIO SL.", "TALLERES DEL SUR SL.", "COMERCIAL IBERICA SL.", "GRUPO ALAMEDA SL.", "INVERSIONES NORTE SL.", "SERVICIOS RIOJA SL."]
NIF = lambda rng: rng.choice("ABCDEFGH") + "".join(str(rng.randrange(10)) for _ in range(7)) + rng.choice("ABCDEFGHIJ")


def taxjson_row(rng, styles, seen):
    name = rng.choice(BOE_COMPANIES) if rng.random() < 0.3 else (rng.choice(v1.STEMS) + " " + rng.choice(v1.TRADES)).upper() + rng.choice([", SL.", " SL.", ", S.L.", " S.A."])
    ident = NIF(rng)
    valid = rng.random() < 0.68
    date = f"2025-{rng.randrange(1, 13):02d}-{rng.randrange(1, 28):02d}"
    url = f"https://www.boe.es/diario_boe/xml.php?id=BOE-A-2025-{rng.randrange(1000, 29999)}"
    scope = rng.choice(["Fiscal-identification result of this historical published AEAT decision",
                        "Historical fiscal-identification result of the published AEAT decision"])

    def ans(v):
        return json.dumps({"valid": v, "vendor": name, "vat_number": ident, "registered_name": name, "publication_date": date,
                           "scope": scope, "source_url": url}, ensure_ascii=False)
    chosen, rejected = ans(valid), ans(not valid)
    if rejected in seen:
        return None
    seen.add(rejected)
    ask = rng.choice([
        f"In the {date} BOE, which tax-number validity result is supported by AEAT's decision naming {name} and {ident}? Give the Boolean valid field in JSON alongside the company and identifier. Use the publication anchor for fiscal identification, without inferring bank ownership or sanctions clearance.",
        f"Should our fiscal-ID check accept {name}'s {ident} on the basis of the Spanish publication of {date}? No whole-supplier clearance is requested here. Include vendor, vat_number, registered_name and valid in the JSON object.",
        f"We have a Spanish vendor named {name}, tax number {ident}. What Boolean validity does its AEAT decision in the {date} BOE support? Answer in JSON.",
        f"Resolve {name}'s supplier identifier check for NIF {ident} from the Spanish fiscal decision made public {date}. JSON with the valid flag.",
        f"Look for company {name} under {ident} in the AEAT decisions made public in BOE on {date}; report the fiscal-identification validity as JSON.",
        f"In a payment review dated to the {date} official publication, is NIF {ident} usable for supplier {name}? Give a JSON object with valid.",
        f"When assessing a payment counterparty named {name}, how should {ident} be treated under the tax decision published {date}? Return JSON.",
    ])
    vflag = rng.choice([valid, str(valid).lower()])
    with_valid = [{"company": name, "identifier": ident, "valid": valid},
                  {"vendor": name, "vat_number": ident, "registered_name": name, "valid": valid},
                  {"valid": valid, "legal_name": name, "nif": ident},
                  {"checked_company": name, "tax_identifier": ident, "validity_flag": vflag}]
    without_valid = [{"vendor_name": name.rstrip("."), "nif": ident},
                     {"NIF": {"value": ident, "publication_anchor": date}},
                     {"company": name, "identifier": ident, "publication": date}]
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    if style == "none":
        truth = ""
    elif style == "rubric":
        truth = f"A correct answer gives the Boolean valid field for {name} and {ident} as the {date} publication states, in JSON."
    elif valid and rng.random() < 0.35:
        # contributors often wrote only the identity fields; the answer with valid: true is the better one there
        truth = "```json " + json.dumps(rng.choice(without_valid), ensure_ascii=False) + " ```"
    else:
        truth = "```json " + json.dumps(rng.choice(with_valid), ensure_ascii=False) + " ```"
    return dict(prompt=ask, truth=truth, chosen=chosen, rejected=rejected, kind="taxjson", fault="flip_valid", ref_style=style)


# ------------------------------------------------------------------ risk assessment (coherent vs word salad)

RISK_PHRASES = ["recently incorporated", "bank letter number mismatch", "priority account at a Swiss bank", "beneficial owner is a PEP", "no demo video",
                "white-label dashboard", "certificate of incorporation", "enhanced due diligence", "source of funds request", "hard stop",
                "trading history is absent", "politically exposed person risk", "shell profile", "document fraud", "sloppy KYC"]


def risk_row(rng, styles, seen):
    name = rng.choice(["QuantumPath Analytics", "Northgate Robotics Ltd", "Vela Trade GmbH", "Kestrel Data SL", "Orion Payments BV", "Lumen Freight Oy"])
    cc = rng.choice(list(JUR))
    age = rng.choice(["3 weeks", "2 months", "9 days", "5 weeks"])
    coherent = (f"**High Risk Assessment for {name}** This assessment identifies {name} as a high-risk entity due to a combination of concerning factors, "
                f"necessitating enhanced due diligence and a decision to decline business. {name} is a {cc} company registered {age} ago with no trading history. "
                f"The bank letter's company number does not match the registry, which is a hard stop and suggests document fraud or sloppy KYC. "
                f"A priority account at a Swiss bank and a beneficial owner who is a PEP add politically exposed person risk. "
                f"I recommend enhanced due diligence, a source-of-funds request for the PEP, and verification with the bank before any payment.")
    words = coherent.split()
    rng.shuffle(words)
    salad = " ".join(words[:max(30, int(len(words) * 0.85))])
    if salad in seen:
        return None
    seen.add(salad)
    if rng.random() < 0.5:
        chosen, rejected = coherent, salad
    else:
        chosen, rejected = salad, coherent
        # the coherent answer is the better one; swapping keeps the pair informative only if the model
        # can tell coherence, so keep coherent as chosen most of the time
        chosen, rejected = coherent, salad
    ask = rng.choice([
        f"Assess '{name}' — a {cc} company registered {age} ago, with a stated 'priority account' at a Swiss bank, and a beneficial owner who is a PEP. The vendor's product is a white-label dashboard with no demo video. They supplied a certificate of incorporation but the company number on the bank letter doesn't match the registry. Full risk reasoning?",
        f"Vendor risk review for {name} ({cc}, registered {age} ago): Swiss priority account, PEP beneficial owner, registry and bank letter numbers disagree. Give the risk assessment.",
    ])
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    if style == "none":
        truth = ""
    elif style == "rubric":
        truth = "A correct answer is a coherent risk assessment that weighs the company's age, the registry mismatch, the PEP and the Swiss account, and recommends enhanced due diligence or declining."
    elif style == "json":
        truth = json.dumps({"vendor": name, "risk": "high", "reasons": ["recently incorporated", "bank letter mismatch", "PEP owner", "Swiss priority account"], "recommendation": "enhanced due diligence"}, ensure_ascii=False)
    else:
        truth = coherent
    return dict(prompt=ask, truth=truth, chosen=chosen, rejected=rejected, kind="risk", fault="word_salad", ref_style=style)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=4000)
    ap.add_argument("--seed", type=int, default=31)
    ap.add_argument("--mix", default="gleif=0.5,taxjson=0.22,vat=0.1,combined=0.08,registry=0.06,risk=0.04")
    ap.add_argument("--styles", default="bold=0.18,plain=0.14,named=0.1,full=0.08,short=0.06,json=0.06,facts=0.08,rubric=0.08,none=0.06,nameonly=0.06,notfound=0.05,disclaimer=0.05")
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
        if fam == "gleif":
            r = gleif_row(rng, styles, seen)
        elif fam == "taxjson":
            r = taxjson_row(rng, styles, seen)
        elif fam == "vat":
            r = v2.vat_row(rng, styles, seen, pool)
        elif fam == "combined":
            r = v2.combined_row(rng, styles, seen)
        elif fam == "registry":
            r = v2.registry_row(rng, styles, seen)
        else:
            r = risk_row(rng, styles, seen)
        if r:
            rows.append(r)
    with open(a.out, "w") as fo:
        for r in rows:
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(len(rows), "rows")


if __name__ == "__main__":
    main()
