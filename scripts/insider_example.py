"""Phase 11a: print the insider summary (SEC Form 4, last 24 months) for one or more tickers.
Usage:  .venv\\Scripts\\python scripts/insider_example.py AAPL TSLA
The first run downloads every Form 4 of the last 24 months (cached forever afterwards, so later runs are fast).
"""
from __future__ import annotations

import sys
import time
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.stdout.reconfigure(encoding="utf-8")

from core.insiders import insider_activity  # noqa: E402


def money(v: float) -> str:
    a = abs(v)
    s = f"${a / 1e9:.2f}B" if a >= 1e9 else f"${a / 1e6:.1f}M" if a >= 1e6 else f"${a / 1e3:.0f}K" if a >= 1e3 else f"${a:.0f}"
    return ("-" if v < 0 else "") + s


def show(symbol: str) -> None:
    t0 = time.time()
    a = insider_activity(symbol)
    print(f"\n=== {a.symbol} (CIK {a.cik}) — SEC Form 4, last 24 months ===")
    print(f"Filings read: {a.filings_read} (failed {a.filings_failed}) · newest filing {a.latest_filing} · "
          f"{len(a.transactions)} transactions · {time.time() - t0:.1f} s")
    codes = Counter(t.code + (" (derivative)" if t.derivative else "") for t in a.transactions)
    print("Transaction codes:", ", ".join(f"{k} {v}" for k, v in codes.most_common()))
    print(f"\n{'':22}{'3 months':>16}{'6 months':>16}{'12 months':>16}")
    rows = [("Open-market buys", lambda s: f"{money(s['buy_value'])} ({s['buy_count']})"),
            ("Open-market sales", lambda s: f"{money(s['sale_value'])} ({s['sale_count']})"),
            ("Net", lambda s: money(s["net_value"])),
            ("Insiders buying", lambda s: str(s["buyers"])),
            ("Insiders selling", lambda s: str(s["sellers"])),
            ("Sales under 10b5-1", lambda s: "—" if s["planned_sale_pct"] is None else f"{s['planned_sale_pct']:.0f}%"
             + (f" ({s['plan_unknown_sales']} not stated)" if s["plan_unknown_sales"] else ""))]
    for label, f in rows:
        print(f"{label:22}" + "".join(f"{f(a.summaries[k]):>16}" for k in ("3m", "6m", "12m")))
    lb = a.last_buy
    print("\nMost recent open-market buy:",
          f"{lb['date']}, {lb['insider']} ({lb['role']}), {lb['shares']:,.0f} shares, {money(lb['value'])} "
          f"(avg ${lb['avg_price']:,.2f}, {lb['rows']} rows on the filing)" if lb else "none in the last 24 months")
    print("Cluster buying (3+ insiders within 30 days):",
          "; ".join(f"{c['start']} to {c['end']}: {', '.join(c['insiders'])}" for c in a.clusters) or "none")
    print("\nLatest 8 open-market trades:")
    for t in [t for t in a.transactions if t.market_trade][:8]:
        plan = "10b5-1" if t.plan_10b5_1 else "" if t.plan_10b5_1 is False else "plan?"
        print(f"  {t.date}  {t.label():17} {t.insider[:26]:26} {t.role[:28]:28} {t.shares or 0:>10,.0f} @ "
              f"${t.price or 0:,.2f} = {money(t.value or 0):>8}  {plan}")


if __name__ == "__main__":
    for s in sys.argv[1:] or ["AAPL", "TSLA"]:
        show(s)
