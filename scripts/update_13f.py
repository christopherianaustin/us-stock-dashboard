"""Download the SEC Form 13F data sets into the local DuckDB file (Phase 11b, SPEC 17.3 B).

The SEC publishes every 13F filing as tables, one zip per 3-month window of filing dates (about 100 MB each):
https://www.sec.gov/data-research/sec-markets-data/form-13f-data-sets
We keep the newest 9 windows (= the last 9 quarters of holdings). Run it again when the SEC posts a new window
(about every 3 months); windows already loaded are skipped and windows that are too old are removed.

Usage:  .venv\\Scripts\\python scripts/update_13f.py             (newest 9 windows)
        .venv\\Scripts\\python scripts/update_13f.py --windows 10 --keep-zips
Stop the API and Streamlit first if the database is in use (DuckDB allows one writer at a time).
"""
from __future__ import annotations

import argparse
import re
import sys
import time
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.stdout.reconfigure(encoding="utf-8")

from config.settings import F13_DB_PATH, settings  # noqa: E402
from core.institutions import connect, drop_window, load_window, rebuild_active, window_dates  # noqa: E402

PAGE = "https://www.sec.gov/data-research/sec-markets-data/form-13f-data-sets"
LINK = re.compile(r'href="(/files/[^"]*form-13f-data-sets/([^"/]+)_form13f\.zip)"', re.I)


def available(session: requests.Session) -> list[tuple[str, str]]:
    """[(window name, url)] newest first, from the SEC page."""
    html = session.get(PAGE, timeout=60).text
    seen, out = set(), []
    for path, name in LINK.findall(html):
        if name not in seen:
            seen.add(name)
            out.append((name, "https://www.sec.gov" + path))
    return sorted(out, key=lambda x: window_dates(x[0])[1], reverse=True)


def download(session: requests.Session, url: str, dest: Path) -> None:
    tmp = dest.with_suffix(".part")
    with session.get(url, stream=True, timeout=300) as r:
        r.raise_for_status()
        with open(tmp, "wb") as f:
            for chunk in r.iter_content(1 << 20):
                f.write(chunk)
    tmp.replace(dest)


def size_mb(p: Path) -> float:
    return sum(f.stat().st_size for f in p.rglob("*") if f.is_file()) / 1e6 if p.is_dir() else p.stat().st_size / 1e6


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--windows", type=int, default=9, help="how many 3-month windows to keep (default 9)")
    ap.add_argument("--keep-zips", action="store_true", help="keep the downloaded zip files")
    args = ap.parse_args()
    if not settings.sec_user_agent_ok:
        sys.exit("Set SEC_USER_AGENT in .env (the SEC asks for a contact email).")
    s = requests.Session()
    s.headers["User-Agent"] = settings.sec_user_agent
    wanted = available(s)[: args.windows]
    print("SEC 13F data sets to keep:", ", ".join(n for n, _ in wanted))

    zips = F13_DB_PATH.parent / "zips"
    zips.mkdir(parents=True, exist_ok=True)
    con = connect(F13_DB_PATH, read_only=False)
    loaded = {r[0] for r in con.execute("select name from data_window").fetchall()}
    for old in sorted(loaded - {n for n, _ in wanted}):
        drop_window(con, old)
        print(f"  removed old window {old}")
    for name, url in wanted:
        if name in loaded:
            print(f"  {name}: already loaded")
            continue
        z = zips / f"{name}_form13f.zip"
        t0 = time.time()
        if not z.exists():
            print(f"  {name}: downloading ...", end=" ", flush=True)
            download(s, url, z)
            print(f"{size_mb(z):.0f} MB in {time.time() - t0:.0f} s", end=" | ", flush=True)
            time.sleep(1)                       # be gentle with the SEC
        else:
            print(f"  {name}: zip already downloaded", end=" | ", flush=True)
        t1 = time.time()
        r = load_window(con, name, z)
        print(f"loaded {r['filings']:,} filings, {r['rows']:,} rows in {time.time() - t1:.0f} s", flush=True)
        if not args.keep_zips:
            z.unlink()
    n = rebuild_active(con)
    con.execute("checkpoint")
    first, last = con.execute("select min(start_date), max(end_date) from data_window").fetchone()
    con.close()
    print(f"\nActive filings (after amendments): {n:,}")
    print(f"Filing dates covered: {first} to {last}")
    print(f"Database: {F13_DB_PATH} = {size_mb(F13_DB_PATH):,.0f} MB"
          + (f" | zips kept: {size_mb(zips):,.0f} MB" if any(zips.iterdir()) else ""))


if __name__ == "__main__":
    main()
