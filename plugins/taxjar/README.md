# @nmnmcc/wsctl-taxjar

Computes the sales tax of each document for an address in the United States, by what is sold, and is told of every sale for
the returns.

## Settings

- **API token**: from <https://app.taxjar.com> under Account > TaxJar API. Of the plans of TaxJar, Professional is the
  first with an API.
- **Usual tax code**: the code of TaxJar for what has no tax class in wsctl, such as `30070` for software as a service.
  TaxJar has no code for web hosting or domain names. Without a code it takes everything for goods, which every state
  with a sales tax taxes in full.
- **Test environment**: `api.sandbox.taxjar.com`, which has a token of its own.

At TaxJar, enter the states in which you have to collect sales tax. In the others the tax is zero.

## What it is asked

Each invoice and debit note is asked about before it is written, and so is what somebody looks at before they order it. TaxJar
answers with the tax, which is charged as it is. No rate is asked for, kept or used, as its terms do not allow that. Each
of these is a call of the API, of which your plan has so many. Where your prices contain the tax, there are two: TaxJar only
knows taxes that come on top of a price.

It computes US dollars only. In any other currency the rate of your tax rule counts.

wsctl is not certified by TaxJar.

## What it is told

Every invoice once it is paid, as an order, and every credit note for it, as a refund. A sign in the number of a document
that TaxJar does not take is spelt: `INV/7` becomes `INV_2f7`. The names of customers are not sent, only the address that
decides the tax. Documents in another currency than the US dollar are not taken. They are among the failed jobs.
