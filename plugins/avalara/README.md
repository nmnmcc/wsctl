# @nmnmcc/wsctl-avalara

Computes the sales tax of each document for an address in the United States through Avalara AvaTax, by what is sold, and is
told of every sale for the returns.

## Settings

- **Account ID** and **License key**: in the Avalara portal under Settings > License and API keys. A new key ends the one
  before.
- **Company code**: of the company at Avalara whose sales these are.
- **Usual tax code**: the code of Avalara for what has no tax class in wsctl, such as `SW050400` for web hosting. Domain
  names are `SW050300`, and SSL certificates `SS048000`.
- **Test environment**: `sandbox-rest.avatax.com`, which has an account and keys of its own.

At Avalara, enter the states in which you have to collect sales tax. In the others the tax is zero.

## What it is asked

Each invoice and debit note is asked about before it is written, and so is what somebody looks at before they order it. Avalara
answers with the tax, which is charged as it is, and keeps nothing of the question (a `SalesOrder`). No rate is asked for, kept
or used. Look up in your contract what such a question costs.

wsctl is not certified by Avalara.

## What it is told

Every invoice once it is paid, with the tax that was charged, and every credit note for it, taxed as on the day of
the invoice. Avalara keeps beside it what it would have charged. The names of customers are not sent, only the address
that decides the tax and the ID of the account. Fees that are no share of the price, such as one for each delivery, are
not charged.
