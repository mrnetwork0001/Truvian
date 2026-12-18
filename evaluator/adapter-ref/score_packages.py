"""Pairwise accuracy of lora-v2 adapter packages on the reference-judging foundation (ec915083).

Loads the foundation's own PyTorch weights (the kit's training base) once, then for each
package merges its deltas into the attention projections (W += alpha/r * (A @ B)^T, exactly
the graph's y = x.W^T + b + ((x.A).B) * s) and swaps in its head. "foundation" means no
deltas and the foundation's released head (head.safetensors): the node's opponent when a
seat is empty. Inputs are rendered and cut by the kit's own render_with_ref and tokenizer,
so the text matches the node's.

    python score_packages.py --kit ~/telegraph-kit/kit --pairs test.jsonl \
        foundation incumbents/SANCTIONS_SCREENING_MATCH-1453.safetensors runs/ssm1/SSM.safetensors

A pair is won when score(chosen) > score(rejected). Per-pair outcomes go to --out (JSONL),
so two packages can be compared on the same pairs (wins, losses, "+2 pairs" margins).
"""
import argparse
import json
import sys
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--kit", required=True)
    ap.add_argument("--pairs", required=True, nargs="+")
    ap.add_argument("--batch", type=int, default=8)
    ap.add_argument("--out", default=None, help="per-pair outcomes, JSONL")
    ap.add_argument("--by", default=None, help="row field to break accuracy down by, e.g. kind")
    ap.add_argument("packages", nargs="+")
    a = ap.parse_args()

    kit = Path(a.kit).expanduser()
    sys.path.insert(0, str(kit))
    import torch
    from safetensors import safe_open
    from transformers import AutoModelForSequenceClassification
    from float_runtime.train_adapter import load_foundation_tokenizer, render_with_ref, verify_training_base

    base = kit / "foundation" / "training-base"
    verify_training_base(base)
    tok = load_foundation_tokenizer(base)
    dev = torch.device("mps" if torch.backends.mps.is_available() else
                       "cuda" if torch.cuda.is_available() else "cpu")
    model = AutoModelForSequenceClassification.from_pretrained(
        base, num_labels=2, torch_dtype=torch.float32, attn_implementation="eager").to(dev).eval()

    layers = model.deberta.encoder.layer
    mods = {}
    for i, layer in enumerate(layers):
        mods[(i, "attn.query")] = layer.attention.self.query_proj
        mods[(i, "attn.key")] = layer.attention.self.key_proj
        mods[(i, "attn.value")] = layer.attention.self.value_proj
        mods[(i, "attn.out")] = layer.attention.output.dense
    orig = {k: m.weight.detach().clone() for k, m in mods.items()}

    def read(path):
        with safe_open(str(path), "pt") as s:
            return s.metadata() or {}, {k: s.get_tensor(k) for k in s.keys()}

    _, fhead = read(kit / "foundation" / "head.safetensors")

    def load(pkg):
        with torch.no_grad():
            for k, m in mods.items():
                m.weight.copy_(orig[k])
            if pkg == "foundation":
                t, scale = fhead, 0.0
            else:
                meta, t = read(pkg)
                scale = float(meta["alpha"]) / int(meta["rank"])
                for (i, tgt), m in mods.items():
                    ka, kb = f"lora.{i}.{tgt}.A", f"lora.{i}.{tgt}.B"
                    if ka in t:
                        m.weight.add_((t[ka].to(dev) @ t[kb].to(dev)).T * scale)
            model.classifier.weight.copy_(t["head.weight"].T.to(dev))
            model.classifier.bias.copy_(t["head.bias"].to(dev))

    rows = []
    for f in a.pairs:
        for line in open(f):
            if line.strip():
                r = json.loads(line)
                r["_file"] = Path(f).name
                rows.append(r)

    def scores(texts):
        out = []
        with torch.no_grad():
            for i in range(0, len(texts), a.batch):
                enc = tok(texts[i:i + a.batch], truncation=True, max_length=512, padding=True,
                          return_tensors="pt").to(dev)
                lg = model(**enc).logits.float()
                out += (lg[:, 1] - lg[:, 0]).tolist()
        return out

    ref = lambda r: r.get("truth") or r.get("reference") or ""
    ch = [render_with_ref(r["prompt"], ref(r), r["chosen"]) for r in rows]
    rj = [render_with_ref(r["prompt"], ref(r), r["rejected"]) for r in rows]
    results = {}
    for pkg in a.packages:
        load(pkg)
        sc, sr = scores(ch), scores(rj)
        win = [c > r for c, r in zip(sc, sr)]
        name = Path(pkg).stem if pkg != "foundation" else "foundation"
        results[name] = {"wins": win, "margin": [c - r for c, r in zip(sc, sr)]}
        line = f"{name:48s} {sum(win):5d}/{len(win)} {100 * sum(win) / len(win):6.2f}%"
        if a.by:
            groups = {}
            for r, w in zip(rows, win):
                g = groups.setdefault(str(r.get(a.by, r["_file"])), [0, 0])
                g[0] += w
                g[1] += 1
            line += "  " + " ".join(f"{k}:{v[0]}/{v[1]}" for k, v in sorted(groups.items()))
        print(line, flush=True)
    if a.out:
        with open(a.out, "w") as fo:
            for i, r in enumerate(rows):
                fo.write(json.dumps({"i": i, "file": r["_file"], "kind": r.get(a.by) if a.by else None,
                                     **{n: {"win": v["wins"][i], "margin": round(v["margin"][i], 4)}
                                        for n, v in results.items()}}) + "\n")


if __name__ == "__main__":
    main()
