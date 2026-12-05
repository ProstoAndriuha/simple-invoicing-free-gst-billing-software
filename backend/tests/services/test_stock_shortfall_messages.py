"""Stock refusals name the bill and the item, never a database id (#1309)."""
from decimal import Decimal

import pytest
from fastapi import HTTPException

from src.schemas.invoice import InvoiceCreate, InvoiceItemCreate
from src.models.buyer import Buyer
from src.models.inventory import Inventory
from src.services.inventory_service import InventoryManager, shortfall_detail
from tests.services.test_inventory_service import (
    add_item,
    make_company,
    make_inventory,
    make_invoice,
    make_product,
)


def _bought_5_sold_4(db):
    company = make_company(db)
    product = make_product(db, company.id, sku="P-1309")
    make_inventory(db, product.id, company.id, quantity=1)  # 5 bought, 4 sold
    bill = make_invoice(db, company.id, voucher_type="purchase")
    bill.invoice_number = "PINV-2026-008"
    add_item(db, bill.id, product.id, quantity=5)
    return company, product, bill


def test_cancelling_a_purchase_bill_names_the_bill_and_the_item(db_session):
    _, product, bill = _bought_5_sold_4(db_session)
    with pytest.raises(HTTPException) as err:
        InventoryManager(db_session).reverse_invoice_inventory(bill)
    assert err.value.status_code == 400
    assert err.value.detail == (
        f"Can't cancel bill PINV-2026-008: it added 5 {product.name}, but stock is now 1. "
        f"Add stock for {product.name} first, or undo the sales, challans or stock changes that used it."
    )
    assert "invoice" not in err.value.detail
    # Stock also leaves through challans and manual changes, so the refusal never
    # blames sales (#1332).
    assert "sold" not in err.value.detail


def test_editing_a_purchase_bill_down_names_the_bill_and_the_item(db_session):
    company, product, bill = _bought_5_sold_4(db_session)
    ledger = Buyer(company_id=company.id, name="L", address="A", gst="29AABCU9603R1ZJ", phone_number="11")
    db_session.add(ledger)
    db_session.flush()
    payload = InvoiceCreate(
        ledger_id=ledger.id,
        voucher_type="purchase",
        items=[InvoiceItemCreate(product_id=product.id, quantity=1)],
    )
    with pytest.raises(HTTPException) as err:
        InventoryManager(db_session).apply_invoice_changes(bill, payload, company_id=company.id)
    assert err.value.detail == (
        f"Can't save bill PINV-2026-008: {product.name} would go below zero (1 in stock, "
        f"this change takes out 4). Add stock for {product.name} first, or reduce the quantity by 1 or less."
    )


def test_raising_a_sales_invoice_above_stock_calls_it_an_invoice_and_gives_no_cap(db_session):
    company, product, invoice = _bought_5_sold_4(db_session)
    # The same bill read as a sale: an owner calls a purchase a bill and a sale an
    # invoice (#1332).
    invoice.voucher_type = "sales"
    invoice.invoice_number = "INV-2026-014"
    ledger = Buyer(company_id=company.id, name="L", address="A", gst="29AABCU9603R1ZJ", phone_number="11")
    db_session.add(ledger)
    db_session.flush()
    payload = InvoiceCreate(
        ledger_id=ledger.id,
        voucher_type="sales",
        items=[InvoiceItemCreate(product_id=product.id, quantity=7)],
    )
    with pytest.raises(HTTPException) as err:
        InventoryManager(db_session).apply_invoice_changes(invoice, payload, company_id=company.id)
    assert err.value.detail == (
        f"Can't save invoice INV-2026-014: {product.name} would go below zero (1 in stock, "
        f"this change takes out 2). Add stock for {product.name} first."
    )
    # A sale over stock has to come down by at least the shortfall, so the
    # "reduce by N or less" ending of a purchase bill would be wrong here.
    assert "or less" not in err.value.detail


def test_editing_a_purchase_bill_with_nothing_in_stock_gives_no_reduce_clause(db_session):
    company, product, bill = _bought_5_sold_4(db_session)
    db_session.query(Inventory).filter_by(product_id=product.id, company_id=company.id).one().quantity = 0
    ledger = Buyer(company_id=company.id, name="L", address="A", gst="29AABCU9603R1ZJ", phone_number="11")
    db_session.add(ledger)
    db_session.flush()
    payload = InvoiceCreate(
        ledger_id=ledger.id,
        voucher_type="purchase",
        items=[InvoiceItemCreate(product_id=product.id, quantity=1)],
    )
    with pytest.raises(HTTPException) as err:
        InventoryManager(db_session).apply_invoice_changes(bill, payload, company_id=company.id)
    assert err.value.detail == (
        f"Can't save bill PINV-2026-008: {product.name} would go below zero (0 in stock, "
        f"this change takes out 4). Add stock for {product.name} first."
    )


def test_two_lines_of_the_same_item_refuse_with_the_bills_total(db_session):
    """A bill of 3 + 2 with 4 in stock refuses once, with the bill's own
    numbers, not the running balance the first line left (#1332)."""
    company = make_company(db_session)
    product = make_product(db_session, company.id, sku="P-1332-TWO")
    make_inventory(db_session, product.id, company.id, quantity=4)
    bill = make_invoice(db_session, company.id, voucher_type="purchase")
    bill.invoice_number = "PINV-2026-009"
    add_item(db_session, bill.id, product.id, quantity=3)
    add_item(db_session, bill.id, product.id, quantity=2)

    with pytest.raises(HTTPException) as err:
        InventoryManager(db_session).reverse_invoice_inventory(bill)

    assert err.value.detail == (
        f"Can't cancel bill PINV-2026-009: it added 5 {product.name}, but stock is now 4. "
        f"Add stock for {product.name} first, or undo the sales, challans or stock changes that used it."
    )


def test_restoring_a_sale_with_the_item_on_two_lines_asks_for_the_total(db_session):
    company = make_company(db_session)
    product = make_product(db_session, company.id, sku="P-1332-RESTORE")
    make_inventory(db_session, product.id, company.id, quantity=4)
    invoice = make_invoice(db_session, company.id, voucher_type="sales")
    add_item(db_session, invoice.id, product.id, quantity=3)
    add_item(db_session, invoice.id, product.id, quantity=2)

    with pytest.raises(HTTPException) as err:
        InventoryManager(db_session).restore_invoice_inventory(invoice, company_id=company.id)

    assert err.value.detail == f"Not enough {product.name} in stock: 4 in stock, 5 needed."


def test_a_bill_without_a_number_reads_as_hash_id(db_session):
    _, product, bill = _bought_5_sold_4(db_session)
    bill.invoice_number = None
    with pytest.raises(HTTPException) as err:
        InventoryManager(db_session).reverse_invoice_inventory(bill)
    assert f"Can't cancel bill #{bill.id}:" in err.value.detail


def test_other_shortfalls_and_returns_use_the_plain_wording():
    assert shortfall_detail(None, None, "Dal", Decimal("2.000"), Decimal("5"), "x") == (
        "Not enough Dal in stock: 2 in stock, 5 needed."
    )
    assert shortfall_detail("return", "CN-7", "Dal", Decimal("2"), Decimal("5"), "x") == (
        "Can't return 5 Dal on credit note CN-7: stock is only 2."
    )
    assert shortfall_detail(None, None, None, Decimal("2"), Decimal("5"), "reversing invoice 9") == (
        "Insufficient inventory while reversing invoice 9"
    )
