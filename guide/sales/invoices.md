---
title: "Create a GST invoice"
description: "Create GST tax invoices and purchase bills: line items, HSN codes, discounts, and how CGST, SGST and IGST are split. Edit, cancel or duplicate invoices."
head:
  - - script
    - type: application/ld+json
    - '{"@context":"https://schema.org","@type":"VideoObject","name":"GST Bill Kaise Banaye Mobile Se | Free App | Simple Invoicing","description":"A short Hinglish video: how to make a GST bill on your phone with Simple Invoicing, which is free.","thumbnailUrl":["https://i.ytimg.com/vi/CDGfDDhCpzQ/hqdefault.jpg"],"uploadDate":"2026-12-02T13:24:34-08:00","duration":"PT2M32S","embedUrl":"https://www.youtube-nocookie.com/embed/CDGfDDhCpzQ","contentUrl":"https://youtu.be/CDGfDDhCpzQ"}'
---

# Invoices

**Sales → Invoices** is where you create sales invoices and purchase bills. It is a form, not a list. To see invoices you have already made, use the [Invoice Feed](./invoice-feed).

![The Invoice composer with lines and live GST](/screens/invoice-composer.webp)

Everyone, including staff, can create, edit and cancel invoices.

<div class="video-embed">
  <iframe src="https://www.youtube-nocookie.com/embed/CDGfDDhCpzQ" title="GST Bill Kaise Banaye Mobile Se | Simple Invoicing" loading="lazy" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
</div>

[Watch on YouTube](https://youtu.be/CDGfDDhCpzQ) (Hinglish, about 2½ minutes)

## Create an invoice

1. Choose the **Voucher type**:

   | Type | Use it for | Stock | Default number |
   |---|---|---|---|
   | **Sales** | An invoice to a customer | Goes down | `INV-2026-001` |
   | **Purchase** | A bill from a supplier | Goes up | `PINV-2026-001` |
   | **Quotation**, **Proforma invoice** | [An offer](./quotations) | No change | `QT-…`, `PI-…` |
   | **Payment**, **Receipt** | [Money in or out](./cash-bank) | No change | `PAY-…` |

2. Choose the **Customer** (it says **Supplier** for purchases and payments). Type to search. If they are not there yet, type the name and choose **+ Add new customer "..."** (**+ Add new supplier "..."** on purchases) to add them on the spot. Nothing is selected when the page loads. If you click **Create invoice** with nobody chosen, it shows "Choose a customer, or type a new name".
3. Check the **Place of supply** (sales only). See [below](#how-gst-is-split).
4. Check the **Invoice date**. It defaults to today.
5. Add your products. For each line, choose the product and enter **Qty**. The price and tax come from the product.
6. Click **Create invoice**.

The invoice number is assigned when you save, and the preview opens so you can [send it](./sending).

If you do not have enough stock, the sale is refused with a message such as "Only 0 of Assam Tea in stock, and this invoice needs 3". Click **Add stock for** *your product* to add it without losing the invoice, then click **Create invoice** again. If the goods came from a supplier, [record the purchase](#record-a-purchase) instead. If you don't keep count of stock for that item, edit it in [Products and stock](../catalogue/products) and untick **Keep count of stock for this product**.

### Line options

- **Price**: leave blank to use the product's price, or type another for this invoice.
- **+ Discount or note**: opens **Discount** and **Description (optional)** for that line. For **Discount**, choose **%** or **Flat**, then enter a value. The discount is ignored unless one of them is selected. **Description (optional)** is extra detail for this line.
- **Add line item** adds another line, and the bin icon removes one.

The **Price already includes GST** checkbox is under [**More options**](#more-options). It means the price you type already has the tax in it, and the app works backwards to the taxable value. The line under the checkbox shows the split for your first item, for example "Price ₹1,180.00 with 18% GST = ₹1,000.00 taxable value + ₹180.00 GST".

The GST rate and HSN come from the product and cannot be changed on the line. To change them, edit the product.

If the product does not exist yet, type its name in the line's item box and choose **+ Add new item "..."**, the last row of the list. It is there even when other items match, so you can add "Atta 10kg" next to "Atta 5kg". The new item is added to that line. The customer box works the same way: **+ Add new customer "..."**.

To add stock without leaving the invoice, click **Update stock** under **More options**.

## More options

Click **More options** to see these extra fields. The app remembers whether it is open.

| Option | Notes |
|---|---|
| **Due date** | **Due on the invoice date**, **Choose exact date**, or **Set days from invoice date**. |
| **Supplier Invoice #** | Purchases. The number on the supplier's bill, which you can search for later. |
| **Reference Notes** | A PO number or customer reference. |
| **Shipping address same as billing address** | Untick to choose a saved address or enter a new one, which is saved to the ledger. |
| **Apply round off** | Rounds the final total to the nearest rupee. |
| **Price already includes GST** | The price you type already has the tax in it. See [Line options](#line-options). |
| **Repeat this bill every month** | Sales only. Each month the bill shows under **Bills due to repeat** in the [Invoice Feed](./invoice-feed). You check it and click **Create**. Nothing is made on its own. |
| **Update stock** | Add stock without leaving the invoice. |

::: tip
An unpaid bill due on its invoice date shows as overdue from the next day. If you give credit, use **Set days from invoice date**, for example 30 days.
:::

Your browser remembers these for the next invoice: **Price already includes GST**, **Apply round off**, your due-date choice and days, and the bill discount type (**%** or **Flat**).

## How GST is split

For a sale by a company with a GSTIN, the app compares the **Place of supply** with your own state, from the first two digits of your GSTIN:

- **Same state:** CGST + SGST, each at half the rate.
- **Different state:** IGST at the full rate.

The place of supply defaults as follows:

| Customer | Default |
|---|---|
| Has a GSTIN | The state in their GSTIN. |
| No GSTIN | Your own state, so CGST + SGST. **If you are shipping to another state, choose it yourself.** |
| GSTIN starts with a non-state code such as 99 | Nothing. Choose a state. |

Changing the ledger resets the place of supply. On older invoices, a warning appears if the customer's state has since changed.

For purchases, and for companies without a GSTIN, the app compares the two GSTINs. If either is missing, it uses CGST + SGST.

## How totals are worked out

1. **Without "Price already includes GST":** taxable value = price × quantity, and tax is added on top.
2. **With "Price already includes GST":** price × quantity is the total, and the tax is worked out from it.
3. **Line discounts** come off the taxable value, and tax is calculated on what remains.
4. **Bill discount** (the discount for the whole invoice) comes off the subtotal, before GST. It is shared across the items by their value, and GST is worked out on the reduced amount.
5. **Round off** is applied last.

Example: one item of ₹300 at 18% GST, with ₹50 **Flat** off the bill. The taxable value is ₹250, CGST is ₹22.50 and SGST is ₹22.50, so the total is ₹295.00.

### Bill discount

The bill discount is not under **More options**. In the totals under the items, click **+ Add discount**, choose **%** or **Flat**, and enter the value. The totals then show **Subtotal**, **Discount**, **Taxable value** and the GST lines.

- A **Flat** discount can't be more than the subtotal. A **%** discount can't be more than 100%.
- It applies to new invoices and quotations. The discount amount is not remembered for the next invoice, but the **%** or **Flat** choice is.

**Invoices saved before this change** took the discount after GST. They keep it that way and their totals do not change. When you edit one, a note says so. To change it, click **Take the discount before GST instead** in the note. The note then shows how the total changes, and you can click **Keep it after GST** until you update. Once saved before GST, it can't go back.

**Copies of an old invoice or quotation** (a duplicate, or a quotation converted to an invoice) take the discount before GST, and a note shows the old and new totals. If the old flat discount was more than the subtotal, the copy takes the subtotal, the most it can be before GST, and the note says so.

## Record a purchase

Choose **Purchase** as the voucher type and pick your supplier in the **Supplier** field. Enter what you paid as the price. Under **More options**, add the **Supplier Invoice #**. Saving adds the stock.

PDFs print as **Tax Invoice** when the customer has a GSTIN, **Sales Invoice** when they do not, and **Purchase Invoice** for purchases.

## Edit, cancel, restore or duplicate

All of these are on the invoice's card in the [Invoice Feed](./invoice-feed).

### Edit (pencil)

The number and financial year stay the same, and stock is adjusted by the difference only. You can edit a paid invoice.

You cannot move an invoice into a different financial year. To do that, cancel it and create a new one.

### Cancel (bin)

Cancelling reverses the stock. The invoice keeps its number and stays on record, but drops out of dues, totals and shared links. Only cancel when you mean to withdraw the invoice. If it has already been reported on a return, a [credit note](./credit-notes) is usually correct instead. Check with your accountant.

Cancelling a purchase is refused if any of its serials have been sold.

### Restore

Tick **Show cancelled** under **Filters** to see cancelled invoices, then click **Restore**. This takes the stock out again, so it can fail if you are now short.

### Duplicate

This opens the form with everything copied: new date, new number, and no serials, so scan them again. Nothing is saved until you click **Create invoice**.

## Create an invoice from a ledger

On a ledger's page, open the arrow on **Record Receipt / Payment** and choose **Create Invoice**. This shorter form has the ledger filled in, without discounts, round off or shipping.

## Keyboard use

Tab moves through the fields. In the Customer and item boxes, type to filter, use the arrow keys to move, Enter to pick and Esc to close. **Alt+S** jumps to the scan box when you have [serial-tracked products](../catalogue/serials).
