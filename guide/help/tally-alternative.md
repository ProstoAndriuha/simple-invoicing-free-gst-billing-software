---
title: "Move from Tally to Simple Invoicing"
description: "How to move a small business from TallyPrime to Simple Invoicing: set up your company, import stock as a CSV, add ledgers with opening balances, and check totals before you switch."
---

# Move from Tally to Simple Invoicing

This is the how-to for people who already use TallyPrime and want to move to Simple Invoicing. It has no price or feature comparison. For that, see [Tally alternative: a fair comparison](https://gstbill.in/tally-alternative) on our website. It covers prices (with the date we checked them), when Tally is the better pick, and what Simple Invoicing does.

There is no Tally data import. You cannot load a Tally backup or XML file. You move your data in by hand and by CSV.

## Steps

1. [Create an account and set up your company](../getting-started/company-setup): name, GSTIN, address, bank details and invoice series.
2. Export your stock items from Tally to a spreadsheet. Then [import them as a CSV file](../catalogue/products#import-from-a-csv-file). Download the template first so your columns match.
3. Add your customers and suppliers as [ledgers](../ledgers/). You can set an opening balance on each ledger, as Debit (they owe you) or Credit (you owe them).
4. Create a few test invoices and compare the totals with Tally before you go live.
5. Keep your old Tally data. Simple Invoicing has no import for past vouchers, so Tally stays your record of earlier years.

The [quick start](../getting-started/) takes about ten minutes.

## If something does not match

- **A total is off by a few paise or rupees.** Check whether Tally and the app treat round off and the price-including-GST setting the same way. [How totals are worked out](../sales/invoices#how-totals-are-worked-out) shows the order the app uses.
- **A customer's GST split is wrong.** Check the place of supply. [How GST is split](../sales/invoices#how-gst-is-split) explains the default.

## Try it

- [Create a free account](https://app.gstbill.in/register?utm_source=guide&utm_medium=seo&utm_campaign=tally-alternative)
- [See the code on GitHub](https://github.com/nikhilb2/simple-invoicing-free-gst-billing-software). It is MIT-licensed, and you can also self-host it for free. If it helps you, a star helps others find it.
