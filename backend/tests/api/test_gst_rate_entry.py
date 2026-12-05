"""Reject new non-slab GST rates without trapping purchases or legacy records (#1291)."""

from datetime import date, timedelta
from decimal import Decimal

import pytest
from quotation_helpers import (
    convert, create_ledger, create_product, create_quotation, ok, seed_company,
)
from challan_helpers import convert as convert_challan, create_challan

from src.core.validation import GST_RATE_SLABS
from src.models.invoice import Invoice, InvoiceItem
from src.models.product import Product
from src.models.delivery_challan import DeliveryChallanItem
from src.models.quotation import QuotationItem


@pytest.fixture
def setup(client):
    seed_company(client)
    ledger = create_ledger(client)
    product = create_product(client)
    return ledger, product


def product_payload(rate, **extra):
    return {"sku": "NEW", "name": "New widget", "price": 100, "gst_rate": rate,
            "maintain_inventory": False, **extra}


def invoice_payload(ledger, product, **extra):
    return {"ledger_id": ledger["id"], "voucher_type": "sales",
            "items": [{"product_id": product["id"], "quantity": 1, "unit_price": 100}], **extra}


def import_csv(client, rows, header="Item Code,Item Name,Tax"):
    return ok(client.post("/api/products/import-csv", files={
        "file": ("products.csv", header + "\n" + "\n".join(rows), "text/csv"),
    }))


@pytest.mark.parametrize("rate", GST_RATE_SLABS)
def test_every_slab_survives_all_product_entry_paths(client, setup, rate):
    _, product = setup
    created = ok(client.post("/api/products/", json=product_payload(rate)))
    assert created["gst_rate"] == rate
    updated = ok(client.put(f"/api/products/{product['id']}", json=product_payload(rate, sku="WID-1")))
    assert updated["gst_rate"] == rate
    updated = ok(client.put(f"/api/products/{product['id']}/with-inventory", json={"gst_rate": rate}))
    assert updated["gst_rate"] == rate
    result = import_csv(client, [f"CSV,CSV widget,{rate}"])
    assert result == {"created": 1, "updated": 0, "errors": []}
    result = import_csv(client, [f"CSV,Renamed CSV widget,{rate}"])
    assert result == {"created": 0, "updated": 1, "errors": []}


@pytest.mark.parametrize("rate", [17.99, 2, 99.99])
@pytest.mark.parametrize("registered", [True, False])
def test_non_slabs_respect_company_registration_and_csv_row_isolation(client, setup, rate, registered):
    _, product = setup
    if not registered:
        ok(client.put("/api/company/", json={"name": "No GST", "address": "", "gst": ""}))
    responses = [
        client.post("/api/products/", json=product_payload(rate)),
        client.put(f"/api/products/{product['id']}", json=product_payload(rate, sku="WID-1")),
        client.put(f"/api/products/{product['id']}/with-inventory", json={"gst_rate": rate}),
    ]
    for response in responses:
        assert response.status_code == (400 if registered else 200), response.text
        if registered:
            assert "Allowed rates" in response.json()["detail"]
    result = import_csv(client, [f"BAD,CSV bad,{rate}", "GOOD,CSV good,18"])
    assert result["created"] == (1 if registered else 2)
    assert len(result["errors"]) == (1 if registered else 0)
    if registered:
        assert result["errors"][0]["row"] == 2
        assert "Allowed rates" in result["errors"][0]["message"]


def test_legacy_product_edits_keep_rate_but_new_sale_and_changed_rate_are_refused(client, setup, db_session):
    ledger, product = setup
    db_session.get(Product, product["id"]).gst_rate = Decimal("17.99")
    db_session.commit()
    ok(client.put(f"/api/products/{product['id']}", json=product_payload(17.99, sku="WID-1")))
    ok(client.put(f"/api/products/{product['id']}/with-inventory", json={"name": "Renamed", "gst_rate": 17.99}))
    assert import_csv(client, ["WID-1,CSV renamed,17.99"])["updated"] == 1
    # Omitting the Tax column does not introduce a new rate.
    assert import_csv(client, ["WID-1,No tax column"], "Item Code,Item Name")["updated"] == 1
    assert client.put(f"/api/products/{product['id']}/with-inventory", json={"gst_rate": 2}).status_code == 400
    response = client.post("/api/invoices/", json=invoice_payload(ledger, product))
    assert response.status_code == 400, response.text
    assert "Correct the product or the line" in response.json()["detail"]
    assert db_session.query(Invoice).count() == 0


@pytest.mark.parametrize("voucher_type", ["sales", "purchase"])
@pytest.mark.parametrize("registered", [True, False])
def test_line_overrides_preserve_supplier_rates_and_unregistered_sales(client, setup, voucher_type, registered):
    ledger, product = setup
    if not registered:
        ok(client.put("/api/company/", json={"name": "No GST", "address": "", "gst": ""}))
    payload = invoice_payload(ledger, product, voucher_type=voucher_type)
    payload["items"][0]["gst_rate"] = 17.99
    response = client.post("/api/invoices/", json=payload)
    if registered and voucher_type == "sales":
        assert response.status_code == 400, response.text
    else:
        invoice = ok(response)
        assert invoice["items"][0]["gst_rate"] == 17.99
        assert bool(invoice["warnings"]) == (registered and voucher_type == "purchase")
        if registered:
            assert "supplier's rate was kept" in invoice["warnings"][0]


def test_rate_is_compared_and_calculated_after_storage_rounding(client, setup):
    ledger, product = setup
    assert ok(client.post("/api/products/", json=product_payload(18.004)))["gst_rate"] == 18
    payload = invoice_payload(ledger, product)
    payload["items"][0]["gst_rate"] = 18.004
    invoice = ok(client.post("/api/invoices/", json=payload))
    assert invoice["items"][0]["gst_rate"] == 18
    assert invoice["total_tax_amount"] == 18
    assert client.post("/api/products/", json=product_payload(18.005, sku="ROUND-UP")).status_code == 400


def legacy_sale(client, setup, db_session):
    ledger, product = setup
    invoice = ok(client.post("/api/invoices/", json=invoice_payload(ledger, product)))
    item = db_session.get(InvoiceItem, invoice["items"][0]["id"])
    item.gst_rate = Decimal("17.99")
    db_session.commit()
    return ledger, product, invoice


def test_legacy_sale_due_date_can_change_but_bad_lines_cannot_be_added_or_increased(client, setup, db_session):
    ledger, product, invoice = legacy_sale(client, setup, db_session)
    due_date = (date.today() + timedelta(days=30)).isoformat()
    payload = invoice_payload(ledger, product, due_date=due_date)
    payload["items"][0]["gst_rate"] = 17.99
    result = ok(client.put(f"/api/invoices/{invoice['id']}", json=payload))
    assert result["due_date"].startswith(due_date)
    for lines in ([{**payload["items"][0], "quantity": 2}], payload["items"] * 2):
        response = client.put(f"/api/invoices/{invoice['id']}", json={**payload, "items": lines})
        assert response.status_code == 400, response.text
    assert client.post(f"/api/invoices/{invoice['id']}/duplicate").status_code == 400
    payload["items"][0]["gst_rate"] = 18
    assert ok(client.put(f"/api/invoices/{invoice['id']}", json=payload))["items"][0]["gst_rate"] == 18


def test_purchase_cannot_be_changed_into_bad_sale(client, setup):
    ledger, product = setup
    payload = invoice_payload(ledger, product, voucher_type="purchase")
    payload["items"][0]["gst_rate"] = 17.99
    invoice = ok(client.post("/api/invoices/", json=payload))
    payload["voucher_type"] = "sales"
    assert client.put(f"/api/invoices/{invoice['id']}", json=payload).status_code == 400


@pytest.mark.parametrize("kind", ["quotation", "challan"])
def test_conversion_uses_current_product_rate_and_rolls_back_bad_sales(client, setup, db_session, kind):
    ledger, product = setup
    document = (create_quotation(client, ledger["id"], product["id"]) if kind == "quotation"
                else create_challan(client, ledger["id"], [(product["id"], 1)]))
    db_session.get(Product, product["id"]).gst_rate = Decimal("17.99")
    line_model = QuotationItem if kind == "quotation" else DeliveryChallanItem
    db_session.get(line_model, document["items"][0]["id"]).gst_rate = Decimal("17.99")
    db_session.commit()
    conversion = convert if kind == "quotation" else convert_challan
    response = conversion(client, document["id"])
    assert response.status_code == 400, response.text
    assert "Allowed rates" in response.json()["detail"]
    assert db_session.query(Invoice).count() == 0
    db_session.get(Product, product["id"]).gst_rate = 18
    db_session.commit()
    assert ok(conversion(client, document["id"]))["items"][0]["gst_rate"] == 18


def test_new_challan_refuses_bad_override_and_legacy_edit_keeps_unchanged_lines(client, setup, db_session):
    ledger, product = setup
    payload = invoice_payload(ledger, product)
    payload.pop("voucher_type")
    payload["items"][0]["gst_rate"] = 17.99
    assert client.post("/api/delivery-challans/", json=payload).status_code == 400
    challan = create_challan(client, ledger["id"], [(product["id"], 1)])
    db_session.get(DeliveryChallanItem, challan["items"][0]["id"]).gst_rate = Decimal("17.99")
    db_session.commit()
    assert ok(client.put(f"/api/delivery-challans/{challan['id']}", json=payload))["items"][0]["gst_rate"] == 17.99
    payload["items"][0]["quantity"] = 2
    assert client.put(f"/api/delivery-challans/{challan['id']}", json=payload).status_code == 400


def test_legacy_credit_note_is_allowed_with_actionable_warning(client, setup, db_session):
    _, _, invoice = legacy_sale(client, setup, db_session)
    note = ok(client.post("/api/credit-notes/", json={
        "ledger_id": invoice["ledger_id"], "invoice_ids": [invoice["id"]],
        "items": [{"invoice_id": invoice["id"], "invoice_item_id": invoice["items"][0]["id"], "quantity": 1}],
    }), 201)
    assert note["gst_warnings"]
    assert "Correct the invoice first" in note["gst_warnings"][0]
    assert invoice["invoice_number"] in note["gst_warnings"][0]


def test_csv_rejected_rate_does_not_claim_unknown_hsn_row_was_saved(client, setup):
    result = import_csv(client, ["BAD,Not saved,17.99,1234", "GOOD,Saved,18,8471"],
                        "Item Code,Item Name,Tax,HSN Code")
    assert result["created"] == 1
    assert len(result["errors"]) == 1
    assert "Allowed rates" in result["errors"][0]["message"]
    assert "was saved" not in result["errors"][0]["message"]


def test_new_rate_on_existing_sale_is_refused_without_stock_changes(client, setup, db_session):
    from src.models.inventory import Inventory

    ledger, product = setup
    payload = invoice_payload(ledger, product)
    invoice = ok(client.post("/api/invoices/", json=payload))
    stock = db_session.query(Inventory).filter_by(product_id=product["id"]).one().quantity
    payload["items"][0]["gst_rate"] = 17.99
    payload["items"][0]["quantity"] = 2
    assert client.put(f"/api/invoices/{invoice['id']}", json=payload).status_code == 400
    db_session.expire_all()
    assert db_session.query(Inventory).filter_by(product_id=product["id"]).one().quantity == stock
    assert db_session.get(InvoiceItem, invoice["items"][0]["id"]).gst_rate == 18


def test_repeat_bill_cannot_introduce_bad_rate_or_advance_source_on_failure(client, setup, db_session):
    ledger, product, invoice = legacy_sale(client, setup, db_session)
    source = db_session.get(Invoice, invoice["id"])
    source.repeat_day = 1
    due = date.today().replace(day=1)
    source.repeat_next_date = due
    db_session.commit()
    payload = invoice_payload(ledger, product, repeat_from_invoice_id=invoice["id"])
    payload["items"][0]["gst_rate"] = 17.99
    response = client.post("/api/invoices/", json=payload)
    assert response.status_code == 400, response.text
    db_session.expire_all()
    assert db_session.query(Invoice).count() == 1
    assert db_session.get(Invoice, invoice["id"]).repeat_next_date == due


@pytest.mark.parametrize("registered", [True, False])
def test_challan_product_rate_respects_registration(client, setup, db_session, registered):
    ledger, product = setup
    if not registered:
        ok(client.put("/api/company/", json={"name": "No GST", "address": "", "gst": ""}))
    db_session.get(Product, product["id"]).gst_rate = Decimal("17.99")
    db_session.commit()
    payload = invoice_payload(ledger, product)
    payload.pop("voucher_type")
    response = client.post("/api/delivery-challans/", json=payload)
    assert response.status_code == (400 if registered else 200), response.text


def test_purchase_update_keeps_bad_rate_with_warning(client, setup):
    ledger, product = setup
    payload = invoice_payload(ledger, product, voucher_type="purchase")
    invoice = ok(client.post("/api/invoices/", json=payload))
    payload["items"][0]["gst_rate"] = 17.99
    result = ok(client.put(f"/api/invoices/{invoice['id']}", json=payload))
    assert result["items"][0]["gst_rate"] == 17.99
    assert "supplier's rate was kept" in result["warnings"][0]


@pytest.mark.parametrize("stored_type", [None, "percentage", "net"])
@pytest.mark.parametrize("stored_value", [None, 0])
@pytest.mark.parametrize("submitted_type", [None, "percentage", "net"])
@pytest.mark.parametrize("submitted_value", [None, 0])
def test_legacy_sale_zero_discount_representation_can_change(
    client, setup, db_session, stored_type, stored_value, submitted_type, submitted_value,
):
    ledger, product, invoice = legacy_sale(client, setup, db_session)
    item = db_session.get(InvoiceItem, invoice["items"][0]["id"])
    item.discount_type = stored_type
    item.discount_value = stored_value
    db_session.commit()
    due_date = (date.today() + timedelta(days=30)).isoformat()
    payload = invoice_payload(ledger, product, due_date=due_date)
    payload["items"][0].update(
        gst_rate=17.99, discount_type=submitted_type, discount_value=submitted_value,
    )
    result = ok(client.put(f"/api/invoices/{invoice['id']}", json=payload))
    assert result["due_date"].startswith(due_date)
    assert result["items"][0]["gst_rate"] == 17.99


@pytest.mark.parametrize("submitted_type,submitted_value", [("net", 5), ("percentage", 0)])
def test_legacy_sale_real_discount_changes_still_refused(
    client, setup, db_session, submitted_type, submitted_value,
):
    ledger, product, invoice = legacy_sale(client, setup, db_session)
    item = db_session.get(InvoiceItem, invoice["items"][0]["id"])
    item.discount_type = "percentage"
    item.discount_value = 5
    db_session.commit()
    payload = invoice_payload(ledger, product)
    payload["items"][0].update(
        gst_rate=17.99, discount_type=submitted_type, discount_value=submitted_value,
    )
    response = client.put(f"/api/invoices/{invoice['id']}", json=payload)
    assert response.status_code == 400, response.text
