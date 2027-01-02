# @nmnmcc/wsctl-quickbooks

Writes invoices and debit notes into CSV files that QuickBooks Online imports. It does not speak to QuickBooks: staff load a
file there by hand.

It has no settings. QuickBooks asks at the import which column is which, how dates are written (here `DD/MM/YYYY`), whether
amounts are inclusive of tax (here they are), and which of its tax codes each of these is:

- `20%`: a rate of the country of your company. `FR 20%` is one of another country.
- `Reverse charge`: the buyer owes the tax.
- `No tax`: sold without taxes.

A customer is called by the name and the customer number, such as `Ada Lovelace (1001)`, so that no two are the same. Not more
than 100 documents and 1,000 rows are in one file. Credit notes are in none, as QuickBooks takes no negative amounts there.
