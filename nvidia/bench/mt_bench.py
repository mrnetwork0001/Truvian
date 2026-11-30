"""Specialist vs general model on translation, on NVIDIA's hosted API.

Same sentences, same references, same scoring for every model:
  - test set: WMT23 general (sacrebleu -t wmt23), the professional reference
    translations, 40 sentences per pair picked deterministically (every k-th
    line of at most 400 characters), pairs en-de, en-zh, en-ja, en-ru
  - quality: chrF and BLEU (sacrebleu) of each model's output against the references
  - speed: wall-clock seconds per request from this machine, p50 and p95
  - size of the answer: completion tokens as the API reports them (a reasoning
    model's hidden reasoning tokens included, since they are billed and waited for)

    python nvidia/bench/mt_bench.py <sacrebleu-data-dir> [n_per_pair]

The data dir holds src.<pair> and ref.<pair> from `sacrebleu -t wmt23 -l <pair> --echo src|ref`.
Writes nvidia/bench/results/<model>.jsonl (every request) and summary.json.
"""
import json, os, statistics, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import sacrebleu

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "nvidia" / "bench" / "results"
API = "https://integrate.api.nvidia.com/v1/chat/completions"
PAIRS = ["en-de", "en-zh", "en-ja", "en-ru"]
LANG = {"de": "German", "zh": "Simplified Chinese", "ja": "Japanese", "ru": "Russian"}
# Riva Translate's system message is the pair, in lowercase (tested 2026-11-30: "en-zh-CN" returned garbage)
RIVA_PAIR = {"en-de": "en-de", "en-zh": "en-zh-cn", "en-ja": "en-ja", "en-ru": "en-ru"}

MODELS = {
    "riva-translate-4b": {
        "id": "nvidia/riva-translate-4b-instruct-v2",
        "messages": lambda pair, text: [{"role": "system", "content": RIVA_PAIR[pair]}, {"role": "user", "content": text}],
        "max_tokens": 1024,
    },
    "nemotron-3-ultra-550b": {
        "id": "nvidia/nemotron-3-ultra-550b-a55b",
        "messages": lambda pair, text: [{"role": "user", "content": f"Translate the following English text into {LANG[pair.split('-')[1]]}. Reply with the translation only, nothing else.\n\n{text}"}],
        "max_tokens": 4096,
    },
}


def key() -> str:
    for line in (ROOT / ".env").read_text().splitlines():
        if line.startswith("NVIDIA_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("NVIDIA_API_KEY is not set in .env")


def sample(data: Path, pair: str, n: int):
    src = (data / f"src.{pair}").read_text().splitlines()
    ref = (data / f"ref.{pair}").read_text().splitlines()
    ok = [i for i, s in enumerate(src) if 20 <= len(s) <= 400]
    step = max(1, len(ok) // n)
    idx = ok[::step][:n]
    return [(i, src[i], ref[i]) for i in idx]


def call(k: str, model: dict, pair: str, text: str):
    body = json.dumps({"model": model["id"], "messages": model["messages"](pair, text), "max_tokens": model["max_tokens"], "temperature": 0}).encode()
    for attempt in range(4):
        req = urllib.request.Request(API, data=body, headers={"Authorization": f"Bearer {k}", "Content-Type": "application/json"})
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                d = json.load(r)
            dt = time.time() - t0
            msg = d["choices"][0]["message"]
            out = (msg.get("content") or "").strip()
            return {"out": out, "seconds": round(dt, 3), "usage": d.get("usage"), "error": None}
        except Exception as e:  # rate limit or a transient failure: back off and retry
            err = str(e)
            time.sleep(3 * (attempt + 1))
    return {"out": "", "seconds": None, "usage": None, "error": err}


def main():
    data = Path(sys.argv[1])
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 40
    k = key()
    OUT.mkdir(parents=True, exist_ok=True)
    jobs = [(pair, i, s, r) for pair in PAIRS for (i, s, r) in sample(data, pair, n)]
    summary = {"test_set": "WMT23 general (sacrebleu)", "per_pair": n, "pairs": PAIRS, "models": {}}
    for name, model in MODELS.items():
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(lambda j: (j, call(k, model, j[0], j[2])), jobs))
        with open(OUT / f"{name}.jsonl", "w") as f:
            for (pair, i, s, r), res in results:
                f.write(json.dumps({"pair": pair, "line": i, "src": s, "ref": r, **res}, ensure_ascii=False) + "\n")
        m = {"model": model["id"], "pairs": {}}
        for pair in PAIRS:
            rows = [(j, res) for j, res in results if j[0] == pair]
            hyps = [res["out"] for _, res in rows]
            refs = [j[3] for j, _ in rows]
            tok = "zh" if pair == "en-zh" else "ja-mecab" if pair == "en-ja" else "13a"
            try:
                bleu = sacrebleu.corpus_bleu(hyps, [refs], tokenize=tok).score
            except Exception:
                bleu = sacrebleu.corpus_bleu(hyps, [refs], tokenize="char").score
            chrf = sacrebleu.corpus_chrf(hyps, [refs]).score
            secs = [res["seconds"] for _, res in rows if res["seconds"] is not None]
            comp = [res["usage"]["completion_tokens"] for _, res in rows if res["usage"]]
            m["pairs"][pair] = {
                "n": len(rows), "errors": sum(1 for _, res in rows if res["error"]),
                "chrF": round(chrf, 2), "BLEU": round(bleu, 2),
                "p50_seconds": round(statistics.median(secs), 2) if secs else None,
                "p95_seconds": round(sorted(secs)[int(0.95 * (len(secs) - 1))], 2) if secs else None,
                "mean_completion_tokens": round(statistics.mean(comp), 1) if comp else None,
            }
        allp = m["pairs"].values()
        m["mean_chrF"] = round(statistics.mean(p["chrF"] for p in allp), 2)
        m["mean_p50_seconds"] = round(statistics.mean(p["p50_seconds"] for p in allp if p["p50_seconds"] is not None), 2)
        m["mean_completion_tokens"] = round(statistics.mean(p["mean_completion_tokens"] for p in allp if p["mean_completion_tokens"]), 1)
        summary["models"][name] = m
        print(name, json.dumps(m))
    (OUT / "summary.json").write_text(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
