"""The #1307 PR 2 migration: one empty JSON column with a check; every company keeps its bills."""

import importlib.util
import json
import uuid
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from src.core.config import settings

MIGRATION = Path(__file__).resolve().parents[2] / "migrations" / "20261204000001_add_invoice_text_styles_to_company_profiles.py"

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
    schema = f"styles_{uuid.uuid4().hex[:10]}"
    engine = create_engine(settings.DATABASE_URL, connect_args={"options": f"-csearch_path={schema}"})
    with engine.connect() as connection:
        transaction = connection.begin()
        connection.execute(text(f'CREATE SCHEMA "{schema}"'))
        yield connection
        transaction.rollback()
    engine.dispose()


def _column(conn):
    return conn.execute(text(
        "SELECT data_type, is_nullable, column_default FROM information_schema.columns "
        "WHERE table_schema = current_schema() AND table_name = 'company_profiles' "
        "AND column_name = 'invoice_text_styles'"
    )).all()


def test_existing_companies_get_an_empty_column_and_nothing_else_changes(conn):
    conn.execute(text(
        "CREATE TABLE company_profiles (id INTEGER PRIMARY KEY, name VARCHAR NOT NULL, invoice_design VARCHAR(16))"
    ))
    conn.execute(text("INSERT INTO company_profiles VALUES (1, 'Sharma Store', 'modern'), (2, 'Mehta Traders', NULL)"))

    _load().up(conn)
    _load().up(conn)  # Runs twice harmlessly, as on a fresh database built from the models.

    # Nullable, no default: no row is rewritten, and NULL = each design's own look.
    assert _column(conn) == [("json", "YES", None)]
    assert conn.execute(text(
        "SELECT id, name, invoice_design, invoice_text_styles FROM company_profiles ORDER BY id"
    )).all() == [(1, "Sharma Store", "modern", None), (2, "Mehta Traders", None, None)]

    styles = {"serials": {"bold": True, "colour": "red"}, "font": "serif"}
    conn.execute(
        text("UPDATE company_profiles SET invoice_text_styles = CAST(:s AS JSON) WHERE id = 1"),
        {"s": json.dumps(styles)},
    )
    assert conn.execute(text("SELECT invoice_text_styles FROM company_profiles WHERE id = 1")).scalar_one() == styles

    for not_an_object in ('"bold"', "[1]", "true"):
        nested = conn.begin_nested()
        with pytest.raises(IntegrityError):
            conn.execute(text(f"UPDATE company_profiles SET invoice_text_styles = '{not_an_object}'::json WHERE id = 2"))
        nested.rollback()

    _load().down(conn)
    assert _column(conn) == []
    assert conn.execute(text("SELECT count(*) FROM company_profiles")).scalar_one() == 2
