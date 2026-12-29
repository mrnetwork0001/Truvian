#!/usr/bin/env python3
"""Preference pairs for a FINANCIAL_DATA adapter (reference-judging foundation).

Synthetic facts, no network: invented US-listed companies (with offset fiscal years) and
invented tokens, each with a consistent set of figures (quarter revenue, year-ago and prior
quarter revenue, full-year revenue, net and operating income, diluted, basic and adjusted
EPS, market capitalisation, 24-hour volume, fully diluted value, price, P/E, margins). Every
pair asks for one figure; the better answer gives it, the worse one makes one mistake that
real answers make:

  company: basic for diluted EPS, adjusted for GAAP EPS, the calendar quarter for an offset
  fiscal quarter, quarter-over-quarter for year-over-year growth, net for operating income,
  the full year or the year-ago quarter for the quarter, a 1,000x scale slip, a profit for a
  loss, another company's figure, a stale market cap, enterprise value for market cap, the
  earnings yield for the P/E, operating for gross margin;
  token: fully diluted value or 24-hour volume for market cap, market cap for volume, a stale
  or scale-slipped figure, another token's figure, the wrapped or bridged token.

Answers are prose, one line, or the intent's response fields (asset, market_cap_usd,
volume_24h_usd, metrics, as_of). References come in the sanctions generators' styles (full,
short, json, facts, rubric, none, bold, plain, para); with no reference the fault is always
one the question alone shows (a wrong metric, period or scale). Train and test use disjoint
companies and tokens (split by name hash). Our evaluation-pool rows are never read.
"""
import argparse
import hashlib
import json
import random

ADJ = ["Northwind", "Bluewater", "Crescent", "Summit", "Ironbridge", "Harbor", "Pinecrest", "Redstone", "Silverline",
       "Granite", "Evergreen", "Lakeshore", "Meridian", "Oakmont", "Westfield", "Brightpath", "Cobalt", "Falcon",
       "Keystone", "Liberty", "Monarch", "Pioneer", "Quantum", "Sterling", "Trident", "Vanguard", "Atlas", "Beacon",
       "Cascade", "Dominion", "Eastgate", "Frontier", "Highland", "Juniper", "Kingsley", "Lumen", "Mariner", "Nexus",
       "Orion", "Paragon", "Ridgeway", "Sequoia", "Titan", "Unity", "Vertex", "Willow", "Zenith", "Apex", "Bayview",
       "Copperfield", "Driftwood", "Elmstead", "Foxhall", "Goldcrest", "Hawthorne", "Ivory", "Jasper", "Kestrel"]
NOUN = ["Semiconductor", "Health", "Foods", "Energy", "Logistics", "Software", "Retail", "Pharmaceuticals", "Motors",
        "Financial", "Materials", "Networks", "Brands", "Industries", "Aerospace", "Biosciences", "Telecom", "Homes",
        "Payments", "Robotics", "Water", "Minerals", "Media", "Devices"]
SUFFIX = ["Inc.", "Corporation", "Holdings, Inc.", "Group, Inc.", "Co.", "plc", "Technologies, Inc.", "Ltd."]
EXCH = ["NASDAQ", "NYSE"]
TOK_A = ["Aster", "Borea", "Cirra", "Delta", "Ember", "Flux", "Glint", "Helio", "Ion", "Jolt", "Kairo", "Lyra", "Mira",
         "Nova", "Onyx", "Pulse", "Quill", "Rune", "Sol", "Tera", "Umbra", "Vela", "Wisp", "Xeno", "Yara", "Zephyr"]
TOK_B = ["Chain", "Swap", "Fi", "Net", "Protocol", "Coin", "Layer", "DAO", "Finance", "Link", "Verse", "Pay"]
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December"]
MDAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
ORD = ["first", "second", "third", "fourth"]


def pick(rng, xs):
    return xs[rng.randrange(len(xs))]


def side(name):
    return int(hashlib.sha256(name.encode()).hexdigest()[:4], 16) % 100 < 85


def money(x, unit=None):
    """$ amount in billions or millions, as filings and data sites write it."""
    neg = x < 0
    a = abs(x)
    if unit is None:
        unit = "billion" if a >= 1e9 else "million"
    v = a / (1e9 if unit == "billion" else 1e6)
    s = f"${v:,.3f} {unit}" if unit == "billion" else f"${v:,.1f} million"
    return ("-" if neg else "") + s


def pct(x):
    return f"{x:+.1f}%"


def company(rng):
    name = f"{pick(rng, ADJ)} {pick(rng, NOUN)} {pick(rng, SUFFIX)}"
    tick = "".join(w[0] for w in name.split()[:2]).upper() + pick(rng, "ABCDEFGHKLMNPRSTWXZ")
    fy_end = rng.choices([12, 6, 9, 3, 1, 5, 8], weights=[6, 1.2, 1.2, 0.8, 0.8, 0.6, 0.6])[0]
    rev = rng.uniform(0.3e9, 120e9)
    return {"type": "company", "name": name, "ticker": tick, "exch": pick(rng, EXCH), "fy_end": fy_end,
            "rev": rev, "shares": rng.uniform(0.1e9, 8e9)}


def token(rng):
    name = f"{pick(rng, TOK_A)}{pick(rng, TOK_B)}"
    sym = (name[:3] + pick(rng, "XYZKN")).upper()
    price = 10 ** rng.uniform(-3, 4)
    circ = 10 ** rng.uniform(6.5, 10.5)
    return {"type": "token", "name": name, "ticker": sym, "price": price, "circ": circ,
            "total": circ * rng.uniform(1.3, 4.0)}


def quarter_facts(rng, c):
    """One fiscal quarter of company c with consistent figures."""
    fy = rng.choice([2025, 2026, 2027])
    q = rng.randrange(4)
    end_m = (c["fy_end"] - 1 - 3 * (3 - q)) % 12 + 1
    end_y = fy if end_m <= c["fy_end"] else fy - 1
    if c["fy_end"] == 12:
        end_y = fy
    if end_y > 2026 or (end_y == 2026 and end_m > 11):
        end_y -= 1
        fy -= 1
    end = f"{MONTHS[end_m - 1]} {MDAYS[end_m - 1]}, {end_y}"
    qrev = c["rev"] / 4 * rng.uniform(0.8, 1.2)
    yoy = rng.uniform(-0.25, 0.45)
    qoq = yoy + rng.uniform(-0.2, 0.2)
    if abs(qoq - yoy) < 0.02:
        qoq = yoy + 0.05
    margin_op = rng.uniform(-0.15, 0.35)
    op = qrev * margin_op
    net = op * rng.uniform(0.55, 0.95) if rng.random() < 0.85 else -abs(qrev * rng.uniform(0.02, 0.2))
    if abs(net - op) < 0.03 * qrev:
        net = op * 0.7
    dil = net / c["shares"]
    basic = dil * rng.uniform(1.006, 1.04) if dil > 0 else dil * rng.uniform(1.006, 1.04)
    adj = dil + abs(dil) * rng.uniform(0.12, 0.5) + 0.05
    gross = rng.uniform(0.25, 0.75)
    if gross - margin_op < 0.05:
        gross = margin_op + 0.15
    cal_rev = qrev * rng.uniform(1.06, 1.3) if rng.random() < 0.5 else qrev * rng.uniform(0.75, 0.94)
    price = rng.uniform(8, 600)
    mcap = price * c["shares"]
    ev = mcap * rng.uniform(1.08, 1.4)
    eps_ttm = dil * 4 * rng.uniform(0.9, 1.1)
    pe = price / eps_ttm if eps_ttm > 0 else None
    return {
        "fy": fy, "q": q, "end": end, "end_m": end_m, "end_y": end_y, "offset": c["fy_end"] != 12,
        "rev": qrev, "rev_yago": qrev / (1 + yoy), "rev_prior": qrev / (1 + qoq), "rev_fy": qrev * rng.uniform(3.6, 4.4),
        "yoy": yoy * 100, "qoq": qoq * 100, "op": op, "net": net, "dil": dil, "basic": basic, "adj": adj,
        "gross": gross * 100, "opm": margin_op * 100, "cal_rev": cal_rev, "price": price, "mcap": mcap, "ev": ev,
        "mcap_old": mcap * rng.choice([rng.uniform(0.7, 0.9), rng.uniform(1.1, 1.35)]),
        "pe": pe, "ey": (100 / pe) if pe else None, "filing": rng.choice(["10-Q", "10-Q", "10-Q", "10-K"]),
        "date": f"{rng.randint(1, 28)} {MONTHS[rng.randrange(12)][:3]} 2026",
    }


def token_facts(rng, t):
    p = t["price"] * rng.uniform(0.9, 1.1)
    mc = p * t["circ"]
    vol = mc * 10 ** rng.uniform(-2.5, -0.6)
    return {"price": p, "mcap": mc, "fdv": p * t["total"], "vol": vol, "vol7": vol * rng.uniform(5, 8),
            "mcap_old": mc * rng.choice([rng.uniform(0.6, 0.85), rng.uniform(1.15, 1.5)]),
            "date": f"{rng.randint(1, 28)} {MONTHS[rng.randrange(12)][:3]} 2026",
            "src": pick(rng, ["CoinGecko", "CoinMarketCap", "CoinGecko and CoinMarketCap", "the token's own API"])}


def period(f):
    return f"fiscal {f['fy']} {ORD[f['q']]} quarter (ended {f['end']})"


def eps(x):
    return f"-${abs(x):.2f}" if x < 0 else f"${x:.2f}"


# Metric -> (question phrase, value formatter, faults). A fault is (name, weight, shown_by_question)
CO_METRICS = {
    "revenue": ("revenue", [("year_ago", 2, True), ("full_year", 1.5, True), ("scale", 1.2, True), ("prior_q", 1.5, False),
                            ("calendar_q", 2.5, True), ("other_co", 1, False), ("off_value", 1.5, False)]),
    "yoy": ("year-over-year revenue growth", [("qoq", 3, True), ("sign", 1.2, False), ("off_value", 1, False)]),
    "net": ("net income", [("op_for_net", 3, True), ("loss_sign", 1.2, False), ("scale", 1, True), ("off_value", 1, False)]),
    "op": ("operating income", [("net_for_op", 3, True), ("scale", 1, True), ("off_value", 1, False)]),
    "dil": ("diluted earnings per share", [("basic", 3, True), ("adjusted", 2, True), ("loss_sign", 0.8, False),
                                           ("off_value", 1, False)]),
    "mcap": ("market capitalisation", [("ev", 2, True), ("stale", 2, True), ("scale", 1.2, True), ("other_co", 1, False)]),
    "pe": ("trailing P/E ratio", [("earnings_yield", 2.5, True), ("off_value", 1, False)]),
    "gross": ("gross margin", [("op_margin", 3, True), ("off_value", 1, False)]),
}
TOK_METRICS = {
    "mcap": ("market cap", [("fdv", 3, True), ("vol_for_mcap", 2, False), ("stale", 1.5, True), ("scale", 1.2, True),
                            ("other_tok", 1, False), ("wrapped", 1, False)]),
    "vol": ("24-hour trading volume", [("mcap_for_vol", 2.5, False), ("vol7", 2, True), ("scale", 1, True),
                                       ("other_tok", 1, False)]),
}
CO_W = {"revenue": 3, "yoy": 1.5, "net": 1.5, "op": 1, "dil": 2, "mcap": 2, "pe": 0.8, "gross": 0.8}

CTX = ["A retail brokerage's education team is writing a primer on {n}. ", "A portfolio manager comparing {n} with peers asks: ",
       "An equity analyst updating a model for {n} needs one figure. ", "A newsletter editor covering US equities wants {n}. ",
       "A credit analyst reviewing {n}: ", "For an investor relations fact check on {n}, ", "", "", "",
       "A fund accountant tying out a statement for {n} asks: ", "A journalist checking a claim about {n} asks: "]
CO_ASK = [
    "Per its SEC filing, what {m} did {n} report for {p}?",
    "What was {n}'s {m} for {p}?",
    "Give the {m} of {n} for {p}, from its filing.",
    "Report {n}'s {m} for {p}.",
    "{n} ({x}): {m} for {p}?",
    "Look up {m} for {x} in {p}.",
    "I need the {m} {n} filed for {p}. Just the figure and the period.",
    "{{\"asset\": \"{x}\", \"metric\": \"{m}\", \"period\": \"{p}\"}}",
]
MCAP_ASK = ["What is {n} ({x})'s market capitalisation as of {d}?", "Market cap of {x} on {d}?",
            "Give the market capitalisation of {n} as of {d}, in US dollars.", "{{\"asset\": \"{x}\"}} market cap as of {d}",
            "How much is {n} worth on the market ({d})?"]
PE_ASK = ["What is {n} ({x})'s trailing twelve-month P/E ratio as of {d}?", "Trailing P/E for {x} on {d}?"]
TOK_ASK = ["What is the {m} of {n} ({x}) as of {d}?", "{x} {m} on {d}?", "Give {n}'s {m} in US dollars as of {d}.",
           "{{\"asset\": \"{x}\", \"field\": \"{m}\", \"as_of\": \"{d}\"}}", "How big is {n} ({x})? Report its {m} as of {d}."]


def value_text(metric, f, c):
    if metric == "revenue":
        return money(f["rev"])
    if metric == "yoy":
        return pct(f["yoy"])
    if metric in ("net", "op"):
        return money(f[metric])
    if metric == "dil":
        return eps(f["dil"])
    if metric == "mcap":
        return money(f["mcap"])
    if metric == "pe":
        return f"{f['pe']:.1f}x"
    if metric == "gross":
        return f"{f['gross']:.1f}%"
    if metric == "vol":
        return money(f["vol"])


def label(metric, kind):
    return {"revenue": "Revenue", "yoy": "Year-over-year revenue growth", "net": "Net income", "op": "Operating income",
            "dil": "Diluted EPS", "mcap": "Market capitalisation" if kind == "company" else "Market cap",
            "pe": "Trailing P/E", "gross": "Gross margin", "vol": "24-hour volume"}[metric]


def answer(rng, form, asset, lab, val, when, extra=""):
    """One answer in one of four forms; the right and the wrong answer of a pair share the form."""
    if form == "json":
        d = {"asset": asset, "metrics": f"{lab}: {val}" + (f" ({extra})" if extra else ""), "as_of": when}
        return json.dumps(d)
    if form == "line":
        return f"{lab} {val} for {when}." + (f" {extra}." if extra else "")
    if form == "bullets":
        return f"- asset: {asset}\n- {lab.lower()}: {val}\n- period: {when}" + (f"\n- note: {extra}" if extra else "")
    return pick(rng, [f"{asset} reported {lab.lower()} of {val} for {when}.", f"For {when}, {asset}'s {lab.lower()} was {val}.",
                      f"{lab} for {asset} in {when}: {val}."]) + (f" {extra[0].upper() + extra[1:]}." if extra else "")


def mcap_answer(rng, form, asset, val, when, vol=None, extra=""):
    if form == "json":
        d = {"asset": asset, "market_cap_usd": val, "as_of": when}
        if vol is not None:
            d["volume_24h_usd"] = vol
        if extra:
            d["metrics"] = extra
        return json.dumps(d)
    return answer(rng, form, asset, "Market capitalisation", money(val), when, extra)


def make_company(rng, c, pool, styles):
    f = quarter_facts(rng, c)
    metric = rng.choices(list(CO_W), weights=list(CO_W.values()))[0]
    if metric == "pe" and f["pe"] is None:
        metric = "revenue"
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    faults = CO_METRICS[metric][1]
    if metric == "revenue" and not f["offset"]:
        faults = [x for x in faults if x[0] != "calendar_q"]
    if style == "none":
        faults = [x for x in faults if x[2]]
    fault = rng.choices([x[0] for x in faults], weights=[x[1] for x in faults])[0]
    explicit = style == "none"  # no reference: the worse answer must show its mistake in its own words
    n, x = c["name"], f"{c['exch']}: {c['ticker']}"
    nm = f"{n} ({x})"
    p = period(f)
    mphrase = CO_METRICS[metric][0]
    if metric in ("mcap", "pe"):
        q = pick(rng, MCAP_ASK if metric == "mcap" else PE_ASK).format(n=n, x=c["ticker"], d=f["date"])
        when = f["date"]
    else:
        q = pick(rng, CO_ASK).format(m=mphrase, n=n, x=c["ticker"], p=p)
        when = p
    prompt = pick(rng, CTX).format(n=nm) + q
    form = rng.choices(["prose", "line", "json", "bullets"], weights=[0.4, 0.3, 0.2, 0.1])[0]
    lab = label(metric, "company")
    val = value_text(metric, f, c)
    other = pick(rng, [o for o in pool if o is not c])
    of = quarter_facts(rng, other)

    if metric == "mcap":
        chosen = mcap_answer(rng, form, nm, round(f["mcap"]), when)
    else:
        chosen = answer(rng, form, nm, lab, val, when)

    def same(lab2, val2, when2=when, extra=""):
        return answer(rng, form, nm, lab2, val2, when2, extra)

    w = None
    if fault == "year_ago":
        w = same(lab, money(f["rev_yago"]), when) if rng.random() < 0.5 and not explicit else \
            same(lab, money(f["rev_yago"]), "the year-ago quarter")
    elif fault == "full_year":
        w = same(lab, money(f["rev_fy"]), f"fiscal {f['fy']}" if rng.random() < 0.5 or explicit else when)
    elif fault == "prior_q":
        w = same(lab, money(f["rev_prior"]), when)
    elif fault == "scale":
        if metric == "mcap":
            w = mcap_answer(rng, form, nm, round(f["mcap"] * pick(rng, [1000, 0.001])), when)
        else:
            v = f[{"revenue": "rev", "net": "net", "op": "op"}[metric]]
            w = same(lab, money(v, "billion" if abs(v) < 1e9 else "million"), when) if rng.random() < 0.5 else \
                same(lab, money(v * pick(rng, [1000, 0.001])), when)
    elif fault == "calendar_q":
        cq = (f["end_m"] - 1) // 3 + 1
        w = same(lab, money(f["cal_rev"]), f"the calendar Q{cq} {f['end_y']} quarter")
    elif fault == "other_co":
        if metric == "mcap":
            w = mcap_answer(rng, form, nm, round(of["mcap"]), when)
        else:
            w = same(lab, value_text(metric, of, other), when)
    elif fault == "off_value":
        if metric == "yoy":
            w = same(lab, pct(f["yoy"] + pick(rng, [-1, 1]) * rng.uniform(3, 12)), when)
        elif metric == "dil":
            w = same(lab, eps(f["dil"] + pick(rng, [-1, 1]) * max(0.07, abs(f["dil"]) * rng.uniform(0.15, 0.5))), when)
        elif metric == "pe":
            w = same(lab, f"{f['pe'] * rng.choice([rng.uniform(0.5, 0.8), rng.uniform(1.25, 1.8)]):.1f}x", when)
        elif metric == "gross":
            w = same(lab, f"{f['gross'] + pick(rng, [-1, 1]) * rng.uniform(5, 15):.1f}%", when)
        else:
            k = {"revenue": "rev", "net": "net", "op": "op"}[metric]
            w = same(lab, money(f[k] * rng.choice([rng.uniform(0.6, 0.88), rng.uniform(1.12, 1.5)])), when)
    elif fault == "qoq":
        w = same("Revenue growth", pct(f["qoq"]), when, "quarter-over-quarter, versus the prior quarter")
        if rng.random() < 0.4 and not explicit:
            w = same(lab, pct(f["qoq"]), when)
    elif fault == "sign":
        w = same(lab, pct(-f["yoy"]), when)
    elif fault == "op_for_net":
        w = same(lab, money(f["op"]), when) if rng.random() < 0.6 and not explicit else same("Operating income", money(f["op"]), when)
    elif fault == "net_for_op":
        w = same(lab, money(f["net"]), when) if rng.random() < 0.6 and not explicit else same("Net income", money(f["net"]), when)
    elif fault == "loss_sign":
        if metric == "dil":
            w = same(lab, eps(-f["dil"]), when)
        else:
            w = same(lab, money(-f["net"]), when)
    elif fault == "basic":
        w = same("Basic EPS", eps(f["basic"]), when) if rng.random() < 0.6 or explicit else same(lab, eps(f["basic"]), when)
    elif fault == "adjusted":
        w = same("Adjusted (non-GAAP) EPS", eps(f["adj"]), when) if rng.random() < 0.6 or explicit else same(lab, eps(f["adj"]), when)
    elif fault == "ev":
        w = same("Enterprise value", money(f["ev"]), when) if rng.random() < 0.5 or explicit else \
            mcap_answer(rng, form, nm, round(f["ev"]), when)
    elif fault == "stale":
        old = f"{rng.randint(1, 28)} {MONTHS[rng.randrange(12)][:3]} 2025"
        w = mcap_answer(rng, form, nm, round(f["mcap_old"]), old) if rng.random() < 0.6 or explicit else \
            mcap_answer(rng, form, nm, round(f["mcap_old"]), when)
    elif fault == "earnings_yield":
        w = same("Earnings yield", f"{f['ey']:.1f}%", when) if rng.random() < 0.5 or explicit else same(lab, f"{f['ey']:.1f}x", when)
    elif fault == "op_margin":
        w = same("Operating margin", f"{f['opm']:.1f}%", when) if rng.random() < 0.5 or explicit else same(lab, f"{f['opm']:.1f}%", when)
    truth = co_truth(rng, style, c, f, metric, nm, p)
    return {"prompt": prompt, "truth": truth, "chosen": chosen, "rejected": w, "kind": f"co_{metric}", "fault": fault,
            "ref_style": style}


def co_truth(rng, style, c, f, metric, nm, p):
    lab, val = label(metric, "company"), value_text(metric, f, c)
    if metric in ("mcap", "pe"):
        when = f"as of {f['date']}"
    else:
        when = f"for {p}"
    if style == "none":
        return ""
    if style == "rubric":
        return pick(rng, [
            f"A correct answer gives {nm}'s {CO_METRICS[metric][0]} {when}, as reported (not a different metric, period or scale).",
            f"The answer must report the {CO_METRICS[metric][0]} for exactly the period asked, from the company's own filing, and say which period it is.",
            f"Good answers give one figure, the {CO_METRICS[metric][0]}, matching the filing to its rounding, and do not substitute an adjusted, annual or other-period figure.",
        ])
    detail = []
    if metric == "revenue":
        detail = [f"year-ago quarter {money(f['rev_yago'])}", f"prior quarter {money(f['rev_prior'])}"]
    elif metric == "yoy":
        detail = [f"revenue {money(f['rev'])} vs {money(f['rev_yago'])} a year earlier",
                  f"quarter-over-quarter growth {pct(f['qoq'])}"]
    elif metric == "net":
        detail = [f"operating income {money(f['op'])}"]
    elif metric == "op":
        detail = [f"net income {money(f['net'])}"]
    elif metric == "dil":
        detail = [f"basic EPS {eps(f['basic'])}"]
    elif metric == "mcap":
        detail = [f"share price ${f['price']:.2f}", f"enterprise value {money(f['ev'])}"]
    elif metric == "pe":
        detail = [f"share price ${f['price']:.2f}"]
    elif metric == "gross":
        detail = [f"operating margin {f['opm']:.1f}%"]
    src = f"SEC Form {f['filing']}" if metric not in ("mcap", "pe") else pick(rng, ["Nasdaq", "NYSE close", "StockAnalysis.com"])
    if style == "full":
        return (f"{nm} {CO_METRICS[metric][0]} {when}: {val}. " + ("; ".join(d[0].upper() + d[1:] for d in detail) + ". " if detail and rng.random() < 0.7 else "")
                + f"Source: {src}.")
    if style == "short":
        return pick(rng, [f"{lab} {val}.", f"{val} ({when}).", f"{lab}: {val} {when}."])
    if style == "json":
        d = {"asset": nm, "metric": CO_METRICS[metric][0], "value": val, "period": when.replace("for ", "").replace("as of ", "")}
        if metric == "mcap":
            d = {"asset": nm, "market_cap_usd": round(f["mcap"]), "as_of": f["date"]}
        return json.dumps(d)
    if style == "facts":
        return f"- metric: {CO_METRICS[metric][0]}\n- value: {val}\n- period: {when}\n" + "".join(f"- {d}\n" for d in detail) + f"- source: {src}"
    if style == "bold":
        return f"**Asset:** {nm} **{lab}:** {val} **Period:** {when} **Source:** {src}"
    if style == "plain":
        return f"{lab}: {val}. Period: {when}. Source: {src}."
    return (f"According to its {src}, {nm} reported {CO_METRICS[metric][0]} of {val} {when}."
            + (f" For context, {detail[0]}." if detail else ""))


def make_token(rng, t, pool, styles):
    f = token_facts(rng, t)
    metric = rng.choices(["mcap", "vol"], weights=[2.5, 1])[0]
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    faults = TOK_METRICS[metric][1]
    if style == "none":
        faults = [x for x in faults if x[2]]
    fault = rng.choices([x[0] for x in faults], weights=[x[1] for x in faults])[0]
    explicit = style == "none"
    nm = f"{t['name']} ({t['ticker']})"
    mph = TOK_METRICS[metric][0]
    prompt = pick(rng, ["", "", "A treasury agent sizing a position asks: ", "For a token listing review, ",
                        "A DeFi dashboard needs one figure. "]) + pick(rng, TOK_ASK).format(m=mph, n=t["name"], x=t["ticker"], d=f["date"])
    form = rng.choices(["prose", "line", "json", "bullets"], weights=[0.35, 0.25, 0.3, 0.1])[0]
    when = f["date"]
    other = pick(rng, [o for o in pool if o is not t])
    of = token_facts(rng, other)

    def ans(mc, vol, asset=nm, when2=when, lab=None):
        if metric == "mcap":
            if form == "json":
                return json.dumps({"asset": asset, "market_cap_usd": round(mc), "volume_24h_usd": round(vol), "as_of": when2})
            return answer(rng, form, asset, lab or "Market cap", money(mc), when2)
        if form == "json":
            return json.dumps({"asset": asset, "volume_24h_usd": round(vol), "market_cap_usd": round(mc), "as_of": when2})
        return answer(rng, form, asset, lab or "24-hour volume", money(vol), when2)

    chosen = ans(f["mcap"], f["vol"])
    if fault == "fdv":
        w = ans(f["fdv"], f["vol"], lab="Fully diluted valuation") if rng.random() < 0.4 or explicit else ans(f["fdv"], f["vol"])
    elif fault == "vol_for_mcap":
        w = ans(f["vol"], f["vol"])
    elif fault == "mcap_for_vol":
        w = ans(f["mcap"], f["mcap"])
    elif fault == "vol7":
        w = ans(f["mcap"], f["vol7"], lab="7-day volume") if rng.random() < 0.4 or explicit else ans(f["mcap"], f["vol7"])
    elif fault == "stale":
        w = ans(f["mcap_old"], f["vol"], when2=f"{rng.randint(1, 28)} {MONTHS[rng.randrange(12)][:3]} 2025")
    elif fault == "scale":
        k = pick(rng, [1000, 0.001])
        w = ans(f["mcap"] * k, f["vol"]) if metric == "mcap" else ans(f["mcap"], f["vol"] * k)
    elif fault == "other_tok":
        w = ans(of["mcap"], of["vol"])
    else:  # wrapped
        w = ans(f["mcap"] * rng.uniform(0.02, 0.2), f["vol"] * rng.uniform(0.05, 0.3), asset=f"Wrapped {t['name']} (W{t['ticker']})")
    truth = tok_truth(rng, style, t, f, metric, nm)
    return {"prompt": prompt, "truth": truth, "chosen": chosen, "rejected": w, "kind": f"tok_{metric}", "fault": fault,
            "ref_style": style}


def tok_truth(rng, style, t, f, metric, nm):
    mph = TOK_METRICS[metric][0]
    val = money(f["mcap"] if metric == "mcap" else f["vol"])
    if style == "none":
        return ""
    if style == "rubric":
        return pick(rng, [f"A correct answer gives {nm}'s {mph} as of {f['date']} in US dollars: circulating supply times price for market cap, not fully diluted value or volume.",
                          f"The answer should report the {mph} of {nm} for the date asked, from a market data source, without confusing market cap, FDV and volume."])
    det = f"price ${f['price']:.4g}, fully diluted value {money(f['fdv'])}, 24-hour volume {money(f['vol'])}, market cap {money(f['mcap'])}"
    if style == "full":
        return f"{nm} {mph} as of {f['date']}: {val} ({f['src']}). Other figures: {det}."
    if style == "short":
        return pick(rng, [f"{val}", f"{mph}: {val}", f"~{val} as of {f['date']}"])
    if style == "json":
        return json.dumps({"asset": nm, "market_cap_usd": round(f["mcap"]), "volume_24h_usd": round(f["vol"]), "as_of": f["date"]})
    if style == "facts":
        return f"- asset: {nm}\n- {mph}: {val}\n- fdv: {money(f['fdv'])}\n- as of: {f['date']}\n- source: {f['src']}"
    if style == "bold":
        return f"**Asset:** {nm} **{mph.capitalize()}:** {val} **As of:** {f['date']} **Source:** {f['src']}"
    if style == "plain":
        return f"{mph.capitalize()}: {val}. As of {f['date']}. Source: {f['src']}."
    return f"Per {f['src']}, {nm} had a {mph} of about {val} on {f['date']}; its fully diluted value was {money(f['fdv'])}."


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=4000)
    ap.add_argument("--seed", type=int, default=41)
    ap.add_argument("--split", default="train", choices=["train", "test"])
    ap.add_argument("--token-share", type=float, default=0.25)
    ap.add_argument("--styles", default="full=0.18,short=0.1,json=0.1,facts=0.12,rubric=0.12,none=0.1,bold=0.1,plain=0.08,para=0.1")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    styles = {k: float(v) for k, v in (x.split("=") for x in a.styles.split(","))}
    rng = random.Random(a.seed)
    world = random.Random(7)  # the same invented universe for every seed; the split is by name hash
    cos = [company(world) for _ in range(1500)]
    toks = [token(world) for _ in range(600)]
    keep = lambda o: side(o["name"]) == (a.split == "train")
    cos = list({c["name"]: c for c in cos if keep(c)}.values())
    toks = list({t["name"]: t for t in toks if keep(t)}.values())
    rows, seen = [], set()
    while len(rows) < a.n:
        if rng.random() < a.token_share:
            r = make_token(rng, pick(rng, toks), toks, styles)
        else:
            r = make_company(rng, pick(rng, cos), cos, styles)
        key = (r["prompt"], r["chosen"], r["rejected"])
        if r["rejected"] is None or r["chosen"] == r["rejected"] or key in seen:
            continue
        seen.add(key)
        rows.append(r)
    with open(a.out, "w") as fo:
        for r in rows:
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(len(rows), "rows;", len(cos), "companies,", len(toks), "tokens")


if __name__ == "__main__":
    main()
