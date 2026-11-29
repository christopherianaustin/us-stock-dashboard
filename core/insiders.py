"""Insider trading from SEC Form 4 (Phase 11a, SPEC 17.3 A and 17.4). License tag: COMMERCIAL_OK.

Form 4 is filed by a company's directors, officers and 10% owners within 2 business days of a trade. We read
the last 24 months of Form 4 (and 4/A) filings about the company from its EDGAR filing list, parse each XML
file, and report facts:

- Only code P (open-market buy) and S (open-market sale) count as real buying or selling. Everything else
  (grants, option exercises, tax withholding, gifts...) is shown as "Other, not a market trade" and left out
  of the buy/sell totals.
- Pre-planned sales under a Rule 10b5-1 plan are flagged (checkbox on filings since 2023, or a footnote).
- An amended filing (4/A) replaces the original filing it amends.

Pure functions (parse_form4, summarize, find_clusters...) need no network; insider_activity() downloads.
"""
from __future__ import annotations

import re
import xml.etree.ElementTree as ET
from collections import defaultdict
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta
from typing import Iterable, Optional

from core.logging_setup import get_logger

log = get_logger("insiders")

MONTHS_BACK = 24
WINDOWS = (3, 6, 12)                 # months, for the summary cards
CLUSTER_MIN_INSIDERS = 3
CLUSTER_DAYS = 30
MARKET_CODES = {"P", "S"}

# Plain-English names of the SEC transaction codes (Form 4 General Instructions, section 8)
CODE_LABELS = {
    "P": "Open-market buy", "S": "Open-market sale",
    "A": "Grant or award from the company", "D": "Sold or returned to the company",
    "F": "Shares withheld to pay tax or exercise price", "M": "Option or other award exercised",
    "C": "Conversion of a derivative", "X": "Option exercised (in the money)", "O": "Option exercised (out of the money)",
    "G": "Gift", "W": "Inherited or passed on by will", "I": "Discretionary transaction",
    "J": "Other acquisition or disposal", "K": "Equity swap", "L": "Small acquisition",
    "E": "Short derivative expired", "H": "Long derivative expired or cancelled", "U": "Tendered in a change of control",
    "Z": "Deposit into or withdrawal from a voting trust", "V": "Reported early voluntarily",
}
CODE_LABELS_ID = {
    "P": "Pembelian di pasar", "S": "Penjualan di pasar",
    "A": "Hibah atau penghargaan dari perusahaan", "D": "Dijual atau dikembalikan ke perusahaan",
    "F": "Saham dipotong untuk pajak atau harga opsi", "M": "Opsi atau penghargaan dieksekusi",
    "C": "Konversi derivatif", "X": "Opsi dieksekusi (in the money)", "O": "Opsi dieksekusi (out of the money)",
    "G": "Hadiah", "W": "Warisan", "I": "Transaksi diskresioner", "J": "Perolehan atau pelepasan lainnya",
    "K": "Equity swap", "L": "Perolehan kecil", "E": "Derivatif short kedaluwarsa", "H": "Derivatif long kedaluwarsa",
    "U": "Diserahkan dalam pengambilalihan", "Z": "Masuk atau keluar voting trust", "V": "Dilaporkan sukarela lebih awal",
}
OTHER_LABEL = {"en": "Other, not a market trade", "id": "Lainnya, bukan transaksi pasar"}
PLAN_RE = re.compile(r"10b5-?1", re.IGNORECASE)


# =========================================================================== data
@dataclass
class InsiderTransaction:
    accession: str
    form: str                          # "4" or "4/A"
    filed: Optional[str]               # filing date (YYYY-MM-DD)
    url: Optional[str]                 # link to the filing on SEC.gov
    insider: str                       # reporting owner(s)
    insider_cik: Optional[str]
    role: str                          # "Director", "CEO", "10% owner", "Director, 10% owner"...
    is_director: bool
    is_officer: bool
    is_ten_percent_owner: bool
    date: Optional[str]                # transaction date
    code: str                          # SEC transaction code (P, S, A, M, F, G...)
    shares: Optional[float]
    price: Optional[float]             # per share, USD (may be a weighted average of several trades)
    value: Optional[float]             # shares x price
    acquired: Optional[bool]           # True = acquired (A), False = disposed (D)
    owned_after: Optional[float]       # shares owned after the transaction
    direct: Optional[bool]             # True = owned directly, False = indirectly (trust, family...)
    plan_10b5_1: Optional[bool]        # pre-planned under Rule 10b5-1? None = not stated (older filings)
    derivative: bool                   # from the derivative table (options, RSUs...)
    security: str
    amended: bool = False              # came from a 4/A

    @property
    def market_trade(self) -> bool:
        """Only open-market buys and sales of the stock itself count as buying or selling."""
        return self.code in MARKET_CODES and not self.derivative

    @property
    def kind(self) -> str:
        return "buy" if self.market_trade and self.code == "P" else "sale" if self.market_trade else "other"

    def label(self, lang: str = "en") -> str:
        if not self.market_trade:
            return OTHER_LABEL.get(lang, OTHER_LABEL["en"])
        return (CODE_LABELS_ID if lang == "id" else CODE_LABELS)[self.code]

    def code_label(self, lang: str = "en") -> str:
        return (CODE_LABELS_ID if lang == "id" else CODE_LABELS).get(self.code, self.code)

    def to_dict(self, lang: str = "en") -> dict:
        return {**asdict(self), "market_trade": self.market_trade, "kind": self.kind, "type": self.label(lang),
                "code_label": self.code_label(lang)}


# =========================================================================== parsing
def _text(el: Optional[ET.Element], path: str) -> Optional[str]:
    """Text at `path`, also when it sits in a <value> child (Form 4 wraps most fields that way)."""
    if el is None:
        return None
    node = el.find(path)
    if node is None:
        return None
    v = node.find("value")
    txt = (v.text if v is not None else node.text) or ""
    return txt.strip() or None


def _num(s: Optional[str]) -> Optional[float]:
    if s is None:
        return None
    try:
        return float(s.replace(",", ""))
    except ValueError:
        return None


def _flag(s: Optional[str]) -> bool:
    return (s or "").strip().lower() in ("1", "true", "y", "yes")


def _role(rel: Optional[ET.Element]) -> tuple[str, bool, bool, bool]:
    if rel is None:
        return "Insider", False, False, False
    director = _flag(_text(rel, "isDirector"))
    officer = _flag(_text(rel, "isOfficer"))
    ten = _flag(_text(rel, "isTenPercentOwner"))
    other = _flag(_text(rel, "isOther"))
    parts = []
    if officer:
        parts.append(_text(rel, "officerTitle") or "Officer")
    if director:
        parts.append("Director")
    if ten:
        parts.append("10% owner")
    if other and not parts:
        parts.append(_text(rel, "otherText") or "Other insider")
    return ", ".join(parts) or "Insider", director, officer, ten


def parse_form4(xml: str, *, accession: str, form: str = "4", filed: Optional[str] = None,
                url: Optional[str] = None) -> tuple[list[InsiderTransaction], dict]:
    """Parse one Form 4 / 4/A XML document. Returns (transactions, meta); meta has the owner, the period and,
    for an amendment, the date of the original filing."""
    root = ET.fromstring(xml.encode("utf-8") if isinstance(xml, str) else xml)
    owners = root.findall("reportingOwner")
    names = [_text(o, "reportingOwnerId/rptOwnerName") or "?" for o in owners]
    first = owners[0] if owners else None
    role, director, officer, ten = _role(first.find("reportingOwnerRelationship") if first is not None else None)
    owner_cik = _text(first, "reportingOwnerId/rptOwnerCik") if first is not None else None
    notes = {fn.get("id"): (fn.text or "") for fn in root.findall("footnotes/footnote")}
    checkbox = _text(root, "aff10b5One")
    plan_box = None if checkbox is None else _flag(checkbox)
    doc_type = _text(root, "documentType") or form
    amended = form.endswith("/A") or doc_type.endswith("/A")
    meta = {"owner": " / ".join(names), "owner_cik": owner_cik, "period": _text(root, "periodOfReport"),
            "original_filed": _text(root, "dateOfOriginalSubmission"), "amended": amended,
            "issuer_cik": _text(root, "issuer/issuerCik"), "symbol": _text(root, "issuer/issuerTradingSymbol")}

    out: list[InsiderTransaction] = []
    for table, tag, derivative in (("nonDerivativeTable", "nonDerivativeTransaction", False),
                                   ("derivativeTable", "derivativeTransaction", True)):
        for tx in root.findall(f"{table}/{tag}"):
            code = (_text(tx, "transactionCoding/transactionCode") or "?").upper()
            shares = _num(_text(tx, "transactionAmounts/transactionShares"))
            price = _num(_text(tx, "transactionAmounts/transactionPricePerShare"))
            ad = _text(tx, "transactionAmounts/transactionAcquiredDisposedCode")
            di = _text(tx, "ownershipNature/directOrIndirectOwnership")
            # 10b5-1: a footnote on this transaction that names the plan wins; else the filing's checkbox
            # (it says at least one trade on the filing was under a plan, so we apply it to sales only).
            refs = [f.get("id") for f in tx.iter("footnoteId")]
            if any(PLAN_RE.search(notes.get(r, "")) for r in refs):
                plan = True
            elif plan_box is not None:
                plan = plan_box and code == "S"
            else:
                plan = None
            out.append(InsiderTransaction(
                accession=accession, form="4/A" if amended else "4", filed=filed, url=url,
                insider=meta["owner"], insider_cik=owner_cik, role=role, is_director=director, is_officer=officer,
                is_ten_percent_owner=ten, date=_text(tx, "transactionDate"), code=code, shares=shares, price=price,
                value=round(shares * price, 2) if shares is not None and price else None,
                acquired=None if ad is None else ad.upper() == "A",
                owned_after=_num(_text(tx, "postTransactionAmounts/sharesOwnedFollowingTransaction")),
                direct=None if di is None else di.upper() == "D", plan_10b5_1=plan, derivative=derivative,
                security=_text(tx, "securityTitle") or "", amended=amended))
    return out, meta


def apply_amendments(filings: list[tuple[dict, list[InsiderTransaction]]]) -> list[InsiderTransaction]:
    """A 4/A replaces the original Form 4 it amends: same insider, and the original was filed on the date the
    amendment names (dateOfOriginalSubmission). If the original can't be found, the 4/A is kept and exact
    duplicates are removed."""
    replaced: set[int] = set()
    for i, (meta, _) in enumerate(filings):
        if not meta.get("amended"):
            continue
        for j, (m2, _) in enumerate(filings):
            if j != i and not m2.get("amended") and m2.get("owner_cik") == meta.get("owner_cik") \
                    and m2.get("filed") == meta.get("original_filed") \
                    and (not meta.get("period") or m2.get("period") == meta.get("period")):
                replaced.add(j)
    out, seen = [], set()
    for j, (_, txs) in enumerate(filings):
        if j in replaced:
            continue
        for t in txs:
            k = (t.insider_cik, t.date, t.code, t.shares, t.price, t.derivative, t.security)
            if k in seen:
                continue
            seen.add(k)
            out.append(t)
    return out


# =========================================================================== summaries
def _d(s: Optional[str]) -> Optional[date]:
    try:
        return datetime.strptime(s[:10], "%Y-%m-%d").date() if s else None
    except ValueError:
        return None


def months_ago(today: date, months: int) -> date:
    y, m = divmod(today.year * 12 + today.month - 1 - months, 12)
    m += 1
    days = [31, 29 if (y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return date(y, m, min(today.day, days[m - 1]))


def summarize(txs: Iterable[InsiderTransaction], today: date, months: int) -> dict:
    """Open-market buying and selling in the last `months` months (by transaction date)."""
    since = months_ago(today, months)
    market = [t for t in txs if t.market_trade and _d(t.date) and since <= _d(t.date) <= today]
    buys = [t for t in market if t.code == "P"]
    sales = [t for t in market if t.code == "S"]
    buy_value = sum(t.value or 0 for t in buys)
    sale_value = sum(t.value or 0 for t in sales)
    known = [t for t in sales if t.plan_10b5_1 is not None]
    planned_value = sum(t.value or 0 for t in known if t.plan_10b5_1)
    known_value = sum(t.value or 0 for t in known)
    return {
        "months": months, "since": since.isoformat(),
        "buy_value": round(buy_value, 2), "sale_value": round(sale_value, 2), "net_value": round(buy_value - sale_value, 2),
        "buy_shares": sum(t.shares or 0 for t in buys), "sale_shares": sum(t.shares or 0 for t in sales),
        "buy_count": len(buys), "sale_count": len(sales),
        "buyers": len({t.insider_cik or t.insider for t in buys}),
        "sellers": len({t.insider_cik or t.insider for t in sales}),
        # share of the sale VALUE that was pre-planned (10b5-1), among sales whose plan status is stated
        "planned_sale_pct": round(100 * planned_value / known_value, 1) if known_value else None,
        "plan_unknown_sales": len(sales) - len(known),
        "last_buy": latest_buy(buys),
    }


def latest_buy(txs: Iterable[InsiderTransaction]) -> Optional[dict]:
    """The most recent open-market buy. A big order is often reported as many rows (one per price), so all of
    that insider's buys on that day are added up."""
    buys = [t for t in txs if t.market_trade and t.code == "P" and t.date]
    if not buys:
        return None
    last = max(buys, key=lambda t: (t.date, t.value or 0))
    same = [t for t in buys if t.date == last.date and (t.insider_cik or t.insider) == (last.insider_cik or last.insider)]
    shares = sum(t.shares or 0 for t in same)
    value = round(sum(t.value or 0 for t in same), 2)
    return {"date": last.date, "insider": last.insider, "role": last.role, "shares": shares, "value": value,
            "avg_price": round(value / shares, 2) if shares else None, "rows": len(same)}


def find_clusters(txs: Iterable[InsiderTransaction], days: int = CLUSTER_DAYS,
                  min_insiders: int = CLUSTER_MIN_INSIDERS) -> list[dict]:
    """Cluster buying: `min_insiders` or more different insiders buying on the open market within `days` days.
    Overlapping windows are merged into one cluster."""
    buys = sorted((t for t in txs if t.market_trade and t.code == "P" and _d(t.date)), key=lambda t: t.date)
    clusters: list[dict] = []
    for i, start in enumerate(buys):
        d0 = _d(start.date)
        window = [t for t in buys[i:] if _d(t.date) <= d0 + timedelta(days=days)]
        who = {t.insider_cik or t.insider for t in window}
        if len(who) < min_insiders:
            continue
        c = {"start": window[0].date, "end": window[-1].date, "txs": window}
        if clusters and _d(c["start"]) <= _d(clusters[-1]["end"]):
            prev = clusters[-1]
            prev["end"] = max(prev["end"], c["end"])
            prev["txs"] = sorted({id(t): t for t in prev["txs"] + window}.values(), key=lambda t: t.date)
        else:
            clusters.append(c)
    out = []
    for c in clusters:
        names = sorted({t.insider for t in c["txs"]})
        out.append({"start": c["start"], "end": c["end"], "insiders": names, "insider_count": len(names),
                    "buy_value": round(sum(t.value or 0 for t in c["txs"]), 2), "buy_count": len(c["txs"])})
    return out


def monthly(txs: Iterable[InsiderTransaction], today: date, months: int = MONTHS_BACK) -> list[dict]:
    """Open-market buy and sale value per calendar month (for the bar chart), oldest first."""
    buckets: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0])
    for t in txs:
        d = _d(t.date)
        if t.market_trade and d:
            buckets[d.strftime("%Y-%m")][0 if t.code == "P" else 1] += t.value or 0
    out, y, m = [], today.year, today.month
    keys = []
    for _ in range(months):
        keys.append(f"{y:04d}-{m:02d}")
        y, m = (y, m - 1) if m > 1 else (y - 1, 12)
    for k in reversed(keys):
        b, s = buckets.get(k, [0.0, 0.0])
        out.append({"month": k, "buy_value": round(b, 2), "sale_value": round(s, 2)})
    return out


# =========================================================================== download (network)
@dataclass
class InsiderActivity:
    symbol: str
    cik: str
    transactions: list[InsiderTransaction]
    filings_read: int
    filings_failed: int
    latest_filing: Optional[str]           # newest Form 4 filing date (data freshness)
    as_of: str
    summaries: dict = field(default_factory=dict)
    last_buy: Optional[dict] = None
    clusters: list = field(default_factory=list)
    months: list = field(default_factory=list)


def insider_activity(symbol: str, *, today: Optional[date] = None, months_back: int = MONTHS_BACK,
                     sec=None) -> InsiderActivity:
    """Download and parse the last `months_back` months of Form 4 / 4/A filings about this company."""
    from core.providers import registry
    from core.providers.base import ProviderError

    sec = sec or registry.sec()
    today = today or date.today()
    row = sec.lookup(symbol)
    if not row:
        raise ProviderError(f"SEC does not list ticker {symbol}")
    cik = row["cik"]
    subs = sec.get_submissions(cik)
    since = months_ago(today, months_back)
    filings = sec.filings_since(subs, {"4", "4/A"}, since)
    parsed: list[tuple[dict, list[InsiderTransaction]]] = []
    failed = 0
    for f in filings:
        if not f.primary_document:
            failed += 1
            continue
        try:
            xml = sec.get_filing_document(cik, f.accession_number, f.primary_document)
            filed = f.filing_date.isoformat() if f.filing_date else None
            txs, meta = parse_form4(xml, accession=f.accession_number, form=f.form, filed=filed,
                                     url=f.url or f.index_url)   # the readable form on SEC.gov
            if meta.get("issuer_cik") and int(meta["issuer_cik"]) != int(cik):
                continue      # a Form 4 this company filed as an OWNER of another company's shares
            parsed.append(({**meta, "filed": filed}, txs))
        except (ProviderError, ET.ParseError) as exc:
            failed += 1
            log.warning("Form 4 %s could not be read: %s", f.accession_number, exc)
    txs = apply_amendments(parsed)
    txs = [t for t in txs if _d(t.date) is None or _d(t.date) >= since]
    txs.sort(key=lambda t: (t.date or "", t.filed or ""), reverse=True)
    act = InsiderActivity(symbol=row["ticker"], cik=cik, transactions=txs, filings_read=len(parsed),
                          filings_failed=failed,
                          latest_filing=max((m["filed"] for m, _ in parsed if m.get("filed")), default=None),
                          as_of=today.isoformat())
    act.summaries = {f"{m}m": summarize(txs, today, m) for m in WINDOWS}
    act.last_buy = latest_buy(txs)           # over all 24 months (the windows above may have none)
    act.clusters = find_clusters(txs)
    act.months = monthly(txs, today, months_back)
    return act
