"""Speed test for the AI Insight: today's setup vs faster model/effort/thinking options, on the same cards.

Each config gets one AI call per card (no retry), in mixed order so service speed drifts hit all configs alike.
Reports seconds, how often the app's checks pass on the first try, how complete the cards are, and cost.
Spends real money (about $1.50 for the default 12 cards x 4 configs). Stops early if it passes BUDGET.
Usage:  .venv\\Scripts\\python scripts/ai_speed_test.py
"""
from __future__ import annotations

import json
import random
import statistics as st
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.stdout.reconfigure(encoding="utf-8")

from api.main import ai_tab_input, get_bundle  # noqa: E402
from config.settings import settings  # noqa: E402
from core.ai_summary.client import AIClient, AIError, cost_usd, user_message  # noqa: E402
from core.ai_summary.validator import validate  # noqa: E402

BUDGET = 1.50
TICKERS = ("AAPL", "JPM", "PLUG")
TABS = ("summary", "financials", "valuation", "ownership_sentiment")
CONFIGS = {
    "today: Opus 5.5, medium": dict(ai_model="claude-opus-5-5", ai_effort="medium", ai_thinking="on"),
    "Opus 5.5, low": dict(ai_model="claude-opus-5-5", ai_effort="low", ai_thinking="on"),
    "Sonnet 5.5, thinking off": dict(ai_model="claude-sonnet-5-5", ai_effort="medium", ai_thinking="off"),
    "Haiku 5.5, thinking off": dict(ai_model="claude-haiku-5-5", ai_effort="medium", ai_thinking="off"),
}
OUT = Path(__file__).resolve().parent.parent / "core" / "ai_summary" / "samples" / "_speed_test.json"


def main() -> None:
    if not settings.ai_enabled:
        sys.exit("AI is off: set ANTHROPIC_API_KEY in .env.")
    inputs = []
    for t in TICKERS:
        get_bundle(t)
        for tab in TABS:
            _, ti = ai_tab_input(t, tab, "en", "USD", False)
            inputs.append((t, tab, ti))
    clients = {name: AIClient(replace(settings, **cfg)) for name, cfg in CONFIGS.items()}
    jobs = [(i, name) for i in range(len(inputs)) for name in CONFIGS]
    random.seed(7)
    random.shuffle(jobs)
    spent = [0.0]
    rows: list[dict] = []

    def run(job):
        i, name = job
        if spent[0] > BUDGET:
            return None
        t, tab, ti = inputs[i]
        msg = user_message(tab, "en", "USD", ti.payload)
        t0 = time.perf_counter()
        try:
            r = clients[name].summarize(msg)
        except AIError as e:
            return {"config": name, "ticker": t, "tab": tab, "seconds": round(time.perf_counter() - t0, 1), "error": str(e)}
        secs = time.perf_counter() - t0
        c = cost_usd(r.usage, r.model) or 0
        spent[0] += c
        chk = validate(r.summary, ti.payload, tab, ti.strengths, ti.risks)
        return {"config": name, "ticker": t, "tab": tab, "seconds": round(secs, 1), "cost": c, "output_tokens": r.usage.output_tokens,
                "passed": chk.ok, "failures": chk.failures[:3], "points": len(r.summary.bullish) + len(r.summary.bearish),
                "summary": r.summary.model_dump()}

    with ThreadPoolExecutor(max_workers=4) as pool:
        for k, row in enumerate(pool.map(run, jobs), 1):
            if row:
                rows.append(row)
                print(f"[{k}/{len(jobs)}] {row['config']:26} {row['ticker']} {row['tab']:20} {row['seconds']:5.1f}s "
                      f"{'pass' if row.get('passed') else 'FAIL ' + str(row.get('failures') or row.get('error'))[:90]}", flush=True)

    print(f"\n{'config':28}{'median':>8}{'slow 1/10':>10}{'1st-try pass':>13}{'points':>8}{'out tok':>9}{'$/card':>9}")
    for name in CONFIGS:
        rs = [r for r in rows if r["config"] == name and "error" not in r]
        if not rs:
            continue
        s = sorted(r["seconds"] for r in rs)
        print(f"{name:28}{st.median(s):7.1f}s{s[min(len(s) - 1, int(0.9 * len(s)))]:9.1f}s"
              f"{sum(r['passed'] for r in rs):>8}/{len(rs):<4}{st.mean(r['points'] for r in rs):8.1f}"
              f"{st.mean(r['output_tokens'] for r in rs):9.0f}{st.mean(r['cost'] for r in rs):9.4f}")
    errs = [r for r in rows if "error" in r]
    print(f"errors: {len(errs)} | total spent ${spent[0]:.2f}")
    OUT.write_text(json.dumps(rows, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
