# @nmnmcc/wsctl-moneybird

Enters invoices, credit notes, debit notes and payments into Moneybird, for companies in the Netherlands.

## Settings

- **API token**: from <https://moneybird.com/user/applications/new>, as a token for yourself with access to sales invoices and
  settings.
- **Number of the administration**: the number in the address of Moneybird once you have signed in.
- **Revenue category**: the name of the category to which everything is booked that you sell. If it is empty, Moneybird takes its
  default one.
- **VAT rate for untaxed sales**, **for reverse charge in the EU** and **for sales outside the EU**: the names of three VAT rates
  for sales in Moneybird, as several of these charge nothing. Leave those empty that you do not need.
- **Enter payments**: whether Moneybird gets the payments as well.

## What it enters

Every document becomes an external sales invoice with its PDF. A credit note is less than nothing. Whoever pays becomes a
contact with the customer number `wsctl-` and the number that they have in wsctl, and is brought up to date with each
document.

What is taxed gets the active VAT rate for sales that charges as much, of the country whose tax it is.

A payment becomes a payment of the invoice with its reference. If it is taken back as a whole, it is removed there.

## What it does not enter

Documents in another currency than the euro, with two different taxes, with a payment in advance beside other things, at a
rate that Moneybird does not have, or whose tax was rounded for each line. These are among the failed jobs.
