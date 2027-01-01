# @nmnmcc/wsctl-square

Customers pay on a checkout page of Square, by card or with what else is switched on there, such as Apple Pay, Google
Pay, Cash App Pay or Afterpay. With kept payment methods, a card with which a customer pays is kept at Square if they
agree to it, and renewals are charged from it. Square keeps no card of a wallet, and a card cannot be kept without
paying. Refunds go through Square, which tells wsctl when one is made or has failed. Disputes are answered or given up
in wsctl. What Square pays out to the bank is listed with the payments in it.

The plugin follows the documentation of Square. It has not been tried with an account there. It is not made or endorsed
by Square.

## Settings

- **Test environment**: uses the sandbox, connect.squareupsandbox.com, which has an access token of its own.
- **Access token**: in the Developer Console of Square, where you create an application for wsctl and find the token
  under Credentials. wsctl never asks for your password at Square.
- **Currency**: that of your location. Square takes only the currency of the country in which your account is. Invoices
  in another one are paid this way only if the way to pay converts them.
- **Location ID**: where the payments are counted, if your account has several locations. The Developer Console lists
  them under Locations. Left empty, it is the main one.
- **Keep payment methods for renewals**: lets customers have their card kept, and charges renewals from it.
- **Webhook signature key**: leave it empty, and wsctl has Square send its notifications by itself.

## At Square

Activate the account for card payments. The ways to pay beside cards are switched on in the Square Dashboard, in the
settings for online checkout. wsctl leaves out bank transfers (ACH), as Square does not tell programs of one that the
bank takes back.

To set up the notifications yourself, add a webhook subscription to the application in the Developer Console, with the
address `<site>/api/gateways/square/notifications` and these events, and enter its signature key in wsctl:

```text
payment.created
payment.updated
refund.created
refund.updated
dispute.created
dispute.state.updated
card.automatically_updated
card.updated
card.disabled
card.forgotten
```

A notification only names what has changed, and wsctl asks Square how it stands.

Once wsctl has sent evidence for a dispute, you can no longer act on that dispute in the Square Dashboard. Square pays
back a payment for one year at most, and in no more than 20 parts. It keeps its fees when a payment is paid back.
