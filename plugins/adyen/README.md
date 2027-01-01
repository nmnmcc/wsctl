# @nmnmcc/wsctl-adyen

Customers pay on a page of Adyen, in any way that is switched on for the merchant account. With kept payment methods,
what a customer pays with becomes a token at Adyen, and renewals are charged to it without the customer; a card can also
be kept without paying, which Adyen checks with an authorisation of nothing. Refunds go through Adyen, which tells
wsctl when it has sent them, and when one failed after all. Disputes are followed from the first question of the bank to
the end, and can be given up from wsctl.

The plugin was made from Adyen's documentation, and was never tried with the real service. Try it with a test account
before customers pay with it.

## Settings

- **Merchant account**: the code of the merchant account, such as `ExampleHostingECOM`, and not that of the company.
- **Prefix of the live addresses**: in the live Customer Area under Developers › API URLs, such as
  `1797a841fbb37ca7-ExampleHosting`. Without it, wsctl speaks with the test environment, where payments are only tried.
- **ID of the payment page's theme**: only for a theme that is not the default one.
- **Keep payment methods for renewals**: whether Adyen keeps what customers pay with.
- **API key**: of a web service user in the Customer Area under Developers › API credentials. The two environments have
  keys of their own.
- **HMAC key of the webhook**: may be left empty, for wsctl to make the webhook. Two keys have a space between them.

## At Adyen

- **Roles of the API key**: the one for Checkout web services, which it has from the start. _Merchant Recurring_ and
  _API tokenise payment details_ are for kept payment methods, and _API dispute management_ for giving up a dispute.
  _Management API—Account read_ lets wsctl look whether payments are captured, and _Management API—Webhooks read and
  write_ lets it make the webhook.
- **Capture**: must happen by itself, at once or after some days. wsctl counts a payment as paid once it is authorised,
  and refuses a merchant account that captures by hand, if the key may see that. A capture that fails is a dispute that
  is lost at once.
- **Theme**: Adyen shows its page only with a theme. Make one under Payment link themes, and set it as the default.
- **Ways to pay**: switch on those that customers may use, in the currencies in which you bill.

## Webhooks

Nothing is booked without the standard webhook, so the site must be reachable from the internet. If the HMAC key is
empty, wsctl makes the webhook as soon as the settings are saved, and deletes others that send to the same address.

To make it by hand, add a _Standard webhook_ under Developers › Webhooks:

- The address is `<site>/api/gateways/adyen/notifications`, and the method JSON.
- The events are `AUTHORISATION`, `CANCELLATION`, `CANCEL_OR_REFUND`, `CAPTURE`, `CAPTURE_FAILED`, `REFUND`,
  `REFUND_FAILED`, `REFUNDED_REVERSED`, and all those of disputes.
- Generate an HMAC key, and enter it in wsctl.
- Under the additional settings, have it include the original reference for reversed chargebacks. Otherwise wsctl knows
  the payment of such a notification only if it was told of the dispute before.

Adyen tells of changes to kept cards, such as a new number or date of expiry, by a second webhook, _Recurring tokens life
cycle events_, which its API cannot make. It is optional. Add it by hand with the same address. Its HMAC key can be that
of the standard webhook, or is entered behind it with a space between them.

## What it does not do

- **Answer disputes**: Adyen wants a reason from a list of its own and the documents for it, which wsctl does not have.
  Answer in the Customer Area; wsctl follows what comes of it.
- **Fees, balance and payouts**: Adyen gives them only in reports. Payments and disputes are booked without their fees.
- **Ask about a payment**: Adyen's API cannot be asked about a payment whose customer did not come back. What a
  notification did not tell has to be looked up in the Customer Area.
- **Charge a saved card for a customer who is there**: the customer pays on Adyen's page, which offers the card and asks for
  its security code.
