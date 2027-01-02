---
title: API
description: How a program works with wsctl over HTTP, with keys, calls to try with curl, errors, lists, amounts and limits.
order: 13
---

The pages of wsctl use an HTTP API that is open to your programs too. What you may do on the pages of the staff, a
program with your key can do as well. [The reference](https://nmnmcc.github.io/wsctl/docs/api/reference/) lists every
call: what it does, who may make it, an example of what it takes and answers, and the rules that can forbid it.
If you allow it, your customers have [keys of their own](#a-key-of-a-customer) for what they do in their accounts.

Your own installation describes itself at `/api/openapi.json`, in OpenAPI 3.1: every call has a name, a summary and an example
there, and every schema the name that it has in the source of wsctl. Where one of several things can stand, each is a schema of
its own, and the field `_tag` says which it is. Each call names the rules that can forbid it, under the status 409. A client of
all calls is large. `/api/openapi/staff.json` has only what a program can call with a key, and `/api/openapi/customers.json` what
customers and visitors call. What staff only do in person, such as making a key, is in neither. What customers only do in person is
there, as the pages of [a store of your own](own-store.md) call it, and each such call says that a program cannot.

Tools make clients from it. These were tried, and `ogen` for Go cannot read alternatives:

| Language   | Tool                                                                                      | What to know                                                                                                                                           |
| ---------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TypeScript | [The client of wsctl](#typescript)                                                        | It is made with wsctl and needs no tool                                                                                                                |
| TypeScript | [openapi-typescript](https://openapi-ts.dev) 7 with `openapi-fetch`                       | Types and a small client, under any license, for programs without Effect                                                                               |
| Python     | [openapi-python-client](https://github.com/openapi-generators/openapi-python-client) 0.30 | It leaves out the calls that answer with a file, and forgets to import `Unset` in the three `PUT` calls that take files. Add it there if you need them |
| PHP        | [A function of 25 lines](#php)                                                            | It needs no tool, and knows no types                                                                                                                   |
| Go         | [oapi-codegen](https://github.com/oapi-codegen/oapi-codegen) 2                            | Set `always-prefix-enum-values: true` below `compatibility`, or names of values clash with names of types                                              |

The description itself is free of any conditions, under [CC0](https://creativecommons.org/publicdomain/zero/1.0/): a
program that is made from it may have any license, also a closed one. wsctl and its own client stay under the AGPL. Without
an installation, take [the description of the website](https://nmnmcc.github.io/wsctl/docs/api/openapi.json).

Until version 1.0.0, calls may still change without notice.

## A key

A key belongs to an administrator. Sign in as the one for whom the program works, open **Personal API keys** in the menu of your
account, and press **New key**:

- **Validity** is 30, 90 or 365 days, or until you delete it. A program that is told `expired` needs a new one.
- **Permissions** takes [the same permissions as a role](security.md#roles), in the same table: a row for each part of wsctl, with
  boxes for **View**, **Change** and **Delete**, and beside them those for what goes further, such as **Refunds**. **Template** fills it in
  for what keys are often made for, such as **Accounting export**, **Prices for a website** or **Report events**, and you can change every box after that.
  **All permissions of the owner** follows your role. Choose only what the program needs: one that shows your products
  on a website needs **View** for the catalog, and no more. A key never may more than its owner may at the time.
- **Allowed networks** takes addresses or networks. Enter them if the program has a fixed place.

The key is shown once, with a call for curl that tries it, and the page tells when the first call has come, from where, and how
it was answered. wsctl keeps only a digest of the key, and its last four characters, by which you find it in the list.

A key that may only see changes nothing at all, not even what everybody may do for themselves, such as write a to-do.

The page of a key says when, from where and with which result it was last used, and how many calls came on each of the last 14 days,
with those that were refused and the time that an answer took on average. Its menu leads to what the program changed, as the log
names the key with all of that. Whoever manages the staff finds the keys of everybody under **Settings → API keys**, and can delete
them there.

A key is dead as soon as its time is over, you delete it, or its owner is **Locked**. A week before the time is over, its owner
gets a mail, and **Operations → Status → Health** says so until the key is replaced or deleted. A key cannot be changed or extended.
**Replace** on its page makes a new one with the same permissions, networks and validity, and the old one works on for 7 days, or as
long as you choose, but never beyond its own end. So the program does not stop while you give it the new key. If somebody else has
seen the old one, let it end at once. Two things a key can never do: change how its owner signs in, and make other keys.

```bash
export WSCTL=https://my.example.com
export KEY=…

curl "$WSCTL/api/staff/self" --header "Authorization: Bearer $KEY"
```

The answer says who you are and what you may do.

### What a key looks like

`wsctl_`, then 32 random bytes in Base64 for addresses, which are 43 characters, then six digits of a checksum. So a program
that looks for secrets in source code and logs knows a key for one:

```text
wsctl_[A-Za-z0-9_-]{43}[A-Za-z0-9]{6}
```

The checksum is the CRC-32 of the 43 characters, written in base 62 with the digits `0` to `9`, `A` to `Z` and `a` to `z`, and with
zeros in front. It tells a key from a text that only looks like one, without asking anybody. The keys in the reference
have a wrong one. Neither GitHub nor anybody else looks for keys of wsctl by itself yet: enter the pattern where yours takes some of
your own, such as under **Custom patterns** in the secret scanning of GitHub, or as a rule of Gitleaks. If a key was seen
where it does not belong, remove it at once.

## Calls

Below `WSCTL_URL`, everything for staff begins with `/api/staff`. Bodies are JSON and need the header
`Content-Type: application/json`, which curl sends with `--json`. A call that takes files takes a form: `input` is what it wants as
JSON, and `files` is there once for each file. Without files, send `{ "input": … }` as JSON.

Make a customer. The answer is the ID of the new record, as a string in JSON, which `jq` reads here. The account belongs to the
person with that address. Somebody new gets a mail with a link to choose a password.

```bash
CUSTOMER=$(curl --silent "$WSCTL/api/staff/customers" --header "Authorization: Bearer $KEY" --json '{
  "name": "Kim Lee", "company": "", "email": "kim@example.com",
  "address": null, "phone": null, "taxId": "",
  "language": "en", "timeZone": null, "currency": "EUR", "marketing": "none"
}' | jq --raw-output .)
```

One person can have several accounts. But an address that somebody signs in with already is more often a mistake, or a program that has run
twice. So the same call again is refused with the rule `address_known`, and its `unless` names the field that lets it through: with
`"isKnown": true` it makes a second account for the same person. With
`"isTold": false` nobody gets a mail about it. To look first, ask `GET /api/staff/customers?search=kim@example.com`. A program that may run
twice sends [a key](#trying-again) with the call, and is then answered the second time as it was the first time.

### Place an order

What a shop orders for a customer is what staff order on the phone. First ask what there is, at the prices of this customer:

```bash
PRODUCT=$(curl --silent "$WSCTL/api/staff/customers/$CUSTOMER/assortment" --header "Authorization: Bearer $KEY" |
  jq --raw-output '.products | map(select(.needsName and .payType == "recurring")) | first.id')
```

Each product has its `id`, the cycles that it has a price for in `offers`, and in `needsName` whether it is ordered for a domain. What
can be chosen for one, such as more disk space, is at `/assortment/$PRODUCT?cycle=monthly`.

A cart has `products` and `domains`. Everything has its usual value if you leave it out: one of a product, at the price of the catalog,
without options. Ask what it costs, which orders nothing:

```bash
CART='{ "products": [{ "productId": "'$PRODUCT'", "cycle": "monthly", "domain": "kim.example.com" }] }'

curl "$WSCTL/api/staff/customers/$CUSTOMER/order-quotes?language=en" --header "Authorization: Bearer $KEY" --json "$CART"
```

Then order it:

```bash
curl "$WSCTL/api/staff/customers/$CUSTOMER/orders" --header "Authorization: Bearer $KEY" --json '{
  "cart": '"$CART"', "isAccepted": true, "isConfirmed": true, "invoicing": { "_tag": "Sent" }
}'
```

The answer has the number of the order and its invoice. `isAccepted` says whether the order goes on by itself or waits for staff, and
`isConfirmed` whether the customer gets the mail that confirms it. With `invoicing` the invoice goes out by mail (`Sent`) or not
(`Silent`), or there is `None`, and what is ordered counts as paid until its first renewal. `Charged` pays the invoice at once with
the `payMethodId` of one of the `payMethods` that come with the products, and `refusal` in the answer says why, if that did not work.
The order is placed all the same. With `fees` a product costs what you
say, and with `reduction` something is taken off the whole.

### Write an invoice

Issue an invoice for this customer, who gets it by mail. The amounts of the lines are without tax, unless your [prices contain
it](billing.md#taxes): wsctl adds the tax to every line that is `taxable`. `services` and `domains` take the IDs of what is to be
renewed now, and `billables` those of [what waits to be invoiced](billing.md#work-by-the-hour-and-whatever-else-you-are-paid-for).

```bash
INVOICE=$(curl --silent "$WSCTL/api/staff/customers/$CUSTOMER/invoices" --header "Authorization: Bearer $KEY" --json '{
  "due": "2030-01-31", "notes": "", "isDraft": false, "notify": true,
  "services": [], "domains": [], "billables": [],
  "lines": [{ "description": "Consulting, 2 hours", "amount": 18000, "taxable": true, "taxClassId": null }]
}' | jq --raw-output .)
```

With `"isDraft": true` it can still change, and only staff see it until you call `POST /api/staff/invoices/$INVOICE/issue`.

Read it, and save it as PDF:

```bash
curl "$WSCTL/api/staff/invoices/$INVOICE" --header "Authorization: Bearer $KEY"
curl "$WSCTL/api/staff/invoices/$INVOICE/document" --header "Authorization: Bearer $KEY" --output invoice.pdf
```

Enter a bank transfer that has arrived. This one pays all that is left of the invoice, on the day on which it was issued:

```bash
PAYMENT=$(curl --silent "$WSCTL/api/staff/invoices/$INVOICE" --header "Authorization: Bearer $KEY" | jq '{
  gateway: "banktransfer", reference: "2030-01-14/0042", paidOn: .issuedOn,
  amount: .balance.amount, fee: 0, note: "", notify: true
}')

curl "$WSCTL/api/staff/invoices/$INVOICE/payments" --header "Authorization: Bearer $KEY" --json "$PAYMENT"
```

`paidOn` is a day in the time zone of the company. No payment is from a day that has not begun there.

With `notify`, the customer gets a mail about it. The answer is the ID of the payment. The same call at
`/payments/consequences` books nothing, and says what would come of it: whether the invoice is paid, which charge is
called off, and what becomes credit.

Or read what your bank tells, as CAMT.052, CAMT.053, CAMT.054 or MT940. A payment that is in several files is entered
once, and what your bank paid out is not kept. With `isAutomatic`, a payment whose text names unpaid invoices, whose payer
is their customer and whose amount is what is left of them pays them at once. All others wait at `/api/staff/bank-entries`:

```bash
curl "$WSCTL/api/staff/bank-statements" --header "Authorization: Bearer $KEY" \
  --form 'input={ "gateway": "banktransfer", "isAutomatic": true }' --form "file=@statement.xml"
```

Publish a [new version](content.md#versions-of-a-file) of a file that customers can download, such as at the end of a build. Its
ID stands in the address of its page:

```bash
curl "$WSCTL/api/staff/downloads/$DOWNLOAD/versions" --header "Authorization: Bearer $KEY" --form 'input={
  "number": "2.1", "publishedOn": "2026-12-29", "notes": { "en": "Starts faster." },
  "isAnnounced": true, "isReplacing": false, "url": null
}' --form "files=@tool.zip"
```

Take a report as a table:

```bash
curl "$WSCTL/api/staff/reports/income/file?from=2026-12-01&until=2026-12-31" \
  --header "Authorization: Bearer $KEY" --output income.csv
```

Calls that have nothing to tell answer with status 204 and no body. Every answer says `Cache-Control: no-store`, so that no
browser and no proxy on the way keeps what was meant for one reader. Only documents and files say something else.

## Values

- **Amounts** are whole numbers of the smallest unit of the currency: `18000` is 180.00 in euros and 18000 in yen. Where an
  answer has an amount by itself, it names the currency and its decimals too:

  ```json
  { "amount": 18000, "currency": { "code": "EUR", "decimals": 2 } }
  ```

- **Percentages** are thousandths of a percent: `19000` is 19 %.
- **Days** are written `2026-12-20` and are days in the time zone of the company. **Moments** are written in UTC, such as
  `2026-12-20T13:43:49.553Z`.
- **Texts in several languages** are objects with a field for each language, such as
  `{ "en": "Web hosting", "de": "Webhosting" }`.
- A field that can be empty has to be there all the same, as `""` or `null`. In the reference, those that can be left out have a `?`.
- What a call does not know, it refuses: a field, or a filter in the address. `errors` then names all that it knows. So a typo in a
  filter never answers with the records of everybody.
- What is read has more than can be saved at the same address, such as the ID and what has a call of its own. So to change a
  record, read it and send the fields that the call takes, [with the version](#change-only-what-you-have-read) that you have read.
  `errors` names each field that is too many.
- **Custom fields** are in `answers`, by their key: `{ "tax_office": "Berlin", "newsletter": true }`. Those that you leave out
  stay as they are. `GET /api/staff/customer-fields/asked` tells which there are.

## Lists and pagination

Long lists come in pages of 50, or of as many as `limit` says, up to 200. Most begin with the newest entry:

```json
{ "entries": [], "next": null }
```

`next` says where the next page begins, and is `null` on the last one. Put it into `before` to go on, and you have the whole list:

```bash
NEXT=
while [ "$NEXT" != null ]; do
  curl --silent --get "$WSCTL/api/staff/transactions" --header "Authorization: Bearer $KEY" \
    --data limit=200 ${NEXT:+--data-urlencode "before=$NEXT"} --output page.json
  jq --compact-output '.entries[]' page.json
  NEXT=$(jq --raw-output '.next' page.json)
done
```

The list of customers can be put in order: `?order=name` begins with A, and `?order=-name` with Z. The same goes for `owed`,
`lastSignIn` and `nextDue`, and in the list of invoices for `number`, `issuedOn`, `dueOn`, `total` and `balance`. There `next`
names the order as well.

Entries that are added meanwhile do not shift the pages. Most lists have filters, such as `?status=unpaid` for invoices and
`?search=` for customers. A `-` before a value asks for all others: `?status=-closed` has the customers whose account is not
closed. [The reference](https://nmnmcc.github.io/wsctl/docs/api/reference/) says of which filters that is true.

### What has changed

A program that keeps a copy, such as of the customers in a CRM or of the invoices in accounting, need not read everything again.
The lists of customers, invoices, transactions, services and domains take `changedSince`, a moment in
[ISO 8601](#values), and have only what is new since then or what the log says something of: an invoice that was paid, a service that was
suspended. Of customers, everything in their account counts.

```bash
SINCE=$(date --utc --date "1 day ago" +%FT%TZ)

curl --get "$WSCTL/api/staff/invoices" --header "Authorization: Bearer $KEY" \
  --data changedSince=$SINCE --data limit=200
```

Keep the moment at which you begin to ask, and take it next time, less a few minutes: something that takes long counts from its
beginning. So an entry may come twice, and none is left out. If **Settings → Data retention** has old entries of the log deleted, a moment
before the first that is left gives you everything. What was deleted is in no list. Only a [webhook](notifications.md#webhooks) tells of that.

`/api/staff/search?q=lovelace` looks in everything at once: customers, contacts, services, domains, invoices, orders, quotes,
tickets, projects, servers, payments, disputes, cards and errors of wsctl. It answers with the best of each kind, and only with kinds that the key may see. Every word has
to be in the record, capitals and accents do not matter, and one word must have at least three letters, or two in Chinese,
Japanese and Korean. `each` is how many of each kind are wanted, 20 if it is left out. A key that may see customers also finds what
they have by them. `/api/staff/search/list?q=lovelace` has the same in one list, in parts like any other, with the number of
results of each kind, and `kind=Invoice` takes one kind out of it.

### Report an event

A program can have wsctl note and pass on what happened elsewhere, such as what a monitoring has found or that a job of yours is
done:

```bash
curl "$WSCTL/api/staff/events" --header "Authorization: Bearer $KEY" --json '{
  "name": "Disk of web1 almost full",
  "text": "95 % of 2 TB are used.",
  "address": "https://monitoring.example.com/hosts/web1",
  "customerId": null
}'
```

`name` says in a few words what happened. `text` can say more, in up to 2,000 characters, and can be empty. `address` is a page about it, and
`customerId` is the ID of the customer whose account it is about. Both can be `null`. The answer has the ID of the entry in the log, which
`GET /api/staff/timeline/{id}` shows.

[Notifications](notifications.md) pass it on as the event **Event reported by a program**, which a program knows as `EventReported`, and
administrators get a [mail](mail.md#what-is-sent-and-to-whom) about it if they want to hear of **Events reported by programs**. Both
lead to `address`, or to wsctl without one. Customers never see it, also if it is about their account.

It needs the permission **Report events**, and no other. A key that has only this one sees nothing of wsctl, so it can lie on every server that
you watch. If a key like this is stolen, somebody can write into your log, in your mailbox and in your chat with it, and no more. wsctl
takes [120 events in an hour](security.md#limits) from all keys of an administrator together.

## Errors

An error has a status, and a body in JSON that says what is wrong and what helps:

```json
{ "_tag": "Refused", "rule": "account_closed", "message": "Account closed" }
```

`message` is for people. It is what the pages say in the same case, in the language that the header `Accept-Language` asks for.
Everything else is for your program, and is the same in every language.

| Status | Body                                              | Meaning                                                                                                           |
| ------ | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 400    | `{"detail": …, "errors": [ … ]}`                  | The request does not fit its schema. `errors` says [what is wrong](#what-does-not-fit)                            |
| 401    | `{"_tag": "Unauthorized", "why": …}`              | There is no valid key. `why` says [what is wrong with it](#no-valid-key)                                          |
| 403    | `{"_tag": "Forbidden", "why": …, "needs": [ … ]}` | You may not do this. `why` says [what is in the way](#not-allowed)                                                |
| 404    | `{"_tag": "NotFound"}`                            | There is no such record. `part` names the field that is about it, if it is not the address                        |
| 404    | `{"title": …, "detail": …}`                       | There is no such call                                                                                             |
| 405    | `{"title": …, "detail": …}`                       | The address is right, but the method is not. The header `Allow` has those that are                                |
| 409    | `{"_tag": "Refused", "rule": …}`                  | A rule forbids it. `rule` names it. The reference has those of each call, and what they say                       |
| 412    | `{"_tag": "Outdated"}`                            | Somebody else [was faster](#change-only-what-you-have-read)                                                       |
| 413    | `{"title": …}`                                    | The body has more than 2 MiB                                                                                      |
| 415    | `{"title": …, "detail": …}`                       | The body has another format than the call reads. The header `Accept` names the right one                          |
| 428    | `{"_tag": "Unproven", "puzzle": { … }}`           | You have no key, or sign in or make an account with one, and wsctl asks for [the solution of a puzzle](#a-puzzle) |
| 429    | `{"_tag": "TooMany", "until": …}`                 | You have tried this too often. See [Rate limits](#rate-limits)                                                    |
| 500    | `{"detail": …, "instance": …}`                    | wsctl has made a mistake. `instance` is the [code](#find-a-call-in-the-log) for the log                           |
| 503    | `{"title": …, "detail": …}`                       | The database is away. Nothing was done. Send it again after `Retry-After` seconds                                 |

The rules of a call are found in the source of wsctl, by all that the call can come to. So there can be one among them that is
only about a case that yours never is.

Bodies with a `title` are problem details after RFC 9457, with the type `application/problem+json`.

A body can name several records, and one of them may be gone or belong to somebody else. Then `part` says where the body has its ID, such as
`services.0`. The rule `reference_missing` has it too.

Some rules only make sure that something is meant. Their `unless` names a field: send the same again with `true` in it, and it is done.

### What does not fit

`errors` names each place that does not fit, by its `path`, and says what belongs there:

```json
{
  "title": "Bad Request",
  "detail": "The request does not fit its schema. payload.events.0: Expected one of 459 names, which the reference has. Did you mean InvoicePaid?",
  "errors": [
    {
      "path": ["payload", "events", 0],
      "message": "Expected one of 459 names, which the reference has. Did you mean InvoicePaid?"
    }
  ]
}
```

What is missing, unknown or of the wrong kind comes first. What can only be judged once all that is right, such as a phone number, which
depends on the country, or a day that has to be after another, can come when you send it again.

### A name that is not known

Some fields have names that no schema can list, because a plugin, a panel or you yourself have made them: the settings of a module, those of a product at its
panel, and the answers to custom fields. A name that is not known there is refused with the rule `field_unknown`, and nothing is saved. `part` says where it
stands, and `known` has the names that are right:

```json
{
  "_tag": "Refused",
  "rule": "field_unknown",
  "detail": "pakcage",
  "part": "delivery.plan.settings.pakcage",
  "known": ["package", "ip"],
  "message": "Unknown field (pakcage)"
}
```

You can also read the names before: `GET /api/staff/panels` has what a product tells each panel, and `GET /api/staff/gateways` the settings of each payment
provider, both as `fields` with what each takes.

### No valid key

| `why`               | What is wrong                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `no_key`            | There is no header `Authorization: Bearer …`. A key in another header, or without `Bearer`, is not seen      |
| `unknown`           | The key was removed, or belongs to another wsctl                                                             |
| `malformed`         | It is no key of wsctl, or a part of it is missing or wrong. Copy it again as a whole                         |
| `expired`           | The time of the key is over. Make a new one                                                                  |
| `other_side`        | The key of an administrator is for calls that begin with `/api/staff`, and that of a customer for all others |
| `customer_keys_off` | You have switched the keys of customers off                                                                  |
| `not_for_keys`      | The call takes somebody who has signed in, and no program                                                    |

### Not allowed

| `why`         | What is in the way                                                                                                                                         |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `permission`  | You do not have a permission. `needs` names it as [the roles](security.md#roles) do, such as `catalog.change`                                              |
| `network`     | The key works in other networks only                                                                                                                       |
| `read_only`   | The key may only see, and the call changes something. It takes a key with one permission that goes further, or that of a customer with **Read and change** |
| `blocked`     | [Nobody](security.md#block-list) in your network gets an answer                                                                                            |
| `in_person`   | Only a person can do this for themselves, never a program                                                                                                  |
| `owner`       | Only the owner of the account can do this                                                                                                                  |
| `second_step` | The person has to set up a second step for signing in first                                                                                                |
| `other_site`  | The header `Origin` [is missing](#as-a-customer), or names another website                                                                                 |

### Find a call in the log

Every answer has the header `traceparent`, as the W3C describes it:

```http
traceparent: 00-4f2a1b3c5d6e7f8091a2b3c4d5e6f708-00f067aa0ba902b7-01
```

If something goes wrong in wsctl itself, the first eight characters of the long number are the code that people see and that a
program finds in `instance`. The search of the staff finds the call by it, and the [log](operating.md#watching-it) has the cause
in a line with `code=4f2a1b3c`.

A call that sends the header `traceparent` itself becomes a part of the trace that it names. So whoever collects traces sees what
your program and wsctl did for each other in one place.

## Trying again

If an answer gets lost, you do not know whether the call was done. So give every call that makes something, which are those with
`POST`, a key of its own in the header `Idempotency-Key`. Other calls that change something take one too. If there is no answer, send the same call with the same key again. wsctl
does it once and answers both alike:

```bash
curl "$WSCTL/api/staff/customers/$CUSTOMER/invoices" --header "Authorization: Bearer $KEY" \
  --header "Idempotency-Key: order-1024" --json '{
    "due": "2030-01-31", "notes": "", "isDraft": false, "notify": true,
    "services": [], "domains": [], "billables": [],
    "lines": [{ "description": "Order 1024 in the shop", "amount": 2500, "taxable": true, "taxClassId": null }]
  }'
```

- A key has up to 255 characters without spaces. With quotation marks around it, it is the same key. Take something random such as a UUID, or something that belongs to what you do,
  such as the number of the order in your shop.
- wsctl keeps the answer for a day at least. One that comes again has the header `Idempotent-Replayed: true`.
- What came first may still be running. The second call waits up to ten seconds for its answer, and then is refused with the rule
  `in_progress`. If that stays so for longer than the call can take, wsctl was stopped in the middle of it. Look whether it was
  done before you take another key.
- A call that was refused before it changed anything is not kept. Mend what was wrong and send it with the same key.
- A key that comes with another address or another body is a mistake of your program, and gets status 422. The files of a form are
  not compared.
- Keys are your own: nobody else sees your answers with them. So they need a key of the API or a session. Whoever has neither
  gets status 400.

`GET`, `PUT`, `PATCH` and `DELETE` need no such key without a [version](#change-only-what-you-have-read), as doing them twice changes no
more than doing them once.

## Change only what you have read

A `PUT` replaces a whole record. If somebody else has changed it since your program has read it, that would be undone, such as a
new price by a program that only mends a description. So every answer in JSON has its version in the header `ETag`, and `PUT`,
`PATCH` and `DELETE` take it in the header `If-Match`:

```bash
VERSION=$(curl --silent "$WSCTL/api/staff/customer-groups/$GROUP" --header "Authorization: Bearer $KEY" \
  --output group.json --write-out '%header{etag}')

jq 'del(.id, .customers, .extensions, .createdAt) + { name: "Partners", tellsCustomers: false }' group.json |
  curl --request PUT "$WSCTL/api/staff/customer-groups/$GROUP" --header "Authorization: Bearer $KEY" \
    --header "If-Match: $VERSION" --json @-
```

If it is no longer as you have read it, nothing is changed and the answer has the status 412. Read it again, and make your change
to what is there now. Without the header, the last one wins.

The version is that of everything that your answer shows. A call without a `GET` of its own takes that of the record above it, such as
`/products/{id}` for `/products/{id}/status`. [The reference](https://nmnmcc.github.io/wsctl/docs/api/reference/) names it for each call.
A few calls have none, such as those that change several entries of a long list. They answer 400 to the header, and never leave it
unnoticed. Send an [`Idempotency-Key`](#trying-again) with the version, or a call that you send again meets the change that it has made itself.

## Rate limits

There is no limit on calls as such. What is [limited on the pages](security.md#limits) is limited here too. Whoever tries it too
often gets an answer with status 429, which says when it goes on:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 87
RateLimit-Policy: "order";q=30;w=3600
RateLimit: "order";a=0;w=87
Content-Type: application/json

{
  "_tag": "TooMany", "policy": "order", "limit": 30, "seconds": 3600, "until": "2026-12-20T13:45:16.553Z",
  "message": "Too many attempts; possible again at 14:46"
}
```

Wait for as many seconds as `Retry-After` has. The other two headers are those of
[a draft of the IETF](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/): this may be done 30 times in 3600
seconds, and there is another try in 87. Tries come back one by one, not all at once.

A body can have 2 MiB, apart from attachments and the files of [an import](moving-in.md#by-a-program).

To learn of changes, let wsctl [tell your program](notifications.md#webhooks) of them, or [ask for them](#what-has-changed).

## TypeScript

The package `@nmnmcc/wsctl-client` has every call with its types, and is made with [Effect](https://effect.website) as wsctl
itself is. What stands above about trying again and about limits, it does by itself. A call is named after its group and
itself in the reference, such as **Add invoice** under **Billing**:

```ts
import { Client } from "@nmnmcc/wsctl-client";
import { Amount, CalendarDate, type CustomerId } from "@nmnmcc/wsctl-client/values";
import { Config, Effect } from "effect";

/** Writes the invoice for an order in your shop. */
export const bill = Effect.fn(function* (customer: CustomerId, order: number) {
  const wsctl = yield* Client.make({ url: yield* Config.URL("WSCTL_URL"), key: yield* Config.Redacted("WSCTL_KEY") });
  const payload = {
    lines: [{ description: "Consulting, 2 hours", amount: Amount.make(18000), taxable: true, taxClassId: null }],
    services: [],
    domains: [],
    billables: [],
    due: CalendarDate.make("2027-01-31"),
    notes: "",
    isDraft: false,
    notify: true,
  };
  return yield* wsctl.staffBilling
    .addInvoice({ params: { id: customer }, payload })
    .pipe(Client.once(`order-${order}`));
});
```

A program of a customer gives `accountKey` instead of `key`, and calls what is for customers, such as `wsctl.billing.invoices`. With
both, each part of wsctl is shown the one that is for it.

`Client.once` gives the call [a key](#trying-again) that you can tell again. So if your program is stopped before it has the
answer, it can begin from the start, and there is one invoice for the order.

`Client.unlessChangedSince` changes [only what your program has read](#change-only-what-you-have-read), and fails with `Outdated`
otherwise. It takes the answer that a call gives beside its value:

```ts
import { Client } from "@nmnmcc/wsctl-client";
import type { CustomerGroupId } from "@nmnmcc/wsctl-client/values";
import { Effect, Struct } from "effect";

/** Gives a group of customers another name. */
export const rename = Effect.fn(function* (wsctl: Client.Client, id: CustomerGroupId, name: string) {
  const [group, answer] = yield* wsctl.customers.getGroup({ params: { id }, responseMode: "decoded-and-response" });
  const terms = Struct.omit(group, ["id", "customers", "extensions", "createdAt"]);
  yield* wsctl.customers
    .editGroup({ params: { id }, payload: { ...terms, name, tellsCustomers: false } })
    .pipe(Client.unlessChangedSince(answer));
});
```

What the reference marks with a `?` can be left out here too, wherever it stands. The reference shows the JSON of a call, and in
TypeScript some of it is a value with parts: an `order` that is `-total` there is `{ by: "total", isDescending: true }`, a moment is a
`DateTime`, and `before` takes what `next` was. The types say so where you write it.

`Client.part` reads [a list](#lists-and-pagination) part by part for `Stream.paginate`, until there is no more:

```ts
import { Client } from "@nmnmcc/wsctl-client";
import type { StaffInvoiceFilter } from "@nmnmcc/wsctl-client/domain/Invoices";
import { Effect, Stream } from "effect";

/** All invoices that are not paid, those over the most first. */
export const unpaid = (wsctl: Client.Client) =>
  Stream.paginate({}, (from: Pick<StaffInvoiceFilter, "before">) =>
    Effect.map(
      wsctl.staffBilling.invoices({
        query: { status: "unpaid", order: { by: "total", isDescending: true }, ...from },
      }),
      Client.part,
    ),
  );
```

`@nmnmcc/wsctl-client/values` has all kinds of values that calls take, such as `Email`, `HostName` and `CurrencyCode`. A text becomes
one with `Email.make("kim@example.com")`. What goes wrong names the call and the line of your program that made it. Calls that
take files take `{ input }` without any, and what `Client.form` makes with some, as [the README of the
package](https://github.com/nmnmcc/wsctl/blob/main/packages/client/README.md#files) shows.

Each release of wsctl has the package as a file that npm takes, together with Effect. It is not in the registry of npm:

```bash
npm install https://github.com/nmnmcc/wsctl/releases/download/v0.1.0/nmnmcc-wsctl-client-0.1.0.tgz effect
```

Until version 0.1.0 is released, `pnpm --dir packages/client pack` makes that file in a copy of the source.

## PHP

PHP has all that a call needs, if its extension `curl` is there. This function makes any call of the reference:

```php
<?php

/** Makes a call, and answers with what wsctl answers. */
function wsctl(string $method, string $path, ?array $body = null, ?string $once = null): mixed
{
    $headers = ['Authorization: Bearer ' . getenv('KEY')];
    $call = curl_init(getenv('WSCTL') . $path);
    curl_setopt_array($call, [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30]);
    if ($body !== null) {
        curl_setopt($call, CURLOPT_POSTFIELDS, json_encode($body, JSON_THROW_ON_ERROR));
        $headers[] = 'Content-Type: application/json';
    }
    if ($once !== null) {
        $headers[] = "Idempotency-Key: $once";
    }
    curl_setopt($call, CURLOPT_HTTPHEADER, $headers);

    $answer = curl_exec($call);
    if ($answer === false) {
        throw new RuntimeException('No answer: ' . curl_error($call));
    }
    $status = curl_getinfo($call, CURLINFO_RESPONSE_CODE);
    if ($status >= 400) {
        throw new RuntimeException("$method $path: $answer", $status);
    }
    return $answer === '' ? null : json_decode($answer, true, flags: JSON_THROW_ON_ERROR);
}
```

With it, a shop makes a customer and writes the invoice for an order. If the script is stopped and begins from the start, the
last argument sees to it that both are [there once](#trying-again):

```php
$customer = wsctl('POST', '/api/staff/customers', [
    'name' => 'Kim Lee', 'company' => '', 'email' => 'kim@example.com',
    'address' => null, 'phone' => null, 'taxId' => '',
    'language' => 'en', 'timeZone' => null, 'currency' => 'EUR', 'marketing' => 'none',
], once: 'customer-1024');

wsctl('POST', "/api/staff/customers/$customer/invoices", [
    'due' => '2030-01-31', 'notes' => '', 'isDraft' => false, 'notify' => true,
    'services' => [], 'domains' => [], 'billables' => [],
    'lines' => [['description' => 'Order 1024 in the shop', 'amount' => 2500, 'taxable' => true, 'taxClassId' => null]],
], once: 'order-1024');
```

A list in PHP that is empty becomes `[]`. Where a call takes an object without anything in it, write `new stdClass()`.

## A puzzle

A few calls are open to everybody and still make something, such as a ticket of somebody without an account. wsctl
[asks strangers for some work](security.md#people-and-programs) first, so that nobody makes them by the thousand:

```json
{ "_tag": "Unproven", "puzzle": { "_tag": "Work", "challenge": "…", "bits": 16 } }
```

Find a number for which the digest of the challenge, a dot and the number begins with so many zero bits. Then make the same call
again, with what you have found in the header `wsctl-captcha`. It is good for one call, for ten minutes.

```ts
import { createHash } from "node:crypto";

export const solve = ({ bits, challenge }: { bits: number; challenge: string }): string => {
  for (let number = 0; ; number += 1) {
    const solution = `${challenge}.${number}`;
    if (createHash("sha256").update(solution).digest().readUInt32BE() >>> (32 - bits) === 0) return solution;
  }
};
```

The package for TypeScript does that by itself. If the operator has another service check who is a person, the puzzle has the `_tag`
`Widget`, and only a person can solve it. Then the header takes its `challenge`, a dot and the token that the widget of the service gives.

## As a customer

What customers do on their pages, such as placing an order, is another part of the API, below `/api` without `staff`. Their own
programs make these calls with a key, and yours with the session of a customer.

### A key of a customer

Switch on **Allow customers API keys** under **Sign-in and security** in the settings, and publish the change. From then on
customers find **API keys** in the menu of their account, where they make a key as you do:

- **Permissions** are [those of a member](security.md#people-and-accounts), without the one for members and contacts.
- **Access** is **Read only** or **Read and change**. With the first, a program can read the invoices and not pay them.
- **Validity** and **Allowed networks** are those of [your keys](#a-key).

Their pages lead to `/api/openapi/customers.json`, from which programs make a client. They lead to no other website, so nobody is
sent to [the reference](https://nmnmcc.github.io/wsctl/docs/api/reference/), which has the same calls for people under **Customers and visitors**. Name it
in a help article if your customers write programs.

With such a key in `CUSTOMER_KEY`:

```bash
curl "$WSCTL/api/invoices?status=unpaid" --header "Authorization: Bearer $CUSTOMER_KEY"
```

`/api/account/session` tells a program whose account it is in, and what it may do. What stands here about values, lists, errors and
[trying again](#trying-again) holds for these calls as well. What everybody can call, such as the
store, answers a program that shows its key with the prices of its account.

A key belongs to whoever made it. It never may more than they may in the account at the time, and a key of a
member who gets to one website gets no further either. It does nothing while they do not get in themselves, and works again once they
do. Each member sees and replaces the keys that they have made. The owner, and whoever may change the members, see those of
everybody in the account and can delete them. Staff find them in the profile of the customer, and can delete them too. If you switch the setting off, no such key works, and
none is lost.

Some things take a person who has signed in, whatever a key may do: everything about members, contacts, keys and the owner, how
somebody signs in, closing the account, and the password and the screen of a server. An order needs the terms of service
that the customer accepts with it, as on the pages: `acceptedTerms` is the `id` of what `/api/store/rules` has as `terms`.

The log of the account names the key with all that its program did. A week before a key ends, whoever made it gets a mail.

### With the session of a customer

A program of the staff whose key may act as a
customer can begin a session, and is then [in the account](security.md#staff-in-the-account-of-a-customer) for as many `minutes` as it
says, at most 480. With `mayChange` it needs a `reason`, which the customer reads. `as` is the ID of a member to be there as that one, or
`null` for the owner:

```bash
curl --silent --cookie-jar session --request POST "$WSCTL/api/staff/customers/$CUSTOMER/session" \
  --header "Authorization: Bearer $KEY" \
  --json '{ "as": null, "mayChange": true, "minutes": 60, "reason": "Orders from the shop" }'

curl --cookie session "$WSCTL/api/services"
```

Requests that change something with a session also need the header `Origin` with the scheme and host of `WSCTL_URL`, as
browsers send it. They are refused with 403 otherwise.

What is for the customer alone, such as a new member and all that a person has to [confirm
first](security.md#before-what-weighs-much), answers such a session with 403 and `{"_tag": "Forbidden", "why": "in_person"}`. The
calls for staff do much of that with the key alone.

The session ends once the minutes are over, and when the key does. It works only in the networks of the key, and only as long
as the key may act as a customer. The log names the administrator whose key it was.

A website of yours can do without a program: its pages sign customers in themselves, and order and pay for them. The guide about [a
store of your own](own-store.md) says how, and has one to copy.

## Lead someone in from a portal

If people sign in at a portal of yours already, it can bring them to a page of wsctl without a second password. Switch
on **Sign-in links for customers** under **Sign-in and security** in the settings, and publish the change, for which you confirm
that it is you. A key with the permission
**Sign-in and contacts** then asks for a link when somebody wants to go on:

```bash
curl --request POST "$WSCTL/api/staff/customers/$CUSTOMER/entry-links" \
  --header "Authorization: Bearer $KEY" --json '{ "to": "/invoices" }'
```

The answer has the `url` to which the portal redirects the browser. It signs in the owner of the account, or whoever of its
contacts `userId` names, and leads to the page in `to`, which can be any page for customers, such as `/checkout` or
`/services/…`. It works once, for five minutes. After that it leads to a page that says when and with what it was used, and
back to the portal.

Whoever has the link is in, without a password or a second step. So make it only when it is used, and never send it in a mail.
Only for [what weighs much](security.md#before-what-weighs-much), to change how they sign in, and to go on to [another program of
yours](security.md#in-your-other-applications) do they have to show first who they are.
The [links in cPanel](integrations.md#links-back-to-wsctl) ask for such links by themselves.
Customers can refuse such links on the page of their account, and for an account that is closed there are none.
