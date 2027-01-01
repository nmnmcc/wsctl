# @nmnmcc/wsctl-brevo

Keeps whoever wants news from you on a list of [Brevo](https://www.brevo.com), and ends their consent in wsctl when they
unsubscribe there.

## Settings

- **API key**: from Brevo, under "Settings" and "SMTP & API". It begins with `xkeysib-`.
- **List ID**: the number that stands after `#` beside the name of the list, under "Contacts" and "Lists".

If Brevo lets a key in only from known IP addresses, add that of your server there.

## What it writes there

Attributes of its own: `WS_NAME`, `WS_COMPANY`, `WS_LANGUAGE`, `WS_COUNTRY`, `WS_GROUP`, `WS_PRODUCTS` (their names with commas between
them), `WS_ORDERS`, `WS_LAST_ORDER`, `WS_CUSTOMER_SINCE`, `WS_PAID` and `WS_CURRENCY`. It makes those that your account lacks. Your own attributes
and other lists stay as they are.

## What Brevo does in its own way

Whoever unsubscribes from an email gets no more campaigns of any list, which Brevo calls "blocklisted". If they agree again in
wsctl, they get those of all lists again on which they still are.
