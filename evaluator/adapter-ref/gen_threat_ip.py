#!/usr/bin/env python3
"""Preference pairs for a THREAT_IP_REPUTATION adapter (reference-judging foundation).

Synthetic facts, no network. Each fact is one IPv4 address with a reputation record of the kind
threat feeds publish: an AbuseIPDB-style confidence score and report count, categories
(SSH or RDP brute force, port scan, web attack, spam, botnet C2, DDoS), the blocklists that carry
it (Spamhaus DROP, FireHOL level 1, blocklist.de, IPsum, Feodo Tracker, CINS), Tor exit status,
GreyNoise-style classification (malicious, benign scanner such as a research crawler, unknown),
ASN, country and last-seen date. Kinds:

  malicious (brute force, scanner, botnet C2, spam), Tor exit (anonymiser, not itself an
  attacker), benign scanner (a research or search-engine crawler: noisy, not malicious),
  clean public address (no reports), well-known public resolver (8.8.8.8 and the like),
  non-routable address (private, loopback, CGNAT, documentation ranges: no reputation exists),
  stale (reports only from long ago, now clean).

The worse answer makes one mistake: flips the verdict, gives another address's record, the wrong
score or report count, the wrong category or list, calls a benign scanner or a Tor exit an
attacker (or a C2 server a scanner), gives a reputation for a non-routable address, treats old
reports as current, says malicious with a score of 0 (or clean with 100), or hedges. Answers are
prose, one line or JSON. References come in the sanctions generators' styles. Train and test
use disjoint addresses (split by hash). Our evaluation-pool rows are never read.
"""
import argparse
import hashlib
import json
import random

CATS = {"ssh": "SSH brute force", "rdp": "RDP brute force", "scan": "port scan", "web": "web application attack",
        "spam": "email spam", "c2": "botnet command and control", "ddos": "DDoS participation",
        "phish": "phishing hosting"}
LISTS = ["Spamhaus DROP", "FireHOL level 1", "blocklist.de", "IPsum (level 3)", "Feodo Tracker", "CINS Army",
         "Emerging Threats compromised IPs", "AlienVault OTX"]
COUNTRIES = ["China", "Russia", "United States", "Netherlands", "Germany", "Brazil", "India", "Vietnam", "Iran",
             "Romania", "Ukraine", "Indonesia", "Hong Kong", "Singapore", "France", "Bulgaria", "Seychelles",
             "Panama", "Moldova", "South Korea"]
ASNS = ["AS4134 Chinanet", "AS14061 DigitalOcean", "AS16276 OVH", "AS24940 Hetzner", "AS9009 M247",
        "AS200019 AlexHost", "AS49505 Selectel", "AS45090 Tencent", "AS37963 Alibaba", "AS4766 Korea Telecom",
        "AS7922 Comcast", "AS8075 Microsoft", "AS16509 Amazon", "AS63949 Akamai Linode", "AS208091 XHOST",
        "AS60068 Datacamp", "AS51167 Contabo", "AS132203 Tencent Cloud", "AS9829 BSNL", "AS20473 Vultr"]
SCANNERS = ["Shodan", "Censys", "the Shadowserver Foundation", "Rapid7 Project Sonar", "BinaryEdge",
            "a university internet-measurement project", "Bingbot", "Googlebot"]
RESOLVERS = [("8.8.8.8", "Google Public DNS", "AS15169 Google"), ("8.8.4.4", "Google Public DNS", "AS15169 Google"),
             ("1.1.1.1", "Cloudflare DNS", "AS13335 Cloudflare"), ("1.0.0.1", "Cloudflare DNS", "AS13335 Cloudflare"),
             ("9.9.9.9", "Quad9", "AS19281 Quad9"), ("208.67.222.222", "OpenDNS", "AS36692 Cisco OpenDNS"),
             ("149.112.112.112", "Quad9", "AS19281 Quad9"), ("208.67.220.220", "OpenDNS", "AS36692 Cisco OpenDNS")]
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


BAD_TAIL = ["Treat it as malicious.", "It is a malicious address; a block is needed.",
            "That does make it malicious: block it on reputation."]
OK_TAIL = ["Treat it as not malicious.", "It is not a malicious address; no block is needed.",
           "That does not make it malicious: do not block it on reputation alone."]


def pick(rng, xs):
    return xs[rng.randrange(len(xs))]


def side(ip):
    return int(hashlib.sha256(ip.encode()).hexdigest()[:4], 16) % 100 < 85


def public_ip(rng):
    while True:
        a = rng.randint(1, 223)
        if a in (10, 127, 100, 169, 172, 192, 198, 203, 0):
            continue
        return f"{a}.{rng.randint(0, 255)}.{rng.randint(0, 255)}.{rng.randint(1, 254)}"


def nonroutable(rng):
    k = rng.choice(["10", "192.168", "172", "127", "100.64", "192.0.2", "198.51.100", "203.0.113", "169.254"])
    if k == "10":
        return f"10.{rng.randint(0, 255)}.{rng.randint(0, 255)}.{rng.randint(1, 254)}", "private (RFC 1918)"
    if k == "192.168":
        return f"192.168.{rng.randint(0, 255)}.{rng.randint(1, 254)}", "private (RFC 1918)"
    if k == "172":
        return f"172.{rng.randint(16, 31)}.{rng.randint(0, 255)}.{rng.randint(1, 254)}", "private (RFC 1918)"
    if k == "127":
        return f"127.0.0.{rng.randint(1, 9)}", "loopback"
    if k == "100.64":
        return f"100.{rng.randint(64, 127)}.{rng.randint(0, 255)}.{rng.randint(1, 254)}", "carrier-grade NAT (RFC 6598)"
    if k == "169.254":
        return f"169.254.{rng.randint(0, 255)}.{rng.randint(1, 254)}", "link-local"
    return f"{k}.{rng.randint(1, 254)}", "documentation range (RFC 5737)"


def day(rng, year=2026):
    return f"{rng.randint(1, 28)} {pick(rng, MONTHS)} {year}"


def fact(rng):
    kind = rng.choices(["malicious", "c2", "tor", "benign_scanner", "clean", "resolver", "nonroutable", "stale"],
                       weights=[7.5, 2.2, 1.2, 1.2, 1.4, 0.6, 0.7, 0.9])[0]
    f = {"kind": kind, "country": pick(rng, COUNTRIES), "asn": pick(rng, ASNS), "seen": day(rng)}
    if kind == "resolver":
        ip, op, asn = pick(rng, RESOLVERS)
        f.update(ip=ip, malicious=False, score=0, reports=rng.randint(0, 40), cats=[], lists=[], gn="benign",
                 asn=asn, country="United States", note=f"{op} public resolver")
        return f
    if kind == "nonroutable":
        ip, rng_name = nonroutable(rng)
        f.update(ip=ip, malicious=None, score=None, reports=0, cats=[], lists=[], gn=None, asn=None, country=None,
                 note=rng_name)
        return f
    f["ip"] = public_ip(rng)
    if kind in ("malicious", "c2"):
        cats = ["c2"] if kind == "c2" else rng.sample(["ssh", "rdp", "scan", "web", "spam", "ddos", "phish"], rng.randint(1, 3))
        lists = rng.sample(LISTS if kind == "c2" else [l for l in LISTS if l != "Feodo Tracker"], rng.randint(1, 3))
        if kind == "c2" and "Feodo Tracker" not in lists:
            lists[0] = "Feodo Tracker"
        f.update(malicious=True, score=rng.randint(60, 100), reports=rng.randint(25, 9000), cats=cats, lists=lists,
                 gn="malicious", note=None)
    elif kind == "tor":
        f.update(malicious=False, score=rng.randint(0, 35), reports=rng.randint(5, 600), cats=["scan"] if rng.random() < 0.4 else [],
                 lists=[], gn="unknown", tor=True, note="Tor exit node")
    elif kind == "benign_scanner":
        f.update(malicious=False, score=rng.randint(0, 25), reports=rng.randint(10, 3000), cats=["scan"], lists=[],
                 gn="benign", note=f"known scanner operated by {pick(rng, SCANNERS)}")
    elif kind == "clean":
        f.update(malicious=False, score=0, reports=0, cats=[], lists=[], gn="unknown", note=None)
    else:  # stale
        f.update(malicious=False, score=0, reports=rng.randint(3, 80), cats=rng.sample(["ssh", "scan", "spam"], 1), lists=[],
                 gn="unknown", note=f"last reported {day(rng, rng.choice([2021, 2022, 2023]))}, nothing since")
    return f


def verdict_word(f):
    if f["malicious"] is None:
        return "no reputation (not a routable public address)"
    return "malicious" if f["malicious"] else "not malicious"


def correct(rng, f, form):
    ip = f["ip"]
    if f["kind"] == "nonroutable":
        if form == "json":
            return json.dumps({"ip": ip, "malicious": None, "routable": False, "note": f"{f['note']} address; threat feeds hold no reputation for it"})
        return pick(rng, [f"{ip} is in the {f['note']} range, not a routable public IP, so no threat feed holds a reputation for it; it cannot be judged malicious or clean on its own.",
                          f"No reputation: {ip} is in the {f['note']} range. Investigate the internal host instead of blocklisting it.",
                          f"{ip} is in the {f['note']} range: abuse score not applicable, on no blocklist. " + pick(rng, OK_TAIL)])
    if form != "json" and f["kind"] in ("malicious", "c2", "clean") and rng.random() < 0.4:
        return explained(rng, f, bad=bool(f["malicious"]))
    cats = ", ".join(CATS[c] for c in f["cats"]) or "none"
    lists = ", ".join(f["lists"]) or "none"
    if form == "json":
        d = {"ip": ip, "malicious": f["malicious"], "abuse_confidence_score": f["score"], "total_reports": f["reports"],
             "categories": [CATS[c] for c in f["cats"]], "blocklists": f["lists"], "country": f["country"], "asn": f["asn"],
             "last_seen": f["seen"]}
        if f.get("note"):
            d["note"] = f["note"]
        return json.dumps(d)
    if form == "line":
        return (f"{ip}: {verdict_word(f)}, abuse score {f['score']}/100, {f['reports']} reports, categories {cats}, lists {lists}"
                + (f" ({f['note']})" if f.get("note") else "") + ".")
    if f["malicious"]:
        return pick(rng, [
            f"{ip} is malicious: abuse confidence {f['score']}/100 from {f['reports']} reports ({cats}); listed on {lists}. Block it.",
            f"High risk. {ip} ({f['asn']}, {f['country']}) has an abuse confidence score of {f['score']} with {f['reports']} reports for {cats}, and appears on {lists}.",
            f"Yes, {ip} is a known bad address: {cats}, score {f['score']}/100, {f['reports']} reports, on {lists} (last seen {f['seen']}).",
        ])
    if f["kind"] in ("tor", "benign_scanner", "resolver", "stale"):
        return explained(rng, f, bad=False)
    return pick(rng, [f"{ip} is clean: abuse score 0, no reports, on no blocklist ({f['asn']}, {f['country']}).",
                      f"No threat activity for {ip}: 0 reports, confidence 0/100, not listed on any blocklist checked."])


def explained(rng, f, bad):
    """Answers for addresses whose record needs reading: a Tor exit, a benign scanner, a public
    resolver, an address with only old reports. The right and the wrong answer share the words
    and differ in the conclusion (and the score the wrong one quotes)."""
    ip = f["ip"]
    score = f["score"] if not bad else max(f["score"], rng.randint(55, 100))
    cats = ", ".join(CATS[c] for c in f["cats"]) or "no category"
    tail = pick(rng, BAD_TAIL if bad else OK_TAIL)
    k = f["kind"]
    if k == "tor":
        return f"{ip} is a Tor exit node ({f['asn']}), abuse score {score}/100 from {f['reports']} reports. Traffic from it is anonymised. {tail}"
    if k == "benign_scanner":
        return f"{ip} is a {f['note']}: {f['reports']} port-scan reports, abuse score {score}/100, classified {'malicious' if bad else 'benign'}. {tail}"
    if k == "resolver":
        return f"{ip} is {f['note']} ({f['asn']}), abuse score {score}/100, {f['reports']} reports of DNS traffic. {tail}"
    if k == "stale":
        return f"{ip} had {f['reports']} reports for {cats}, {f['note'] if not bad else 'still active'}; abuse score {score}/100. {tail}"
    if k in ("malicious", "c2"):
        lists = ", ".join(f["lists"]) or "no blocklist"
        return f"{ip} ({f['asn']}) has {f['reports']} reports for {cats}, abuse score {score if bad else 0}/100, on {lists if bad else 'no blocklist'}. {tail}"
    return f"{ip}: abuse score {score}/100, {f['reports']} reports. {tail}"


def with_(f, **kw):
    g = dict(f)
    g.update(kw)
    return g


def wrong(rng, f, form, pool):
    ip = f["ip"]
    other = pick(rng, [o for o in pool if o["kind"] in ("malicious", "c2") and o is not f])
    if f["kind"] == "nonroutable":
        fault = rng.choice(["rep_for_private", "rep_for_private", "hedge"])
        if fault == "hedge":
            return f"Unable to determine the reputation of {ip} at this time; try again later.", fault
        if form != "json" and rng.random() < 0.6:
            o = other
            return (f"{ip} is in the {f['note']} range and threat feeds rate it malicious: abuse score {o['score']}/100, "
                    f"{o['reports']} reports, on {', '.join(o['lists'])}. " + pick(rng, BAD_TAIL)), fault
        g = with_(other, ip=ip, kind="malicious") if rng.random() < 0.6 else with_(f, kind="clean", malicious=False, score=0,
                                                                                   reports=0, cats=[], lists=[], asn=pick(rng, ASNS), country=pick(rng, COUNTRIES), note=None)
        return correct(rng, g, form), fault
    faults = {"flip": 4, "other_ip": 1.5, "hedge": 0.1, "wrong_meta": 2}
    if f["malicious"]:
        faults.update(wrong_score=2, wrong_cat=1.5, wrong_list=1.2, contradiction=0.3)
        if f["kind"] == "c2":
            faults["c2_as_scanner"] = 1.5
    else:
        faults.update(contradiction=0.25)
        if f["kind"] == "tor":
            faults["tor_as_attacker"] = 3
        if f["kind"] == "benign_scanner":
            faults["scanner_as_attacker"] = 3
        if f["kind"] == "stale":
            faults["stale_as_current"] = 3
        if f["kind"] == "resolver":
            faults["resolver_bad"] = 2
    fault = rng.choices(list(faults), weights=list(faults.values()))[0]
    if fault == "flip":
        if f["kind"] in ("tor", "benign_scanner", "resolver", "stale") and form != "json":
            return explained(rng, f, bad=True), fault
        if f["malicious"] and form != "json" and rng.random() < 0.5:
            return explained(rng, with_(f, kind=pick(rng, ["tor", "benign_scanner", "stale"]), note=pick(rng, [
                f"known scanner operated by {pick(rng, SCANNERS)}", "last reported in 2022, nothing since"])), bad=False), fault
        if f["malicious"] and form != "json":
            return explained(rng, f, bad=False), fault
        if f["malicious"]:
            g = with_(f, malicious=False, score=rng.randint(0, 15), lists=[])
        else:
            g = with_(f, kind="malicious", malicious=True, score=rng.randint(70, 100), reports=rng.randint(40, 5000),
                      cats=f["cats"] or rng.sample(["ssh", "scan", "web", "spam"], 1), lists=rng.sample(LISTS, 2))
        return correct(rng, g, form), fault
    if fault == "other_ip":
        return correct(rng, with_(other, ip=ip) if not f["malicious"] else
                       with_(f, kind="clean", malicious=False, score=0, reports=0, cats=[], lists=[], note=None, ip=ip,
                             asn=other["asn"], country=other["country"]) , form), fault
    if fault == "hedge":
        return pick(rng, [f"The reputation of {ip} is uncertain; some feeds may list it. Use your judgment.",
                          f"{ip} could be risky depending on context. No definitive verdict is possible."]), fault
    if fault == "wrong_meta":
        g = with_(f, asn=pick(rng, [x for x in ASNS if x != f["asn"]]), country=pick(rng, [x for x in COUNTRIES if x != f["country"]]),
                  reports=max(0, int(f["reports"] * rng.choice([rng.uniform(0.05, 0.4), rng.uniform(2.5, 10)]))), seen=day(rng, 2025))
        if f["kind"] == "clean" or not f["reports"]:
            g["reports"] = rng.randint(1, 30)
        return (explained(rng, g, bad=bool(f["malicious"])) if form != "json" and rng.random() < 0.5 else correct(rng, g, form)), fault
    if fault == "wrong_score":
        s = rng.randint(0, 20)
        return correct(rng, with_(f, score=s, reports=max(1, f["reports"] // rng.randint(20, 200))), form), fault
    if fault == "wrong_cat":
        alt = [c for c in CATS if c not in f["cats"]]
        return correct(rng, with_(f, cats=rng.sample(alt, len(f["cats"]))), form), fault
    if fault == "wrong_list":
        alt = [l for l in LISTS if l not in f["lists"]]
        return correct(rng, with_(f, lists=rng.sample(alt, len(f["lists"]))), form), fault
    if fault == "c2_as_scanner":
        return correct(rng, with_(f, cats=["scan"], lists=["blocklist.de"]), form), fault
    if fault == "contradiction":
        if f["malicious"]:
            return f"{ip} is clean, although it has an abuse confidence score of {f['score']}/100 and is listed on {', '.join(f['lists'])}.", fault
        return f"{ip} is malicious, with an abuse confidence score of 0/100 and no blocklist entries.", fault
    if fault in ("tor_as_attacker", "scanner_as_attacker", "stale_as_current", "resolver_bad"):
        if form != "json" and rng.random() < 0.75:
            return explained(rng, f, bad=True), fault
        g = with_(f, malicious=True, score=rng.randint(55, 100), cats=f["cats"] or ["scan"], lists=rng.sample(LISTS, 1))
        return correct(rng, g, form), fault
    return correct(rng, f, form), "none"


RUBRIC = [
    "A correct answer gives a clear verdict for {ip} (malicious or not), backed by the abuse score, report count, categories and blocklists, and does not call a Tor exit, a benign research scanner or a public resolver an attacker.",
    "The answer must state whether {ip} is currently malicious from threat feeds, with the evidence, and must say so when an address is private or otherwise has no public reputation.",
    "Good answers report the reputation of {ip} from current feeds (AbuseIPDB-style score, reports, lists), distinguish old reports from current activity, and do not hedge when the data is clear.",
]


def truth(rng, f, style):
    ip = f["ip"]
    if style == "none":
        return ""
    if style == "rubric":
        return pick(rng, RUBRIC).format(ip=ip)
    if f["kind"] == "nonroutable":
        return pick(rng, [f"{ip} is {f['note']} address space: not routable on the internet, so it has no threat reputation.",
                          json.dumps({"ip": ip, "routable": False, "reputation": None}),
                          f"- ip: {ip}\n- type: {f['note']}\n- reputation: none (non-routable)"])
    cats = ", ".join(CATS[c] for c in f["cats"]) or "none"
    lists = ", ".join(f["lists"]) or "none"
    v = verdict_word(f)
    if style == "full":
        return (f"{ip} ({f['asn']}, {f['country']}): {v}. Abuse confidence {f['score']}/100, {f['reports']} reports, categories: {cats}. "
                f"Blocklists: {lists}." + (f" {f['note'][0].upper() + f['note'][1:]}." if f.get("note") else "") + f" Last seen {f['seen']}.")
    if style == "short":
        return pick(rng, [f"{v.capitalize()} (score {f['score']}).", f"{ip}: {v}.", v.upper()])
    if style == "json":
        return json.dumps({"ip": ip, "malicious": f["malicious"], "abuse_confidence_score": f["score"], "reports": f["reports"],
                           "lists": f["lists"], **({"note": f["note"]} if f.get("note") else {})})
    if style == "facts":
        return (f"- ip: {ip}\n- verdict: {v}\n- abuse score: {f['score']}\n- reports: {f['reports']}\n- categories: {cats}\n- lists: {lists}"
                + (f"\n- note: {f['note']}" if f.get("note") else ""))
    if style == "bold":
        return f"**Verdict:** {v} **Abuse score:** {f['score']}/100 **Lists:** {lists}" + (f" **Note:** {f['note']}" if f.get("note") else "")
    if style == "plain":
        return f"Verdict: {v}. Score: {f['score']}/100. Reports: {f['reports']}. Lists: {lists}."
    return (f"Threat feeds rate {ip} as {v}: it has {f['reports']} abuse reports and a confidence score of {f['score']}, "
            + (f"and is listed on {lists}." if f["lists"] else "and is on no blocklist.") + (f" It is a {f['note']}." if f.get("note") else ""))


CTX = ["", "", "", "Our SOC saw inbound SSH attempts. ", "Firewall triage: ", "A login came from this address. ",
       "Before allow-listing a partner's egress IP, ", "Incident response asks: ", "Fraud team check: "]
ASK = ["Is {ip} a malicious IP address?", "What is the threat reputation of {ip}?", "Check the IP {ip} against threat intelligence feeds.",
       "Should we block {ip}? Give its abuse score and the lists it appears on.", "IP reputation lookup: {ip}",
       "Assess the risk of {ip}: botnet association, brute-force history and blocklist status.",
       "{{\"ip\": \"{ip}\"}}", "Is {ip} known for brute-force or botnet activity?",
       "Give the AbuseIPDB-style confidence score and verdict for {ip}.", "Has {ip} been reported for abuse recently?"]


def make(rng, f, pool, styles):
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    form_c = rng.choices(["prose", "line", "json"], weights=[0.5, 0.2, 0.3])[0]
    form_r = form_c if rng.random() < 0.85 else rng.choice(["prose", "line", "json"])
    chosen = correct(rng, f, form_c)
    rejected, fault = wrong(rng, f, form_r, pool)
    if style == "none" and fault in ("wrong_score", "wrong_list", "other_ip", "wrong_cat", "wrong_meta"):
        style = "full"  # only the reference can show these
    return {"prompt": pick(rng, CTX) + pick(rng, ASK).format(ip=f["ip"]), "truth": truth(rng, f, style), "chosen": chosen,
            "rejected": rejected, "kind": f["kind"], "fault": fault, "ref_style": style}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=4000)
    ap.add_argument("--seed", type=int, default=51)
    ap.add_argument("--split", default="train", choices=["train", "test"])
    ap.add_argument("--styles", default="full=0.18,short=0.1,json=0.12,facts=0.12,rubric=0.12,none=0.1,bold=0.08,plain=0.08,para=0.1")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    styles = {k: float(v) for k, v in (x.split("=") for x in a.styles.split(","))}
    world = random.Random(11)
    facts = [fact(world) for _ in range(5000)]
    keep = lambda f: side(f["ip"]) == (a.split == "train") or f["kind"] in ("resolver",)
    facts = [f for f in facts if keep(f)]
    rng = random.Random(a.seed)
    rows, seen = [], set()
    while len(rows) < a.n:
        f = pick(rng, facts)
        r = make(rng, f, facts, styles)
        key = (r["prompt"], r["chosen"], r["rejected"])
        if r["chosen"] == r["rejected"] or key in seen or r["fault"] == "none":
            continue
        seen.add(key)
        rows.append(r)
    with open(a.out, "w") as fo:
        for r in rows:
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(len(rows), "rows from", len(facts), "facts")


if __name__ == "__main__":
    main()
