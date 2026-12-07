"""Cancelling an invoice: the checks and the stock, serial, quotation and challan moves.

Shared by the invoice cancel route and the ledger delete that cancels a party's
invoices (#1050), so both reverse an invoice the same way. It flushes but never
commits; the caller owns the transaction and rolls back on any HTTPException.
"""

from __future__ import annotations

from datetime import datetime

from fastapi import HTTPException
from sqlalchemy.orm import Session

from src.models.invoice import Invoice
from src.services.delivery_challan import lock_source_challan, reopen_challan_after_invoice_cancelled
from src.services.invoice_payments import invoice_has_tds_allocated, payments_allocated_to_invoice
from src.services.invoice_processor import InvoiceProcessor, active_credit_notes_for_invoice
from src.services.invoice_repeat import clear_repeat
from src.services.quotation import lock_invoice_for_status_change, reopen_after_invoice_cancelled


def cancel_invoice_record(db: Session, invoice: Invoice) -> Invoice:
    """Cancel ``invoice`` and return it as locked and re-read. Raises HTTPException if refused."""
    # Before any stock moves: conversion takes the challan and quotation rows
    # first as well.
    source_challan = lock_source_challan(db, invoice)
    invoice, source_quotation = lock_invoice_for_status_change(db, invoice)
    if invoice.status == "cancelled":
        raise HTTPException(status_code=400, detail="Invoice is already cancelled")
    # An active credit note has already returned part of the stock and
    # is still filed and counted; reversing the full invoice quantities
    # here would double-return the noted part and orphan the note.
    # A receipt/payment still allocated here would be left pointing at a
    # cancelled invoice (#792). Check both before refusing so a bill with
    # both blockers receives both in one response (#1542).
    credit_notes = active_credit_notes_for_invoice(db, invoice.id)
    payments = payments_allocated_to_invoice(db, invoice.id)
    if credit_notes:
        message = "This invoice has credit notes against it — cancel them first"
    elif invoice_has_tds_allocated(db, invoice.id):
        # TDS settled on it would otherwise stay in the TDS report and the
        # ledger with no invoice behind it.
        side = "receipt" if invoice.voucher_type == "sales" else "payment"
        raise HTTPException(
            status_code=400,
            detail=f"TDS is recorded against this invoice. Remove the TDS from the {side} first, then cancel the invoice.",
        )
    elif payments:
        first_payment = payments[0]
        side = "receipt" if first_payment.voucher_type == "receipt" else "payment"
        voucher_number = first_payment.payment_number or first_payment.id
        message = f"Remove this invoice from {side} {voucher_number} first"
    else:
        message = ""

    if credit_notes or payments:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "invoice_cancel_blocked",
                "message": message,
                "payments": [
                    {
                        "id": p.id,
                        "number": p.payment_number or f"#{p.id}",
                        "kind": "receipt" if p.voucher_type == "receipt" else "payment",
                        "ledger_id": p.ledger_id,
                    }
                    for p in payments
                ],
                "credit_notes": [
                    {
                        "id": cn.id,
                        "number": cn.credit_note_number or f"#{cn.id}",
                    }
                    for cn in credit_notes
                ],
            },
        )
    processor = InvoiceProcessor(db)
    # Serials first: cancelling a purchase whose units are already sold is
    # refused, and that message is more useful than a stock shortfall.
    serial_units = processor.reverse_serials(invoice)
    processor.reverse_inventory(invoice, serial_units=serial_units)
    invoice.status = "cancelled"
    invoice.cancelled_at = datetime.utcnow()
    # A cancelled bill ends its monthly series (#1225); restoring it does not restart it.
    clear_repeat(invoice)
    reopen_after_invoice_cancelled(source_quotation)
    # The challan's goods are out on it again, now the invoice's are back.
    reopen_challan_after_invoice_cancelled(db, source_challan, invoice)
    return invoice
