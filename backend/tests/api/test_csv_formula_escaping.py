"""Spreadsheet formula-injection escaping across analytics, ledger, and product CSV exports (#1384)."""

import csv
from datetime import datetime
from io import StringIO

from src.core.csv_safety import csv_text, csv_unescape
from src.models.buyer import Buyer
from src.models.company import CompanyProfile
from src.models.inventory import Inventory
from src.models.invoice import Invoice, InvoiceItem
from src.models.product import Product
from src.models.user import User, UserRole


def _parse_csv(content: bytes) -> list[list[str]]:
    text = content.decode("utf-8-sig")
    return list(csv.reader(StringIO(text)))


def _seed_formula_data(db_session):
    user = User(
        id=1,
        email="test@example.com",
        full_name="Test Admin",
        hashed_password="test-hash",
        role=UserRole.admin,
    )
    company = CompanyProfile(
        id=1,
        name="Test Co",
        address="1 Billing Street",
        gst="29RESP1234N1Z1",
        phone_number="9999999999",
        currency_code="INR",
        email="accounts@example.com",
        website="",
        bank_name="",
        branch_name="",
        account_name="",
        account_number="",
        ifsc_code="",
    )
    ledger = Buyer(
        id=1,
        company_id=company.id,
        name="=2+3 Customer",
        address="42 Market Road",
        gst="29ABCDE1234F1ZW",
        phone_number="9999999999",
        email="ledger@example.com",
    )
    # Selling price (100) < purchase price (150) so Profit & Loss produces a
    # negative Gross Profit and Margin %, verifying negative numbers stay raw.
    product = Product(
        id=1,
        company_id=company.id,
        name="=2+3 Widget",
        sku="+SKU-01",
        description="-desc formula",
        hsn_sac="@8471",
        unit="=PCS",
        price=100.0,
        purchase_price=150.0,
        gst_rate=18.0,
        reorder_level=5.0,
    )
    inventory = Inventory(
        company_id=company.id,
        product_id=product.id,
        quantity=10.0,
    )
    sale_invoice = Invoice(
        id=1,
        invoice_number="INV-001",
        company_id=company.id,
        ledger_id=ledger.id,
        ledger_name=ledger.name,
        ledger_address=ledger.address,
        ledger_gst=ledger.gst,
        ledger_phone=ledger.phone_number,
        company_name=company.name,
        company_address=company.address,
        company_gst=company.gst,
        company_phone=company.phone_number,
        company_email=company.email,
        company_currency_code=company.currency_code,
        voucher_type="sales",
        status="active",
        created_by=user.id,
        taxable_amount=200.0,
        total_tax_amount=36.0,
        cgst_amount=18.0,
        sgst_amount=18.0,
        igst_amount=0.0,
        total_amount=236.0,
        invoice_date=datetime(2026, 4, 10, 10, 0, 0),
    )
    sale_item = InvoiceItem(
        invoice_id=sale_invoice.id,
        product_id=product.id,
        hsn_sac=product.hsn_sac,
        quantity=2.0,
        unit_price=100.0,
        gst_rate=18.0,
        taxable_amount=200.0,
        tax_amount=36.0,
        cgst_amount=18.0,
        sgst_amount=18.0,
        igst_amount=0.0,
        line_total=236.0,
    )
    purchase_invoice = Invoice(
        id=2,
        invoice_number="=2+3-001",
        company_id=company.id,
        ledger_id=ledger.id,
        ledger_name=ledger.name,
        ledger_address=ledger.address,
        ledger_gst=ledger.gst,
        ledger_phone=ledger.phone_number,
        company_name=company.name,
        company_address=company.address,
        company_gst=company.gst,
        company_phone=company.phone_number,
        company_email=company.email,
        company_currency_code=company.currency_code,
        voucher_type="purchase",
        status="active",
        created_by=user.id,
        taxable_amount=300.0,
        total_tax_amount=54.0,
        cgst_amount=27.0,
        sgst_amount=27.0,
        igst_amount=0.0,
        total_amount=354.0,
        invoice_date=datetime(2026, 4, 11, 10, 0, 0),
    )
    purchase_item = InvoiceItem(
        invoice_id=purchase_invoice.id,
        product_id=product.id,
        hsn_sac=product.hsn_sac,
        quantity=2.0,
        unit_price=150.0,
        gst_rate=18.0,
        taxable_amount=300.0,
        tax_amount=54.0,
        cgst_amount=27.0,
        sgst_amount=27.0,
        igst_amount=0.0,
        line_total=354.0,
    )

    db_session.add_all([
        user,
        company,
        ledger,
        product,
        inventory,
        sale_invoice,
        sale_item,
        purchase_invoice,
        purchase_item,
    ])
    db_session.commit()
    return ledger


def test_sales_by_product_csv_escapes_formula_text(client, db_session):
    _seed_formula_data(db_session)
    resp = client.get(
        "/api/analytics/sales-by-product/csv",
        params={"from_date": "2026-04-01", "to_date": "2026-04-30"},
    )
    assert resp.status_code == 200
    rows = _parse_csv(resp.content)
    data_row = rows[1]
    assert data_row[0] == "'=2+3 Widget"
    assert data_row[1] == "'+SKU-01"
    assert data_row[3] == "200.00"


def test_profit_loss_csv_escapes_formula_text_and_keeps_negative_numbers(client, db_session):
    _seed_formula_data(db_session)
    resp = client.get(
        "/api/analytics/profit-loss/csv",
        params={"from_date": "2026-04-01", "to_date": "2026-04-30"},
    )
    assert resp.status_code == 200
    rows = _parse_csv(resp.content)
    data_row = rows[1]
    assert data_row[0] == "'=2+3 Widget"
    assert data_row[1] == "'+SKU-01"
    # Gross Profit and Margin % are negative and must NOT be prefixed with an apostrophe.
    assert data_row[7].startswith("-")
    assert data_row[8].startswith("-")


def test_day_book_csv_escapes_party_name_and_reference(client, db_session):
    _seed_formula_data(db_session)
    resp = client.get(
        "/api/ledgers/day-book/csv",
        params={"from_date": "2026-04-01", "to_date": "2026-04-30"},
    )
    assert resp.status_code == 200
    rows = _parse_csv(resp.content)
    data_rows = [r for r in rows[1:] if r and r[0].startswith("2026-")]
    assert any(r[2] == "'=2+3-001" for r in data_rows)
    assert all(r[3] == "'=2+3 Customer" for r in data_rows)


def test_tax_ledger_csv_escapes_party_name_and_voucher_number(client, db_session):
    _seed_formula_data(db_session)
    resp = client.get(
        "/api/ledgers/tax-ledger/csv",
        params={"from_date": "2026-04-01", "to_date": "2026-04-30"},
    )
    assert resp.status_code == 200
    rows = _parse_csv(resp.content)
    data_rows = rows[1:]
    assert any(r[1] == "'=2+3-001" for r in data_rows)
    assert all(r[3] == "'=2+3 Customer" for r in data_rows)


def test_ledger_statement_csv_escapes_reference_and_particulars(client, db_session):
    ledger = _seed_formula_data(db_session)
    resp = client.get(
        f"/api/ledgers/{ledger.id}/statement/csv",
        params={"from_date": "2026-04-01", "to_date": "2026-04-30"},
    )
    assert resp.status_code == 200
    rows = _parse_csv(resp.content)
    data_rows = [r for r in rows[2:] if r and r[0].startswith("2026-")]
    assert any(r[2] == "'=2+3-001" for r in data_rows)
    for r in data_rows:
        assert not r[3][:1] in ("=", "+", "-", "@")


def test_products_export_csv_escapes_text_cells_and_keeps_numbers(client, db_session):
    _seed_formula_data(db_session)
    resp = client.get("/api/products/export-csv")
    assert resp.status_code == 200
    rows = _parse_csv(resp.content)
    data_row = rows[1]
    assert data_row[0] == "'=2+3 Widget"
    assert data_row[1] == "'+SKU-01"
    assert data_row[3] == "150.0"
    assert float(data_row[4]) == 100.0 and not data_row[4].startswith("'")
    assert data_row[7] == "'-desc formula"
    assert data_row[8] == "'@8471"
    assert data_row[9] == "'=PCS"
    assert float(data_row[10]) == 18.0 and not data_row[10].startswith("'")


def test_csv_unescape_strips_only_formula_escape_quote():
    for raw in ("=2+3", "+SKU-01", "- desc", "@8471"):
        assert csv_unescape(csv_text(raw)) == raw
    assert csv_unescape("'O'Brien") == "'O'Brien"
    assert csv_unescape("plain") == "plain"
    assert csv_unescape("") == ""


def test_products_export_then_import_round_trip_preserves_formula_led_fields(client, db_session):
    _seed_formula_data(db_session)
    # Use a valid 4-digit HSN code so import validation accepts the row.
    product = db_session.query(Product).filter(Product.id == 1).one()
    product.hsn_sac = "8471"
    db_session.commit()

    export_resp = client.get("/api/products/export-csv")
    assert export_resp.status_code == 200
    rows = _parse_csv(export_resp.content)
    assert rows[1][0] == "'=2+3 Widget"
    assert rows[1][1] == "'+SKU-01"
    assert rows[1][7] == "'-desc formula"
    assert rows[1][9] == "'=PCS"

    import_resp = client.post(
        "/api/products/import-csv",
        files={"file": ("products.csv", export_resp.content, "text/csv")},
    )
    assert import_resp.status_code == 200
    body = import_resp.json()
    assert body["created"] == 0
    assert body["updated"] == 1
    assert body["errors"] == []

    db_session.expire_all()
    products = db_session.query(Product).all()
    assert len(products) == 1
    stored = products[0]
    assert stored.sku == "+SKU-01"
    assert stored.name == "=2+3 Widget"
    assert stored.description == "-desc formula"
    assert stored.unit == "=PCS"
    assert stored.hsn_sac == "8471"
    inv = db_session.query(Inventory).filter(Inventory.product_id == stored.id).one()
    assert float(inv.quantity) == 10.0
