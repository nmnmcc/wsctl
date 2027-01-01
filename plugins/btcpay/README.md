# @nmnmcc/wsctl-btcpay

Customers pay in Bitcoin, over Lightning, or in what else your [BTCPay Server](https://btcpayserver.org) takes, on its page. The money goes to
your own wallet. It needs BTCPay Server 2.4 or later.

An invoice of BTCPay Server is in the currency of the invoice in wsctl. Every payment is booked by itself once it is settled, with what
it was worth at the rate of that invoice, so what comes in part or too much is booked as it came. What has too few confirmations is
pending.

The rate holds until the invoice expires, which the store sets. What comes after that is booked with what it is worth then, so
nobody gains by waiting for another rate. If the key may not see the rates of the store, or no exchange answers it, wsctl does not
book such a payment. It is under **Operations → Status → Health**, and you record it with what it was worth and its reference.

## Settings

- **Address**: where customers open BTCPay Server, with https, such as `https://btcpay.example.com`. It makes the links to its pages from
  this address.
- **Store ID**: in the store, under Settings > General.
- **API key**: made under Account > API Keys, for this store only, with the permissions below.
- **Webhook signing secret**: the secret of the webhook below. wsctl can make the webhook and fill this in.

| Permission                                                         | What for                                                            |
| ------------------------------------------------------------------ | ------------------------------------------------------------------- |
| Create an invoice (`btcpay.store.cancreateinvoice`)                | To pay                                                              |
| View invoices (`btcpay.store.canviewinvoices`)                     | To see what has come                                                |
| Modify stores webhooks (`btcpay.store.webhooks.canmodifywebhooks`) | Only if wsctl is to make the webhook. You can take it away after it |
| View your stores (`btcpay.store.canviewstoresettings`)             | To value what comes too late, and to show the name of the store     |

No permission that moves money is needed.

## The webhook

Without the permission for it, make the webhook yourself, in the store under Settings > Webhooks, with the address
`<site>/api/gateways/btcpay/notifications`, automatic redelivery, and these events: "Invoice - Received Payment",
"Invoice - Payment Settled", "Invoice - Is Settled", "Invoice - Expired" and "Invoice - Became Invalid". Copy its secret into **Webhook signing secret**.

If BTCPay Server reaches wsctl at an address of a private network, allow that address with its option `ssrfexceptions`.

## What to know

- An invoice that you mark as settled at BTCPay Server brings no money into wsctl. Enter such a payment in wsctl.
- Refunds are made at BTCPay Server, where the customer has to claim them with a link. Note them in wsctl.
- A tolerance for payments that is set in the store does not count for invoices of wsctl: whoever pays less owes the rest.
- A network fee that BTCPay Server adds to what a customer pays is not booked.
- BTCPay Server rounds some currencies, such as ARS and COP, to whole numbers. An invoice with cents in one of them cannot be paid with it.
- While BTCPay Server is off, it can miss what comes for an invoice that expired more than a day ago. The store says how long it watches.
