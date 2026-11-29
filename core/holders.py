"""Holders tab data (Phase 11c, SPEC 17): institutions (SEC 13F), insiders (SEC Form 4), 5% owners (13D/13G),
the ownership breakdown and the snapshot cards, all as plain JSON-ready dicts.

Each part loads on its own; if one fails the others still show (with the reason). If the 13F data is missing,
yfinance's top institutional holders are used as a DEMO_ONLY fallback (SPEC 17.3 D), and the top SEC holders are
cross-checked against yfinance (differences are logged).

Everything is stated as facts. Nothing here suggests copying what institutions or insiders do.
"""
from __future__ import annotations

import re
from dataclasses import asdict
from datetime import date
from typing import Any, Optional

import pandas as pd

from core.cache import cached
from core.logging_setup import get_logger

log = get_logger("holders")

SEC_13F = "SEC Form 13F data sets"
SEC_F4 = "SEC EDGAR Form 4"
SEC_13DG = "SEC EDGAR Schedule 13D/13G"
YF = "yfinance"


def _err(e: Exception) -> str:
    s = str(e)
    if isinstance(e, FileNotFoundError):
        return "13F data not downloaded yet (run scripts/update_13f.py)"
    return (s.split("\n")[0] or type(e).__name__)[:160]


def _name_key(name: str) -> str:
    w = re.sub(r"[^A-Z0-9 ]", " ", (name or "").upper())
    w = re.sub(r"\b(LLC|LP|L P|NA|N A|LTD|INC|CORP|CO|GROUP|THE|MD|DE)\b", " ", w).split()
    return " ".join(w[:2])


_ENTITY = re.compile(r"\b(LLC|L\.?P\.?|INC|CORP|CORPORATION|TRUST|FUND|FOUNDATION|HOLDINGS?|PARTNERS|CAPITAL|GROUP|LTD|"
                     r"COMPANY|CO|BANK|MANAGEMENT|ADVISORS?|INVESTMENTS?)\b", re.I)


def person_name(name: str) -> str:
    """SEC lists insiders as 'Last First Middle', often in capitals: 'LEVINSON ARTHUR D' -> 'Arthur D Levinson'.
    Companies and trusts keep their order."""
    n = " ".join((name or "").split())
    if not n:
        return n
    if n.isupper():
        n = " ".join(w if len(w) <= 1 else w[:1] + w[1:].lower() for w in n.split())
    if _ENTITY.search(n):
        return n
    parts = n.split()
    return " ".join(parts[1:] + parts[:1]) if len(parts) >= 2 else n


def _yf_top(symbol: str) -> Optional[list[dict]]:
    from core.providers import registry
    df = registry.yfinance().get_institutional_holders(symbol)
    if df is None or df.empty:
        return None
    out = []
    for _, r in df.iterrows():
        out.append({"holder": str(r.get("Holder")), "shares": float(r.get("Shares") or 0),
                    "pct_outstanding": float(r["pctHeld"]) * 100 if pd.notna(r.get("pctHeld")) else None,
                    "value": float(r["Value"]) if pd.notna(r.get("Value")) else None,
                    "date_reported": str(r.get("Date Reported"))[:10]})
    return out


def _yf_insider_pct(symbol: str) -> Optional[float]:
    from core.providers import registry
    m = registry.yfinance().get_major_holders(symbol)
    if m is None or m.empty or "insidersPercentHeld" not in m.index:
        return None
    v = m.iloc[:, 0]["insidersPercentHeld"]
    return float(v) * 100 if pd.notna(v) else None


def _weekly_prices(symbol: str) -> list[dict]:
    from core.providers.yfinance_provider import YFinanceProvider
    h = YFinanceProvider().get_history(symbol, period="5y")
    if h is None or h.empty:
        return []
    s = h["Close"].copy()
    s.index = pd.to_datetime(s.index).tz_localize(None) if getattr(s.index, "tz", None) else pd.to_datetime(s.index)
    s = s[s.index >= pd.Timestamp.today() - pd.DateOffset(months=24)].resample("W-FRI").last().dropna()
    return [{"date": d.date().isoformat(), "close": round(float(v), 2)} for d, v in s.items()]


@cached("holders_v3", "institutions", tag_arg=0)
def load_holders(symbol: str) -> dict[str, Any]:
    """Everything the Holders tab shows, for one ticker (cached 6 hours; Form 4 and 13F files are cached longer)."""
    from core.big_owners import big_owners
    from core.insiders import insider_activity
    from core.institutions import institution_activity

    symbol = symbol.upper()
    out: dict[str, Any] = {"symbol": symbol, "errors": {}}

    # ---- institutions (13F)
    inst = None
    try:
        inst = institution_activity(symbol).to_dict()
        if not inst["cusips"]:
            out["errors"]["institutions"] = "This stock was not found in the 13F data"
    except Exception as e:  # noqa: BLE001 - shown as N/A with the reason
        log.warning("holders | %s 13F failed: %s", symbol, e)
        out["errors"]["institutions"] = _err(e)
    out["institutions"] = inst

    # ---- yfinance: fallback and cross-check (DEMO_ONLY)
    try:
        yf_top = _yf_top(symbol)
    except Exception as e:  # noqa: BLE001
        yf_top = None
        log.warning("holders | %s yfinance holders failed: %s", symbol, e)
    out["yf_top_institutions"] = yf_top
    check = []
    if inst and inst.get("top_holders") and yf_top:
        yf_by = {_name_key(r["holder"]): r for r in yf_top}
        for h in inst["top_holders"][:10]:
            y = yf_by.get(_name_key(h["name"]))
            if y and y["shares"]:
                diff = 100 * (h["shares"] / y["shares"] - 1)
                check.append({"holder": h["name"], "sec_shares": h["shares"], "sec_quarter": inst["latest_period"],
                              "yfinance_shares": y["shares"], "yfinance_date": y["date_reported"],
                              "diff_pct": round(diff, 1)})
                if abs(diff) > 10:
                    log.info("holders | %s cross-check: %s SEC %s vs yfinance %s (%+.1f%%, %s vs %s)", symbol,
                             h["name"], h["shares"], y["shares"], diff, inst["latest_period"], y["date_reported"])
    out["cross_check"] = check

    # ---- insiders (Form 4)
    ins = None
    try:
        a = insider_activity(symbol)
        if a.last_buy:
            a.last_buy = {**a.last_buy, "insider": person_name(a.last_buy["insider"])}
        ins = {"cik": a.cik, "filings_read": a.filings_read, "filings_failed": a.filings_failed,
               "latest_filing": a.latest_filing, "as_of": a.as_of, "summaries": a.summaries, "last_buy": a.last_buy,
               "clusters": a.clusters, "months": a.months,
               "transactions": [{**t.to_dict(), "insider_display": person_name(t.insider),
                                 "label": t.label("en"), "label_id": t.label("id"),
                                 "code_label": t.code_label()} for t in a.transactions]}
    except Exception as e:  # noqa: BLE001
        log.warning("holders | %s Form 4 failed: %s", symbol, e)
        out["errors"]["insiders"] = _err(e)
    out["insiders"] = ins

    # ---- 5% owners (13D/13G)
    try:
        out["big_owners"] = asdict(big_owners(symbol))
    except Exception as e:  # noqa: BLE001
        out["big_owners"] = None
        out["errors"]["big_owners"] = _err(e)

    # ---- insiders' % of shares (yfinance major_holders, DEMO_ONLY) and a small price line for the insider markers
    try:
        out["insider_pct"] = _yf_insider_pct(symbol)
    except Exception:  # noqa: BLE001
        out["insider_pct"] = None
    try:
        out["prices_weekly"] = _weekly_prices(symbol)
    except Exception:  # noqa: BLE001
        out["prices_weekly"] = []
    out["as_of"] = date.today().isoformat()
    return out


def breakdown(h: dict, include_insiders: bool = True) -> Optional[dict[str, float]]:
    """Who owns the stock, in % of shares: institutions (13F), insiders, everyone else (100% minus the rest).
    13F filers can add up to over 100% (shares lent out and counted twice), so institutions are capped at 100%."""
    inst = (h.get("institutions") or {}).get("quarters") or []
    ip = inst[-1].get("pct_outstanding") if inst else None
    if ip is None:
        return None
    ip = min(ip, 100.0)
    ins = h.get("insider_pct") if include_insiders else None
    ins = min(ins, 100.0 - ip) if ins is not None else None
    other = max(0.0, 100.0 - ip - (ins or 0.0))
    out = {"Institutions": round(ip, 2)}
    if ins is not None:
        out["Insiders"] = round(ins, 2)
    out["Other" if ins is not None else "Insiders and other"] = round(other, 2)
    return out


def snapshot(h: dict) -> dict:
    inst = h.get("institutions") or {}
    q = (inst.get("quarters") or [{}])[-1]
    ins = h.get("insiders") or {}
    s6 = (ins.get("summaries") or {}).get("6m") or {}
    return {"institutions_pct": q.get("pct_outstanding"), "holders": q.get("holders"),
            "holders_change": q.get("holders_change"), "insider_pct": h.get("insider_pct"),
            "insider_net_6m": s6.get("net_value") if ins else None,
            "latest_13f_quarter": inst.get("latest_period"), "latest_13f_complete": inst.get("latest_complete"),
            "latest_form4": ins.get("latest_filing")}
