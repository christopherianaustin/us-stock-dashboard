"""Phase 11b: print the top 15 institutional holders (SEC 13F) with changes vs last quarter, compare them with
yfinance, and show quarter flow, biggest buyers/sellers, concentration and 5% owners.
Usage:  .venv\\Scripts\\python scripts/institutions_example.py AAPL KO
Needs the 13F database first:  .venv\\Scripts\\python scripts/update_13f.py
"""
from __future__ import annotations

import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.stdout.reconfigure(encoding="utf-8")

from core.big_owners import big_owners  # noqa: E402
from core.institutions import NEW_FILER, NOT_FILED, PARTIAL, institution_activity, norm_name  # noqa: E402
from core.providers.yfinance_provider import YFinanceProvider  # noqa: E402


def num(v: float, sign: bool = False) -> str:
    a = abs(v)
    s = f"{a / 1e9:.2f}B" if a >= 1e9 else f"{a / 1e6:.1f}M" if a >= 1e6 else f"{a / 1e3:.0f}K" if a >= 1e3 else f"{a:.0f}"
    return ("-" if v < 0 else "+" if sign and v > 0 else "") + s if v else "0"


def key(name: str) -> str:
    """Rough name key to match 13F filer names with yfinance holder names."""
    w = norm_name(re.sub(r"\b(LLC|L\.?P|N\.?A|LTD|INC|CORP|CO|GROUP|FMR)\b", " ", name.upper())).split()
    return " ".join(w[:2])


def show(symbol: str) -> None:
    t0 = time.time()
    a = institution_activity(symbol)
    print(f"\n=== {a.symbol} — SEC 13F, quarter ending {a.latest_period} "
          f"({'complete' if a.latest_complete else 'INCOMPLETE'}; filings through {a.data_through}) — {time.time() - t0:.1f} s")
    print(f"CUSIP {', '.join(a.cusips) or '-'} via {a.cusip_method} | price at quarter end ${a.price:,.2f} | "
          f"shares outstanding {num(a.shares_outstanding or 0)}")
    q = a.quarters[-1]
    print(f"13F holders: {q['holders']:,} ({q['holders_change']:+,} vs last quarter) | held by 13F filers: "
          f"{q['pct_outstanding']}% | top 10 hold {a.concentration_top10_pct}%")

    yf = YFinanceProvider().get_institutional_holders(symbol)
    yfmap = {}
    if yf is not None:
        for _, r in yf.iterrows():
            yfmap[key(str(r["Holder"]))] = (float(r["Shares"]), str(r.get("Date Reported", ""))[:10])
    print(f"\n{'#':>2} {'Holder':38}{'Shares':>10}{'% co.':>7}{'Value':>10}{'Change':>10}  {'Status':14} {'yfinance':>10} {'diff':>6}")
    for i, h in enumerate(a.top_holders, 1):
        y = yfmap.get(key(h["name"]))
        yf_txt = f"{num(y[0]):>10} {100 * (h['shares'] / y[0] - 1):+5.1f}%" if y else f"{'':>10} {'':>6}"
        print(f"{i:>2} {h['name'][:37]:38}{num(h['shares']):>10}{h['pct_outstanding']:>6.2f}%{'$' + num(h['value']):>10}"
              f"{num(h['change_shares'], True) if h['change_shares'] is not None else '-':>10}  {h['status']:14} {yf_txt}")
    if yf is not None and len(yf):
        print(f"yfinance date reported: {sorted({v[1] for v in yfmap.values()})}")

    print("\nQuarter flow (net shares bought/sold by 13F filers, split-adjusted):")
    for q in a.quarters[1:]:
        print(f"  {q['period']}  holders {q['holders']:>6,}  net {num(q['net_shares'], True):>8}  new {q['New']:>4}  "
              f"added {q['Added']:>5}  reduced {q['Reduced']:>5}  sold out {q['Sold out']:>4}  new filer {q[NEW_FILER]:>3}  not filed {q[NOT_FILED]:>3}  partial {q[PARTIAL]:>3}"
              f"  {'' if q['complete'] else 'INCOMPLETE'}")
    print("Biggest buyers :", "; ".join(f"{b['name'][:28]} {num(b['change_shares'], True)}" for b in a.buyers[:5]))
    print("Biggest sellers:", "; ".join(f"{s['name'][:28]} {num(s['change_shares'], True)}" for s in a.sellers[:5]))
    o = a.options
    print(f"Options (not in totals): puts {num(o['put_shares'])} shares, calls {num(o['call_shares'])} shares, "
          f"{o['filers']} filers")
    for n in a.notes:
        print("Note:", n)
    b = big_owners(symbol)
    print("5% owners (13D/13G):", "; ".join(f"{o['owner']} {o['pct']}% of {o['share_class']} ({o['type']}, filed {o['filed']})"
                                            for o in b.owners) or "none found", *(f"| {n}" for n in b.notes))


if __name__ == "__main__":
    for s in sys.argv[1:] or ["AAPL", "KO"]:
        show(s)
