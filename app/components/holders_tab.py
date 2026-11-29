"""Tab 9: Holders (SPEC 17.5). Who owns the stock and who has been buying or selling, from official SEC filings:
institutions (Form 13F), insiders (Form 4) and 5% owners (Schedule 13D / 13G). Facts only."""
from __future__ import annotations

from typing import Optional

import pandas as pd
import plotly.graph_objects as go
import streamlit as st
from plotly.subplots import make_subplots

from app.components import charts, ui
from core.glossary import tooltip
from core.holders import breakdown, load_holders, snapshot
from core.models import DataPoint, LicenseTag, Source

STATUS_ICON = {"New": "🟢 New", "Added": "🟢 Added", "Reduced": "🔴 Reduced", "Sold out": "🔴 Sold out",
               "No change": "⚪ No change", "New filer": "⚪ New filer", "Not filed yet": "⚪ Not filed yet",
               "Partial filing": "⚪ Partial filing"}
INFO = {
    "en": ("13F data is reported up to 45 days after each quarter ends, so it can be out of date. It only shows long "
           "positions of funds managing over $100 million.",
           "Insiders sell shares for many reasons, such as taxes, diversification or pre-planned 10b5-1 plans. "
           "Open-market buys are less common.",
           "US markets do not publish broker buy and sell summaries. This tab uses official SEC filings instead."),
    "id": ("Data 13F dilaporkan paling lambat 45 hari setelah kuartal berakhir, jadi bisa sudah lama. Data ini hanya "
           "menunjukkan posisi beli (long) dana yang mengelola lebih dari $100 juta.",
           "Orang dalam menjual saham karena banyak alasan, misalnya pajak, diversifikasi, atau rencana 10b5-1 yang "
           "sudah dijadwalkan. Pembelian di pasar lebih jarang terjadi.",
           "Bursa AS tidak menerbitkan ringkasan beli dan jual per broker. Tab ini memakai laporan resmi SEC sebagai gantinya."),
}


def _sec(note: str) -> DataPoint:
    return DataPoint(value=1, source=Source.SEC, license_tag=LicenseTag.COMMERCIAL_OK, note=note)


def _demo(note: str) -> DataPoint:
    return DataPoint(value=1, source=Source.YFINANCE, license_tag=LicenseTag.DEMO_ONLY, note=note)


def _sh(v) -> str:
    if v is None or pd.isna(v):
        return "—"
    a = abs(v)
    s = f"{a / 1e9:,.2f}B" if a >= 1e9 else f"{a / 1e6:,.1f}M" if a >= 1e6 else f"{a / 1e3:,.0f}K" if a >= 1e3 else f"{a:,.0f}"
    return ("-" if v < 0 else "") + s


def _signed_sh(v) -> str:
    return "—" if v is None else ("+" if v > 0 else "") + _sh(v) if v else "0"


@st.cache_data(ttl=600, show_spinner=False)
def _load(symbol: str) -> dict:
    return load_holders(symbol)


def _snapshot(h: dict, safe: bool) -> None:
    s = snapshot(h)
    c = st.columns(5)
    c[0].metric("Held by institutions", f"{s['institutions_pct']:.1f}%" if s["institutions_pct"] is not None else "N/A",
                help=tooltip("institutional_ownership", ui.lang()))
    if safe:
        c[1].metric("Held by insiders", "—", help=tooltip("insider_ownership", ui.lang()))
        c[1].caption(ui.SAFE_MODE_TEXT)
    else:
        c[1].metric("Held by insiders", f"{s['insider_pct']:.2f}%" if s["insider_pct"] is not None else "N/A",
                    help=tooltip("insider_ownership", ui.lang()))
    ch = s["holders_change"]
    c[2].metric("13F holders", f"{s['holders']:,}" if s["holders"] is not None else "N/A",
                delta=f"{ch:+,} vs last quarter" if ch is not None else None, delta_color="off",
                help=tooltip("holders_13f", ui.lang()))
    n6 = s["insider_net_6m"]
    c[3].metric("Insider net buy/sell (6 mo.)", "N/A" if n6 is None else ("+" if n6 > 0 else "") + ui.fmt_big_money(n6),
                help=tooltip("insider_net", ui.lang()))
    q = s["latest_13f_quarter"]
    c[4].metric("Data as of", f"13F: {pd.Timestamp(q):%d %b %Y}" if q else "13F: N/A",
                help="13F = the latest quarter-end in the SEC 13F data sets. Form 4 = the newest insider filing.")
    c[4].caption(f"Form 4: {pd.Timestamp(s['latest_form4']):%d %b %Y}" if s["latest_form4"] else "Form 4: N/A")
    if q and not s["latest_13f_complete"]:
        st.warning("The latest 13F quarter is incomplete: more filings may still arrive.", icon="⏳")


def _who_owns(h: dict, safe: bool) -> None:
    st.markdown("##### Who owns the stock", help=tooltip("holders", ui.lang()))
    b = breakdown(h, include_insiders=not safe)
    if not b:
        st.caption(f"N/A ({h['errors'].get('institutions', 'no 13F data')})")
        return
    st.plotly_chart(charts.donut(list(b), list(b.values()), height=280), key=f"{h['symbol']}_own_donut",
                    config={"displayModeBar": False})
    st.caption("Institutions = all 13F filers together (capped at 100%; lent-out shares can be counted twice). "
               "Other = everyone else, mostly individual investors.")


def _top_holders(h: dict) -> None:
    inst = h.get("institutions") or {}
    st.markdown(f"##### Top 15 institutional holders ({pd.Timestamp(inst['latest_period']):%d %b %Y})"
                if inst.get("latest_period") else "##### Top 15 institutional holders",
                help=tooltip("holders_13f", ui.lang()))
    rows = inst.get("top_holders") or []
    if not rows:
        reason = h["errors"].get("institutions", "no 13F holders found")
        st.caption(f"N/A ({reason})")
        fb = h.get("yf_top_institutions")
        if fb and not ui.safe_mode():
            st.caption("Showing Yahoo Finance's list instead (demo source):")
            st.dataframe(pd.DataFrame(fb), hide_index=True, width="stretch")
            ui.badge(_demo("Top institutional holders (Yahoo Finance)"))
        return
    df = pd.DataFrame(rows)
    show = pd.DataFrame({
        "Holder": df.get("display_name", df["name"]), "Shares": df["shares"].map(_sh), "% of company": df["pct_outstanding"].map(
            lambda v: f"{v:.2f}%" if v is not None and not pd.isna(v) else "—"),
        "Value": df["value"].map(ui.fmt_big_money), "Change vs last quarter": df["change_shares"].map(_signed_sh),
        "Status": df["status"].map(lambda s: STATUS_ICON.get(s, s))})
    st.dataframe(show, hide_index=True, width="stretch")
    c1, c2 = st.columns([1, 3])
    c1.download_button("Download CSV", df.drop(columns=["cik"], errors="ignore").to_csv(index=False).encode("utf-8"),
                       file_name=f"{h['symbol']}_13f_holders_{inst['latest_period']}.csv", mime="text/csv",
                       key=f"dl_13f_{h['symbol']}")
    c2.caption("Value = shares × price at quarter end. Change is split-adjusted. 'New filer' = the fund's first 13F "
               "filing; 'Partial filing' = the fund filed only part of its list so far. Both are left out of buying "
               "and selling totals.")
    ui.badge(_sec(f"SEC Form 13F data sets, quarter ending {inst['latest_period']}"))


def _movers(h: dict) -> None:
    inst = h.get("institutions") or {}
    if not inst.get("buyers") and not inst.get("sellers"):
        return
    st.markdown("##### Biggest buyers and sellers last quarter", help=tooltip("inst_flow", ui.lang()))
    c1, c2 = st.columns(2)
    for col, rows, color, title in ((c1, inst.get("buyers") or [], charts.GOOD, "Added the most shares"),
                                    (c2, inst.get("sellers") or [], charts.BAD, "Cut the most shares")):
        with col:
            st.caption(title)
            if not rows:
                st.caption("None")
                continue
            names = [(r.get("display_name") or r["name"])[:32] for r in rows][::-1]
            vals = [abs(r["change_shares"]) / 1e6 for r in rows][::-1]
            fig = go.Figure(go.Bar(x=vals, y=names, orientation="h", marker_color=color,
                                   hovertemplate="%{y}: %{x:,.2f}M shares<extra></extra>"))
            fig.update_layout(height=40 + 28 * len(rows), margin=dict(l=8, r=8, t=8, b=8), barcornerradius=4,
                              font=dict(family='system-ui, -apple-system, "Segoe UI", sans-serif'))
            fig.update_xaxes(ticksuffix="M", showgrid=True, gridcolor=charts.GRID)
            fig.update_yaxes(automargin=True)
            st.plotly_chart(fig, key=f"{h['symbol']}_movers_{title}", config={"displayModeBar": False})


def _flow(h: dict) -> None:
    qs = ((h.get("institutions") or {}).get("quarters") or [])[1:]
    if not qs:
        return
    st.markdown("##### Institutional flow by quarter", help=tooltip("inst_flow", ui.lang()))
    x = [f"{pd.Timestamp(q['period']):%b %Y}" for q in qs]
    net = [(q["net_shares"] or 0) / 1e6 for q in qs]
    fig = make_subplots(rows=2, cols=1, shared_xaxes=True, row_heights=[0.62, 0.38], vertical_spacing=0.1)
    fig.add_bar(x=x, y=net, name="Net shares bought or sold", marker_color=[charts.GOOD if v >= 0 else charts.BAD for v in net],
                hovertemplate="Net: %{y:+,.1f}M shares<extra></extra>", row=1, col=1)
    fig.add_scatter(x=x, y=[q["holders"] for q in qs], name="Number of 13F holders", mode="lines+markers",
                    line=dict(color=charts.SERIES[0], width=2), hovertemplate="Holders: %{y:,}<extra></extra>", row=2, col=1)
    charts._layout(fig, height=380)
    fig.update_yaxes(ticksuffix="M", row=1, col=1)
    st.plotly_chart(fig, key=f"{h['symbol']}_flow", config={"displayModeBar": False})
    last = qs[-1]
    st.caption(f"Last quarter: {last['New']} new positions, {last['Added']} added, {last['Reduced']} reduced, "
               f"{last['Sold out']} sold out. Only funds that filed in both quarters are counted."
               + ("" if last["complete"] else " The latest quarter is still incomplete."))
    for n in (h.get("institutions") or {}).get("notes") or []:
        st.caption(f"ℹ️ {n}")


def _insider_cards(ins: dict) -> None:
    st.markdown("##### Insider open-market trades", help=tooltip("insider_net", ui.lang()))
    cols = st.columns(3)
    for col, k, title in zip(cols, ("3m", "6m", "12m"), ("Last 3 months", "Last 6 months", "Last 12 months")):
        s = ins["summaries"].get(k) or {}
        with col.container(border=True):
            st.markdown(f"**{title}**")
            st.markdown(f"Buys: **{ui.fmt_big_money(s.get('buy_value'))}** ({s.get('buy_count', 0)})  \n"
                        f"Sales: **{ui.fmt_big_money(s.get('sale_value'))}** ({s.get('sale_count', 0)})  \n"
                        f"Net: **{('+' if (s.get('net_value') or 0) > 0 else '') + ui.fmt_big_money(s.get('net_value'))}**  \n"
                        f"Insiders buying vs selling: **{s.get('buyers', 0)} vs {s.get('sellers', 0)}**  \n"
                        f"Sales under 10b5-1 plans: **{'—' if s.get('planned_sale_pct') is None else f'{s['planned_sale_pct']:.0f}%'}**")
    lb = ins.get("last_buy")
    st.caption("Most recent open-market buy: " + (
        f"{lb['date']}, {lb['insider']} ({lb['role']}), {lb['shares']:,.0f} shares, {ui.fmt_big_money(lb['value'])}"
        if lb else "none in the last 24 months.") + "  ·  Cluster buying (3+ insiders within 30 days): " + (
        "; ".join(f"{c['start']} to {c['end']} ({len(c['insiders'])} insiders)" for c in ins.get("clusters") or [])
        or "none."))


def _insider_charts(h: dict, ins: dict) -> None:
    m = ins.get("months") or []
    if m:
        x = [pd.Timestamp(r["month"] + "-01").strftime("%b %Y") for r in m]
        fig = go.Figure()
        fig.add_bar(x=x, y=[r["buy_value"] for r in m], name="Open-market buys", marker_color=charts.GOOD,
                    hovertemplate="Buys: $%{y:,.0f}<extra></extra>")
        fig.add_bar(x=x, y=[-r["sale_value"] for r in m], name="Open-market sales", marker_color=charts.BAD,
                    hovertemplate="Sales: $%{y:,.0f}<extra></extra>")
        charts._layout(fig, height=300, barmode="relative", tickprefix="$")
        st.plotly_chart(fig, key=f"{h['symbol']}_ins_monthly", config={"displayModeBar": False})
    prices = h.get("prices_weekly") or []
    trades = [t for t in ins.get("transactions") or [] if t["market_trade"] and t.get("date")]
    if prices and trades and not ui.safe_mode():
        p = pd.DataFrame(prices)
        fig = go.Figure(go.Scatter(x=p["date"], y=p["close"], mode="lines", name="Share price",
                                   line=dict(color=charts.GRAY, width=1.5), hovertemplate="$%{y:,.2f}<extra></extra>"))
        px = p.set_index(pd.to_datetime(p["date"]))["close"]
        for kind, color, symbol, name in (("buy", charts.GOOD, "triangle-up", "Insider buy"),
                                          ("sale", charts.BAD, "triangle-down", "Insider sale")):
            ts = [t for t in trades if t["kind"] == kind and pd.Timestamp(t["date"]) >= px.index[0]]
            if ts:
                ys = [float(px.asof(pd.Timestamp(t["date"]))) for t in ts]
                fig.add_scatter(x=[t["date"] for t in ts], y=ys, mode="markers", name=name,
                                marker=dict(color=color, symbol=symbol, size=9),
                                text=[f"{t['insider']}: {ui.fmt_big_money(t['value'])}" for t in ts],
                                hovertemplate="%{text}<extra></extra>")
        fig.update_layout(height=260, margin=dict(l=8, r=8, t=28, b=8), hovermode="closest",
                          legend=dict(orientation="h", y=1.0, yanchor="bottom", x=0),
                          font=dict(family='system-ui, -apple-system, "Segoe UI", sans-serif'))
        fig.update_yaxes(tickprefix="$", showgrid=True, gridcolor=charts.GRID)
        st.plotly_chart(fig, key=f"{h['symbol']}_ins_markers", config={"displayModeBar": False})


def _insider_table(h: dict, ins: dict) -> None:
    txs = ins.get("transactions") or []
    if not txs:
        st.caption("No Form 4 filings about this company in the last 24 months.")
        return
    mode = st.segmented_control("Show", ["Market trades only", "All"], default="Market trades only",
                                key=f"ins_filter_{h['symbol']}")
    rows = [t for t in txs if t["market_trade"]] if mode != "All" else txs
    if not rows:
        st.caption("No open-market buys or sales in the last 24 months (only grants, option exercises and similar).")
        return
    df = pd.DataFrame(rows)
    plan = df["plan_10b5_1"].map(lambda v: "Yes" if v is True else "No" if v is False else "Not stated")
    show = pd.DataFrame({"Date": df["date"], "Name": df.get("insider_display", df["insider"]), "Role": df["role"],
                         "Type": [r["label"] if not r["market_trade"] else
                                  ("🟢 Buy" if r["kind"] == "buy" else "🔴 Sale") for r in rows],
                         "Shares": df["shares"].map(lambda v: f"{v:,.0f}" if v is not None and not pd.isna(v) else "—"),
                         "Price": df["price"].map(lambda v: ui.fmt_money(v) if v else "—"),
                         "Value": df["value"].map(lambda v: ui.fmt_big_money(v) if v else "—"),
                         "10b5-1 plan": plan, "SEC filing": df["url"]})
    st.dataframe(show, hide_index=True, width="stretch",
                 column_config={"SEC filing": st.column_config.LinkColumn("SEC filing", display_text="Open")})
    st.download_button("Download CSV", df.to_csv(index=False).encode("utf-8"), file_name=f"{h['symbol']}_form4.csv",
                       mime="text/csv", key=f"dl_f4_{h['symbol']}")
    st.caption("'Other, not a market trade' = grants, option exercises, tax withholding, gifts and similar. They are "
               "not counted as buying or selling.")


def _big_owners(h: dict) -> None:
    bo = h.get("big_owners") or {}
    owners = bo.get("owners") or []
    st.markdown("##### Owners of 5% or more", help=tooltip("big_owners", ui.lang()))
    if not owners:
        st.caption("None found in the structured SEC filings since 2025.")
    else:
        st.dataframe(pd.DataFrame([{"Owner": o["owner"], "% of class": f"{o['pct']:.2f}%", "Class": o.get("share_class"),
                                    "Type": "13D (may try to influence the company)" if o["type"] == "13D" else "13G (passive)",
                                    "Filed": o["filed"], "SEC filing": o["url"]} for o in owners]),
                     hide_index=True, width="stretch",
                     column_config={"SEC filing": st.column_config.LinkColumn("SEC filing", display_text="Open")})
    for n in bo.get("notes") or []:
        st.caption(f"ℹ️ {n}")


def render_holders_tab(symbol: str) -> None:
    lang, safe = ui.lang(), ui.safe_mode()
    with st.spinner("Reading SEC filings (the first time for a stock can take up to a minute)…"):
        h = _load(symbol)
    i13f, iins, ibroker = INFO[lang]
    with st.expander("ⓘ About this data" if lang == "en" else "ⓘ Tentang data ini"):
        st.markdown(f"- {i13f}\n- {iins}\n- {ibroker}")
    _snapshot(h, safe)
    st.divider()
    c1, c2 = st.columns([1, 1.7])
    with c1:
        _who_owns(h, safe)
    with c2:
        _top_holders(h)
    _movers(h)
    _flow(h)
    st.divider()
    st.markdown("#### Insider activity (SEC Form 4)", help=tooltip("insiders", ui.lang()))
    ins = h.get("insiders")
    if not ins:
        st.caption(f"N/A ({h['errors'].get('insiders', 'not available')})")
    else:
        _insider_cards(ins)
        _insider_charts(h, ins)
        with st.expander(f"Insider transactions ({len(ins['transactions'])})"):
            _insider_table(h, ins)
        ui.badge(_sec(f"SEC Form 4, newest filing {ins.get('latest_filing')}"))
    st.divider()
    _big_owners(h)
