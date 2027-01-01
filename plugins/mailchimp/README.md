# @nmnmcc/wsctl-mailchimp

Keeps whoever wants news from you in an audience of [Mailchimp](https://mailchimp.com), and ends their consent in wsctl when they
unsubscribe there.

## Settings

- **API key**: from Mailchimp, under "Profile", "Extras" and "API keys". It ends with the data center of the account, such as `-us6`.
- **Audience ID**: under "Audience", "Settings" and "Audience name and defaults". It is a word such as `a1b2c3d4e5`.

## What it writes there

- The language of each contact, and fields of its own: `WS_NAME`, `WS_COMPANY`, `WS_COUNTRY`, `WS_GROUP`, `WS_ORDERS`, `WS_LAST` (the day of the
  last order), `WS_SINCE`, `WS_PAID` and `WS_CURR` (the currency). It makes those that the audience lacks. Your own fields stay as they are.
- A tag for each product that somebody has. It takes off only tags that it has given.

## What Mailchimp does in its own way

- Whoever has unsubscribed there and agrees again in wsctl gets an email from Mailchimp, and is back once they have confirmed it.
- Whoever is no customer any more is deleted for good. Mailchimp takes such an address again only through one of its own forms, so
  somebody who comes back later with the same address is among those that it rejects.
- Contacts to whom emails could not be delivered are "cleaned" by Mailchimp and get none, while their consent in wsctl stays.
