"""The credit note PDF a customer receives.

Regression: credit notes had no document at all, so there was nothing to send
the customer from either the ledger or the credit notes page.
"""

from datetime import datetime
from decimal import Decimal

from src.models.buyer import Buyer
from src.models.credit_note import CreditNote, CreditNoteItem
from src.models.invoice import Invoice, InvoiceItem
from src.models.product import Product
from src.services.pdf_templates import _build_credit_note_html
from src.services.pdf_templates.thermal_template import thermal_credit_note_doc


def make_note(*, buyer_gst="27BBBBB0000B1ZT", status="active", credit_note_type="return"):
    invoice_item = InvoiceItem(id=11, product_id=5, hsn_sac="8471")
    invoice = Invoice(
        id=3,
        invoice_number="INV-0042",
        invoice_date=datetime(2026, 6, 1),
        company_name="Mofna Traders",
        company_gst="27AAAAA0000A1Z2",
        company_currency_code="INR",
        ledger_name="Acme & Sons",
        ledger_address="9 Buyer Lane",
        ledger_gst=buyer_gst,
    )
    item = CreditNoteItem(
        invoice_id=3,
        invoice_item_id=11,
        product_id=5,
        quantity=2,
        unit_price=Decimal("100.00"),
        gst_rate=Decimal("18.00"),
        taxable_amount=Decimal("200.00"),
        tax_amount=Decimal("36.00"),
        line_total=Decimal("236.00"),
    )
    item.invoice_item = invoice_item
    note = CreditNote(
        credit_note_number="CN/26/0007",
        credit_note_type=credit_note_type,
        direction="outward",
        reason="Damaged in transit",
        status=status,
        taxable_amount=Decimal("200.00"),
        cgst_amount=Decimal("18.00"),
        sgst_amount=Decimal("18.00"),
        igst_amount=Decimal("0"),
        total_amount=Decimal("236.00"),
        created_at=datetime(2026, 6, 5),
        cancelled_at=datetime(2026, 6, 6) if status == "cancelled" else None,
        items=[item],
    )
    ledger = Buyer(name="Acme & Sons", address="9 Buyer Lane", gst=buyer_gst, phone_number="9")
    product = Product(id=5, name="Laptop", sku="LP-1")
    return note, [invoice], [product], ledger


def render(**kwargs):
    note, invoices, products, ledger = make_note(**kwargs)
    return _build_credit_note_html(note, invoices, products, None, ledger)


def test_cites_the_note_and_the_invoice_it_reverses():
    html = render()
    assert "Credit Note CN/26/0007" in html
    assert "INV-0042 (01 Jun 2026)" in html
    assert "Mofna Traders" in html
    # Party names are escaped, not injected.
    assert "Acme &amp; Sons" in html
    assert "Laptop" in html
    assert "8471" in html
    assert "Damaged in transit" in html
    assert "₹236.00" in html


def test_intrastate_note_splits_cgst_and_sgst():
    html = render()
    assert "CGST: ₹18.00" in html
    assert "SGST: ₹18.00" in html
    assert "IGST" not in html


def test_the_round_off_comes_after_the_tcs_as_on_the_bill():
    note, invoices, products, ledger = make_note()
    note.tcs_amount = Decimal("2.36")
    note.total_amount = Decimal("237.96")
    html = _build_credit_note_html(note, invoices, products, None, ledger)
    assert html.index("TCS reversed: ") < html.index("Round off: ")
    labels = [label for label, _ in thermal_credit_note_doc(note, invoices, products, None, ledger).totals]
    assert labels.index("TCS reversed") < labels.index("Round off")


def test_the_round_off_a_note_credits_has_its_own_line():
    """#1892: the total holds it, the taxable value and the GST do not."""
    note, invoices, products, ledger = make_note()
    assert "Round off" not in _build_credit_note_html(note, invoices, products, None, ledger)
    note.total_amount = Decimal("235.60")
    html = _build_credit_note_html(note, invoices, products, None, ledger)
    assert "Round off: " in html
    assert ("Round off", -0.4) in [
        (label, round(amount, 2)) for label, amount in thermal_credit_note_doc(note, invoices, products, None, ledger).totals
    ]


def test_interstate_note_shows_igst():
    note, invoices, products, ledger = make_note(buyer_gst="24BBBBB0000B1ZZ")
    note.cgst_amount = note.sgst_amount = Decimal("0")
    note.igst_amount = Decimal("36.00")
    html = _build_credit_note_html(note, invoices, products, None, ledger)
    assert "IGST: ₹36.00" in html
    assert "CGST" not in html


def test_discount_note_names_the_line_as_a_discount():
    assert "Discount on Laptop" in render(credit_note_type="discount")


def test_cancelled_note_says_so():
    html = render(status="cancelled")
    assert "Cancelled on 06 Jun 2026" in html
    assert "Cancelled on" not in render()


def test_cancelled_date_is_the_india_date_not_the_utc_one():
    note, invoices, products, ledger = make_note(status="cancelled")
    note.cancelled_at = datetime(2026, 11, 20, 20, 0)
    html = _build_credit_note_html(note, invoices, products, None, ledger)
    assert "Cancelled on 21 Nov 2026" in html
    assert "20 Nov 2026" not in html


def test_note_columns_follow_its_stored_tax_not_the_buyers_gstin():
    # A registered buyer from another state can take delivery in the seller's
    # state: the GSTINs differ, yet the note carries CGST and SGST.
    html = render(buyer_gst="29BBBBB0000B1ZT")

    assert "CGST" in html
    assert "IGST" not in html


def test_credit_and_debit_notes_have_signature_space_on_a4_and_a5():
    for paper, width, height in (("a4", "200px", "12mm"), ("a5", "150px", "9mm")):
        for direction in ("outward", "inward"):
            note, invoices, products, ledger = make_note()
            note.direction = direction
            html = _build_credit_note_html(note, invoices, products, None, ledger, paper=paper)
            assert "Authorized by" not in html
            assert "For Mofna Traders" in html
            assert "Authorised signatory" in html
            assert f"flex: 0 0 {width}" in html
            assert f"height: {height}" in html
            assert 'class="sheet__closing"' in html


def test_unregistered_sales_credit_note_shows_state_line_and_registered_omits_it():
    note, invoices, products, ledger = make_note(buyer_gst=None)
    invoices[0].place_of_supply = "27"
    html = _build_credit_note_html(note, invoices, products, None, ledger)
    assert "<p>State: Maharashtra (27)</p>" in html

    # No place of supply -> omit State line.
    invoices[0].place_of_supply = None
    assert "State:" not in _build_credit_note_html(note, invoices, products, None, ledger)

    # Registered buyer (has GSTIN) -> omit State line even with place of supply.
    note_reg, inv_reg, prod_reg, led_reg = make_note(buyer_gst="27BBBBB0000B1ZT")
    inv_reg[0].place_of_supply = "27"
    assert "State:" not in _build_credit_note_html(note_reg, inv_reg, prod_reg, None, led_reg)

    # Inward debit note -> omit State line even without GSTIN.
    note_in, inv_in, prod_in, led_in = make_note(buyer_gst=None)
    note_in.direction = "inward"
    inv_in[0].place_of_supply = "27"
    assert "State:" not in _build_credit_note_html(note_in, inv_in, prod_in, None, led_in)


def test_thermal_sales_bill_and_credit_note_footer_and_unregistered_state():
    from src.services.pdf_templates.thermal_template import (
        build_thermal_copies,
        thermal_credit_note_doc,
        thermal_invoice_doc,
    )

    note, invoices, products, ledger = make_note(buyer_gst=None)
    invoices[0].place_of_supply = "27"
    invoices[0].voucher_type = "sales"
    invoices[0].items = []
    invoices[0].total_amount = Decimal("236.00")

    cn_doc = thermal_credit_note_doc(note, invoices, products, None, ledger)
    assert cn_doc.footer == "For Mofna Traders · Authorised signatory"
    assert "State: Maharashtra (27)" in cn_doc.party_lines
    cn_html = build_thermal_copies([cn_doc], "thermal80")[0]
    assert "For Mofna Traders · Authorised signatory" in cn_html
    assert "State: Maharashtra (27)" in cn_html

    # Registered buyer thermal credit note has no State line.
    note_reg, inv_reg, prod_reg, led_reg = make_note(buyer_gst="27BBBBB0000B1ZT")
    inv_reg[0].place_of_supply = "27"
    cn_reg_doc = thermal_credit_note_doc(note_reg, inv_reg, prod_reg, None, led_reg)
    assert not any(line.startswith("State:") for line in cn_reg_doc.party_lines)

    # Thermal sales bill ends with "For <company> · Authorised signatory"; purchase keeps "Received by".
    sales_doc = thermal_invoice_doc(invoices[0], products)
    assert sales_doc.footer == "For Mofna Traders · Authorised signatory"
    invoices[0].voucher_type = "purchase"
    purchase_doc = thermal_invoice_doc(invoices[0], products)
    assert purchase_doc.footer == "Received by Mofna Traders"
