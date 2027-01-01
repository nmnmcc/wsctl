# @nmnmcc/wsctl-mautic

Keeps whoever wants news from you in a segment of [Mautic](https://mautic.org), which you run yourself, and ends their consent in wsctl
when they unsubscribe there.

## Settings

- **Address**: where you open Mautic, such as `https://mautic.example.com`. For a server in your own network, name the network in
  `WSCTL_REACHABLE_NETWORKS`.
- **Username** and **Password**: of a user for wsctl alone. Its role needs access to the API, everything for contacts, to view the segments
  of others, and everything for custom fields.
- **Segment ID**: the number in the list of segments. Take a segment without filters, as Mautic adds to one with filters whoever they fit.

In Mautic, switch on the API and its basic authentication under "Configuration" and "API Settings", and clear the cache.

## What it writes there

- Fields of its own: `wsctl_name`, `wsctl_company`, `wsctl_language`, `wsctl_country`, `wsctl_group`, `wsctl_orders`, `wsctl_last_order`,
  `wsctl_since`, `wsctl_paid` and `wsctl_currency`. It makes those that Mautic lacks. Your own fields stay as they are.
- A tag for each product that somebody has. It takes off only tags that it has given.

## What counts as leaving

An unsubscription from your emails, which Mautic calls "Do not contact", whether the contact did that or your staff. So does
being taken out of the segment, on the page with their preferences or by your staff. An email that came back does not.
