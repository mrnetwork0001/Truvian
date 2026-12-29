#!/usr/bin/env python3
"""Preference pairs for a WEATHER_FORECAST adapter (both children of the family).

Synthetic facts, no network. Two kinds of pair, in proportion to the family's two children:

  WEATHER_FORECAST_GENERAL: a forecast for a place and window (high, low, peak chance of
  precipitation, condition). Worse answers: Fahrenheit figures reported as Celsius, high and
  low swapped, another day's forecast (today for tomorrow, or a later day), a same-named place
  elsewhere (Portland, Oregon for Portland, Maine), precipitation amount given as probability,
  a condition that contradicts the figures (sunny at 90% rain), the forecast of another city,
  the current temperature given as the day's high, a past day's observation given as forecast.

  WEATHER_FORECAST_VERIFY_GENERAL: whether a stated forecast verified against what a station
  recorded, under a stated rule (high within N degrees, rain call at a threshold). Worse
  answers: a strict reading that fails a forecast inside the tolerance, verified despite a high
  outside it, the forecast rainfall reported as observed, a dry day called wet, Fahrenheit read
  as Celsius, inches read as millimetres, the previous day's record, the forecast repeated as
  the record, the low compared instead of the high.

Places, stations and figures are invented for each seed (place names are real cities; the
numbers are not their weather). References come in the styles of the other generators.
Train and test use disjoint places (split by name hash). Our evaluation-pool rows are never read.
"""
import argparse
import hashlib
import json
import random

PLACES = [
    ("Portland", "Oregon, United States", "Portland", "Maine, United States"),
    ("Springfield", "Illinois, United States", "Springfield", "Massachusetts, United States"),
    ("Paris", "France", "Paris", "Texas, United States"),
    ("London", "United Kingdom", "London", "Ontario, Canada"),
    ("Richmond", "Virginia, United States", "Richmond", "British Columbia, Canada"),
    ("Cambridge", "United Kingdom", "Cambridge", "Massachusetts, United States"),
    ("Valencia", "Spain", "Valencia", "Venezuela"),
    ("Santiago", "Chile", "Santiago de Compostela", "Spain"),
    ("Kingston", "Jamaica", "Kingston", "Ontario, Canada"),
    ("Perth", "Australia", "Perth", "Scotland, United Kingdom"),
    ("Columbus", "Ohio, United States", "Columbus", "Georgia, United States"),
    ("San Jose", "California, United States", "San José", "Costa Rica"),
    ("Hamilton", "Ontario, Canada", "Hamilton", "New Zealand"),
    ("Victoria", "British Columbia, Canada", "Victoria", "Seychelles"),
    ("Newcastle", "Australia", "Newcastle upon Tyne", "United Kingdom"),
    ("Córdoba", "Argentina", "Córdoba", "Spain"),
    ("Alexandria", "Egypt", "Alexandria", "Virginia, United States"),
    ("Birmingham", "United Kingdom", "Birmingham", "Alabama, United States"),
]
CITIES = ["Denver", "Phoenix", "Seattle", "Chicago", "Miami", "Boston", "Atlanta", "Dallas", "Minneapolis", "Tucson",
          "Lisbon", "Madrid", "Berlin", "Warsaw", "Oslo", "Helsinki", "Rome", "Athens", "Istanbul", "Cairo", "Nairobi",
          "Lagos", "Accra", "Johannesburg", "Cape Town", "Mumbai", "Delhi", "Bangkok", "Hanoi", "Manila", "Jakarta",
          "Singapore", "Seoul", "Tokyo", "Osaka", "Sapporo", "Sydney", "Melbourne", "Auckland", "Lima", "Bogotá",
          "Quito", "Mexico City", "Monterrey", "Toronto", "Montreal", "Calgary", "Anchorage", "Honolulu", "Reykjavik",
          "Dublin", "Edinburgh", "Vienna", "Prague", "Budapest", "Bucharest", "Kyiv", "Tbilisi", "Dubai", "Riyadh",
          "Karachi", "Dhaka", "Kathmandu", "Ulaanbaatar", "Taipei", "Hong Kong", "Kuala Lumpur", "Perth WA",
          "Brisbane", "Adelaide", "Christchurch", "Santiago de Chile", "Buenos Aires", "Montevideo", "São Paulo",
          "Rio de Janeiro", "Salt Lake City", "Las Vegas", "Kansas City", "Nashville", "Raleigh", "Pittsburgh",
          "Detroit", "Cleveland", "Omaha", "Boise", "Albuquerque", "El Paso", "San Antonio", "Houston", "New Orleans",
          "Tampa", "Orlando", "Charleston", "Baltimore", "Buffalo", "Hartford", "Providence", "Burlington"]
COUNTRY = {"Denver": "Colorado, United States", "Phoenix": "Arizona, United States", "Seattle": "Washington, United States"}
COND_DRY = ["sunny", "clear", "mostly sunny", "partly cloudy", "mostly cloudy", "overcast", "hazy"]
COND_WET = ["light rain", "showers", "thunderstorms", "rain", "drizzle", "heavy rain", "snow showers"]
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December"]


def pick(rng, xs):
    return xs[rng.randrange(len(xs))]


def side(name):
    return int(hashlib.sha256(name.encode()).hexdigest()[:4], 16) % 100 < 85


def c2f(c):
    return c * 9 / 5 + 32


def date(rng, year=2026):
    d = rng.randint(1, 28)
    m = rng.randrange(12)
    return f"{pick(rng, DAYS)} {d} {MONTHS[m]} {year}", d, m


def fc(rng):
    """A forecast for one day."""
    hi = round(rng.uniform(-12, 41), 1)
    lo = round(hi - rng.uniform(3, 14), 1)
    pop = rng.choice([0, 5, 10, 15, 20, 30, 40, 55, 60, 70, 80, 90, 100])
    wet = pop >= 50
    amt = round(rng.uniform(1, 30), 1) if wet else 0.0
    cond = pick(rng, COND_WET if wet else COND_DRY)
    if hi < 1 and wet:
        cond = pick(rng, ["snow", "snow showers", "sleet"])
    return {"hi": hi, "lo": lo, "pop": pop, "amt": amt, "cond": cond}


def fnum(x, unit="C"):
    return f"{x:.0f} °{unit}" if abs(x - round(x)) < 1e-9 else f"{x:.1f} °{unit}"


def fc_answer(rng, form, place, when, f, unit="C", hi=None, lo=None, pop=None, cond=None):
    hi = f["hi"] if hi is None else hi
    lo = f["lo"] if lo is None else lo
    pop = f["pop"] if pop is None else pop
    cond = f["cond"] if cond is None else cond
    if form == "json":
        return json.dumps({"location": place, "when": when, "temp_max_c": round(hi, 1), "temp_min_c": round(lo, 1),
                           "precipitation_probability_pct": pop, "condition": cond})
    if form == "line":
        return f"{place}, {when}: high {fnum(hi, unit)}, low {fnum(lo, unit)}, {pop}% chance of precipitation, {cond}."
    return pick(rng, [
        f"For {when} in {place}, expect {cond} with a high of {fnum(hi, unit)} and a low of {fnum(lo, unit)}; the chance of precipitation peaks at {pop}%.",
        f"The forecast for {place} ({when}) is {cond}: high {fnum(hi, unit)}, low {fnum(lo, unit)}, precipitation chance {pop}%.",
        f"{place} {when}: {cond}, temperatures between {fnum(lo, unit)} and {fnum(hi, unit)}, {pop}% chance of rain.",
    ])


def make_forecast(rng, places, styles):
    p = pick(rng, places)
    place = p["name"]
    win = rng.choice([24, 24, 48, 72, 12, 6])
    d0, _, _ = date(rng)
    when = pick(rng, ["tomorrow", "today", f"the next {win} hours", d0])
    f = fc(rng)
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    faults = {"fahrenheit": 2, "swap": 1.5, "other_day": 2, "same_name": 1.5 if p.get("twin") else 0, "amount_as_pop": 1,
              "condition": 1.5, "other_city": 1.5, "current_as_high": 1, "observed": 0.8, "off_value": 1.5}
    if style == "none":
        for k in ("other_day", "other_city", "off_value", "observed"):
            faults[k] = 0
    fault = rng.choices(list(faults), weights=list(faults.values()))[0]
    form = rng.choices(["prose", "line", "json"], weights=[0.45, 0.25, 0.3])[0]
    ask = pick(rng, [
        "What is the weather forecast for {p} {w}?", "Forecast for {p}, {w}: high, low and chance of rain?",
        "Will it rain in {p} {w}? Give the forecast high and low too.", "{{\"location\": \"{p}\", \"window_hours\": {h}}}",
        "I'm planning an outdoor event in {p}. What's the forecast for {w}?", "Give me {p}'s forecast high and low for {w}, in Celsius.",
        "How hot will it get in {p} {w}?", "Weather outlook for {p} over {w}?"])
    prompt = pick(rng, ["", "", "A delivery planner asks: ", "For a farm's irrigation plan, ", "A traveller asks: "]) + \
        ask.format(p=place, w=when, h=win)
    chosen = fc_answer(rng, form, place, when, f)
    if fault == "fahrenheit":
        w = fc_answer(rng, form, place, when, f, unit="C", hi=round(c2f(f["hi"])), lo=round(c2f(f["lo"])))
    elif fault == "swap":
        w = fc_answer(rng, form, place, when, f, hi=f["lo"], lo=f["hi"])
    elif fault == "other_day":
        g = fc(rng)
        other = pick(rng, [x for x in ["today", "tomorrow", "the day after tomorrow", "next week"] if x != when])
        w = fc_answer(rng, form, place, other if rng.random() < 0.5 else when, g)
    elif fault == "same_name":
        w = fc_answer(rng, form, p["twin"], when, fc(rng))
    elif fault == "amount_as_pop":
        w = fc_answer(rng, form, place, when, f, pop=int(round(f["amt"])) if f["amt"] else rng.randint(1, 9))
        if not f["amt"]:
            w = fc_answer(rng, form, place, when, f, pop=min(100, f["pop"] + rng.choice([40, 50, 60])))
    elif fault == "condition":
        w = fc_answer(rng, form, place, when, f, cond=pick(rng, COND_DRY if f["pop"] >= 50 else COND_WET))
    elif fault == "other_city":
        o = pick(rng, [x for x in places if x is not p])
        w = fc_answer(rng, form, place, when, fc(rng))
        if rng.random() < 0.4:
            w = fc_answer(rng, form, o["name"], when, fc(rng))
    elif fault == "current_as_high":
        cur = round(f["lo"] + rng.uniform(0.5, 2.5), 1)
        w = fc_answer(rng, form, place, when, f, hi=cur)
    elif fault == "observed":
        w = fc_answer(rng, form, place, when, fc(rng))
    else:
        d = rng.choice([-1, 1]) * rng.uniform(4, 9)
        w = fc_answer(rng, form, place, when, f, hi=round(f["hi"] + d, 1), lo=round(f["lo"] + d, 1))
    src = pick(rng, ["Open-Meteo", "the national weather service", "MET Norway", "the ECMWF model run", "NOAA NWS"])
    truth = ""
    if style == "rubric":
        truth = pick(rng, [f"A correct answer gives the forecast for {place} for {when}: high and low in degrees Celsius, the chance of precipitation and the condition, consistent with each other.",
                           f"The answer must be for {place} (not a same-named place) and for {when}, in Celsius, with the high above the low."])
    elif style == "json":
        truth = json.dumps({"location": place, "when": when, "temp_max_c": f["hi"], "temp_min_c": f["lo"],
                            "precipitation_probability_pct": f["pop"], "condition": f["cond"], "source": src})
    elif style in ("full", "para"):
        truth = (f"Forecast for {place}, {when} ({src}): high {fnum(f['hi'])}, low {fnum(f['lo'])}, peak precipitation chance {f['pop']}%"
                 + (f", about {f['amt']} mm expected" if f["amt"] else "") + f"; {f['cond']}.")
    elif style == "short":
        truth = pick(rng, [f"High {fnum(f['hi'])}, low {fnum(f['lo'])}.", f"{fnum(f['hi'])} / {fnum(f['lo'])}, {f['pop']}% rain."])
    elif style == "facts":
        truth = f"- location: {place}\n- window: {when}\n- high: {fnum(f['hi'])}\n- low: {fnum(f['lo'])}\n- precipitation chance: {f['pop']}%\n- condition: {f['cond']}"
    elif style == "bold":
        truth = f"**High:** {fnum(f['hi'])} **Low:** {fnum(f['lo'])} **Rain chance:** {f['pop']}% **Condition:** {f['cond']}"
    elif style == "plain":
        truth = f"High: {fnum(f['hi'])}. Low: {fnum(f['lo'])}. Precipitation: {f['pop']}%. Source: {src}."
    return {"prompt": prompt, "truth": truth, "chosen": chosen, "rejected": w, "kind": "forecast", "fault": fault,
            "ref_style": style}


def make_verify(rng, places, styles):
    p = pick(rng, places)
    place = p["name"]
    st = f"{place.split(',')[0]} {pick(rng, ['International Airport', 'Airport', 'City', 'Downtown', 'Regional Airport'])}"
    sid = pick(rng, ["USW", "GHCND:US", "WMO ", "ICAO K", "ASN"]) + str(rng.randint(10000, 99999))
    dstr, _, _ = date(rng)
    tol = rng.choice([2.0, 2.0, 2.0, 3.0, 1.5, 2.5])
    thr = rng.choice([1.0, 1.0, 0.5, 0.2, 2.0])
    obs_hi = round(rng.uniform(-10, 40), 1)
    obs_lo = round(obs_hi - rng.uniform(3, 14), 1)
    obs_wet = rng.random() < 0.4
    obs_pr = round(rng.uniform(thr + 0.3, 40), 1) if obs_wet else round(rng.uniform(0, thr * 0.8), 1)
    case = rng.choices(["within", "outside", "rain_fc_dry", "dry_fc_wet", "both"], weights=[5, 2, 1.2, 1.2, 0.8])[0]
    if case == "within":
        fhi = round(obs_hi + rng.uniform(-tol * 0.9, tol * 0.9))
        frain = obs_wet
    elif case == "outside":
        fhi = round(obs_hi + rng.choice([-1, 1]) * rng.uniform(tol + 1.5, tol + 9))
        frain = obs_wet
    elif case == "rain_fc_dry":
        obs_wet, obs_pr = False, 0.0
        fhi, frain = round(obs_hi + rng.uniform(-1, 1)), True
    elif case == "dry_fc_wet":
        obs_wet, obs_pr = True, round(rng.uniform(thr + 1, 30), 1)
        fhi, frain = round(obs_hi + rng.uniform(-1, 1)), False
    else:
        fhi = round(obs_hi + rng.choice([-1, 1]) * rng.uniform(tol + 2, tol + 8))
        frain = not obs_wet
        if obs_wet:
            pass
        else:
            obs_pr = 0.0
    famt = round(rng.uniform(3, 25), 1) if frain else 0.0
    hi_ok = abs(fhi - obs_hi) <= tol
    rain_ok = frain == obs_wet
    ok = hi_ok and rain_ok
    funit = rng.choices(["C", "F"], weights=[0.8, 0.2])[0]
    fhi_txt = fnum(fhi) if funit == "C" else fnum(round(c2f(fhi)), "F")
    rain_txt = (f"{famt} mm of rain" if rng.random() < 0.8 else f"{famt / 25.4:.2f} in of rain") if frain else "no rain"
    fc_txt = f"a high of {fhi_txt} and {rain_txt}"
    style = rng.choices(list(styles), weights=list(styles.values()))[0]
    prompt = pick(rng, ["", "A wedding planner is checking the forecast used for an outdoor ceremony. ",
                        "An insurer is reviewing a weather claim. ", "A crop adviser is auditing last month's forecasts. ",
                        "A logistics team is scoring its forecast vendor. "]) + pick(rng, [
        f"Forecasters had called for {fc_txt} in {place} on {dstr}. What did {st} ({sid}) record that day, and did the forecast verify (high within {tol:g} °C, rain/no-rain at {thr:g} mm)?",
        f"Did the forecast of {fc_txt} for {place} on {dstr} verify? Use {st}'s record; rule: high within {tol:g} °C and the rain call right at {thr:g} mm.",
        f"Verify this forecast for {place}, {dstr}: {fc_txt}. Station {sid}. Tolerance {tol:g} °C on the high; wet means at least {thr:g} mm.",
        f"{{\"location\": \"{place}\", \"date\": \"{dstr}\", \"forecast\": \"{fc_txt}\", \"rule\": \"high within {tol:g} C, rain at {thr:g} mm\"}} verified?"])
    cond = "rain" if obs_wet else "dry"

    def rec(hi, lo, pr, verdict, why=""):
        c = "rain" if pr >= thr else "dry"
        return (f"Recorded high {hi:.1f} °C, low {lo:.1f} °C, precipitation {pr:.1f} mm ({c}); forecast {fc_txt}: "
                f"{'verified' if verdict else 'not verified'}" + (f" ({why})" if why else "") + ".")

    def reason(hi_good, rain_good, d):
        parts = [f"high {'within' if hi_good else 'off by'} {d:.1f} °C" if not hi_good else f"high within {tol:g} °C ({d:.1f} °C off)",
                 "rain call right" if rain_good else "rain call wrong"]
        return "; ".join(parts)

    d = abs(fhi - obs_hi)
    form = rng.choices(["prose", "json"], weights=[0.75, 0.25])[0]

    def ans(hi, lo, pr, verdict, why=None):
        if why is None:  # half the answers explain the verdict from their own figures
            d2 = abs(fhi - hi)
            why = reason(d2 <= tol, (pr >= thr) == frain, d2) if rng.random() < 0.5 else ""
        if form == "json":
            return json.dumps({"location": place, "date": dstr, "observed_high_c": round(hi, 1), "observed_low_c": round(lo, 1),
                               "precipitation_mm": round(pr, 1), "verified": verdict, **({"reason": why} if why else {})})
        return rec(hi, lo, pr, verdict, why)

    chosen = ans(obs_hi, obs_lo, obs_pr, ok)
    faults = {"strict": 3 if ok and d > 0.05 else 0, "loose": 3 if not hi_ok else 0, "fc_rain_as_obs": 2 if frain and not obs_wet else 0,
              "dry_as_wet": 2 if obs_wet and not frain else 0, "fahrenheit": 2 if funit == "F" else 0,
              "inches": 1.5 if "in of rain" in rain_txt else 0, "prev_day": 1.5, "repeat_fc": 2, "low_compared": 1, "flip": 1.5}
    if style == "none":
        faults["prev_day"] = 0
    fault = rng.choices(list(faults), weights=list(faults.values()))[0]
    if fault == "strict":
        w = ans(obs_hi, obs_lo, obs_pr, False, pick(rng, [reason(False, rain_ok, d), "the forecast high does not exactly equal the recorded high"]))
    elif fault == "loose":
        w = ans(obs_hi, obs_lo, obs_pr, True, reason(True, True, d) if rng.random() < 0.6 else "")
    elif fault == "fc_rain_as_obs":
        w = ans(obs_hi, obs_lo, famt, hi_ok)
    elif fault == "dry_as_wet":
        w = ans(obs_hi, obs_lo, 0.0, hi_ok)
    elif fault == "fahrenheit":
        fh = round(c2f(fhi))
        w = ans(obs_hi, obs_lo, obs_pr, abs(fh - obs_hi) <= tol and rain_ok, reason(abs(fh - obs_hi) <= tol, rain_ok, abs(fh - obs_hi)))
        if (abs(fh - obs_hi) <= tol and rain_ok) == ok:
            w = ans(obs_hi, obs_lo, obs_pr, not ok, reason(ok is False, rain_ok, abs(fh - obs_hi)))
    elif fault == "inches":
        mm = round(famt / 25.4, 2)
        w = ans(obs_hi, obs_lo, obs_pr, hi_ok and ((mm >= thr) == obs_wet), f"forecast {mm} mm of rain")
        if (hi_ok and ((mm >= thr) == obs_wet)) == ok:
            w = ans(obs_hi, obs_lo, obs_pr, not ok, f"forecast {mm} mm of rain")
    elif fault == "prev_day":
        ph = round(obs_hi + rng.choice([-1, 1]) * rng.uniform(2, 7), 1)
        pl = round(ph - rng.uniform(3, 12), 1)
        pp = round(rng.uniform(0, 20), 1) if rng.random() < 0.5 else 0.0
        v = abs(fhi - ph) <= tol and ((pp >= thr) == frain)
        w = ans(ph, pl, pp, v)
    elif fault == "repeat_fc":
        w = ans(float(fhi), obs_lo, famt, True)
    elif fault == "low_compared":
        v = abs(fhi - obs_lo) <= tol and rain_ok
        w = ans(obs_hi, obs_lo, obs_pr, v, reason(abs(fhi - obs_lo) <= tol, rain_ok, abs(fhi - obs_lo)))
        if v == ok:
            w = ans(obs_hi, obs_lo, obs_pr, not ok, reason(not ok, rain_ok, abs(fhi - obs_lo)))
    else:
        w = ans(obs_hi, obs_lo, obs_pr, not ok, reason(not hi_ok, rain_ok, d) if rng.random() < 0.5 else "")
    v = "Verified" if ok else "Not verified"
    truth = ""
    if style == "rubric":
        truth = f"A correct answer reports {st}'s recorded high, low and precipitation for {dstr} and applies the stated rule (high within {tol:g} °C, rain/no-rain at {thr:g} mm), converting units where the forecast is in Fahrenheit or inches."
    elif style in ("full", "para"):
        truth = (f"{v}. {place}, {dstr}: observed high {obs_hi:.1f} C, low {obs_lo:.1f} C, precipitation {obs_pr:.1f} mm (condition {cond}). "
                 f"Forecast: {fc_txt}. Rule: verifies when the high is within {tol:g} C and rain/no-rain matches at {thr:g} mm; "
                 f"{'high difference ' + format(d, '.1f') + ' C' if hi_ok else 'forecast high missed by ' + format(d, '.1f') + ' C'}"
                 f"{'' if rain_ok else ' and the rain call was wrong'}. Station: {st} ({sid}).")
    elif style == "short":
        truth = pick(rng, [f"{v}.", f"{v}: recorded high {obs_hi:.1f} C, {obs_pr:.1f} mm."])
    elif style == "json":
        truth = json.dumps({"verified": ok, "observed_high_c": obs_hi, "observed_low_c": obs_lo, "precipitation_mm": obs_pr,
                            "station": sid, "rule": f"high within {tol:g} C; rain at {thr:g} mm"})
    elif style == "facts":
        truth = f"- verdict: {v.lower()}\n- observed high: {obs_hi:.1f} C\n- observed low: {obs_lo:.1f} C\n- precipitation: {obs_pr:.1f} mm\n- station: {sid}"
    elif style == "bold":
        truth = f"**Verdict:** {v} **Observed high:** {obs_hi:.1f} °C **Precipitation:** {obs_pr:.1f} mm **Station:** {sid}"
    elif style == "plain":
        truth = f"Verdict: {v}. Observed high {obs_hi:.1f} C, low {obs_lo:.1f} C, precipitation {obs_pr:.1f} mm."
    return {"prompt": prompt, "truth": truth, "chosen": chosen, "rejected": w, "kind": "verify", "fault": fault,
            "ref_style": style}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=4000)
    ap.add_argument("--seed", type=int, default=61)
    ap.add_argument("--split", default="train", choices=["train", "test"])
    ap.add_argument("--verify-share", type=float, default=0.5)
    ap.add_argument("--styles", default="full=0.2,short=0.1,json=0.12,facts=0.12,rubric=0.12,none=0.08,bold=0.08,plain=0.08,para=0.1")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    styles = {k: float(v) for k, v in (x.split("=") for x in a.styles.split(","))}
    places = [{"name": f"{c}, {COUNTRY.get(c, 'n/a')}" if c in COUNTRY else c} for c in CITIES]
    for a1, r1, a2, r2 in PLACES:
        places.append({"name": f"{a1}, {r1}", "twin": f"{a2}, {r2}"})
        places.append({"name": f"{a2}, {r2}", "twin": f"{a1}, {r1}"})
    places = [p for p in places if side(p["name"]) == (a.split == "train")]
    rng = random.Random(a.seed)
    rows, seen = [], set()
    while len(rows) < a.n:
        r = make_verify(rng, places, styles) if rng.random() < a.verify_share else make_forecast(rng, places, styles)
        key = (r["prompt"], r["chosen"], r["rejected"])
        if r["chosen"] == r["rejected"] or key in seen:
            continue
        seen.add(key)
        rows.append(r)
    with open(a.out, "w") as fo:
        for r in rows:
            fo.write(json.dumps(r, ensure_ascii=False) + "\n")
    print(len(rows), "rows,", len(places), "places")


if __name__ == "__main__":
    main()
