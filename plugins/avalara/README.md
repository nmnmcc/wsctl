# @nmnmcc/wsctl-avalara

Knows the sales tax of each address in the United States through Avalara AvaTax, by what is sold, and is told of every
sale for the returns.

## Settings

- **Account ID** and **License key**: in the Avalara portal under Settings > License and API keys. A new key ends the one
  before.
- **Company code**: of the company at Avalara whose sales these are.
- **Usual tax code**: the code of Avalara for what has no tax class in wsctl, such as `SW050400` for web hosting. Domain
  names are `SW050300`, and SSL certificates `SS048000`.
- **Test environment**: `sandbox-rest.avatax.com`, which has an account and keys of its own.

At Avalara, enter the states in which you have to collect sales tax. In the others the rate is zero.

## What it is told

Every invoice once it is paid, with the tax that wsctl has charged, and every credit note for it, taxed as on the day of
the invoice. Avalara keeps beside it what it would have charged. The names of customers are not sent, only the address
that decides the tax and the ID of the account. Fees that are no share of the price, such as one for each delivery, are
not charged.

Avalara wants of the programs that it certifies that they do not calculate a tax from its rates. wsctl is not certified,
and does calculate it, from rates that are no older than a month.
