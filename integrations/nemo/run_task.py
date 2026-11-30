#!/usr/bin/env python3
"""Run one task through a NeMo Agent Toolkit workflow and record what happened.

    integrations/nemo/.venv/bin/python integrations/nemo/run_task.py \
        --id treasury --config integrations/nemo/configs/telegraph_agent.yml --input "..."

Runs `nat run` (the real NAT CLI) with the given config, captures NAT's file
trace, and writes integrations/nemo/runs/<id>.json with: the task, the model,
every tool call and its full output (Telegraph receipts, signal links, cost,
latency), the model's token use, the final answer and wall-clock latency.

Environment is read from the repository's .env (never printed): NVIDIA_API_KEY,
TELEGRAPH_API_KEY, and optionally NIM_MODEL and TELEGRAPH_MAX_USD.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

from dotenv import dotenv_values

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
NAT = HERE / ".venv" / "bin" / "nat"
SECRET_KEYS = ("NVIDIA_API_KEY", "TELEGRAPH_API_KEY")


def scrub(text: str, secrets: list[str]) -> str:
    for s in secrets:
        if s and len(s) > 6:
            text = text.replace(s, "<redacted>")
    return text


def maybe_json(value):
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return value
    return value


def tool_output(raw):
    """MCP tool results arrive as text; Telegraph's are JSON documents."""
    out = maybe_json(raw)
    if isinstance(out, dict) and "content" in out and isinstance(out["content"], list):
        texts = [c.get("text") for c in out["content"] if isinstance(c, dict)]
        out = maybe_json("\n".join(t for t in texts if t))
    return out


def parse_trace(path: Path) -> dict:
    tools, llm_calls = [], []
    if not path.exists():
        return {"tool_calls": tools, "llm_calls": llm_calls, "note": "no trace written"}
    starts: dict[str, dict] = {}
    for line in path.read_text().splitlines():
        try:
            ev = json.loads(line)
        except ValueError:
            continue
        p = ev.get("payload", ev)
        etype = p.get("event_type")
        uuid = p.get("UUID") or p.get("uuid")
        name = p.get("name")
        data = p.get("data") or {}
        ts = p.get("event_timestamp")
        # NAT 1.9 emits MCP tools as FUNCTION_START/END named "<group>__<tool>";
        # the workflow itself is "<workflow>". TOOL_* is kept for other agents.
        is_tool = etype in ("TOOL_START", "TOOL_END") or (
            etype in ("FUNCTION_START", "FUNCTION_END") and name and name != "<workflow>")
        if not is_tool and etype not in ("LLM_END",):
            continue
        if etype in ("TOOL_START", "FUNCTION_START"):
            starts[uuid] = {"name": name, "input": maybe_json(data.get("input")), "t0": ts}
        elif etype in ("TOOL_END", "FUNCTION_END"):
            s = starts.pop(uuid, {"name": name, "input": None, "t0": None})
            tools.append({
                "tool": s["name"] or name,
                "input": s["input"] if s["input"] is not None else maybe_json(data.get("input")),
                "output": tool_output(data.get("output")),
                "seconds": round(ts - s["t0"], 2) if ts and s["t0"] else None,
            })
        elif etype == "LLM_END":
            usage = (p.get("usage_info") or {}).get("token_usage") or {}
            llm_calls.append({
                "model": name,
                "prompt_tokens": usage.get("prompt_tokens"),
                "completion_tokens": usage.get("completion_tokens"),
                "total_tokens": usage.get("total_tokens"),
            })
    return {"tool_calls": tools, "llm_calls": llm_calls}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--id", required=True, help="run id, used for the output file name")
    ap.add_argument("--config", required=True)
    ap.add_argument("--input", required=True)
    ap.add_argument("--label", default="", help="free text describing the task")
    args = ap.parse_args()

    env = dict(os.environ)
    for k, v in dotenv_values(ROOT / ".env").items():
        if v is not None and k not in env:
            env[k] = v
    for k in SECRET_KEYS:
        if not env.get(k):
            print(f"{k} is not set", file=sys.stderr)
            return 2
    secrets = [env[k] for k in SECRET_KEYS]

    runs = HERE / "runs"
    runs.mkdir(exist_ok=True)
    trace = runs / f".{args.id}.trace.jsonl"
    trace.unlink(missing_ok=True)
    env["NAT_TRACE_PATH"] = str(trace)
    model = env.get("NIM_MODEL", "nvidia/nemotron-3-ultra-550b-a55b")

    started = dt.datetime.now(dt.timezone.utc)
    t0 = time.monotonic()
    proc = subprocess.run([str(NAT), "run", "--config_file", args.config, "--input", args.input],
                          cwd=ROOT, env=env, capture_output=True, text=True, timeout=900)
    seconds = round(time.monotonic() - t0, 1)
    out = re.sub(r"\x1b\[[0-9;]*m", "", scrub(proc.stdout + proc.stderr, secrets))

    m = re.search(r"Workflow Result:\s*\n(.*?)(?:\n-{10,}|\Z)", out, re.S)
    answer = m.group(1).strip() if m else None
    if answer and answer.startswith("[") and answer.endswith("]"):
        try:
            import ast
            parsed = ast.literal_eval(answer)
            if isinstance(parsed, list) and len(parsed) == 1:
                answer = parsed[0]
        except (ValueError, SyntaxError):
            pass

    parsed = parse_trace(trace)
    tg = [t for t in parsed["tool_calls"] if isinstance(t["output"], dict) and "cost_usd" in t["output"]]
    record = {
        "id": args.id,
        "label": args.label,
        "framework": "NVIDIA NeMo Agent Toolkit (nvidia-nat 1.9.0), `nat run`",
        "config": os.path.relpath(Path(args.config).resolve(), ROOT),
        "model": model,
        "model_endpoint": "https://integrate.api.nvidia.com/v1 (NVIDIA-hosted NIM, build.nvidia.com)",
        "task": args.input,
        "started_at": started.isoformat(timespec="seconds"),
        "wall_seconds": seconds,
        "exit_code": proc.returncode,
        "tool_calls": parsed["tool_calls"],
        "llm_calls": parsed["llm_calls"],
        "telegraph": {
            "asks": len(tg),
            "cost_usd": round(sum(float(t["output"].get("cost_usd") or 0) for t in tg), 4),
            "answers": [{
                "intent": t["output"].get("intent"),
                "ok": t["output"].get("ok"),
                "miner": t["output"].get("miner"),
                "signal_url": t["output"].get("signal_url"),
                "receipt_hash": (t["output"].get("receipt") or {}).get("hash"),
                "latency_ms": t["output"].get("latency_ms"),
            } for t in tg],
            "network": "Telegraph Season II devnode, paid in test USDC",
        },
        "final_answer": answer,
        "trace_note": "NAT file trace parsed into tool_calls/llm_calls; raw trace not committed",
    }
    if answer is None:
        record["raw_output_tail"] = out[-4000:]
    text = scrub(json.dumps(record, indent=2, ensure_ascii=False, default=str), secrets)
    (runs / f"{args.id}.json").write_text(text + "\n")
    trace_text = scrub(trace.read_text(), secrets) if trace.exists() else ""
    if trace.exists():
        trace.write_text(trace_text)
    print(json.dumps({"id": args.id, "exit": proc.returncode, "seconds": seconds,
                      "telegraph_asks": len(tg), "telegraph_cost_usd": record["telegraph"]["cost_usd"],
                      "tools": [t["tool"] for t in parsed["tool_calls"]]}, indent=2))
    print("\nFINAL ANSWER:\n" + (answer or "(none; see raw_output_tail)"))
    return proc.returncode


if __name__ == "__main__":
    sys.exit(main())
