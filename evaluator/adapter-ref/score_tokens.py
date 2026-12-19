"""Pairwise accuracy of lora-v2 packages on a batch the node sent to a runnable URL.

The gate on the scorer VPS keeps every /v3/* batch under /opt/truvian-scorer/node-batches/
(adapter_hash, foundation_hash, tokenizer_hash, input_root, batch: [{"tokens": [...]}, ...]).
This scores those token ids directly, the same input adapterexec gets, and reads the batch as
consecutive pairs (first text = the better answer, second = the worse one), the way the node
builds its public-pair check.

    python score_tokens.py --kit ~/telegraph-kit/kit --batch batch.json \
        foundation incumbents/VENDOR_VERIFY-1432.safetensors runs/vv1/... runs/vv2/...
"""
import argparse
import json
import sys
from pathlib import Path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--kit", required=True)
    ap.add_argument("--batch", required=True)
    ap.add_argument("--show", action="store_true", help="print each pair's margins")
    ap.add_argument("packages", nargs="+")
    a = ap.parse_args()
    kit = Path(a.kit).expanduser()
    sys.path.insert(0, str(kit))
    import torch
    from safetensors import safe_open
    from transformers import AutoModelForSequenceClassification
    from float_runtime.train_adapter import verify_training_base

    base = kit / "foundation" / "training-base"
    verify_training_base(base)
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

    b = json.load(open(a.batch))
    texts = [x["tokens"] for x in b["batch"]]
    print(f"batch: adapter_hash {b.get('adapter_hash')} items {len(texts)} input_root {b.get('input_root')}")
    for pkg in a.packages:
        load(pkg)
        out = []
        with torch.no_grad():
            for t in texts:
                ids = torch.tensor([t[:512]], device=dev)
                lg = model(input_ids=ids, attention_mask=torch.ones_like(ids)).logits.float()
                out.append(float(lg[0, 1] - lg[0, 0]))
        wins = [out[i] > out[i + 1] for i in range(0, len(out) - 1, 2)]
        name = Path(pkg).stem if pkg != "foundation" else "foundation"
        print(f"{name:48s} {sum(wins):3d}/{len(wins)} {100 * sum(wins) / max(1, len(wins)):6.2f}%")
        if a.show:
            print("  " + " ".join(f"{i}:{'+' if w else '-'}({out[2 * i] - out[2 * i + 1]:+.2f})" for i, w in enumerate(wins)))


if __name__ == "__main__":
    main()
