"""
add_invoice_text_styles_to_company_profiles

Highlight styles and the bill's font for the Modern and Classic invoice designs
(#1307 PR 2): bold / italic / colour for the serial / IMEI line, the item
description and the item name, and Noto Sans or Noto Serif for the whole bill.

Additive and safe on existing data: one nullable JSON column with no default, so
no row is rewritten. NULL means "nothing chosen": every bill keeps its design's
own look. A CHECK keeps the value a JSON object; the app validates the keys.
"""

from sqlalchemy import text

_CONSTRAINT = "ck_company_profiles_invoice_text_styles"
_CHECK = "invoice_text_styles IS NULL OR json_typeof(invoice_text_styles) = 'object'"


def up(conn) -> None:
    conn.execute(text("""
        ALTER TABLE company_profiles
        ADD COLUMN IF NOT EXISTS invoice_text_styles JSON
    """))
    conn.execute(text(f"""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = '{_CONSTRAINT}' AND conrelid = 'company_profiles'::regclass
            ) THEN
                ALTER TABLE company_profiles ADD CONSTRAINT {_CONSTRAINT} CHECK ({_CHECK});
            END IF;
        END $$;
    """))


def down(conn) -> None:
    conn.execute(text(f"ALTER TABLE company_profiles DROP CONSTRAINT IF EXISTS {_CONSTRAINT}"))
    conn.execute(text("ALTER TABLE company_profiles DROP COLUMN IF EXISTS invoice_text_styles"))
