"""Tests for GSTR-1 PDF summary tax columns (issue #1430)."""

import re

from src.api.routes import ledgers as ledgers_routes
from tests.api.test_gstr1_filing_edges import (
    _note,
    _period,
    _sale,
    _summary,
    seller,  # noqa: F401 -- pytest fixture
)
from tests.api.test_product_performance import _create_ledger, _create_product, _line


def _row_cells(html: str, category_prefix: str) -> list[str]:
    match = re.search(
        rf'<tr>\s*<td class="category">{re.escape(category_prefix)}[^<]*</td>(.*?)</tr>',
        html,
        re.S,
    )
    assert match, f"Missing row for {category_prefix!r} in GSTR-1 PDF HTML"
    return re.findall(r"<td[^>]*>(.*?)</td>", match.group(1), re.S)


def test_gstr1_pdf_shows_tax_for_b2cl_b2cs_and_credit_notes(client, seller, monkeypatch):
    product = _create_product(client, "PDFTAX", "Widget", hsn_sac="8471")
    interstate_walkin = _create_ledger(client, "Interstate Walk-in")
    local_walkin = _create_ledger(client, "Local Walk-in")

    # B2CL: interstate (27 vs seller 29), no GSTIN, > ₹2,50,000 -> IGST
    _sale(
        client,
        interstate_walkin,
        product,
        items=[_line(product, 300, 1000)],
        place_of_supply="27",
    )
    # B2CS: intrastate (29), no GSTIN -> CGST + SGST
    b2cs_sale = _sale(
        client,
        local_walkin,
        product,
        items=[_line(product, 5, 1000)],
    )
    # Credit note on the B2CS sale -> CGST + SGST
    _note(client, [b2cs_sale])

    captured: dict[str, str] = {}

    def _fake_render_pdf(html: str, paper: str) -> bytes:
        captured["html"] = html
        return b"%PDF-1.4\n"

    monkeypatch.setattr(ledgers_routes, "render_pdf", _fake_render_pdf)

    summary = _summary(client)
    resp = client.get("/api/ledgers/tax-ledger/gstr1/export-pdf", params=_period())
    assert resp.status_code == 200, resp.text
    html = captured["html"]

    for prefix, bucket in (
        ("B2CL", summary["b2cl"]),
        ("B2CS", summary["b2cs"]),
        ("Credit notes", summary["credit_notes"]),
    ):
        assert bucket["total_tax"] > 0, (prefix, bucket)
        cells = _row_cells(html, prefix)
        assert cells == [
            str(bucket["invoice_count"]),
            f"₹{bucket['taxable_value']:,.2f}",
            f"₹{bucket['cgst']:,.2f}",
            f"₹{bucket['sgst']:,.2f}",
            f"₹{bucket['igst']:,.2f}",
            f"₹{bucket['total_tax']:,.2f}",
        ], (prefix, cells, bucket)
