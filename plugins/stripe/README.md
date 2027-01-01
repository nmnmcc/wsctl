# @nmnmcc/wsctl-stripe

Customers pay through Stripe by card, bank account or any other way that you switch on there: in a form of Stripe on
the pages of wsctl if you give a publishable key, otherwise on a page of Stripe. If you choose to keep payment methods,
the cards and bank accounts that customers pay with stay at Stripe, and renewals are charged to them. Refunds go back
through Stripe, and wsctl hears when one fails later. Disputes are answered or given up from wsctl, with evidence.

## Settings

- **Keep payment methods for renewals**: cards, SEPA and US bank accounts that customers pay with are kept at Stripe,
  and their renewals are then charged automatically.
- **Publishable key**: in the Stripe Dashboard under Developers > API keys, beginning with `pk_`. With it, customers pay in
  a form of Stripe on your pages, also right at the checkout; without it, on a page of Stripe.
- **Restricted key**: made in the same place with the permissions that [the guide](../../docs/integrations.md#permissions-at-stripe)
  lists, beginning with `rk_`. A key that can do everything, which begins with `sk_`, is not taken, as Stripe does not
  allow programs of others to ask for one.
- **Webhook signing secret**: of the webhook endpoint below, beginning with `whsec_`.

## At Stripe

Create a webhook endpoint in the Stripe Dashboard (Developers > Webhooks) with the address
`<site>/api/gateways/stripe/notifications` and these events:

`checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
`payment_intent.processing`, `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`,
`refund.created`, `refund.updated`, `refund.failed`, `setup_intent.succeeded`, `payment_method.automatically_updated`,
`mandate.updated`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`,
`charge.dispute.funds_withdrawn`, `charge.dispute.funds_reinstated`.

Then copy its signing secret into the settings. The version of the API that the endpoint is set to does not matter, as
wsctl asks Stripe about everything that it is told of. Switch on in Stripe the ways to pay that you want to offer.

## Stripe Tax

Computes the sales tax of each document for an address in the United States, whatever your customers pay through. It is a
connection of its own among the services for sales taxes, with one setting:

- **Restricted key**: one that can read the tax settings, and write tax calculations and transactions.

At Stripe, switch on Stripe Tax, enter the address of your company, the usual tax code (web hosting is `txcd_10701100`)
and each state in which you have to collect sales tax. In the others the tax is zero.

Stripe is asked about each invoice and debit note before it is written, and about what somebody looks at before they order
it. Its amounts are charged as they are, and no rate is kept. Each of these is a calculation, for which Stripe may want
something: look up its prices.

It is told of every invoice once it is paid, and of every credit note for it. As long as it remembers its calculation for the
invoice, which is 90 days, it writes that down. Afterwards, and for an invoice whose tax it has not calculated, it calculates
anew, for the day of the invoice, or for thirty days ago if that is longer. Then its figure can be another than the one on the
invoice. wsctl shows both.

wsctl is not certified by Stripe.
