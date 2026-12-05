"""Today's A4/A5 sales invoice and purchase bill ("Standard") never change (#1307).

The golden files in ``golden/standard_invoice/`` are the HTML that ``origin/main``
printed before the invoice designs (PR 1, #1358) and the highlight styles (PR 2).
Each case here renders the same bill on this branch with every design setting
turned up (Modern or Classic picked for A5 and purchase bills, Standard with an
accent, a centred logo, every highlight style and the serif font) and must match
byte for byte. Vikram's review of #1358 asked for this: comparing the branch with
itself could not catch a change to today's layout.

To regenerate (only if today's layout is *meant* to change): run
``python -m tests.services.test_standard_invoice_golden`` from ``backend/`` on a
checkout that prints the layout you want, then review the diff.
"""

from __future__ import annotations

import inspect
from decimal import Decimal
from pathlib import Path

import pytest

from src.services.pdf_templates import _build_invoice_html, _build_multi_copy_invoice_html
from tests.services.test_pdf_paper import QR, _accounts, _build_pdf_pay_qr_card_html, _products, make_invoice

GOLDEN = Path(__file__).parent / "golden" / "standard_invoice"
SERIALS = {1: ["861234567890123", "861234567890131"], 2: ["PB10K24A0131"]}
EVERY_STYLE = {
    "font": "serif",
    "serials": {"bold": True, "italic": True, "colour": "red"},
    "description": {"bold": True, "italic": False, "underline": True, "colour": "blue", "size": "same"},
    "item_name": {"bold": False, "italic": True, "colour": "green"},
}


def _legacy_tax_only(invoice):
    # A bill saved before the GST split columns: only total_tax_amount is set.
    for item in invoice.items:
        item.cgst_amount = item.sgst_amount = item.igst_amount = Decimal("0")
    invoice.cgst_amount = invoice.sgst_amount = invoice.igst_amount = Decimal("0")
    return invoice


def _cancelled_tax_inclusive(invoice):
    invoice.status = "cancelled"
    invoice.tax_inclusive = True
    return invoice


def _walk_in(invoice):
    invoice.ledger_gst = None
    invoice.place_of_supply = None
    invoice.shipping_address = None
    return invoice


# name -> (invoice factory, builder kwargs, copies or None for one copy)
CASES = {
    "intrastate": (lambda: make_invoice(3), {}, None),
    "igst": (lambda: make_invoice(3, interstate=True), {}, None),
    "walk_in": (lambda: _walk_in(make_invoice(2)), {}, None),
    "legacy_tax_only": (lambda: _legacy_tax_only(make_invoice(3)), {}, None),
    "cancelled_tax_inclusive": (lambda: _cancelled_tax_inclusive(make_invoice(2)), {}, None),
    "serials_no_sku_pay_qr": (
        lambda: make_invoice(3),
        {"show_sku": False, "serials": SERIALS, "pay_qr": True},
        None,
    ),
    "three_copies": (lambda: make_invoice(2), {"serials": SERIALS}, 3),
    "a5": (lambda: make_invoice(3), {"paper": "a5", "serials": SERIALS}, None),
    "a5_three_copies": (lambda: make_invoice(2), {"paper": "a5"}, 3),
    "purchase": (lambda: make_invoice(3, voucher_type="purchase"), {"serials": SERIALS}, None),
}

# The designs each case is rendered in on this branch: all must print today's bill.
STANDARD_CASES = {"intrastate", "igst", "walk_in", "legacy_tax_only", "cancelled_tax_inclusive",
                  "serials_no_sku_pay_qr", "three_copies"}


def render(name: str, design=None) -> str:
    """The case's HTML. ``design`` is left out entirely on a checkout without designs."""
    factory, kwargs, copies = CASES[name]
    kwargs = dict(kwargs)
    if kwargs.pop("pay_qr", False):
        kwargs["pay_qr_html"] = _build_pdf_pay_qr_card_html("https://app.example.com/s/token", QR)
    if design is not None:
        kwargs["design"] = design
    invoice = factory()
    if copies:
        html = _build_multi_copy_invoice_html(invoice, _products(), _accounts(), copies, **kwargs)
    else:
        html = _build_invoice_html(invoice, _products(), _accounts(), **kwargs)
    assert isinstance(html, str), "today's layout builds its copies as one document"
    return html


def _designs_for(name: str):
    from src.services.pdf_templates.invoice_design import resolve_design

    designs = [None, resolve_design("standard", "maroon", "centre", EVERY_STYLE)]
    if name not in STANDARD_CASES:
        # A5 and purchase bills print today's layout whatever design is picked.
        designs += [resolve_design(d, "maroon", "centre", EVERY_STYLE) for d in ("modern", "classic")]
    return designs


@pytest.mark.parametrize("name", sorted(CASES))
def test_standard_prints_exactly_what_main_printed(name):
    golden = (GOLDEN / f"{name}.html").read_text(encoding="utf-8")
    for design in _designs_for(name):
        assert render(name, design) == golden, f"{name} changed with {design}"


def test_every_case_has_a_golden_file():
    assert sorted(p.stem for p in GOLDEN.glob("*.html")) == sorted(CASES)


def regenerate() -> None:
    GOLDEN.mkdir(parents=True, exist_ok=True)
    supports_design = "design" in inspect.signature(_build_invoice_html).parameters
    for name in CASES:
        html = render(name) if not supports_design else render(name, None)
        (GOLDEN / f"{name}.html").write_text(html, encoding="utf-8")
        print(name, len(html))


if __name__ == "__main__":
    regenerate()
