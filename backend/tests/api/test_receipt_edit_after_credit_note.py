"""Editing a receipt after a credit note on the bill it paid (#1367).

A credit note lowers what a bill asks for below what was already received.
The receipt must still be editable: keeping or lowering its allocation is
allowed (the money was received, the excess is the customer's credit). Only an
increase has to fit in what remains on the bill.
"""

import pytest

from tests.api.tds_helpers import (
    add_sections,
    create_invoice,
    create_ledger,
    get_invoice,
    ledger_balance,
    post_voucher,
    set_company_pan,
    statement,
)

RECEIPT_DATE = "2026-05-20T10:00:00"


@pytest.fixture
def customer(client):
    return create_ledger(client, "Dev test customer (delete)", gst="27ABCDE1234F1Z0")


def _bill(client, customer):
    """A bill of 1,000 (10 x 100, no GST), so a return of n units credits n x 100."""
    invoice = create_invoice(client, customer, 1000, "2026-05-10", gst_rate=0, quantity=10)
    assert invoice["total_amount"] == 1000
    return invoice


def _credit_note(client, invoice, quantity):
    response = client.post("/api/credit-notes/", json={
        "ledger_id": invoice["ledger_id"],
        "invoice_ids": [invoice["id"]],
        "credit_note_type": "return",
        "direction": "outward",
        "items": [{"invoice_id": invoice["id"], "invoice_item_id": invoice["items"][0]["id"], "quantity": quantity}],
    })
    assert response.status_code == 201, response.text
    return response.json()


def _receipt(client, customer, invoice, amount):
    response = post_voucher(
        client, customer, amount, [{"invoice_id": invoice["id"], "allocated_amount": amount}], RECEIPT_DATE,
    )
    assert response.status_code == 200, response.text
    return response.json()


def _edit(client, receipt, allocations, *, amount=None, notes=None):
    """Sends the whole form back, as the ledger page's edit form does."""
    return client.put(f"/api/payments/{receipt['id']}", json={
        "voucher_type": "receipt",
        "amount": receipt["amount"] if amount is None else amount,
        "date": RECEIPT_DATE,
        "mode": "bank",
        "notes": notes,
        "invoice_allocations": allocations,
    })


def _paid_then_credited(client, customer, *, paid, credited_units):
    invoice = _bill(client, customer)
    receipt = _receipt(client, customer, invoice, paid)
    _credit_note(client, invoice, credited_units)
    return invoice, receipt


def test_notes_only_edit_of_a_receipt_on_a_credited_bill_saves(client, customer):
    invoice, receipt = _paid_then_credited(client, customer, paid=1000, credited_units=3)

    response = _edit(client, receipt, receipt["invoice_allocations"], notes="Paid by NEFT")

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["notes"] == "Paid by NEFT"
    assert [(a["invoice_id"], a["allocated_amount"]) for a in body["invoice_allocations"]] == [(invoice["id"], 1000)]
    # Nothing about the money changes: the bill stays paid and the 300 over is
    # the customer's credit on the ledger.
    stored = get_invoice(client, invoice["id"])
    assert stored["payment_status"] == "paid"
    assert stored["remaining_amount"] == 0
    assert stored["paid_amount"] == 1000
    assert ledger_balance(client, customer) == -300
    assert statement(client, customer)["closing_balance"] == -300


def test_unchanged_allocation_sent_explicitly_saves(client, customer):
    invoice, receipt = _paid_then_credited(client, customer, paid=1000, credited_units=3)

    response = _edit(client, receipt, [{"invoice_id": invoice["id"], "allocated_amount": 1000}], notes="same")

    assert response.status_code == 200, response.text
    assert get_invoice(client, invoice["id"])["paid_amount"] == 1000


def test_reduced_allocation_still_above_what_remains_saves(client, customer):
    invoice, receipt = _paid_then_credited(client, customer, paid=1000, credited_units=3)

    # 800 is below the 1,000 recorded but above the 700 the bill now asks for.
    response = _edit(client, receipt, [{"invoice_id": invoice["id"], "allocated_amount": 800}])

    assert response.status_code == 200, response.text
    stored = get_invoice(client, invoice["id"])
    assert stored["paid_amount"] == 800
    assert stored["payment_status"] == "paid"
    # The receipt is still 1,000: 200 unallocated, plus 100 over on the bill.
    assert ledger_balance(client, customer) == -300


def test_increase_beyond_what_remains_is_still_refused(client, customer):
    invoice, receipt = _paid_then_credited(client, customer, paid=900, credited_units=2)

    # The receipt itself is raised to 950 so only the bill's limit can refuse it.
    response = _edit(client, receipt, [{"invoice_id": invoice["id"], "allocated_amount": 950}], amount=950)

    assert response.status_code == 400, response.text
    assert response.json()["detail"] == f"Invoice {invoice['invoice_number']} only has 800.00 remaining"
    assert get_invoice(client, invoice["id"])["paid_amount"] == 900


def test_increase_on_a_bill_with_room_is_still_checked_against_what_remains(client, customer):
    invoice = _bill(client, customer)
    receipt = _receipt(client, customer, invoice, 600)

    assert _edit(client, receipt, [{"invoice_id": invoice["id"], "allocated_amount": 1000}], amount=1000).status_code == 200
    response = _edit(client, receipt, [{"invoice_id": invoice["id"], "allocated_amount": 1000.01}], amount=1000.01)
    assert response.status_code == 400, response.text
    assert "only has 1000.00 remaining" in response.json()["detail"]


def test_part_paid_bill_credited_below_what_was_paid_can_be_edited(client, customer):
    # 900 of 1,000 received, then a credit note of 200: the bill asks for 800.
    invoice, receipt = _paid_then_credited(client, customer, paid=900, credited_units=2)
    assert get_invoice(client, invoice["id"])["payment_status"] == "paid"

    response = _edit(client, receipt, receipt["invoice_allocations"], notes="part payment")
    assert response.status_code == 200, response.text

    response = _edit(client, receipt, [{"invoice_id": invoice["id"], "allocated_amount": 850}])
    assert response.status_code == 200, response.text
    stored = get_invoice(client, invoice["id"])
    assert stored["paid_amount"] == 850
    assert stored["payment_status"] == "paid"
    assert ledger_balance(client, customer) == -100


def test_other_receipts_on_the_bill_still_count(client, customer):
    """Only this receipt's own earlier allocation is allowed over; others still use up the bill."""
    invoice = _bill(client, customer)
    first = _receipt(client, customer, invoice, 600)
    second = _receipt(client, customer, invoice, 400)
    _credit_note(client, invoice, 3)

    # Without the first receipt the bill asks for 700 - 400 = 300 more.
    assert _edit(client, first, first["invoice_allocations"], notes="kept").status_code == 200
    response = _edit(client, first, [{"invoice_id": invoice["id"], "allocated_amount": 601}], amount=601)
    assert response.status_code == 400, response.text
    assert "only has 300.00 remaining" in response.json()["detail"]
    assert _edit(client, second, second["invoice_allocations"], notes="kept").status_code == 200


def test_receipt_with_tds_on_a_credited_bill_can_be_edited(client, customer, db_session):
    """Cash and TDS together are what the receipt settles; the same rule covers both."""
    set_company_pan(client, db_session, "AAACM1234M")
    sections = add_sections(db_session)
    section_id = sections["prof"].id
    invoice = _bill(client, customer)
    response = post_voucher(client, customer, 900, [{
        "invoice_id": invoice["id"], "allocated_amount": 900, "tds_amount": 100, "tds_section_id": section_id,
    }], RECEIPT_DATE)
    assert response.status_code == 200, response.text
    receipt = response.json()
    _credit_note(client, invoice, 3)

    def tds_row(cash, tds):
        return [{"invoice_id": invoice["id"], "allocated_amount": cash, "tds_amount": tds, "tds_section_id": section_id}]

    assert _edit(client, receipt, tds_row(900, 100), notes="kept").status_code == 200
    # Moving 50 from cash to TDS keeps the total settled at 1,000.
    assert _edit(client, receipt, tds_row(850, 150)).status_code == 200
    response = _edit(client, receipt, tds_row(850, 151))
    assert response.status_code == 400, response.text
    assert "only has 700.00 remaining" in response.json()["detail"]
    stored = get_invoice(client, invoice["id"])
    assert (stored["paid_amount"], stored["tds_amount"], stored["payment_status"]) == (850, 150, "paid")
