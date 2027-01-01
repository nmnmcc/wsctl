# @nmnmcc/wsctl-sevdesk

Enters invoices, credit notes, debit notes and payments into sevdesk, for companies in Germany.

## Settings

- **API token**: from the settings of a user in sevdesk, <https://my.sevdesk.de/admin/userManagement>.
- **Number of the revenue account**: the account to which everything is booked that you sell, such as 8400 or 4400. sevdesk
  names those that there are in the form for a receipt.
- **Name of the payment account**: an account for payments with file import, in which the payments are entered. If it is empty,
  sevdesk gets no payments.

## What it enters

Every document becomes an open receipt with its PDF. Whoever pays becomes a contact with the customer number `wsctl-` and
the number that they have in wsctl, and gets the name and the VAT number of now with each document.

The tax rule follows from the taxes: taxed in Germany, a small business, sold outside the European Union, or owed by the
company that buys. sevdesk says which rules the account for revenue allows, and a document with another one is refused. Its
API takes no receipts yet for companies elsewhere in the European Union who owe the tax, and for others there who are taxed
where they live.

A payment becomes a transaction of the payment account, which the receipt is booked on.

## What it does not enter

Documents in another currency than the euro, with two different taxes, with a payment in advance beside other things, or whose
tax was rounded for each line. Money that goes back after it was booked on an invoice has to be taken off the receipt by
hand. These are among the failed jobs.
