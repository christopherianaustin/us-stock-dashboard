"""Phase 11b tests (no internet): 13F rows added up per filer, options left out, New / Added / Reduced / Sold out,
amendments (restatement replaces, new holdings adds), incomplete latest quarter, split adjustment, CUSIP mapping,
and loading a small made-up 13F zip into DuckDB."""
from __future__ import annotations

import zipfile
from datetime import date

import pytest

from core.institutions import (NEW_FILER, NOT_FILED, PARTIAL, aggregate, partial_filings, build_activity, connect, find_cusips, is_complete, load_window,
                               norm_name, periods_covered, query_holdings, rebuild_active, select_active, status,
                               value_at, window_dates)

Q1, Q2, Q3 = date(2026, 3, 31), date(2026, 6, 30), date(2026, 9, 30)


# =========================================================================== rules
def test_rows_of_one_filer_are_added_up_and_options_left_out():
    agg = aggregate([("1", Q2, 100, "SH", None), ("1", Q2, 50, "SH", None),         # two lines, same fund
                     ("1", Q2, 30, "SH", "Put"), ("1", Q2, 20, "SH", "CALL"),       # options: separate
                     ("1", Q2, 999, "PRN", None),                                   # bonds: ignored
                     ("2", Q2, 10, "SH", None)])
    assert agg[("1", Q2)] == {"shares": 150, "put": 30, "call": 20}
    assert agg[("2", Q2)]["shares"] == 10


def test_status_new_added_reduced_sold_out():
    assert status(0, 100, True) == "New"
    assert status(100, 150, True) == "Added"
    assert status(100, 40, True) == "Reduced"
    assert status(100, 0, True) == "Sold out"
    assert status(100, 100, True) == "No change"
    assert status(100, 0, False) == NOT_FILED          # no filing at all this quarter: not counted as a sale
    assert status(0, 0, True) is None
    assert status(0, 100, True, filed_before=False) == NEW_FILER   # first filing: not counted as buying


def test_restatement_replaces_and_new_holdings_adds():
    f = lambda acc, filed, form="13F-HR", t=None, cik="1", p=Q2: dict(accession=acc, cik=cik, period=p,
                                                                       filed=filed, form=form, amendment_type=t)
    active = select_active([
        f("orig", date(2026, 8, 1)),
        f("add", date(2026, 8, 5), "13F-HR/A", "NEW HOLDINGS"),
        f("other", date(2026, 8, 2), cik="2"),
        f("o3", date(2026, 8, 1), cik="3"), f("r3", date(2026, 8, 9), "13F-HR/A", "RESTATEMENT", cik="3"),
        f("a3", date(2026, 8, 10), "13F-HR/A", "NEW HOLDINGS", cik="3"),
        f("o4", date(2026, 8, 1), cik="4"), f("x4", date(2026, 8, 3), "13F-HR/A", None, cik="4"),   # no type: replace
    ])
    by = {}
    for acc, cik, _ in active:
        by.setdefault(cik, []).append(acc)
    assert by == {"1": ["orig", "add"], "2": ["other"], "3": ["r3", "a3"], "4": ["x4"]}


def test_incomplete_latest_quarter_and_periods():
    assert is_complete(Q2, date(2026, 8, 31)) and not is_complete(Q3, date(2026, 10, 20))
    assert periods_covered(date(2024, 6, 1), date(2026, 8, 31)) == [
        date(2024, 6, 30), date(2024, 9, 30), date(2024, 12, 31), date(2025, 3, 31), date(2025, 6, 30),
        date(2025, 9, 30), date(2025, 12, 31), date(2026, 3, 31), date(2026, 6, 30)]
    assert periods_covered(date(2026, 3, 1), date(2026, 10, 20))[-1] == Q3      # Q3 filings have started
    assert window_dates("01jun2026-31aug2026") == (date(2026, 6, 1), date(2026, 8, 31))
    assert window_dates("2023q4") == (date(2023, 10, 1), date(2023, 12, 31))


def _activity(agg, filed, data_end=date(2026, 8, 31), splits=1.0):
    return build_activity("TEST", agg, filed, {"1": "Fund One", "2": "Fund Two", "3": "Fund Three", "4": "Fund Four"},
                          [Q1, Q2], data_end, close_at=lambda d: 10.0, split_factor=lambda a, b: splits,
                          so_at=lambda d: 10_000, cusips=["X"], cusip_method="test")


def test_activity_numbers():
    agg = {("1", Q1): {"shares": 1000, "put": 0, "call": 0}, ("1", Q2): {"shares": 1500, "put": 0, "call": 0},
           ("2", Q1): {"shares": 500, "put": 0, "call": 0}, ("2", Q2): {"shares": 0, "put": 200, "call": 0},
           ("3", Q2): {"shares": 300, "put": 0, "call": 0},
           ("4", Q1): {"shares": 400, "put": 0, "call": 0}}                 # 4 has no Q2 filing yet
    filed = {("1", Q1), ("1", Q2), ("2", Q1), ("2", Q2), ("3", Q1), ("3", Q2), ("4", Q1)}   # 3 filed in Q1 without this stock
    a = _activity(agg, filed)
    q = a.quarters[-1]
    assert (q["holders"], q["shares"], q["pct_outstanding"]) == (2, 1800, 18.0)
    assert (q["New"], q["Added"], q["Sold out"], q["Reduced"], q[NOT_FILED]) == (1, 1, 1, 0, 1)
    assert q["net_shares"] == 500 - 500 + 300 and q["holders_change"] == 2 - 3
    assert [(r["name"], r["status"], r["change_shares"], r["value"]) for r in a.top_holders] == [
        ("Fund One", "Added", 500, 15000), ("Fund Three", "New", 300, 3000)]
    assert [r["name"] for r in a.buyers] == ["Fund One", "Fund Three"] and a.sellers[0]["name"] == "Fund Two"
    assert a.concentration_top10_pct == 18.0 and a.options == {"put_shares": 200, "call_shares": 0, "filers": 1}
    assert a.latest_complete and any("no filing" in n for n in a.notes)
    assert not _activity(agg, filed, data_end=date(2026, 8, 1)).latest_complete


def test_split_adjustment_avoids_fake_buying():
    agg = {("1", Q1): {"shares": 100, "put": 0, "call": 0}, ("1", Q2): {"shares": 1000, "put": 0, "call": 0}}
    a = _activity(agg, {("1", Q1), ("1", Q2)}, splits=10.0)               # 10-for-1 split between Q1 and Q2
    assert a.top_holders[0]["status"] == "No change" and a.quarters[-1]["net_shares"] == 0


def test_partial_filing_is_not_counted_as_new_or_sold_out():
    # Fund 1 files a 1-row "confidential" filing for Q1 and its full list (200 rows) in Q2
    part = partial_filings([("1", Q1, 1), ("1", Q2, 200), ("2", Q1, 3), ("2", Q2, 4)])
    assert part == {("1", Q1)}                                  # fund 2 is small: never flagged
    assert status(0, 100, True, comparable=False) == PARTIAL
    agg = {("1", Q2): {"shares": 1000, "put": 0, "call": 0}, ("2", Q1): {"shares": 10, "put": 0, "call": 0},
           ("2", Q2): {"shares": 20, "put": 0, "call": 0}}
    a = build_activity("T", agg, {("1", Q1), ("1", Q2), ("2", Q1), ("2", Q2)}, {}, [Q1, Q2], date(2026, 8, 31),
                       lambda d: 1.0, lambda a, b: 1.0, lambda d: 10_000, ["X"], "t", partial=part)
    q = a.quarters[-1]
    assert (q["New"], q[PARTIAL], q["Added"], q["net_shares"]) == (0, 1, 1, 10)
    assert a.buyers[0]["cik"] == "2" and a.top_holders[0]["change_shares"] is None


def test_value_at_and_names():
    s = [(date(2026, 1, 1), 1.0), (date(2026, 4, 1), 2.0)]
    assert value_at(s, date(2026, 3, 31)) == 1.0 and value_at(s, date(2025, 1, 1)) == 1.0 and value_at([], Q1) is None
    assert norm_name("The Coca-Cola Co.") == norm_name("COCA COLA CO COM") == "COCA COLA"
    assert norm_name("COCA COLA CONSOLIDATED INC") != "COCA COLA"


# =========================================================================== database (small made-up zip)
SUB = ("ACCESSION_NUMBER\tFILING_DATE\tSUBMISSIONTYPE\tCIK\tPERIODOFREPORT\n"
       "A1\t01-AUG-2026\t13F-HR\t0000000001\t30-JUN-2026\n"
       "A2\t05-AUG-2026\t13F-HR/A\t0000000001\t30-JUN-2026\n"
       "B1\t02-AUG-2026\t13F-HR\t0000000002\t30-JUN-2026\n"
       "B2\t09-AUG-2026\t13F-HR/A\t0000000002\t30-JUN-2026\n")
COV = ("ACCESSION_NUMBER\tAMENDMENTTYPE\tFILINGMANAGER_NAME\tREPORTTYPE\n"
       "A1\t\tFund One\t13F HOLDINGS REPORT\nA2\tNEW HOLDINGS\tFund One\t13F HOLDINGS REPORT\n"
       "B1\t\tFund Two\t13F HOLDINGS REPORT\nB2\tRESTATEMENT\tFund Two LLC\t13F HOLDINGS REPORT\n")
INFO = ("ACCESSION_NUMBER\tNAMEOFISSUER\tTITLEOFCLASS\tCUSIP\tFIGI\tVALUE\tSSHPRNAMT\tSSHPRNAMTTYPE\tPUTCALL\n"
        "A1\tEXAMPLE CORP\tCOM\t123456789\tBBGX\t1000\t100\tSH\t\n"
        "A1\tEXAMPLE CORP\tCOM\t123456789\t\t500\t50\tSH\t\n"
        "A1\tEXAMPLE CORP\tCALL\t123456789\t\t300\t30\tSH\tCall\n"
        "A2\tExample Corp.\tCOM\t123456789\t\t200\t20\tSH\t\n"
        "B1\tEXAMPLE CORP\tCOM\t123456789\t\t9000\t900\tSH\t\n"
        "B2\tEXAMPLE CORP\tCOM\t123456789\t\t4000\t400\tSH\t\n"
        "B2\tOTHER INC\tCOM\t999999999\t\t1\t1\tSH\t\n")


def test_load_zip_into_duckdb_and_query(tmp_path):
    z = tmp_path / "01jun2026-31aug2026_form13f.zip"
    with zipfile.ZipFile(z, "w") as f:
        f.writestr("SUBMISSION.tsv", SUB)
        f.writestr("COVERPAGE.tsv", COV)
        f.writestr("INFOTABLE.tsv", INFO)
    db = tmp_path / "t.duckdb"
    con = connect(db, read_only=False)
    r = load_window(con, "01jun2026-31aug2026", z)
    assert (r["filings"], r["rows"]) == (4, 7)
    assert rebuild_active(con) == 3                                     # A1 + A2 (adds), B2 (replaces B1)
    agg, filed, names, partial = query_holdings(con, ["123456789"], [Q2])
    assert agg[("0000000001", Q2)] == {"shares": 170, "put": 0, "call": 30}
    assert agg[("0000000002", Q2)]["shares"] == 400                     # restatement, not 900 + 400
    assert names["0000000002"] == "Fund Two LLC" and ("0000000001", Q2) in filed and partial == set()
    load_window(con, "01jun2026-31aug2026", z)                          # loading again replaces, no duplicates
    assert con.execute("select count(*) from filing").fetchone()[0] == 4

    cusips, how = find_cusips(con, "EXM", "Example Corp", figi_lookup=lambda s: ["BBGX"],
                              cusip_lookup=lambda cs: {c: [{"ticker": "EXM"}] for c in cs})
    assert cusips == ["123456789"] and "OpenFIGI" in how
    cusips, how = find_cusips(con, "EXM", "Example Corp", figi_lookup=lambda s: None,
                              cusip_lookup=lambda cs: {c: None for c in cs})
    assert cusips == ["123456789"] and "not verified" in how
    cusips, _ = find_cusips(con, "EXM", "Example Corp", figi_lookup=lambda s: [],
                            cusip_lookup=lambda cs: {c: [{"ticker": "ZZZ"}] for c in cs})
    assert cusips == []
    con.close()
    with pytest.raises(FileNotFoundError):
        connect(tmp_path / "missing.duckdb")


# =========================================================================== 5% owners (Schedule 13D / 13G XML)
def test_parse_schedule_13g_and_13d():
    from core.big_owners import parse_schedule
    g = ("<edgarSubmission><headerData><submissionType>SCHEDULE 13G</submissionType></headerData><formData>"
         "<coverPageHeader><securitiesClassTitle>Common Stock</securitiesClassTitle><issuerInfo><issuerCik>0000320193"
         "</issuerCik></issuerInfo><eventDateRequiresFilingThisStatement>03/31/2026</eventDateRequiresFilingThisStatement>"
         "</coverPageHeader><coverPageHeaderReportingPersonDetails><reportingPersonName>Big Fund</reportingPersonName>"
         "<reportingPersonBeneficiallyOwnedAggregateNumberOfShares><amountBeneficiallyOwned>1,099,168,953"
         "</amountBeneficiallyOwned></reportingPersonBeneficiallyOwnedAggregateNumberOfShares>"
         "<classPercent>7.48</classPercent></coverPageHeaderReportingPersonDetails></formData></edgarSubmission>")
    p = parse_schedule(g)
    assert (p["owner"], p["pct"], p["shares"], p["issuer_cik"], p["share_class"]) == (
        "Big Fund", 7.48, 1099168953, "320193", "Common Stock")
    d = ("<x><issuerCIK>0000317540</issuerCIK><reportingPersonName>Parent Co</reportingPersonName>"
         "<aggregateAmountOwned>0</aggregateAmountOwned><percentOfClass>0</percentOfClass>"
         "<dateOfEvent>11/07/2025</dateOfEvent></x>")
    p = parse_schedule(d)
    assert (p["owner"], p["pct"], p["issuer_cik"], p["event_date"]) == ("Parent Co", 0, "317540", "11/07/2025")
