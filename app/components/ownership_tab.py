"""Tab 8: Analysts and Sentiment (SPEC 17.2). Analyst ratings are third-party opinions and always labeled as such.
Holders and insider trades moved to the Holders tab (app/components/holders_tab.py, SEC filings)."""
from __future__ import annotations

from typing import Optional

import pandas as pd
import streamlit as st

from app.components import charts, ui
from core.extras_service import OwnershipData
from core.glossary import tooltip
from core.models import DataPoint, LicenseTag, Source
from core.sentiment import RATING_COLS, RATING_LABELS


def _demo(src: str, note: str) -> DataPoint:
    s = Source.FINNHUB if src == Source.FINNHUB.value else Source.YFINANCE
    return DataPoint(value=1, source=s, license_tag=LicenseTag.DEMO_ONLY, note=note)


def _analysts(o: OwnershipData) -> None:
    st.markdown("#### Wall Street analysts' ratings", help=tooltip("analyst_ratings", ui.lang()))
    st.caption("Third-party opinions from Wall Street analysts. This is **not** our view or a recommendation.")
    rec = o.recommendations
    c1, c2 = st.columns([1.6, 1])
    with c1:
        if rec.empty:
            st.caption("N/A (no analyst rating data)")
        else:
            months = [f"{m:%b %Y}" for m in rec["month"]]
            series = [(RATING_LABELS[c], [int(v) for v in rec[c]]) for c in RATING_COLS]
            st.plotly_chart(charts.stacked_ratings(months, series), key=f"{o.symbol}_ratings",
                            config={"displayModeBar": False})
            ui.badge(_demo(o.rec_source or "yfinance", "Analyst rating counts"))
    with c2:
        cs = o.consensus
        if cs:
            st.metric("Analysts covering (latest month)", f"{cs['total']}")
            counts = cs["counts"]
            pos = counts["strongBuy"] + counts["buy"]
            neg = counts["sell"] + counts["strongSell"]
            st.caption(f"Wall Street analysts' ratings: {pos} positive (buy / strong buy), {counts['hold']} hold, "
                       f"{neg} negative (sell / strong sell). Average score {cs['mean_score']:.2f} on a scale from "
                       "1 (strong buy) to 5 (strong sell).")
        tg = o.target
        if tg.get("mean"):
            st.metric("Analysts' mean price target", ui.fmt_money(tg["mean"]))
            st.caption(f"Range {ui.fmt_money(tg.get('low'))} – {ui.fmt_money(tg.get('high'))}. Opinion, not a forecast.")
    st.markdown("##### Recent rating changes by Wall Street firms")
    up = o.upgrades
    if up.empty:
        st.caption("No recent rating changes.")
    else:
        st.dataframe(up, hide_index=True, width="stretch")
        ui.badge(_demo("yfinance", "Upgrades and downgrades (Yahoo Finance)"))


def _short(o: OwnershipData) -> None:
    st.markdown("##### Short interest", help=tooltip("short_interest", ui.lang()))
    s = o.short
    c = st.columns(3)
    c[0].metric("Short % of float", f"{s['pct_float']:.2%}" if s.get("pct_float") is not None else "N/A",
                help=tooltip("short_interest", ui.lang()))
    c[1].metric("Days to cover", f"{s['days_to_cover']:.1f}" if s.get("days_to_cover") is not None else "N/A",
                help=tooltip("short_interest", ui.lang()))
    c[2].metric("Shares sold short", f"{s['shares_short'] / 1e6:,.1f}M" if s.get("shares_short") else "N/A")
    if s.get("as_of"):
        st.caption(f"As of {s['as_of']:%d %b %Y} (short interest is reported twice a month, with a delay).")
    ui.badge(_demo("yfinance", "Short interest (exchange data via Yahoo Finance)"))


def render_ownership_tab(o: Optional[OwnershipData]) -> None:
    if o is None:
        st.info("Ownership data is not available right now.")
        return
    if ui.safe_mode():
        st.info(f"{ui.SAFE_MODE_TEXT}. Analyst ratings and short interest come from demo sources here. "
                "(Holders and insider trades come from SEC filings: see the Holders tab.)")
        return
    st.caption("Who owns the stock and insider trades are in the **Holders** tab (official SEC filings).")
    _analysts(o)
    st.divider()
    _short(o)
