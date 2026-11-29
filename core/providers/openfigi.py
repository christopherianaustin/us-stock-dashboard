"""OpenFIGI (https://www.openfigi.com/api): maps a CUSIP to its ticker, and a ticker to its FIGI codes.
Used only to find which CUSIP in the 13F data belongs to a ticker (Phase 11b). License tag: DEMO_ONLY until
OpenFIGI's terms are checked for production (see DATA_SOURCES.md).

Free without a key: 25 requests a minute, 10 lookups per request. An optional OPENFIGI_API_KEY raises that.
Answers are cached for 30 days (a CUSIP's ticker almost never changes).
"""
from __future__ import annotations

import re
import time
from typing import Any, Optional

import requests

from config.settings import settings
from core.cache import _cache, _make_key, cached, get_raw
from core.logging_setup import get_logger

log = get_logger("openfigi")
URL = "https://api.openfigi.com/v3/mapping"
BATCH = 10


def norm_ticker(t: str) -> str:
    """'BRK-B', 'BRK.B' and OpenFIGI's 'BRK/B' all become 'BRKB'."""
    return re.sub(r"[^A-Z0-9]", "", (t or "").upper())


def _post(jobs: list[dict]) -> Optional[list[dict]]:
    headers = {"Content-Type": "application/json"}
    if settings.openfigi_api_key:
        headers["X-OPENFIGI-APIKEY"] = settings.openfigi_api_key
    for attempt in range(3):
        t0 = time.perf_counter()
        try:
            r = requests.post(URL, json=jobs, headers=headers, timeout=20)
        except requests.RequestException as e:
            log.warning("OpenFIGI | %s jobs | failed: %s", len(jobs), e)
            time.sleep(2 * (attempt + 1))
            continue
        if r.status_code == 429:                       # rate limit: wait for the minute window to pass
            wait = float(r.headers.get("ratelimit-reset", 10))
            log.info("OpenFIGI | rate limited, waiting %.0f s", wait)
            time.sleep(min(wait, 60))
            continue
        log.info("OpenFIGI | %s jobs | HTTP %s in %d ms", len(jobs), r.status_code, (time.perf_counter() - t0) * 1000)
        if r.ok:
            return r.json()
        return None
    return None


def cusips_to_tickers(cusips: list[str]) -> dict[str, Optional[list[dict]]]:
    """US listings for each CUSIP: {cusip: [{ticker, name, securityType, compositeFIGI, shareClassFIGI}]}.
    [] = OpenFIGI knows none; None = OpenFIGI could not be reached (not cached). 10 per request; answers are
    cached for 30 days and not asked again."""
    result: dict[str, Optional[list[dict]]] = {}
    todo = []
    for c in cusips:
        hit = get_raw(_make_key("openfigi_cusip", (c,), {}), None)
        if hit is not None:
            result[c] = hit
        else:
            todo.append(c)
    for i in range(0, len(todo), BATCH):
        part = todo[i:i + BATCH]
        out = _post([{"idType": "ID_CUSIP", "idValue": c, "exchCode": "US"} for c in part])
        for j, c in enumerate(part):
            if out is None:
                result[c] = None
                continue
            rows = [{k: d.get(k) for k in ("ticker", "name", "securityType", "compositeFIGI", "shareClassFIGI")}
                    for d in out[j].get("data", [])]
            result[c] = rows
            _cache.set(_make_key("openfigi_cusip", (c,), {}), rows, expire=settings.cache_ttl["openfigi"])
    return result


@cached("openfigi_ticker", "openfigi", tag_arg=0)
def ticker_figis(symbol: str) -> Optional[list[str]]:
    """The FIGI codes (composite and share class) of a US ticker. The 13F data has a FIGI column on some rows."""
    out = _post([{"idType": "TICKER", "idValue": symbol.upper().replace("-", "/").replace(".", "/"), "exchCode": "US"}])
    if out is None:
        return None
    figis = set()
    for d in out[0].get("data", []):
        figis.update(x for x in (d.get("figi"), d.get("compositeFIGI"), d.get("shareClassFIGI")) if x)
    return sorted(figis)
