---
title: "Credit note in GST: meaning and format"
description: "What a credit note is in GST, when to issue one, what it must contain under Rule 53, the 30 November deadline, and how to make one free."
---

# Credit note in GST

A **credit note** is a document a seller gives a buyer to reduce a bill that was already issued.
Issue one when goods come back, you charged too much, the goods or service fell short, or you give a discount after the sale.

Those reasons come from [section 34(1) of the CGST Act](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html). You do not edit the original [invoice](./invoices); the credit note records the change against it.

## When it lowers your GST

Section 34 sets two conditions to check:

- **Time:** declare the note in the return for the month you issue it, and no later than **30 November after the financial year of the sale**, or the date you file that year's annual return, whichever is earlier ([section 34(2)](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html)).
- **Input tax credit:** your GST does not go down if a registered buyer who claimed the input tax credit has not reversed it, or, for other buyers, if the tax was passed on to someone else (same section). The app does not check this.

A discount given after the sale also needs the buyer to reverse the related input tax credit ([section 15(3)(b)](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter4/section15_v1.00.html)).

## Credit note format: what it must contain

There is no set layout. [Rule 53(1A) of the CGST Rules](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/rules/cgst_rules/active/chapter6/rule53_v1.00.html) lists the details a credit note must show:

| Rule 53 asks for | On the app's PDF |
|---|---|
| Your name, address and GSTIN | **Issued by**, from the original invoice |
| The type of document | The **Credit Note** title |
| A serial number, unique in the financial year: at most 16 letters, digits, hyphens or slashes | The `CN-…` number, given automatically |
| The date of issue | **Date** |
| The buyer's name and address, and their GSTIN or UIN if registered | **Issued to** |
| For an unregistered buyer, also the delivery address and the state's name and code | **State** (name and code) from the original invoice's place of supply, plus the buyer's address on that invoice |
| The number and date of each original invoice | **Against invoice** |
| The taxable value, tax rate and tax credited | The item table and **Tax breakup** |
| Your signature or digital signature | **Authorised signatory** block at the bottom right (sign after printing, or add a digital signature) |

Before you send it, sign in the **Authorised signatory** box (or add a digital signature). For an unregistered buyer whose delivery address differs from their billing address on the original invoice, make sure the delivery address is included.

## Credit note or debit note?

| In the app | Use it when | Number |
|---|---|---|
| **A customer (we give a credit)** | You give a customer credit on a sales invoice. | `CN-…` |
| **A supplier (they gave us a credit)** | A supplier gives you credit on a purchase bill. The app records it as your debit note. | `DN-…` |

Under GST law, a seller also issues a *debit note* when the invoice charged too little ([section 34(3)](https://taxinformation.cbic.gov.in/content/html/tax_repository/gst/acts/2017_CGST_act/active/chapter7/section34_v1.00.html)). The app does not make that kind of debit note.

![The Credit / Debit Notes page listing credit notes](/screens/credit-notes.webp)

## Issue a credit note

1. Go to **Sales → Credit / Debit Notes** and click **New credit note**. You can also start from a bill's credit note button in the [Invoice Feed](./invoice-feed), or from **New credit note** in a [ledger](../ledgers/)'s arrow menu.
2. Choose **This note is for**: a customer or a supplier.
3. Pick the **Customer** or **Supplier**.
4. Answer **What happened?**
   - **Goods came back**: a return. For products that keep stock, a customer's return adds it back and a return to a supplier takes it out.
   - **Discount after billing**: a price reduction. Stock does not change.
5. Check the **Date**, which cannot be in the future or before the invoice's date.
6. For a supplier's note, enter the **Supplier credit note #** and **Supplier credit note date** so you can match it with GSTR-2B.
7. Add a **Note (optional)**, such as "damaged goods".
8. Under **Pick the invoices**, tick one or more.
9. Enter the amounts:
   - **Goods came back**: set **Credit qty** on each line. It starts at everything left to return, so lower it, or set 0, for items that stayed with the buyer. For a serial-tracked product (a phone with its IMEI, for example), tick the serial numbers going back instead.
   - **Discount after billing**: enter **Discount (incl tax)** on each line. The app splits it into taxable value and tax.
10. Check the **Credit total**, then click **Create credit note** or **Save supplier credit note**.

![The New credit note form with one returned item](/screens/credit-note-form.webp)

Tax is reversed in the same CGST, SGST and IGST split as the original invoice.

## What it changes

| | Credit note you issue | Note from a supplier |
|---|---|---|
| **Ledger** | Credits the customer | Debits the supplier |
| **GST** | Lowers output tax in [GSTR-1](../reports/gstr1), subject to the deadline below | Lowers input credit. Nothing to file: the supplier declares it. |
| **Stock (return)** | Goes up | Goes down |
| **[Invoice Dues](./dues)** | Reduces the amount owed | Purchases are not listed there |

While a bill has an active note against it, you cannot edit or cancel that bill.

::: warning Mind the date on GSTR-1
A note dated in an earlier month changes the GSTR-1 for that month, and later returns will not carry it. If that return is already filed, date the note in the current month. The app reminds you.
:::

## Limits to keep in mind

### GST deadline for a sales credit note

For example, a sale on 10 March 2025 has an outer deadline of 30 November 2025. That day is included;
a note dated 1 December is past the limit.

The app still allows the note, as a **commercial credit note**, and warns you twice: in an amber box under **Pick the invoices** as soon as you tick a late invoice, and again after creating it.
It changes the customer's balance and, for returns, stock. GSTR-1 validation names it,
but the JSON and CSV exports, HSN summary, GSTR-3B worksheet and [Tax Ledger](../reports/tax-ledger) exclude its GST reduction.
Its number stays in GSTR-1 Table 13.

![Warning after creating a credit note past the GST deadline](/screens/credit-note-deadline.png)

The box updates as you tick invoices and change the **Date**. It never stops you from saving, and when you also ticked invoices that are not late it suggests a separate note for them.

Each original invoice is checked. If any is past its deadline, the whole note is excluded
from GST reductions, so raise separate notes for eligible and expired invoices.
This check does not change how supplier credit notes reduce input credit.

The law counts the date you declare the note. The app only has the note date, so it uses that,
and it does not check an earlier annual return. Check those yourself.

### Other limits

- One note covers **one customer or supplier**.
- All its invoices must share one place of supply, and for sales, one GSTR-1 table such as B2B or B2CL. Otherwise raise one note for each.
- You cannot return more than was invoiced, or credit more than a line's total, across all notes.
- Cancelled invoices cannot be credited.
- Credit notes cannot be edited. Cancel and raise a new one.
- Returning stock to a supplier needs that stock to be on hand.
- **Serial-tracked products:** a return takes back only serials that came in or went out on that bill. A serial that cannot go back is greyed with the reason. A discount takes no serials and does not move stock.

## Find, share and cancel

The list has **All**, **Active** and **Cancelled** buttons and a search box. Search by the note number, the supplier's credit note number, or the customer's or supplier's name. **More filters** adds type (customer or supplier notes) and dates. **Export CSV** downloads every note that matches.

Click a note's number to open its PDF, with **Share**, **Print** and **Download**.

- A sales note prints as your **Credit Note**, addressed to the customer.
- A purchase note prints as your **Debit Note** with its `DN-…` number, addressed to the supplier. It cites the supplier's invoice number and their credit note number. Send it with the goods you return, so the supplier knows what to credit.

**View** on a Credit Note or Debit Note row in a [ledger](../ledgers/) opens the same preview.

::: danger Cancelling cannot be undone
Open the note, choose **Cancel credit note** from the **More actions** menu and confirm. Its stock movement is reversed and the invoice's balance is restored, so the same goods can be credited again on a new note. The cancelled note stays in the list, marked **Cancelled**, and keeps its number. GSTR-1 counts it in Table 13 as issued and cancelled.
:::

## Try it

- [Create a free account](https://app.gstbill.in/register?utm_source=guide&utm_medium=seo&utm_campaign=credit-notes)
