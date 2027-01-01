# @nmnmcc/wsctl-listmonk

Keeps whoever wants news from you on a list of [listmonk](https://listmonk.app), which you run yourself, and ends their consent in wsctl
when they unsubscribe there. It needs listmonk 4 or later.

## Settings

- **Address**: where you open listmonk, such as `https://lists.example.com`. For a server in your own network, name the network in
  `WSCTL_REACHABLE_NETWORKS`.
- **API user** and **Token**: make a user of the type "API" under "Admin" and "Users". Its role needs `lists:get_all`, `lists:manage_all`,
  `subscribers:get_all` and `subscribers:manage`.
- **List ID**: the number at the end of the address when you open the list in listmonk.

## What it writes there

The name of each subscriber, and the attribute `wsctl` with `company`, `country`, `group`, `language`, `products`, `orders`, `last_order`,
`customer_since`, `paid` and `currency`. In a query for a campaign that is `subscribers.attribs->'wsctl'->>'group' = 'Agencies'`, for example.
Your own attributes and other lists stay as they are.

Whoever wsctl adds is confirmed already, also on a list with double opt-in, as they have agreed in wsctl. Somebody on the blocklist of listmonk
stays there, and is among those that it rejects.
