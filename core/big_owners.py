"""Owners of 5% or more from SEC Schedule 13D / 13G (Phase 11b, SPEC 17.3 C). License tag: COMMERCIAL_OK.

Anyone owning over 5% of a company's shares must file Schedule 13G (passive investor) or 13D (may try to
influence the company). Since December 2024 these are filed as structured XML ("SCHEDULE 13G", "SCHEDULE 13D/A"
...), which lists the owner, the % of the class and the share count. They appear in the company's EDGAR filing
list. We read the XML filings of the last 3 years, keep each owner's newest filing, and drop owners whose newest
filing says they are now under 5%.

Limitation: older owners whose last filing is the pre-2025 text format ("SC 13G") are not read; their count is
reported in `skipped_old_format`.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Optional

from core.logging_setup import get_logger
from core.providers.sec_edgar import filing_urls

log = get_logger("big_owners")

XML_FORMS = {"SCHEDULE 13G", "SCHEDULE 13G/A", "SCHEDULE 13D", "SCHEDULE 13D/A"}
OLD_FORMS = {"SC 13G", "SC 13G/A", "SC 13D", "SC 13D/A"}
YEARS_BACK = 3
MIN_PCT = 5.0


def _all(tag: str, xml: str) -> list[str]:
    return [x.strip() for x in re.findall(rf"<(?:\w+:)?{tag}>([^<]*)</", xml, re.I)]


def _num(s: str) -> Optional[float]:
    try:
        return float(s.replace(",", "").replace("%", ""))
    except (AttributeError, ValueError):
        return None


def parse_schedule(xml: str) -> dict:
    """Owner, % of class, shares, issuer CIK and event date from a Schedule 13D or 13G XML file."""
    names = _all("reportingPersonName", xml)
    pcts = [_num(x) for x in _all("classPercent", xml) + _all("percentOfClass", xml)]
    shares = [_num(x) for x in _all("amountBeneficiallyOwned", xml) + _all("aggregateAmountOwned", xml)]
    issuer = (_all("issuerCik", xml) or _all("issuerCIK", xml) or [""])[0]
    event = (_all("eventDateRequiresFilingThisStatement", xml) or _all("dateOfEvent", xml) or [""])[0]
    pcts = [p for p in pcts if p is not None]
    shares = [s for s in shares if s is not None]
    return {"owner": names[0] if names else None, "pct": max(pcts) if pcts else None,
            "shares": max(shares) if shares else None,
            "share_class": ((_all("securitiesClassTitle", xml) or _all("titleOfClass", xml) or [""])[0] or None),
            "issuer_cik": issuer.lstrip("0"), "event_date": event or None}


@dataclass
class BigOwners:
    symbol: str
    owners: list[dict]
    filings_read: int = 0
    skipped_old_format: int = 0
    notes: list[str] = field(default_factory=list)
    source: str = "SEC EDGAR Schedule 13D/13G"
    license_tag: str = "COMMERCIAL_OK"


def big_owners(symbol: str, today: Optional[date] = None, sec=None) -> BigOwners:
    from core.providers.sec_edgar import SecEdgarClient
    sec = sec or SecEdgarClient()
    today = today or date.today()
    info = sec.lookup(symbol)
    if not info:
        return BigOwners(symbol.upper(), [], notes=["Ticker not found in SEC EDGAR."])
    cik = str(info["cik"]).lstrip("0")
    subs = sec.get_submissions(info["cik"])
    filings = sec.filings_since(subs, XML_FORMS | OLD_FORMS, today - timedelta(days=365 * YEARS_BACK))
    newest: dict[str, dict] = {}
    read = old = 0
    for f in sorted(filings, key=lambda f: (f.filing_date, f.accession_number)):
        if f.form in OLD_FORMS or not (f.primary_document or "").lower().endswith(".xml"):
            old += 1
            continue
        try:
            p = parse_schedule(sec.get_filing_document(info["cik"], f.accession_number, f.primary_document))
        except Exception as e:  # noqa: BLE001 - skip one unreadable filing
            log.warning("13D/G | %s %s failed: %s", symbol, f.accession_number, e)
            continue
        read += 1
        if p["issuer_cik"] != cik or not p["owner"]:      # e.g. a filing BY this company about another company
            continue
        key = re.sub(r"[^A-Z0-9]", "", p["owner"].upper())
        newest[key] = {**p, "type": "13D" if "13D" in f.form else "13G", "form": f.form,
                       "filed": f.filing_date.isoformat(),
                       "url": filing_urls(info["cik"], f.accession_number, f.primary_document)[0] or f.index_url}
    owners = sorted((o for o in newest.values() if (o["pct"] or 0) >= MIN_PCT), key=lambda o: -(o["pct"] or 0))
    notes = []
    if old:
        notes.append(f"{old} older text-format filings (before 2025) were not read.")
    return BigOwners(symbol.upper(), owners, read, old, notes)
