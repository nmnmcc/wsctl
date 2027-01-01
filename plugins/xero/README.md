# @nmnmcc/wsctl-xero

Writes invoices, credit notes and debit notes into CSV files that Xero imports. It does not speak to Xero: staff load a file
there by hand.

## Settings

- **Code of the revenue account**: as in the chart of accounts, such as 200.
- **Order of the date**: day first, or month first for an organisation in the United States.
- **Tax rates**: what Xero calls each rate that you charge, one in each line, such as `20 20% (VAT on Income)`. A rate of
  another country has that first, such as `FR 20 France 20%`.
- **Tax rate for sales without tax**, and **Tax rate where the buyer owes the tax**: their names in Xero.

## What is in a file

A row for each tax rate of a document, without the tax and with the tax beside it. A credit note has negative amounts. A
customer is called by the name and the customer number, such as `Ada Lovelace (1001)`, so that no two are the same contact. Not
more than 500 rows are in one file.
