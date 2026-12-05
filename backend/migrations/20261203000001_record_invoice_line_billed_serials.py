"""Record on each sale line the serial numbers it went out with (#1302).

A unit's product_serials.sales_invoice_id is the only link between a sale and the
serials it billed. Cancelling the sale keeps the link, but selling the unit again
on another invoice overwrites it, so the cancelled invoice showed no serials and
restoring it was refused even after the other sale was cancelled too.

invoice_items.billed_serials keeps the codes on the line itself. Purchases leave
it NULL: nothing overwrites purchase_invoice_id.

Additive and safe on existing data. NULL means "not recorded" and keeps the old
rule (read the linked serial rows), so nothing moves on deploy:

- A sale line is filled with the serials linked to it today, the ones its invoice
  already shows, oldest first. Only where such rows exist.
- A sale line whose units were sold again before this migration has no rows left
  to read, so it stays NULL and behaves as before.
- A value already recorded is never overwritten, so running it again is harmless.
"""

from sqlalchemy import text

_ROWS = (
    "FROM product_serials AS ps "
    "WHERE ps.product_id = ii.product_id AND ps.sales_invoice_id = ii.invoice_id"
)


def up(conn) -> None:
    conn.execute(text("ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS billed_serials JSON"))
    conn.execute(text(
        "UPDATE invoice_items AS ii "
        f"SET billed_serials = (SELECT json_agg(ps.serial_number ORDER BY ps.id) {_ROWS}) "
        "FROM invoices AS i "
        "WHERE i.id = ii.invoice_id AND i.voucher_type <> 'purchase' "
        f"AND ii.billed_serials IS NULL AND EXISTS (SELECT 1 {_ROWS})"
    ))


def down(conn) -> None:
    conn.execute(text("ALTER TABLE invoice_items DROP COLUMN IF EXISTS billed_serials"))
