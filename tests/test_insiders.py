"""Phase 11a tests (no internet): Form 4 parsing, transaction codes, 10b5-1 flag, amendments, insider summary,
cluster buying. Uses saved Form 4 XML files in tests/fixtures/form4/ (one real AAPL filing, the rest made in the
same format)."""
from __future__ import annotations

from datetime import date
from pathlib import Path

import pytest

from core.insiders import (InsiderTransaction, apply_amendments, find_clusters, insider_activity, monthly,
                           months_ago, parse_form4, summarize)
from core.models import Filing

FIX = Path(__file__).parent / "fixtures" / "form4"


def load(name: str, form: str = "4", filed: str = "2026-03-05"):
    return parse_form4((FIX / name).read_text(encoding="utf-8"), accession=name, form=form, filed=filed)


def tx(**kw) -> InsiderTransaction:
    base = dict(accession="a", form="4", filed="2026-03-01", url=None, insider="X", insider_cik="1", role="Director",
                is_director=True, is_officer=False, is_ten_percent_owner=False, date="2026-03-01", code="P",
                shares=100.0, price=10.0, value=1000.0, acquired=True, owned_after=None, direct=True,
                plan_10b5_1=None, derivative=False, security="Common Stock")
    base.update(kw)
    return InsiderTransaction(**base)


# =========================================================================== parsing and codes
def test_real_apple_filing_is_a_planned_sale():
    txs, meta = load("real_aapl_sale_10b5_1.xml")
    assert meta["symbol"] == "AAPL" and meta["owner"] == "Newstead Jennifer"
    (t,) = txs
    assert (t.code, t.shares, t.price, t.owned_after) == ("S", 2398, 347.56, 22802)
    assert t.value == round(2398 * 347.56, 2) and t.acquired is False and t.direct is True
    assert t.role == "SVP, GC and Government Affairs" and t.is_officer and not t.is_director
    assert t.plan_10b5_1 is True and t.market_trade and t.kind == "sale"


def test_open_market_buy_without_the_new_checkbox():
    (t,), _ = load("buy_p.xml")
    assert (t.code, t.shares, t.price, t.value) == ("P", 1000, 50.25, 50250.0)     # "1,000" with a comma is read
    assert t.role == "Director" and t.kind == "buy" and t.label() == "Open-market buy"
    assert t.plan_10b5_1 is None                                                      # not stated on older filings


def test_10b5_1_sale_and_tax_withholding():
    txs, _ = load("sale_10b5_1_and_tax.xml")
    sale, tax = txs
    assert sale.code == "S" and sale.plan_10b5_1 is True and sale.market_trade
    assert tax.code == "F" and not tax.market_trade and tax.kind == "other"
    assert tax.label() == "Other, not a market trade" and tax.label("id") == "Lainnya, bukan transaksi pasar"
    assert tax.code_label() == "Shares withheld to pay tax or exercise price"
    assert tax.plan_10b5_1 is False                       # the checkbox applies to sales only


def test_grants_and_option_exercises_are_not_market_trades():
    txs, _ = load("grant_and_exercise.xml")
    assert [(t.code, t.derivative) for t in txs] == [("A", False), ("M", False), ("M", True)]
    assert all(not t.market_trade for t in txs)
    assert txs[0].value is None                           # price 0: no value
    assert txs[0].role == "CEO, Director"
    assert txs[2].security == "Stock Option (right to buy)"


def test_amendment_replaces_the_original_filing():
    orig_txs, orig_meta = load("original_sale.xml", filed="2026-03-02")
    am_txs, am_meta = load("amendment_4a.xml", form="4/A", filed="2026-03-10")
    assert am_meta["amended"] and am_meta["original_filed"] == "2026-03-02"
    out = apply_amendments([({**orig_meta, "filed": "2026-03-02"}, orig_txs), ({**am_meta, "filed": "2026-03-10"}, am_txs)])
    assert [(t.shares, t.form, t.amended) for t in out] == [(600, "4/A", True)]


def test_amendment_without_its_original_keeps_one_copy():
    am_txs, am_meta = load("amendment_4a.xml", form="4/A", filed="2026-03-10")
    out = apply_amendments([({**am_meta, "filed": "2026-03-10"}, am_txs), ({**am_meta, "filed": "2026-03-10"}, am_txs)])
    assert len(out) == 1


# =========================================================================== summary
TODAY = date(2026, 11, 26)


def test_months_ago_handles_month_ends():
    assert months_ago(date(2026, 5, 31), 3) == date(2026, 2, 28)
    assert months_ago(TODAY, 12) == date(2025, 11, 26)


def test_summary_counts_only_open_market_trades():
    txs = [
        tx(insider_cik="1", code="P", date="2026-10-01", shares=100, price=10, value=1000),
        tx(insider_cik="2", code="P", date="2026-06-01", shares=50, price=10, value=500),
        tx(insider_cik="3", code="S", date="2026-11-01", value=9000, plan_10b5_1=True, shares=900),
        tx(insider_cik="3", code="S", date="2026-10-15", value=1000, plan_10b5_1=False, shares=100),
        tx(insider_cik="4", code="S", date="2026-10-20", value=5000, plan_10b5_1=None, shares=500),
        tx(insider_cik="5", code="A", date="2026-10-01", value=99999),                     # grant: ignored
        tx(insider_cik="6", code="S", date="2026-10-01", value=77777, derivative=True),   # derivative: ignored
        tx(insider_cik="7", code="P", date="2025-01-01", value=123),                       # too old
    ]
    s3 = summarize(txs, TODAY, 3)
    assert (s3["buy_value"], s3["sale_value"], s3["net_value"]) == (1000, 15000, -14000)
    assert (s3["buyers"], s3["sellers"], s3["buy_count"], s3["sale_count"]) == (1, 2, 1, 3)
    assert s3["planned_sale_pct"] == 90.0 and s3["plan_unknown_sales"] == 1        # 9000 of 10000 known
    assert s3["last_buy"]["date"] == "2026-10-01"
    s6 = summarize(txs, TODAY, 6)
    assert s6["buy_value"] == 1500 and s6["buyers"] == 2
    empty = summarize([], TODAY, 12)
    assert empty["planned_sale_pct"] is None and empty["last_buy"] is None and empty["net_value"] == 0


def test_cluster_buying_needs_three_insiders_within_30_days():
    txs = [tx(insider_cik="1", insider="A", date="2026-05-01"), tx(insider_cik="2", insider="B", date="2026-05-10"),
           tx(insider_cik="3", insider="C", date="2026-05-25"), tx(insider_cik="4", insider="D", date="2026-06-20"),
           tx(insider_cik="5", insider="E", code="S", date="2026-05-05")]                  # sales don't count
    (c,) = find_clusters(txs)
    assert c["start"] == "2026-05-01" and c["end"] == "2026-05-25" and c["insiders"] == ["A", "B", "C"]  # D (20 Jun) has no 2 others within 30 days
    assert find_clusters(txs[:2]) == []
    spread = [tx(insider_cik=str(i), insider=str(i), date=d) for i, d in enumerate(["2026-01-01", "2026-02-15", "2026-04-01"])]
    assert find_clusters(spread) == []
    same_person = [tx(insider_cik="1", date=d) for d in ("2026-05-01", "2026-05-02", "2026-05-03")]
    assert find_clusters(same_person) == []


def test_monthly_buckets():
    m = monthly([tx(code="P", date="2026-11-02", value=10), tx(code="S", date="2026-11-03", value=5),
                 tx(code="S", date="2026-10-01", value=7)], TODAY, 3)
    assert [x["month"] for x in m] == ["2026-09", "2026-10", "2026-11"]
    assert m[-1] == {"month": "2026-11", "buy_value": 10, "sale_value": 5} and m[1]["sale_value"] == 7


# =========================================================================== download flow with a fake SEC client
class FakeSEC:
    def __init__(self, docs: dict[str, tuple[str, str, date]]):
        self.docs = docs          # accession -> (fixture file, form, filing date)
        self.calls = 0

    def lookup(self, symbol):
        return {"cik": "0000999999", "ticker": symbol.upper(), "title": "Example Corp"}

    def get_submissions(self, cik):
        return {"cik": cik}

    def filings_since(self, subs, forms, since):
        return [Filing(form=f, filing_date=d, accession_number=a, primary_document="xslF345X06/x.xml",
                       index_url=f"https://www.sec.gov/{a}") for a, (_, f, d) in self.docs.items() if d >= since]

    def get_filing_document(self, cik, acc, doc):
        self.calls += 1
        return (FIX / self.docs[acc][0]).read_text(encoding="utf-8")


def test_insider_activity_end_to_end():
    sec = FakeSEC({"a1": ("buy_p.xml", "4", date(2026, 3, 4)), "a2": ("sale_10b5_1_and_tax.xml", "4", date(2026, 3, 5)),
                   "a3": ("original_sale.xml", "4", date(2026, 3, 2)), "a4": ("amendment_4a.xml", "4/A", date(2026, 3, 10)),
                   "a5": ("grant_and_exercise.xml", "4", date(2026, 3, 6))})
    act = insider_activity("exmpl", today=date(2026, 4, 1), sec=sec)
    assert act.symbol == "EXMPL" and act.filings_read == 5 and act.filings_failed == 0
    assert act.latest_filing == "2026-03-10"
    s = act.summaries["3m"]
    assert s["buy_value"] == 50250 and s["sale_value"] == 2000 * 100 + 600 * 90    # amended 600, not 500
    assert s["buyers"] == 1 and s["sellers"] == 1
    assert s["planned_sale_pct"] == pytest.approx(100 * 200000 / 254000, abs=0.1)
    assert len(act.transactions) == 7 and act.clusters == []


def test_latest_buy_adds_up_one_order_split_into_rows():
    from core.insiders import latest_buy
    rows = [tx(insider_cik="9", insider="Big Buyer", date="2026-09-12", shares=1000, price=10, value=10000),
            tx(insider_cik="9", insider="Big Buyer", date="2026-09-12", shares=3000, price=11, value=33000),
            tx(insider_cik="8", insider="Other", date="2026-09-01", shares=5, price=10, value=50)]
    lb = latest_buy(rows)
    assert (lb["insider"], lb["shares"], lb["value"], lb["rows"], lb["avg_price"]) == ("Big Buyer", 4000, 43000, 2, 10.75)
    assert latest_buy([tx(code="S")]) is None
