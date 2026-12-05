"""The #1302 migration copies onto each sale line the serials its invoice shows today."""

import importlib.util
import uuid
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text

from src.core.config import settings

MIGRATION = Path(__file__).resolve().parents[2] / "migrations" / "20261203000001_record_invoice_line_billed_serials.py"

pytestmark = pytest.mark.skipif(
    not settings.DATABASE_URL.startswith("postgres"),
    reason="migrations are Postgres DDL",
)


def _load():
    spec = importlib.util.spec_from_file_location(MIGRATION.stem, MIGRATION)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def conn():
    schema = f"billed_serials_{uuid.uuid4().hex[:10]}"
    engine = create_engine(settings.DATABASE_URL, connect_args={"options": f"-csearch_path={schema}"})
    with engine.connect() as connection:
        transaction = connection.begin()
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
        # Only the columns the migration reads, typed as the app creates them.
        connection.execute(text("CREATE TABLE invoices (id INTEGER PRIMARY KEY, voucher_type VARCHAR NOT NULL)"))
        connection.execute(text(
            "CREATE TABLE invoice_items (id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id), "
            "product_id INTEGER NOT NULL)"
        ))
        connection.execute(text(
            "CREATE TABLE product_serials (id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL, "
            "serial_number VARCHAR(64) NOT NULL, status VARCHAR NOT NULL, "
            "purchase_invoice_id INTEGER, sales_invoice_id INTEGER)"
        ))
        connection.execute(text(
            "INSERT INTO invoices VALUES (1, 'purchase'), (2, 'sales'), (3, 'sales'), (4, 'sales')"
        ))
        connection.execute(text(
            "INSERT INTO product_serials VALUES "
            "(102, 1, 'B2', 'sold', 1, 2), "
            "(101, 1, 'B1', 'sold', 1, 2), "
            "(103, 1, 'C1', 'in_stock', 1, 3), "   # cancelled sale 3, unit back on the shelf
            "(104, 1, 'D1', 'sold', 1, 5), "       # cancelled sale 4's unit, sold again on 5 since
            "(105, 2, 'E1', 'in_stock', NULL, NULL)"
        ))
        connection.execute(text(
            "INSERT INTO invoice_items VALUES "
            "(10, 1, 1), "  # purchase: left alone
            "(11, 2, 1), "  # sold B1 and B2
            "(12, 2, 2), "  # an untracked line on the same sale
            "(13, 3, 1), "  # cancelled, C1 still linked
            "(14, 4, 1)"    # no row links to it any more: left to the old rule
        ))
        yield connection
        transaction.rollback()
    engine.dispose()


def _recorded(conn) -> dict:
    return dict(conn.execute(text("SELECT id, billed_serials FROM invoice_items ORDER BY id")).fetchall())


EXPECTED = {
    10: None,
    11: ["B1", "B2"],
    12: None,
    13: ["C1"],
    14: None,
}


def test_up_copies_the_linked_serials_onto_sale_lines_and_is_idempotent(conn):
    migration = _load()
    migration.up(conn)
    assert _recorded(conn) == EXPECTED

    # A value already recorded is never overwritten, even after the unit's link moves.
    conn.execute(text("UPDATE product_serials SET status = 'sold', sales_invoice_id = 2 WHERE id = 103"))
    migration.up(conn)
    assert _recorded(conn) == EXPECTED


def test_down_drops_the_column(conn):
    migration = _load()
    migration.up(conn)
    migration.down(conn)
    columns = {
        name
        for (name,) in conn.execute(text(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = 'invoice_items'"
        ))
    }
    assert columns == {"id", "invoice_id", "product_id"}
    migration.down(conn)
