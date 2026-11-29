"""Institutional holders from SEC Form 13F (Phase 11b, SPEC 17.3 B and 17.4). License tag: COMMERCIAL_OK
(the CUSIP -> ticker check through OpenFIGI is DEMO_ONLY until its terms are checked).

Funds managing over $100 million file Form 13F every quarter, up to 45 days after the quarter ends. The SEC
publishes all 13F filings as downloadable tables ("13F data sets"), one zip per 3-month window of FILING dates.
scripts/update_13f.py downloads them into a local DuckDB file (config.settings.F13_DB_PATH):

    filing        one row per 13F filing: filer CIK and name, quarter (period), filing date, form, amendment type
    holding       one row per line of a filing's holdings table: CUSIP, shares, Put/Call
    active_filing the filings that count for each filer and quarter, after amendments (see select_active)
    data_window   which zips are loaded (their filing-date range), to tell if a quarter is still incomplete

Rules (SPEC 17.3 B):
- One filer can list the same stock on several lines: we add them up per filer, per quarter.
- Option rows (Put/Call) are left out of share totals and shown as a separate note.
- Value = shares x quarter-end price (reported values were in thousands of dollars before 2023).
- An amendment marked "restatement" replaces the filer's earlier filing for that quarter; "new holdings" adds to it.
- A quarter whose 45-day filing deadline is after the newest loaded filing date is marked incomplete.
- Share counts are adjusted for stock splits before comparing quarters.
- Some filers (e.g. Norges Bank) first file only part of their holdings (confidential treatment) and add the
  rest up to a year later. Such a "partial" filing (under 10% of the filer's usual rows) is not compared.
- Filers that changed their CIK are joined through config/13f_filer_aliases.yaml.
- Quarter flow and biggest buyers/sellers only use filers that filed in BOTH quarters. A filer with no filing
  this quarter is "Not filed yet"; one with no filing last quarter is "New filer" (e.g. Vanguard's 2026 split
  into new filers would otherwise look like a 1.3 billion share AAPL purchase).

Pure functions (select_active, aggregate, status, build_activity...) need no database or network.
"""
from __future__ import annotations

import re
import tempfile
import zipfile
from collections import defaultdict
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Callable, Iterable, Optional

import yaml

from config.settings import CONFIG_DIR, F13_DB_PATH
from core.logging_setup import get_logger

log = get_logger("institutions")

SOURCE = "SEC Form 13F data sets"
LICENSE = "COMMERCIAL_OK"
FILING_DAYS = 45                  # 13F is due 45 days after each quarter ends
N_PERIODS = 9                     # 9 quarters = 8 quarter-over-quarter changes
TOP_N = 15
MOVERS_N = 10
STATUSES = ("New", "Added", "Reduced", "Sold out", "No change")
NOT_FILED = "Not filed yet"       # held it last quarter but has no filing for this quarter (late, or stopped filing)
NEW_FILER = "New filer"           # first 13F filing (no filing last quarter): a new or reorganised fund, not a purchase
PARTIAL = "Partial filing"        # this or last quarter's filing lists only part of the holdings (see partial_filings)
EXCLUDED = (NOT_FILED, NEW_FILER, PARTIAL)      # statuses left out of flow and biggest buyers/sellers
PARTIAL_SHARE = 0.10              # a filing with < 10% of the filer's usual number of rows is "partial"


# =========================================================================== storage
SCHEMA = """
create table if not exists filing (accession varchar, cik varchar, manager varchar, period date, filed date,
    form varchar, amendment_type varchar, report_type varchar, data_window varchar);
create table if not exists holding (accession varchar, cusip varchar, figi varchar, issuer varchar, title varchar,
    shares bigint, sh_prn varchar, put_call varchar, value bigint);
create table if not exists data_window (name varchar, start_date date, end_date date, filings integer,
    rows bigint, loaded_at timestamp);
create table if not exists active_filing (accession varchar, cik varchar, period date);
create table if not exists filing_size (cik varchar, period date, n bigint);
"""
_TSV = "delim='\\t', header=true, all_varchar=true, quote='', escape=''"
_DATE = "try_strptime(nullif(trim({c}), ''), '%d-%b-%Y')::date"


def connect(path: Path | str = F13_DB_PATH, read_only: bool = True):
    import duckdb
    path = Path(path)
    if read_only and not path.exists():
        raise FileNotFoundError(f"No 13F data yet: run  .venv\\Scripts\\python scripts/update_13f.py  ({path})")
    path.parent.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(str(path), read_only=read_only)
    if not read_only:
        con.execute(SCHEMA)
    return con


def window_dates(name: str) -> tuple[date, date]:
    """'01jun2026-31aug2026' -> (2026-06-01, 2026-08-31); the older quarterly files '2023q4' -> (2023-10-01, 2023-12-31)."""
    m = re.fullmatch(r"(\d{2}[a-z]{3}\d{4})-(\d{2}[a-z]{3}\d{4})", name, re.I)
    if m:
        return tuple(datetime.strptime(x, "%d%b%Y").date() for x in m.groups())  # type: ignore[return-value]
    m = re.fullmatch(r"(\d{4})q([1-4])", name, re.I)
    if m:
        y, q = int(m.group(1)), int(m.group(2))
        start = date(y, 3 * q - 2, 1)
        return start, quarter_end(start)
    raise ValueError(f"Unknown 13F data set name: {name}")


def load_window(con, name: str, zip_path: Path) -> dict:
    """Load one downloaded zip into the database (replacing it if it was loaded before)."""
    start, end = window_dates(name)
    drop_window(con, name)
    with tempfile.TemporaryDirectory(dir=Path(zip_path).parent) as tmp:
        with zipfile.ZipFile(zip_path) as z:
            names = {Path(n).name.upper(): n for n in z.namelist()}
            for t in ("SUBMISSION.TSV", "COVERPAGE.TSV", "INFOTABLE.TSV"):
                z.extract(names[t], tmp)
        f = {t: (Path(tmp) / names[t + ".TSV"]).as_posix() for t in ("SUBMISSION", "COVERPAGE", "INFOTABLE")}
        con.execute(f"""
            insert into filing
            select s.ACCESSION_NUMBER, s.CIK, c.FILINGMANAGER_NAME, {_DATE.format(c='s.PERIODOFREPORT')},
                   {_DATE.format(c='s.FILING_DATE')}, s.SUBMISSIONTYPE, upper(nullif(trim(c.AMENDMENTTYPE), '')),
                   c.REPORTTYPE, ?
            from read_csv('{f["SUBMISSION"]}', {_TSV}) s
            left join read_csv('{f["COVERPAGE"]}', {_TSV}) c using (ACCESSION_NUMBER)""", [name])
        con.execute(f"""
            insert into holding
            select ACCESSION_NUMBER, upper(trim(CUSIP)), nullif(trim(FIGI), ''), NAMEOFISSUER, TITLEOFCLASS,
                   try_cast(SSHPRNAMT as bigint), upper(trim(SSHPRNAMTTYPE)), nullif(trim(PUTCALL), ''),
                   try_cast(VALUE as bigint)
            from read_csv('{f["INFOTABLE"]}', {_TSV})
            order by 2""")                          # sorted by CUSIP so one stock's rows are found fast
    filings = con.execute("select count(*) from filing where data_window = ?", [name]).fetchone()[0]
    rows = con.execute("select count(*) from holding h join filing f using (accession) where f.data_window = ?",
                       [name]).fetchone()[0]
    con.execute("insert into data_window values (?, ?, ?, ?, ?, now())", [name, start, end, filings, rows])
    log.info("13F | loaded %s: %s filings, %s holding rows", name, filings, rows)
    return {"name": name, "filings": filings, "rows": rows}


def drop_window(con, name: str) -> None:
    con.execute("delete from holding where accession in (select accession from filing where data_window = ?)", [name])
    con.execute("delete from filing where data_window = ?", [name])
    con.execute("delete from data_window where name = ?", [name])


def rebuild_active(con) -> int:
    """Recompute which filings count for each filer and quarter (after every load)."""
    rows = con.execute("select accession, cik, period, filed, form, amendment_type from filing "
                       "where period is not null").fetchall()
    keys = ("accession", "cik", "period", "filed", "form", "amendment_type")
    active = select_active([dict(zip(keys, r)) for r in rows])
    con.execute("delete from active_filing")
    if active:
        import pandas as pd
        df = pd.DataFrame(active, columns=["accession", "cik", "period"])   # noqa: F841 - read by DuckDB below
        con.execute("insert into active_filing select accession, cik, period from df")
    con.execute("delete from filing_size")
    con.execute("insert into filing_size select a.cik, a.period, count(h.accession) from active_filing a "
                "left join holding h using (accession) group by 1, 2")
    return len(active)


# =========================================================================== pure rules
def quarter_end(d: date) -> date:
    q_month = 3 * ((d.month - 1) // 3) + 3
    nxt = date(d.year + (q_month == 12), q_month % 12 + 1, 1)
    return nxt - timedelta(days=1)


def previous_quarter_end(d: date) -> date:
    return quarter_end(d.replace(day=1) - timedelta(days=80))


def periods_covered(start: date, end: date, n: int = N_PERIODS) -> list[date]:
    """The newest n quarter-ends whose filings fall in the loaded filing dates [start, end], oldest first."""
    out, p = [], quarter_end(end)
    if p >= end:
        p = previous_quarter_end(p)
    while len(out) < n and p >= start - timedelta(days=1):
        out.append(p)
        p = previous_quarter_end(p)
    return out[::-1]


def is_complete(period: date, data_end: date) -> bool:
    """False while the 45-day filing window of the quarter is not fully inside the loaded data."""
    return period + timedelta(days=FILING_DAYS) <= data_end


def select_active(filings: Iterable[dict]) -> list[tuple[str, str, date]]:
    """Which filings count, per filer and quarter, after amendments. Walk the filings in filing-date order:
    an original 13F-HR or a "RESTATEMENT" amendment replaces everything before it; a "NEW HOLDINGS" amendment
    is added to it. An amendment without a type is treated as a restatement (safer: no double counting).
    Notice filings (13F-NT: holdings are reported by another manager) have no holdings rows."""
    groups: dict[tuple, list[dict]] = defaultdict(list)
    for f in filings:
        groups[(f["cik"], f["period"])].append(f)
    out = []
    for (cik, period), fs in groups.items():
        current: list[str] = []
        for f in sorted(fs, key=lambda f: (f["filed"] or date.min, f["accession"])):
            amended = str(f["form"] or "").upper().endswith("/A")
            if amended and "NEW HOLDINGS" in str(f.get("amendment_type") or "").upper():
                current.append(f["accession"])
            else:
                current = [f["accession"]]
        out.extend((a, cik, period) for a in current)
    return out


def partial_filings(sizes: Iterable[tuple]) -> set[tuple]:
    """sizes: (cik, period, rows in its filings). A filing is partial when it has under 10% of the rows of the
    same filer's biggest filing (only for filers with 50+ rows, so small funds are never flagged)."""
    sizes = list(sizes)
    biggest: dict[str, int] = defaultdict(int)
    for c, _, n in sizes:
        biggest[c] = max(biggest[c], n)
    return {(c, p) for c, p, n in sizes if biggest[c] >= 50 and n < PARTIAL_SHARE * biggest[c]}


def aggregate(rows: Iterable[tuple]) -> dict[tuple, dict]:
    """rows: (cik, period, shares, sh_prn, put_call). Adds up all lines of one filer per quarter.
    Shares (SH) only; Put/Call rows go to separate 'put'/'call' totals; principal amounts (PRN, bonds) are ignored."""
    out: dict[tuple, dict] = defaultdict(lambda: {"shares": 0, "put": 0, "call": 0})
    for cik, period, shares, sh_prn, put_call in rows:
        if (sh_prn or "SH").upper() != "SH" or shares is None:
            continue
        pc = (put_call or "").strip().lower()
        out[(cik, period)][pc if pc in ("put", "call") else "shares"] += int(shares)
    return dict(out)


def status(prev: float, cur: float, filed_now: bool, comparable: bool = True, filed_before: bool = True) -> Optional[str]:
    """Change of one holder vs the previous quarter (split-adjusted shares). None = held neither quarter.
    comparable=False when this or last quarter's filing is partial; filed_before=False when the filer has no
    filing at all for the previous quarter."""
    if prev <= 0 and cur <= 0:
        return None
    if cur <= 0 and not filed_now:
        return NOT_FILED
    if not filed_before:
        return NEW_FILER
    if not comparable:
        return PARTIAL
    if prev <= 0:
        return "New"
    if cur <= 0:
        return "Sold out"
    if round(cur) > round(prev):
        return "Added"
    if round(cur) < round(prev):
        return "Reduced"
    return "No change"


# =========================================================================== display names
_KEEP_UPPER = {"FMR", "UBS", "BNY", "AQR", "TCW", "USA", "US", "AG", "NA", "PLC", "LP", "UK", "II", "III", "IV", "CIBC",
               "RBC", "BMO", "TD", "HSBC", "DWS", "CPP", "PGGM", "APG", "AXA", "BNP"}
_FIXED = {"JPMORGAN": "JPMorgan", "BLACKROCK": "BlackRock", "MCDONALD": "McDonald", "PNC": "PNC"}
_DROP = re.compile(r"(\s*/[A-Z]{2,3}/?|,?\s+(LLC|L\.?L\.?C\.?|INC\.?|INCORPORATED|CORP\.?|CORPORATION|LTD\.?|LIMITED|L\.?P\.?|N\.?A\.?|CO\.?))+\s*$", re.I)


def display_name(name: str) -> str:
    """'VANGUARD CAPITAL MANAGEMENT LLC' -> 'Vanguard Capital Management'; 'PRICE T ROWE ASSOCIATES INC /MD/' ->
    'Price T Rowe Associates'. Mixed-case names keep their own spelling (only legal suffixes are dropped)."""
    raw = (name or "").strip()
    amp_co = re.search(r"&\s*CO\.?$", raw, re.I)                       # "JPMORGAN CHASE & CO" keeps "& Co"
    n = (raw if amp_co else _DROP.sub("", raw).strip(" ,")) or raw
    if n.upper() != n:
        return n
    words = []
    for w in n.split():
        core = re.sub(r"[^A-Z]", "", w)
        if core in _FIXED:
            words.append(w.replace(core, _FIXED[core]))
        elif core in _KEEP_UPPER or (len(core) <= 2 and "." in w):
            words.append(w)
        else:
            words.append(w.lower() if words and core in ("OF", "AND", "THE", "FOR") else
                         "-".join(x[:1] + x[1:].lower() for x in w.split("-")))
    return " ".join(words)


# =========================================================================== results
@dataclass
class InstitutionActivity:
    symbol: str
    cusips: list[str]
    cusip_method: str
    periods: list[str]                         # oldest first, ISO dates
    latest_period: Optional[str]
    latest_complete: bool
    data_through: Optional[str]                # newest filing date in the loaded data sets
    quarters: list[dict]                       # one per period: holders, shares, % outstanding, flow, status counts
    top_holders: list[dict]
    buyers: list[dict]
    sellers: list[dict]
    concentration_top10_pct: Optional[float]
    options: dict
    shares_outstanding: Optional[float]
    price: Optional[float]
    shares_outstanding_source: str = "SEC EDGAR"
    notes: list[str] = field(default_factory=list)
    source: str = SOURCE
    license_tag: str = LICENSE

    def to_dict(self) -> dict:
        return asdict(self)


def build_activity(symbol: str, agg: dict[tuple, dict], filed: set[tuple], names: dict[str, str],
                   periods: list[date], data_end: date, close_at: Callable[[date], Optional[float]],
                   split_factor: Callable[[date, date], float], so_at: Callable[[date], Optional[float]],
                   cusips: list[str], cusip_method: str, partial: set[tuple] = frozenset()) -> InstitutionActivity:
    """All SPEC 17.4 institution numbers from aggregated holdings.
    agg: {(cik, period): {"shares", "put", "call"}}; filed: {(cik, period)} filers with a filing that quarter;
    split_factor(a, b): multiply shares at quarter a by this to compare them with quarter b."""
    ciks = {c for c, _ in agg}
    quarters = []
    for i, p in enumerate(periods):
        held = {c: agg[(c, p)]["shares"] for c in ciks if agg.get((c, p), {}).get("shares", 0) > 0}
        total = sum(held.values())
        so = so_at(p)
        q = {"period": p.isoformat(), "complete": is_complete(p, data_end), "holders": len(held),
             "shares": total, "pct_outstanding": round(100 * total / so, 2) if so else None,
             "net_shares": None, "holders_change": None, **{s: None for s in STATUSES}, **dict.fromkeys(EXCLUDED)}
        if i > 0:
            prev_p = periods[i - 1]
            f = split_factor(prev_p, p)
            counts = dict.fromkeys(STATUSES + EXCLUDED, 0)
            net = 0.0
            for c in ciks:
                prev = agg.get((c, prev_p), {}).get("shares", 0) * f
                cur = agg.get((c, p), {}).get("shares", 0)
                s = status(prev, cur, (c, p) in filed, (c, p) not in partial and (c, prev_p) not in partial,
                           (c, prev_p) in filed)
                if s is None:
                    continue
                counts[s] += 1
                if s not in EXCLUDED:
                    net += cur - prev
            q.update(counts, net_shares=round(net), holders_change=len(held) - quarters[-1]["holders"])
        quarters.append(q)

    top, buyers, sellers, conc, options, price, so_latest = [], [], [], None, {}, None, None
    notes: list[str] = []
    if periods:
        p = periods[-1]
        prev_p = periods[-2] if len(periods) > 1 else None
        f = split_factor(prev_p, p) if prev_p else 1.0
        price, so_latest = close_at(p), so_at(p)
        rows = []
        for c in ciks:
            cur = agg.get((c, p), {}).get("shares", 0)
            prev = agg.get((c, prev_p), {}).get("shares", 0) * f if prev_p else 0
            s = (status(prev, cur, (c, p) in filed, (c, p) not in partial and (c, prev_p) not in partial,
                        (c, prev_p) in filed) if prev_p else ("New" if cur > 0 else None))
            if s is None:
                continue
            rows.append({"cik": c, "name": names.get(c, c), "display_name": display_name(names.get(c, c)), "shares": cur,
                         "pct_outstanding": round(100 * cur / so_latest, 3) if so_latest else None,
                         "value": round(cur * price) if price else None,
                         "change_shares": None if s in EXCLUDED else round(cur - prev),
                         "prev_shares": round(prev), "status": s, "partial": (c, p) in partial})
        top = sorted((r for r in rows if r["shares"] > 0), key=lambda r: -r["shares"])
        if top and so_latest:
            conc = round(100 * sum(r["shares"] for r in top[:10]) / so_latest, 2)
        top = top[:TOP_N]
        moved = [r for r in rows if r["change_shares"]]
        buyers = sorted((r for r in moved if r["change_shares"] > 0), key=lambda r: -r["change_shares"])[:MOVERS_N]
        sellers = sorted((r for r in moved if r["change_shares"] < 0), key=lambda r: r["change_shares"])[:MOVERS_N]
        puts = sum(v["put"] for (c, pp), v in agg.items() if pp == p)
        calls = sum(v["call"] for (c, pp), v in agg.items() if pp == p)
        options = {"put_shares": puts, "call_shares": calls,
                   "filers": sum(1 for (c, pp), v in agg.items() if pp == p and (v["put"] or v["call"]))}
        if not is_complete(p, data_end):
            notes.append(f"Quarter {p.isoformat()} is incomplete: more filings may arrive until "
                         f"{(p + timedelta(days=FILING_DAYS)).isoformat()}.")
        n_late = quarters[-1].get(NOT_FILED) or 0
        if n_late:
            notes.append(f"{n_late} holders from the previous quarter have no filing for {p.isoformat()} yet "
                         "(late, or stopped filing); they are left out of the change numbers.")
        n_new = quarters[-1].get(NEW_FILER) or 0
        if n_new:
            notes.append(f"{n_new} holders are new 13F filers this quarter (no filing last quarter); they are left "
                         "out of the change numbers.")
        n_part = quarters[-1].get(PARTIAL) or 0
        if n_part:
            notes.append(f"{n_part} holders filed only part of their holdings for this or the previous quarter "
                         "(the rest is usually added later); they are left out of the change numbers.")
    return InstitutionActivity(
        symbol=symbol.upper(), cusips=cusips, cusip_method=cusip_method, periods=[p.isoformat() for p in periods],
        latest_period=periods[-1].isoformat() if periods else None,
        latest_complete=is_complete(periods[-1], data_end) if periods else False,
        data_through=data_end.isoformat(), quarters=quarters, top_holders=top, buyers=buyers, sellers=sellers,
        concentration_top10_pct=conc, options=options, shares_outstanding=so_latest, price=price, notes=notes)


# =========================================================================== CUSIP mapping
_SUFFIX = {"INC", "INCORPORATED", "CORP", "CORPORATION", "CO", "COMPANY", "THE", "LTD", "LIMITED", "PLC", "LLC",
           "LP", "DEL", "NEW", "COM", "COMMON", "STOCK", "SHS", "ORD", "CL", "CLASS", "NV", "SA", "AG", "HLDGS",
           "HOLDINGS", "GROUP", "A", "B", "C"}


def norm_name(s: str) -> str:
    """'The Coca-Cola Co.' and 'COCA COLA CO COM' both become 'COCA COLA'."""
    words = re.sub(r"[^A-Z0-9 ]", " ", (s or "").upper().replace("&", " AND ")).split()
    while words and words[-1] in _SUFFIX:
        words.pop()
    while words and words[0] == "THE":
        words.pop(0)
    return " ".join(words)


def overrides() -> dict[str, list[str]]:
    p = CONFIG_DIR / "cusip_overrides.yaml"
    if not p.exists():
        return {}
    data = yaml.safe_load(p.read_text(encoding="utf-8")) or {}
    return {str(k).upper(): [str(c).upper() for c in (v if isinstance(v, list) else [v])] for k, v in data.items()}


def _safe(values: Iterable[str]) -> str:
    vals = [v for v in values if re.fullmatch(r"[A-Z0-9]{1,12}", v)]
    return ", ".join(f"'{v}'" for v in vals) or "''"


def find_cusips(con, symbol: str, company_name: str, figi_lookup=None, cusip_lookup=None) -> tuple[list[str], str]:
    """The CUSIP(s) of a ticker in the 13F data. Order: manual fix (config/cusip_overrides.yaml); else candidates
    from the data's FIGI column (OpenFIGI ticker -> FIGI) and from the issuer name (matched with the EDGAR
    company name), each checked with OpenFIGI (CUSIP -> ticker). If OpenFIGI cannot be reached, the most common
    name match is used and marked 'not verified'."""
    from core.providers import openfigi
    figi_lookup = figi_lookup or openfigi.ticker_figis
    cusip_lookup = cusip_lookup or openfigi.cusips_to_tickers
    sym = symbol.upper()
    manual = overrides().get(sym) or overrides().get(sym.replace("-", "."))
    if manual:
        return manual, "manual (config/cusip_overrides.yaml)"
    cands: dict[str, int] = {}
    figis = figi_lookup(sym) or []
    if figis:
        for c, n in con.execute(f"select cusip, count(*) from holding where figi in ({_safe(figis)}) "
                                "group by 1 order by 2 desc limit 5").fetchall():
            cands[c] = cands.get(c, 0) + n
    target = norm_name(company_name)
    first = target.split()[0] if target else ""
    name_hits: dict[str, int] = {}
    if first:
        for c, issuer, n in con.execute("select cusip, issuer, count(*) from holding where upper(issuer) like ? "
                                        "group by 1, 2", [first + "%"]).fetchall():
            if norm_name(issuer) == target:
                name_hits[c] = name_hits.get(c, 0) + n
    for c, n in name_hits.items():
        cands[c] = cands.get(c, 0) + n
    ranked = [c for c, n in sorted(cands.items(), key=lambda kv: -kv[1]) if n >= 5][:8]
    if not ranked:
        return [], "not found"
    answers = cusip_lookup(ranked)
    want = re.sub(r"[^A-Z0-9]", "", sym)
    if all(answers.get(c) is None for c in ranked):
        best = max(name_hits, key=name_hits.get) if name_hits else ranked[0]
        return [best], "issuer name match (not verified: OpenFIGI unreachable)"
    ok = [c for c in ranked if any(re.sub(r"[^A-Z0-9]", "", d.get("ticker") or "") == want for d in answers.get(c) or [])]
    return ok, "OpenFIGI (CUSIP to ticker)" if ok else "not found"


# =========================================================================== database queries
def data_range(con) -> Optional[tuple[date, date]]:
    r = con.execute("select min(start_date), max(end_date) from data_window").fetchone()
    return (r[0], r[1]) if r and r[0] else None


def aliases() -> dict[str, str]:
    p = CONFIG_DIR / "13f_filer_aliases.yaml"
    data = yaml.safe_load(p.read_text(encoding="utf-8")) if p.exists() else None
    return {str(k).zfill(10): str(v).zfill(10) for k, v in (data or {}).items()}


def query_holdings(con, cusips: list[str], periods: list[date]):
    """(aggregated holdings, filers with a filing per quarter, filer names, partial filings) for these CUSIPs and
    quarters. Filers that changed CIK are joined (config/13f_filer_aliases.yaml)."""
    alias = aliases()
    plist = ", ".join(f"date '{p.isoformat()}'" for p in periods)
    rows = con.execute(f"""
        select a.cik, a.period, h.shares, h.sh_prn, h.put_call
        from holding h join active_filing a on h.accession = a.accession
        where h.cusip in ({_safe(cusips)}) and a.period in ({plist})""").fetchall()
    raw_ciks = {r[0] for r in rows}
    if not raw_ciks:
        return {}, set(), {}, set()
    raw_ciks |= {old for old, new in alias.items() if new in raw_ciks} | {alias[c] for c in raw_ciks if c in alias}

    def one(c: str) -> str:
        return alias.get(c, c)

    agg = aggregate((one(c), p, sh, t, pc) for c, p, sh, t, pc in rows)
    clist = ", ".join(f"'{c}'" for c in sorted(raw_ciks) if re.fullmatch(r"\d{1,10}", c))
    sizes = con.execute(f"select cik, period, n from filing_size where period in ({plist}) "
                        f"and cik in ({clist})").fetchall()
    merged: dict[tuple, int] = defaultdict(int)
    for c, p, n in sizes:
        merged[(one(c), p)] += n
    filed = set(merged)
    partial = partial_filings((c, p, n) for (c, p), n in merged.items())
    names: dict[str, tuple] = {}
    for c, name, filed_on in con.execute(f"select cik, arg_max(manager, filed), max(filed) from filing "
                                         f"where cik in ({clist}) and manager is not null group by cik").fetchall():
        k = one(c)
        if k not in names or filed_on > names[k][1]:
            names[k] = (name, filed_on)
    return agg, filed, {k: v[0] for k, v in names.items()}, partial


# =========================================================================== prices and shares outstanding
def shares_outstanding_series(facts: dict) -> list[tuple[date, float]]:
    """dei:EntityCommonStockSharesOutstanding by date (all classes added up, latest filing per date)."""
    concept = (facts.get("facts", {}).get("dei", {}).get("EntityCommonStockSharesOutstanding")
               or facts.get("facts", {}).get("us-gaap", {}).get("CommonStockSharesOutstanding"))
    if not concept:
        return []
    by_end: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    for r in concept.get("units", {}).get("shares", []):
        by_end[r["end"]][r["filed"]].append(float(r["val"]))
    out = []
    for end, filed in by_end.items():
        latest = max(filed)
        out.append((date.fromisoformat(end), sum(set(filed[latest]))))
    return sorted(out)


def value_at(series: list[tuple[date, float]], d: date) -> Optional[float]:
    """The newest value on or before d (else the oldest after it)."""
    before = [v for x, v in series if x <= d]
    if before:
        return before[-1]
    return series[0][1] if series else None


def institution_activity(symbol: str, db_path: Path | str = F13_DB_PATH, sec=None, history=None) -> InstitutionActivity:
    """Everything for one ticker. Needs the local 13F database (scripts/update_13f.py)."""
    from core.providers.sec_edgar import SecEdgarClient
    sec = sec or SecEdgarClient()
    info = sec.lookup(symbol) or {}
    con = connect(db_path, read_only=True)
    try:
        rng = data_range(con)
        if not rng:
            raise FileNotFoundError("The 13F database is empty: run scripts/update_13f.py")
        periods = periods_covered(*rng)
        cusips, method = find_cusips(con, symbol, info.get("title", ""))
        agg, filed, names, partial = query_holdings(con, cusips, periods) if cusips else ({}, set(), {}, set())
    finally:
        con.close()

    facts = {}
    if info.get("cik"):
        try:
            facts = sec.get_company_facts_by_cik(info["cik"])
        except Exception as e:  # noqa: BLE001 - % of company becomes N/A
            log.warning("13F | %s shares outstanding unavailable: %s", symbol, e)
    so_series = shares_outstanding_series(facts)
    # The SEC number covers all share classes, and some companies stopped reporting it (BRK: last in 2011). For a
    # share-class ticker (BRK-B) or a stale SEC number, use Yahoo's count for this class instead (DEMO_ONLY).
    so_source = "SEC EDGAR"
    if re.search(r"[-.]", symbol) or not so_series or so_series[-1][0] < date.today() - timedelta(days=400):
        try:
            from core.providers.yfinance_provider import YFinanceProvider
            yso = (YFinanceProvider().get_profile(symbol) or {}).get("sharesOutstanding")
        except Exception:  # noqa: BLE001
            yso = None
        if yso:
            so_series, so_source = [(date(1900, 1, 1), float(yso))], "yfinance"

    if history is None:
        from core.providers.yfinance_provider import YFinanceProvider
        history = YFinanceProvider().get_history(symbol, period="5y")
    closes: list[tuple[date, float]] = []
    splits: list[tuple[date, float]] = []
    if history is not None and len(history):
        for ts, row in history.iterrows():
            d = ts.date() if hasattr(ts, "date") else ts
            closes.append((d, float(row["Close"])))
            sp = float(row.get("Stock Splits", 0) or 0)
            if sp and sp != 1:
                splits.append((d, sp))

    def split_factor(a: date, b: date) -> float:
        f = 1.0
        for d, r in splits:
            if a < d <= b:
                f *= r
        return f

    act = build_activity(symbol, agg, filed, names, periods, rng[1], lambda d: value_at(closes, d), split_factor,
                         lambda d: value_at(so_series, d), cusips, method, partial)
    act.shares_outstanding_source = so_source
    if not cusips:
        act.notes.append("No CUSIP found for this ticker in the 13F data.")
    if so_source == "yfinance":
        act.notes.append("% of company uses Yahoo Finance's current share count for this share class (the SEC number "
                         "covers all classes or is out of date).")
    return act
