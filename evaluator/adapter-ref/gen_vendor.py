#!/usr/bin/env python3
"""Preference pairs for a VENDOR_VERIFY adapter on the reference-judging foundation.

A question gives a vendor name and a VAT (or business tax) number and asks whether the number is
valid for that vendor. The facts are synthetic records (made-up companies, numbers in each
country's format; French numbers carry the real check key) for ten authorities: EU VIES for EU
states, HMRC for GB, Brønnøysund for NO, the Swiss UID register and the Australian ABN Lookup.
Cases: valid and registered to the vendor; valid but registered to another company; valid with
the name withheld (VIES does not disclose names for DE and ES); deregistered; malformed (wrong
length or check key); not issued.

The worse answer is mostly the right answer for counterfactual facts (status flipped, another
company's name, the wrong authority, a name match claimed or denied wrongly, a name invented
where the authority discloses none, the wrong reason for invalidity), rendered with the same
templates so the two answers differ in substance rather than style. References come in the
same styles as gen_sanctions.py (full, short, json, facts, rubric, none).
"""
import argparse
import json
import random

AUTH = {
    "FR": ("EU VIES (FR VAT database via the European Commission)", "https://ec.europa.eu/taxation_customs/vies/"),
    "DE": ("EU VIES (Bundeszentralamt für Steuern)", "https://ec.europa.eu/taxation_customs/vies/"),
    "IT": ("EU VIES (Agenzia delle Entrate)", "https://ec.europa.eu/taxation_customs/vies/"),
    "ES": ("EU VIES (Agencia Tributaria)", "https://ec.europa.eu/taxation_customs/vies/"),
    "NL": ("EU VIES (Belastingdienst)", "https://ec.europa.eu/taxation_customs/vies/"),
    "PL": ("EU VIES (Krajowa Administracja Skarbowa)", "https://ec.europa.eu/taxation_customs/vies/"),
    "GB": ("HMRC Check a UK VAT number", "https://www.tax.service.gov.uk/check-vat-number"),
    "NO": ("Brønnøysund Register Centre (VAT register)", "https://data.brreg.no/enhetsregisteret/"),
    "CH": ("Swiss UID register (FTA)", "https://www.uid.admin.ch/"),
    "AU": ("ABN Lookup (Australian Business Register)", "https://abr.business.gov.au/"),
}
NO_NAME = {"DE", "ES"}
FORMS = {"FR": ["SAS", "SARL", "SA", "EURL"], "DE": ["GmbH", "AG", "KG"], "IT": ["S.r.l.", "S.p.A."], "ES": ["S.L.", "S.A."],
         "NL": ["B.V.", "N.V."], "PL": ["sp. z o.o.", "S.A."], "GB": ["LTD", "LIMITED", "PLC"], "NO": ["AS", "ASA"],
         "CH": ["AG", "GmbH", "SA"], "AU": ["PTY LTD", "PTY. LTD."]}
CITIES = {"FR": ["LYON", "NANTES", "LILLE", "BORDEAUX", "RENNES"], "DE": ["Köln", "Leipzig", "Bremen", "Mainz"],
          "IT": ["MILANO", "TORINO", "BOLOGNA", "PADOVA"], "ES": ["Valencia", "Sevilla", "Bilbao", "Zaragoza"],
          "NL": ["Utrecht", "Eindhoven", "Groningen", "Leiden"], "PL": ["Kraków", "Gdańsk", "Poznań", "Łódź"],
          "GB": ["LEEDS", "BRISTOL", "GLASGOW", "CARDIFF"], "NO": ["BERGEN", "STAVANGER", "TROMSØ", "DRAMMEN"],
          "CH": ["Zürich", "Basel", "Lausanne", "Luzern"], "AU": ["MELBOURNE", "BRISBANE", "PERTH", "ADELAIDE"]}
STEMS = ["Atelier Nord", "Blue Harbour", "Cobalt", "Delta Pack", "Elmstead", "Fjordlys", "Granite", "Helix", "Ironleaf",
         "Juniper", "Kestrel", "Lumière", "Marlow", "Nordkap", "Orchard", "Pioneer", "Quartz", "Riverside", "Solano", "Tessera",
         "Umbra", "Vantage", "Westbrook", "Yarrow", "Zephyr", "Albion", "Bellwood", "Castel", "Dunmore", "Everest"]
TRADES = ["Logistics", "Packaging", "Consulting", "Textiles", "Foods", "Engineering", "Software", "Printing", "Cleaning", "Marine",
          "Medical", "Interiors", "Freight", "Analytics", "Electrical"]
CONTEXT = ["", "", "A new supplier sent its first invoice. ", "Our AP team is onboarding a vendor. ",
           "A marketplace seller listed this number on its storefront. ", "Before we pay this invoice, ",
           "Procurement asked us to check master data. ", "An agent wants to pay a vendor on our behalf. "]
ASK = ["Is VAT number {v} valid for {n}?", "Verify the vendor {n} with VAT number {v}.", "Can we rely on {v} as the VAT number of {n}?",
       "Check that {v} is a valid, active VAT registration and that it belongs to {n}.", "{n} gave us {v}. Is it valid? Give the registered name if disclosed.",
       "Vendor verification: name {n}, VAT {v}.", "{{\"vendor\": \"{n}\", \"vat_number\": \"{v}\"}} - valid?"]


def number(rng, cc):
    d = lambda k: "".join(str(rng.randrange(10)) for _ in range(k))
    if cc == "FR":
        siren = rng.randrange(300000000, 999999999)
        return f"FR{(12 + 3 * (siren % 97)) % 97:02d}{siren}"
    return {"DE": lambda: "DE" + d(9), "IT": lambda: "IT" + d(11), "ES": lambda: "ESB" + d(8), "NL": lambda: f"NL{d(9)}B01",
            "PL": lambda: "PL" + d(10), "GB": lambda: "GB" + d(9), "NO": lambda: f"NO{d(9)}MVA", "CH": lambda: f"CHE-{d(3)}.{d(3)}.{d(3)} MWST",
            "AU": lambda: f"ABN {d(2)} {d(3)} {d(3)} {d(3)}"}[cc]()


def malformed(rng, v):
    if v.startswith("FR"):
        return f"FR{(int(v[2:4]) + rng.randrange(1, 9)) % 97:02d}{v[4:]}"
    digits = [i for i, c in enumerate(v) if c.isdigit()]
    i = rng.choice(digits)
    return v[:i] + v[i + 1:] if rng.random() < 0.5 else v[:i] + str(rng.randrange(10)) + v[i:]


def company(rng, cc):
    stem, trade, form = rng.choice(STEMS), rng.choice(TRADES), rng.choice(FORMS[cc])
    legal = f"{stem} {trade} {form}"
    legal = legal.upper() if cc in ("FR", "IT", "GB", "NO", "AU") else legal
    if cc == "FR" and rng.random() < 0.5:
        legal = f"{form} {stem} {trade}".upper()
    return legal, f"{stem} {trade}"


def make_facts(rng):
    cc = rng.choice(list(AUTH))
    legal, trading = company(rng, cc)
    v = number(rng, cc)
    case = rng.choices(["valid", "other_company", "deregistered", "malformed", "not_issued"], weights=[5, 2, 1.3, 1.2, 1])[0]
    vendor = trading if rng.random() < 0.6 else legal
    f = dict(cc=cc, vendor=vendor, vat=v, authority=AUTH[cc][0], source=AUTH[cc][1], case=case,
             valid=case in ("valid", "other_company"), registered_name=legal, city=rng.choice(CITIES[cc]),
             name_match="same", until=None)
    if case == "other_company":
        other, _ = company(rng, cc)
        f["registered_name"], f["name_match"] = other, "different"
    elif case == "deregistered":
        f["until"] = f"20{rng.randrange(18, 26)}-{rng.randrange(1, 13):02d}-{rng.randrange(1, 28):02d}"
    elif case == "malformed":
        f["vat"] = malformed(rng, v)
    if f["valid"] and cc in NO_NAME:
        f["registered_name"], f["name_match"] = None, "undisclosed"
    if not f["valid"]:
        f["name_match"] = None
    return f


def why(f):
    return {"deregistered": f"the registration was cancelled on {f['until']}", "malformed": "the number is not in a valid format (wrong length or check digits)",
            "not_issued": "no registration exists for this number"}.get(f["case"], "")


def correct(rng, f, form):
    v, n, a = f["vat"], f["vendor"], f["authority"]
    if form == "json":
        return json.dumps({"vendor": n, "vat_number": v, "valid": f["valid"], "registered_name": f["registered_name"],
                           "name_match": f["name_match"], "source": a.split(" (")[0]}, ensure_ascii=False)
    if f["valid"]:
        if f["name_match"] == "same":
            s = rng.choice([f"Valid: {v} is confirmed by {a}, registered to {f['registered_name']}, {f['city']}. The name matches {n}.",
                            f"{v} is an active VAT registration ({a}) for {f['registered_name']}, which is {n}.",
                            f"Yes. {a} confirms {v} as valid; registered name {f['registered_name']}."])
        elif f["name_match"] == "different":
            s = rng.choice([f"The number {v} is valid, but {a} registers it to {f['registered_name']}, not {n}. Do not rely on it for this vendor.",
                            f"{v} is a live registration belonging to {f['registered_name']}; it does not match {n}, so treat the vendor as unverified."])
        else:
            s = rng.choice([f"Valid: {a} confirms {v} is active. The authority does not disclose the registered name, so the name cannot be compared.",
                            f"{v} is a valid VAT number per {a}; no name is returned for this country, so only the number is verified."])
    else:
        s = rng.choice([f"Not valid: {a} reports {v} as invalid because {why(f)}.", f"{v} is not a valid VAT registration ({a}): {why(f)}.",
                        f"No. {why(f).capitalize()} ({a}), so {n} cannot be verified with {v}."])
    if form == "brief":
        return s.split(". ")[0].rstrip(".") + "."
    return s


def counterfactual(rng, f, pool):
    g = dict(f)
    if f["valid"]:
        opts = {"flip_invalid": 3, "wrong_name": 2, "wrong_authority": 1.5}
        if f["name_match"] == "different":
            opts["claims_match"] = 4
        if f["name_match"] == "same":
            opts["false_mismatch"] = 2
        if f["name_match"] == "undisclosed":
            opts["invented_name"] = 3
    else:
        opts = {"flip_valid": 4, "wrong_reason": 2, "wrong_authority": 1}
    fault = rng.choices(list(opts), weights=list(opts.values()))[0]
    other = rng.choice(pool)
    if fault == "flip_invalid":
        g.update(valid=False, case=rng.choice(["deregistered", "not_issued"]), until="2024-06-30", name_match=None)
    elif fault == "flip_valid":
        g.update(valid=True, case="valid", name_match="same" if f["cc"] not in NO_NAME else "undisclosed",
                 registered_name=None if f["cc"] in NO_NAME else company(rng, f["cc"])[0])
    elif fault == "wrong_name":
        g.update(registered_name=other["registered_name"] or company(rng, f["cc"])[0], name_match="same")
    elif fault == "wrong_authority":
        g.update(authority=rng.choice([x for c, (x, _) in AUTH.items() if x != f["authority"] and c != f["cc"]]))
    elif fault == "claims_match":
        g.update(name_match="same", registered_name=f["registered_name"])
    elif fault == "false_mismatch":
        g.update(name_match="different")
    elif fault == "invented_name":
        g.update(name_match="same", registered_name=company(rng, f["cc"])[0])
    elif fault == "wrong_reason":
        g.update(case=rng.choice([c for c in ("deregistered", "malformed", "not_issued") if c != f["case"]]), until="2023-03-31")
    return g, fault


def reference(rng, f, style):
    v, n, a = f["vat"], f["vendor"], f["authority"]
    if style == "none":
        return ""
    if style == "rubric":
        return rng.choice([f"A correct answer says whether {v} is a valid, active registration according to the tax authority, and whether it belongs to {n}; it gives the registered name only if the authority discloses it.",
                           "Good answers check the number with the official authority, give the valid / not valid verdict with the reason, and compare the registered name with the vendor without inventing one."])
    if style == "short":
        return ("VALID" if f["valid"] else "NOT VALID") + (f" - registered to {f['registered_name']}" if f["registered_name"] and f["valid"] else "")
    if style == "json":
        return json.dumps({"valid": f["valid"], "registered_name": f["registered_name"], "name_match": f["name_match"]}, ensure_ascii=False)
    if style == "facts":
        return "; ".join(x for x in [f"number: {v}", f"status: {'valid' if f['valid'] else 'invalid'}", f"authority: {a}",
                                     f"registered name: {f['registered_name']}" if f["registered_name"] and f["valid"] else "",
                                     f"name match: {f['name_match']}" if f["name_match"] else "", f"reason: {why(f)}" if not f["valid"] else ""] if x)
    full = correct(rng, f, "prose")
    return f"{full} Source: {f['source']}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=2400)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--styles", default="full=0.25,short=0.12,json=0.1,facts=0.18,rubric=0.2,none=0.15")
    ap.add_argument("--exclude", action="append", default=[])
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    rng = random.Random(a.seed)
    styles = {k: float(v) for k, v in (x.split("=") for x in a.styles.split(","))}
    seen = set()
    for p in a.exclude:
        for line in open(p):
            seen.add(json.loads(line)["rejected"])
    pool = [make_facts(rng) for _ in range(200)]
    rows = []
    while len(rows) < a.n:
        f = make_facts(rng)
        g, fault = counterfactual(rng, f, pool)
        form = rng.choices(["prose", "brief", "json"], weights=[0.65, 0.2, 0.15])[0]
        seed = rng.random()
        chosen = correct(random.Random(seed), f, form)
        rejected = correct(random.Random(seed), g, form)
        if chosen == rejected or rejected in seen:
            continue
        seen.add(rejected)
        style = rng.choices(list(styles), weights=list(styles.values()))[0]
        prompt = rng.choice(CONTEXT) + rng.choice(ASK).format(v=f["vat"], n=f["vendor"])
        rows.append(dict(prompt=prompt, truth=reference(rng, f, style), chosen=chosen, rejected=rejected,
                         kind=f["case"], fault=fault, ref_style=style))
    with open(a.out, "w") as fo:
        for r in rows:
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(len(rows), "rows")


if __name__ == "__main__":
    main()
