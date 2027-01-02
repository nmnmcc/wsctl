---
title: From another system
description: How to bring products with their prices, customers, services, domains, invoices, payments, tickets and passwords from another billing system, from CSV files, a WHMCS, a HostBill, a FOSSBilling, a Blesta, a Clientexec or a WISECP.
order: 4.5
---

An import brings what another system knows: what you sell with its prices, customers with their contacts, their services and
domains, the invoices of the past with their numbers, what was paid, quotes, affiliates, the tickets with their files, what your staff has written, and the passwords with which people sign in. The IDs of the other
system stay known, so an import can be done again later and brings only what is new since.

It works from a CSV file for each kind of record. You write these files yourself, from what the other system exports, or
wsctl writes them for you from the API of [a WHMCS](#from-a-whmcs), [a HostBill](#from-a-hostbill), [a FOSSBilling](#from-a-fossbilling), [a Blesta](#from-a-blesta), [a Clientexec](#from-a-clientexec) or [a WISECP](#from-a-wisecp). They are taken over [on a page](#on-the-page) or [at the
command line](#at-the-command-line), which do the same.

An import

- is **checked as a whole** first. As long as something is wrong with one line, nothing is taken over,
- can be **tried** as often as you like. A trial does all of the work and then takes it back, so it finds everything that the
  database would refuse as well,
- is done **at once or not at all**, in one transaction,
- **never changes what is there**. A record that came before stays as it is here, whatever the files say of it now,
- **puts nothing on sale**. [Products come as drafts](#what-you-sell), and domain extensions are not offered, until you have looked at them,
- **tells nobody**. It sends no mail and no notification, writes no invoice, and calls no panel and no registrar. A ticket whose
  time to answer is over under **Settings → Support → Close inactive tickets** is closed here at once, and the trial says so of each,
- says of **every record** what became of it.

**Until wsctl is 1.0.0, no update promises to keep your data.** A new version may want an empty database. So keep the files of
your import, and the other system within reach, or [wait for 1.0.0](installation.md).

## The way

1. **Set wsctl up** as if it were new: the [company, the taxes and the numbers](first-steps.md), the servers with their panels, the
   registrars, the payment providers and the administrators. An import brings none of these. It only looks for them by their
   names. What you sell [comes with it](#what-you-sell), and so do currencies, customer groups, departments, statuses and custom
   fields. What is here already under the same name stays as it is and is used.
2. **Write the files.** `wsctl import sample moving` makes a folder `moving` with a file of each kind, with every column that it
   can have and a line or two that show what belongs there.
3. **Try it**, correct what is rejected, and try it again until nothing is.
4. Make a [backup](operating.md#backups), and **take it over**. That takes less than a minute for a hundred thousand records, as
   a trial does.
5. Look at what the next daily work would do with it, before it does. `wsctl work --dry-run` [lists all of
   it](operating.md#the-daily-work-by-hand) and does nothing.
6. Look at your products, set up what panels do for them, and [put them on sale](#what-you-sell).
7. Run both side by side for a while if you like, and [compare what they invoice](#days-with-both-systems). When you leave the other system for good, stop its daily work, export once more and run the import again. What came
   before is known, and what is new since comes too, also a payment for an invoice that was still unpaid.
8. Let the address of the other system lead here, so that [old links](#old-links) go on working.

Do not let both systems work on the same customers. Both would write invoices and suspend services.

### On the page

**Settings → Imports → New import** takes the files, and says what is in each by its name, also where another system calls it
otherwise, such as `transactions.csv` for payments. For one with another name you choose its **Contents**, without which nothing
can be tried. If there is a [plan](#the-plan), add it with them. Then say how the files are written:

- **Source** is a name for the other system. Keep it when you import again.
- **Dates**, **Amounts** and **Time zone** are how the files write days and numbers, and where the clock was that their times are
  of. A day can have a time behind it, as databases write it, and zeros such as `0000-00-00` are no day.

**Try** does all of the work and takes it back. Below it stands what would come: how many records of each kind are new, unchanged,
changed in the source, or rejected, then what is wrong with its file, line and column, what is worth knowing, and the sums of both
sides. What nobody here knows gets a line above it, and you choose what it means:

- under **Columns** each column of the files that has no meaning here, and each that wsctl has **recognized by its name**, such
  as “Reg date” for `registeredOn`. Correct it if that is wrong, or choose **Not read**,
- under **Values** each product, server, status, country or the like that is not here by that name. “Basic 5 GB” there may be the
  product “Starter” here,
- under **Already here** each customer whose address [an account here](#a-customer-who-is-here-already) has.

**Columns** at the top of the page lists what each file can have, in words and as the files call it, with a **Sample file** to go on
from.

Try it again until nothing is rejected. **Import** then does what was tried last. **Import the rest** leaves out [what is
rejected](#what-it-says). Only an administrator who may do everything sees these pages, as an import brings passwords and money.

If there are [attachments or downloads](#files-beside-the-tables) among the records, choose the files themselves under **Attachments and
downloads** below the tables.

All files together can have 256 MiB, if the [web server in front](installation.md#nginx) lets as much through. The command line
has no such limit.

### At the command line

The files lie in a folder, with the plan beside them:

```bash
wsctl import try moving --report tried
wsctl import run moving
```

## The files

They are called

- `products.csv`, `prices.csv`, `options.csv`, `values.csv`, `fields.csv`, `extensions.csv`, `terms.csv` and `fees.csv` for [what you sell](#what-you-sell), and `promotions.csv` for [what makes it cheaper](#promotions),
- `currencies.csv`, `groups.csv`, `departments.csv`, `statuses.csv` and `taxes.csv` for [what others go by](#what-others-go-by),
- `customers.csv`, `contacts.csv`, `methods.csv`, `mandates.csv`, `affiliates.csv`, `services.csv`, `choices.csv`, `domains.csv`,
  `invoices.csv`, `lines.csv`, `payments.csv`, `quotes.csv`, `items.csv`, `tickets.csv`, `messages.csv`, `attachments.csv` and
  `answers.csv` for your customers and what they have,
- `replies.csv` and `announcements.csv` for [what your staff has written](#replies-and-news), and `categories.csv`, `articles.csv` and
  `downloads.csv` for [the help](#help-and-downloads).

One that you do not have is left out. The first line has the names of the columns, in any order.
Fields are separated by commas, semicolons or tabs, and the text is UTF-8. A column that is empty everywhere can be left out,
and one that wsctl does not know is not read, and the report says so.

Capitals, spaces and hyphens in the names of columns, in statuses and in cycles do not matter, and wsctl knows some other words
that can mean one thing only: “VAT number” is `taxId`, “Next due date” is `paidUntil`, “Semi-Annually” is `semiannually`, and a country or
a language can stand there by its name, such as “Germany” or “German”. Of the [languages of plugins](languages.md#more-languages) those are known that you offer. Many exports call the customer “Client ID”, a product
“Package”, and what a payment provider calls a payment “Transaction ID”, and “Date” is the day of an invoice, a payment or a
message. “First name” and “Last name” together are the `name`, if no column has all of it. The report says for what each such
column was taken, and the [plan](#the-plan) can say otherwise.

`id` is the ID of the record in the other system. It can be a number or any other text, and is only compared within one
file. With it other files refer to the record: `customer` in `services.csv` is an `id` in `customers.csv`, or one that came
with an import before. The `id` of a customer that is a whole number stays their **customer number**, unless somebody here has
it already. Whoever comes later is counted on behind the highest of them.

Days are written as 2026-12-31, times as 2026-12-31 13:45, amounts as 1234.50 in the currency of the customer, and what is or
is not as `yes` or `no`. The [plan](#the-plan) can say otherwise.

### What you sell

| Column of `products.csv`        | What it is                                                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`id`**, **`name`**            |                                                                                                                                                  |
| `productGroup`                  | The group in which it stands in the store. One that is not here is made. What has none is an [add-on](billing.md#add-ons)                        |
| `parents`                       | The IDs of the products that an add-on can be had with, separated by spaces                                                                      |
| `description`                   | Text, in which the marks of Markdown mean what they do elsewhere                                                                                 |
| `kind`                          | `hosting`, `reseller`, `server` or `other`                                                                                                       |
| `status`                        | `draft`, `listed` for what is on sale, `unlisted` for what is hidden, or `retired` for what nobody can order any more. Without it, it is a draft |
| `paid`                          | `free`, `onetime` or `recurring`. Without it, its prices say so                                                                                  |
| `panel`, `package`              | Which panel sets it up, such as `cPanel`, and what the package is called there. Without a package, staff set it up                               |
| `quantities`                    | `one`, `several` or `scaling`, for whether an order can have [several of it](billing.md#quantities)                                              |
| `needsDomain`, `taxed`, `stock` | Whether it is ordered with a domain, whether taxes are charged on it, and how many are left                                                      |

`prices.csv` has a line for each price: **`cycle`**, **`price`**, `setupFee`, `currency`, and either `product` with the ID of a product, or
`option` with that of an option and `value` with the ID or the name of one of its values. The cycle of what is paid once is `onetime`. A
product without any price is never free: it cannot be ordered until you enter one.

`options.csv` has what can be configured: **`id`**, **`products`** with the IDs of all products that have it, separated by spaces, **`name`**
and **`kind`**. That is `select` for one of several, `toggle` for yes or no, and `quantity` for a number, with `minimum` and `maximum`.
`optionGroup` keeps those together that belong together, `key` is what the panel calls it, and `hidden` is `yes` if nobody can choose it
any more. `values.csv` has what there is to choose from: **`option`**, **`name`**, `id`, `key` and `hidden`. An option that is switched on or
counted needs none, or one that says what the panel is told, or what is counted.

`fields.csv` has the [custom fields](fields.md): **`id`**, **`name`**, and `product` with the ID of a product, `department` with the name of a
department, or neither if every customer has it. `kind` is `line`, `lines`, `link`, `password`, `choice`, `tick` or `country`, and `choices` has
what there is to choose from, separated by semicolons or commas. `required`, `atOrder` and `onInvoice` are as on its page. **Only staff see a
field**, unless `internal` is `no`.

`extensions.csv` has the domain extensions: **`name`**, such as `.com`, `registrar`, `authCode`, `label`, `graceDays` and `redemptionDays`. None is
offered, unless `onSale` is `yes`. `terms.csv` says what domains cost: **`extension`**, **`term`** for the number of years, `register`,
`transfer` and `renew`, and `fees.csv` what is charged besides: `idProtection`, `records` and `forwards` for a year of each extra,
`grace` and `redemption` for a domain that is renewed or bought back too late. In both, `currency` and `group` say for whom.

After the import

- **nothing is on sale**. Look at each product and choose **Put on sale** there, or write `listed` as its `status` into the
  file before. For domain extensions, choose all of them in their list and then **Put on sale**,
- **products without a package are set up by staff**. No system tells which package of a panel a product creates. Choose it under
  **Setup** on the page of the product, and the services that came with it can be managed from here from then on. Nothing
  happens to an account by that,
- **a product that was here already under the same name** stays as it is, with your prices, and the services go to that. Options that it
  lacks are added, but hidden, as customers would see them at once.

### Promotions

| Column of `promotions.csv`                                    | What it is                                                                                                                  |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **`code`**                                                    | What customers enter                                                                                                        |
| **`kind`**, `value`                                           | `percent` or `amount` for what is taken off, `price` for a special price, or `setup` for no setup fee, which needs no value |
| `currency`                                                    | That of the amount or the price. Without it, your main one. In every other currency it is as much by its rate               |
| `recurring`, `renewals`                                       | Whether renewals cost less too, and how many if not all of them                                                             |
| `products`, `cycles`                                          | The IDs of the products and the cycles that it is for, separated by spaces. Without any, it is for all                      |
| `extensions`                                                  | The domain extensions that it is for. Such a promotion is for no products                                                   |
| `startsOn`, `endsOn`                                          | Its first and its last day                                                                                                  |
| `maxUses`                                                     | How many orders can still use it                                                                                            |
| `oncePerCustomer`, `newCustomersOnly`, `presentCustomersOnly` | Who can use it                                                                                                              |
| `running`                                                     | Whether it can be used at once. Without a word it is stopped, until you have looked at it and choose **Resume** on its page |
| `notes`                                                       | For the staff                                                                                                               |

A code that is here already stays as it is. What customers have agreed with a promotion before is in the prices of their services.

### What others go by

- `currencies.csv`: **`code`** and **`rate`**, what one unit of the main currency there is worth in it. It needs a line for your main
  currency here too, whichever that is there.
- `groups.csv`: **`name`** and `discount` in percent for a [customer group](billing.md#customer-groups), with `taxExempt`, `chargeExempt`,
  `noticeExempt`, `lateFeeExempt`, `overdueExempt`, `separateInvoices` and `separateLines`.
- `departments.csv`: **`name`** of a [department](support.md#departments). Customers cannot choose it before you let them, unless `offered` is `yes`. It has no
  address for mail yet.
- `statuses.csv`: **`name`** of a [status](support.md#statuses) of tickets, and what it means: `waiting` for an answer by staff, which is what it means
  without a word, `held`, `resting` until the customer answers, or `done`.
- `taxes.csv`: **`id`**, **`name`** and **`taxRate`** in percent of a [tax](billing.md#taxes), with `country` and `area` for where it is charged. Without
  them it is charged everywhere. `second` is `yes` for a tax that is charged beside the first one. If you charge something for the
  same place here already, that stays as it is. Look at the rules before you take anything over: what your country asks for is
  better said by wsctl itself, such as the [rates of the European Union](billing.md#taxes).

### Customers

| Column                                                                                                                            | What it is                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **`id`**, **`email`**, **`name`**                                                                                                 | Every customer has them. A name is one field, with the given name and the family name in their order          |
| `reading`                                                                                                                         | How the name is read, in kana, for customers in Japan                                                         |
| `company`, `taxId`, `phone`                                                                                                       | A phone number without the code of its country is read as one of the country of the address                   |
| `address1` to `address3`, `district`, `city`, `area`, `postcode`, `country`                                                       | The country is a code of ISO 3166 such as `DE`. The area is a code or a name                                  |
| `currency`                                                                                                                        | A currency that you have here. Without it, the one of the company                                             |
| `language`                                                                                                                        | `en`, `de`, `fr`, `ja`, `pt-BR`, `zh-Hans` or `zh-Hant`                                                       |
| `group`                                                                                                                           | A [customer group](billing.md#customer-groups) here, by its name                                              |
| `status`                                                                                                                          | `active`, `inactive` or `closed`                                                                              |
| `registeredOn`                                                                                                                    | Since when they are a customer                                                                                |
| `ownerEmail`, `ownerName`                                                                                                         | Who signs in, if that is another address than `email`. Lines with the same address are accounts of one person |
| `passwordHash`                                                                                                                    | [What the other system made of the password](#passwords)                                                      |
| `verified`                                                                                                                        | Whether they have shown that the address is theirs                                                            |
| `credit`                                                                                                                          | What they have paid in advance. It becomes their [credit](billing.md#credit) here                             |
| `gateway`                                                                                                                         | The payment provider that they like, by its name here                                                         |
| `taxExempt`, `chargeExempt`, `noticeExempt`, `lateFeeExempt`, `overdueExempt`, `separateInvoices`, `separateLines`, `staysActive` | Their [terms](billing.md#terms-for-one-customer)                                                              |
| `marketing`                                                                                                                       | Whether they want news and offers by mail: all of them, or none                                               |
| `notes`                                                                                                                           | For the staff                                                                                                 |

`contacts.csv` has **`id`**, **`customer`**, **`email`** and **`name`**, the columns of an address, `company`, `phone`, `language`,
and `copies` with the kinds of mail that are copied to the contact, separated by spaces: `general`, `invoice`, `product`,
`domain` and `support`.

A contact who signed in to the account there goes on with that if `permissions` says what they may do, separated by spaces. Name a
[set](security.md#how-far-a-member-gets): `everything`, `billing`, `technical` or `look`. Or name each permission: `services`,
`services.change`, `services.access`, `domains`, `domains.change`, `domains.transfer`, `billing`, `quotes`, `orders`, `support`,
`projects`, `affiliate`, `mails`, `profile` and `contacts`. They sign in with [their old password](#passwords) if `passwordHash` has
it, and `verified` says whether they have shown that the address is theirs. Nobody is invited and nobody gets a mail. A contact
without permissions cannot sign in until you invite them.

### Kept payment methods

Whoever pays automatically goes on with that, without entering a card again, as long as you keep your account at the payment
provider. Set the provider [up here](integrations.md#payment-providers) before the import.

`methods.csv` has the cards, accounts and mandates that a payment provider keeps: **`id`**, **`customer`**, **`gateway`** with the
name of the provider here, and **`token`** with what it calls the payment method. If the provider knows customers, name the one
there first, with a space between both. They are charged in the order in which they stand in the file.

| Payment provider | `token`                                                       | If only the customer is known     |
| ---------------- | ------------------------------------------------------------- | --------------------------------- |
| `stripe`         | `cus_…` and `pm_…`, or an older `card_…` or `src_…`           | The one that is the default there |
| `gocardless`     | The mandate, `MD…`                                            | Not possible                      |
| `mollie`         | `cst_…` and `mdt_…`                                           | The newest mandate that is good   |
| `paypal`         | The ID of a payment token of the vault. No billing agreements | Not possible                      |
| `authorizenet`   | The ID of the customer profile and of the payment profile     | The only one there is             |
| `adyen`          | The shopper reference and the ID of the stored payment method | The only one there is             |
| `square`         | The ID of the customer and `ccof:…`                           | The newest card                   |
| `razorpay`       | `cust_…` and `token_…`                                        | The newest mandate that is good   |

wsctl asks the provider about each of them once the import is done, notes there whose it is now if the provider can keep that, and
only then shows it on the page of the customer. That takes some minutes for some thousand. What the provider does not know, or
what nobody can be charged with any more, is among the [failed jobs](operating.md#work-in-the-background), and the customer pays by hand
until they enter another one. A trial says nothing of that, as it asks nobody. Stop the automatic payments of the other system
first, so that nobody is charged twice.

If you collect [SEPA debits through your own bank](integrations.md#sepa-debits-through-your-own-bank), `mandates.csv` has the
mandates: **`id`**, **`customer`**, **`gateway`**, which is `sepadebit`, **`reference`** as the banks know it, **`holder`** of the
account, **`number`** with its IBAN, **`signedOn`**, `lastUsedOn`, and the columns of an address for an account outside the
European Economic Area. They hold for you as long as your creditor identifier stays the same. One that nobody has used for 36
months ends, as the banks have it. Keep the papers that were signed: wsctl has only what the file says of them.

No report ever says the names and the numbers in these two files, and both are encrypted before they are kept.

### Services and domains

| Column of `services.csv`                                  | What it is                                                                                                                                               |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`id`**, **`customer`**, **`cycle`**, **`registeredOn`** | The cycle is `free`, `onetime`, `monthly`, `quarterly`, `semiannually`, `annually`, `biennially` or `triennially`                                        |
| **`status`**                                              | `pending`, `active`, `completed`, `suspended`, `terminated`, `cancelled` or `fraud`                                                                      |
| `product` or `name`                                       | The product by its ID in `products.csv`, or here by its name or the last part of its address. Or a name of its own for what is none of your products     |
| `taxed`                                                   | Whether taxes are charged on what has a name of its own                                                                                                  |
| `parent`                                                  | The service that this is an add-on for                                                                                                                   |
| `quantity`, `firstAmount`, `recurringAmount`              | What was agreed. The amounts are for all pieces, and before the taxes that are added                                                                     |
| `paidUntil`                                               | The first day that is not paid for                                                                                                                       |
| `domain`, `username`, `password`, `server`, `ip`          | The account at the panel. The server is one that you have here, by its name or its host                                                                  |
| `suspendedFor`, `endedOn`                                 | Why it is suspended, for its customer to read, and when it ended                                                                                         |
| `endsOn`, `endsFor`                                       | The first day on which it is not there any more, if its customer has [cancelled it](billing.md#the-end-of-a-service), and why. wsctl ends it on that day |
| `overdueExempt`, `gateway`, `subscription`, `notes`       | Whether it stays when nobody pays, with what it is paid, its number at the payment provider, and notes for the staff                                     |

`choices.csv` has what was chosen for a service: **`service`**, **`option`** and **`value`**, which is the ID or the name of a value, a number, or
`yes`. The price of a service stays what it is, whatever its options cost.

`domains.csv` has **`id`**, **`customer`**, **`name`**, **`registeredOn`**, **`recurringAmount`** and **`status`**: `pending`,
`pending_registration`, `pending_transfer`, `active`, `grace`, `redemption`, `expired`, `cancelled`, `transferred_away` or `fraud`.
It can have `registrar`, `years`, `firstAmount`, `expiresOn`, `paidUntil`, `endedOn`, `autoRenew`, `nameservers` separated by spaces,
`gateway`, `notes`, and `extras` with those of `idProtection`, `records` and `forwards` that the domain has, whose price is part of its own.
A domain is registered for its customer, who therefore needs an address and a phone number.

A `registrar` and a `gateway` go by the names that their [plugins](plugins.md) give them, such as `namesilo` and `stripe`. A
plugin that does not come with wsctl has to be installed before the import.

What is paid until a day that has passed, and is on no unpaid invoice of the files, is invoiced by the next daily work for all of
the time since. The report says so beside each.

### Invoices and payments

| Column of `invoices.csv`                                       | What it is                                                                             |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **`id`**, **`customer`**, **`issuedOn`**                       |                                                                                        |
| **`status`**                                                   | `unpaid`, `paid`, `cancelled` or `refunded`. A draft was never issued, so leave it out |
| **`total`**                                                    | With all taxes, and before anything is paid                                            |
| `number`                                                       | The number by which your books know it. Without one, the `id` is taken for it          |
| `proforma`                                                     | The number of a request for payment that is no invoice yet                             |
| `dueOn`, `paidOn`                                              |                                                                                        |
| `tax1Name`, `tax1Rate`, `tax1`, `tax2Name`, `tax2Rate`, `tax2` | The name, the rate in percent and the amount of each tax                               |
| `credit`                                                       | What of it was paid from what the customer had in advance                              |
| `gateway`, `notes`                                             |                                                                                        |

If some invoices of the file have a number, one without that was never paid is only a request for payment, as in a system that
numbers what is paid: its `id` is the number of a proforma, and it gets a number of an invoice once it is paid here.

`lines.csv` has the lines of all invoices: **`invoice`**, **`description`**, **`amount`**, and whether each is `taxed`. If an unpaid
invoice renews a service or a domain, `service` or `domain` names it, and the day until which it is paid moves on as soon as
the invoice is paid here. The lines have to come to the total without the taxes, or with them if your prices contain them. An
invoice without lines gets one with its total.

`payments.csv` has **`id`**, **`customer`**, **`paidOn`** and **`amount`**, which is negative if money was paid back. Files with
a column of its own for that, such as **Amount Out**, have it as `refund`. `invoice` says for which invoice it was, `gateway` and `reference` who took it and under which number, `fee` what they kept of it, `refundOf` which
payment was paid back, and `note` whatever else there is to say.

An invoice that is marked as paid without payments that explain it is taken over as paid, and the report names what nobody
explains.

### Quotes

`quotes.csv` has the quotes that nobody has accepted: **`id`**, **`subject`**, **`stage`**, **`validUntil`**, and `customer`, or `guestName` and
`guestEmail` for somebody without an account, whose address, `company`, `taxId`, `language` and `currency` it can have as well.
The stage is `draft`, `delivered`, `on_hold`, `lost` or `withdrawn`. It can have `number`, `sentOn`, `introduction` above the items,
`closing` below them, and `notes` that only staff see. A number that somebody has here is replaced by another one. One that is
delivered can be accepted here as any [other quote](billing.md#quotes), as long as it is valid. What was accepted comes as its invoice.

`items.csv` has what they are about: **`quote`**, **`description`**, **`price`** of one, and `quantity`, `details`, `discount` in percent and `taxed`,
which is `yes` unless it says something else.

### Affiliates

`affiliates.csv` has who [brings you customers](billing.md#affiliates): **`id`** and **`customer`**, with `joinedOn`, `code` in their address, `commissionRate`
in percent or `commissionAmount` in your main currency if they get something else than others do, `recurring` if they get it with
each renewal, and `earned`, what you still owe them. That is added to what they earn here, and is paid out with it. A code that
somebody has is replaced by another one.

`affiliate` in `services.csv` says who has brought that service. They get their commission for what it costs from now on, if they get one for renewals.

### Tickets

`tickets.csv` has **`id`**, **`department`**, **`subject`**, **`status`**, and `customer`, or `guestName` and `guestEmail` for somebody without
an account. It can have `number`, `priority` (`low`, `medium`, `high`), `service` and `language`. The department and the status
are those that you have here, by their names.

`messages.csv` has the messages of all tickets: **`id`**, **`ticket`**, **`writtenAt`**, **`message`** and **`author`**: `customer`,
`guest` or `staff`. `admin` names the administrator here who wrote it. `internal` is `yes` for a note that only staff see, and
`markdown` for a text whose marks are those of Markdown. Every ticket needs a message that its customer sees.

`attachments.csv` has the files that were sent with them: **`id`**, **`reply`** with the `id` of the message, **`file`**, what the file is
called [beside the tables](#files-beside-the-tables), and `name`, what people read. Pictures lose what tells where they were
taken, as those do that are sent here, and a virus scanner looks at all of them if you have one. Neither the size nor the type
of a file is limited by your settings.

### Replies and news

- `replies.csv`: **`name`**, **`message`** and `category` of a [canned reply](support.md#writing). `{{name}}` in it becomes the name of
  whoever gets it. One whose name is here already stays as it is.
- `announcements.csv`: **`id`**, **`title`**, **`body`** and `publishedAt` of [news](content.md#news). What has no time is a draft, and
  what has one is for everyone to read. Nobody gets a mail about it.

### Help and downloads

- `categories.csv`: **`id`** and **`name`** of a [category of the help](content.md#categories), `within` with the `id` of the one around it, and `readers`: `everyone`,
  `customers` or `nobody`. It is for everyone without a word.
- `articles.csv`: **`id`**, **`category`**, **`title`** and **`body`** in Markdown of an article, with `readers`, `publishedAt`, `views`, and `useful` and `useless`, how
  many readers said so. What has no time is a draft. `slug` is the end of its address, which is otherwise made from the title.
- `downloads.csv`: **`id`**, **`category`** and **`title`** of a [file to download](content.md#files-to-download), with `description`, `version` and `publishedOn`, and either `file`, what it is
  called [beside the tables](#files-beside-the-tables), or `url`, where it is. Nobody can download it before you let them, unless `readers` says who. With
  `products`, only customers who have one of these can.

All of them come in the language of your company.

### Files beside the tables

The files that `attachments.csv` and `downloads.csv` name lie in a folder `files` beside the tables. On the page you choose them below
the tables, up to 1,000 of them, and all files of an import together have up to 256 MiB. At the command line there is no limit. A record whose
file is missing is rejected. Each goes [where its kind is kept](operating.md#where-files-are-kept), and is removed again if the import
is not done after all. What no record names stays where it is.

### What was filled in

`answers.csv` has what stands in custom fields: **`field`** with its ID, **`value`**, and `customer`, `service` or `ticket` for whose it is. What
stands in a field for passwords is encrypted before it is kept, and no report ever says it.

## The plan

The page keeps in its form where the files come from and how they are written. At the command line, `import.json` in the folder
says it, and the page reads that as well:

```json
{
  "source": "old-system",
  "days": "dmy",
  "decimal": ",",
  "timeZone": "Europe/Berlin",
  "columns": { "customers": { "credit": "Balance" } },
  "values": { "services": { "product": { "Basic 5 GB": "Starter" } } },
  "same": ["1042"]
}
```

- `source` is a name for the other system. Its IDs are only told apart within one source, so keep the name when you
  import again. Nothing else has to be there.
- `days` is `ymd`, `dmy` or `mdy`, for days such as 31.12.2026 or 12/31/2026. A day that begins with its year is always understood.
  With a time behind it, such as `2026-12-31 23:30:00`, it is the day that it was then in `timeZone`. Zeros such as `0000-00-00`
  count as empty.
- `decimal` is the decimal sign, `.` or `,`.
- `timeZone` is that of the times. Without it, it is that of the company.
- `columns` says what a column is called in your file, if not as here. Several that make one stand in a list, and get a space
  between them: `{"customers": {"address1": ["Street", "House number"]}}`.
- `unread` has the columns of a file that are not read, although wsctl would recognize their names: `{"invoices": ["Tax"]}`.
- `values` says what stands here for what stands in a column: that “Basic 5 GB” there is the product “Starter” here.
- `same` has the IDs of customers who are the same as [those here](#a-customer-who-is-here-already) with their address.
- `addresses` says where the pages of the other system are [found here](#old-links).
- `readOn` is the day on which the files were written, such as `2026-12-31`. Only a [comparison](#days-with-both-systems) asks for it.

## What it says

`import try` and `import run` list what is wrong with its file, line and column, and with what stood there unless it is a
password. What is wrong in the same way on many lines stands there once, with how many there are and with what helps. Then comes
what is worth knowing, and how many records of each kind are new, unchanged, changed in the source, or rejected. Below that are the sums
of the invoices, the payments, what is still to be paid, the credit, and what all services and domains that go on cost in a year
before taxes, each **there and here**. If they differ, something was left out. Compare what recurs with what the other system
says of it: a wrong decimal sign or a wrong cycle shows there first.

With `--report tried` the folder `tried` gets a file `report.csv` with a line for each record. What was rejected is in `tried/refused` as
files of their own, with what is wrong in a last column. Correct them there and take that folder over later: what belongs to a
record that came before finds it. Both folders hold personal data, and only whoever runs the command can read them.

With `--json` both commands answer in JSON. They end with the [code](operating.md#how-commands-end) 1 if something is rejected.

**`import run --leave-out`** takes over all the rest if something is rejected. What belongs to a rejected record is rejected with it:
the options, the custom fields and the services of a product, the services, invoices and tickets of a customer, the payments of an invoice, and the invoice of a payment, so that no
invoice stands there half paid.

These are rejected most often:

- **An address that is there already.** Somebody has an account here with the email address of a customer of the
  files. [You say](#a-customer-who-is-here-already) whether both are the same.
- **A name that nothing has here**: a server, a product or a department that is not in the files either. Set it up, or say in the
  plan what stands for it.
- **A number that is there already**, or twice in the files.
- **Amounts that do not come to the total.**

What cannot be used but does no harm is left out, and the report says so: a phone number that is none, an area that its
country does not have, a payment provider that you do not use, a hash that wsctl cannot check.

### A customer who is here already

Who orders in your new store before the move is over has an account here, and is rejected by the import with all that belongs to
them. Say that both are the same customer: with **Same customer** under **Already here** on the page, or with their ID under `same`
in the plan. Then their services, domains, invoices, tickets and credit from there go to the account here, and what you have noted
about them there becomes a note. The account itself stays as it is, with its name, its address and its password.

That can only be said of an account whose owner has [shown that the address is theirs](security.md#whose-an-address-is), since
anybody could have signed up with the address of a customer of yours. Until then the page says **Email address not confirmed**.

## Days with both systems

Before you move, wsctl can show whether it invoices as the other system does. The other system goes on working as before, and
wsctl only reads along:

1. Write the files as [for an import](#the-way), on a day of your choice. Try them until nothing is rejected, but do not take them
   over.
2. Some days or weeks later, once the other system has written invoices, write its `invoices.csv` and `lines.csv` again into
   another folder, with an `import.json` beside them.
3. Compare them:

   ```bash
   wsctl import compare moving later
   ```

wsctl then takes the first folder over as of its day, lets its daily work invoice each day after that up to the day of the later
folder, and compares that with the invoices that are only in the later one. Then it takes all of it back: nothing of it stays, nobody gets
an email, no payment provider is asked, and no server is touched.

The day of each folder is `readOn` in its plan, which `wsctl import from` writes there. For files that you have written yourself,
`--from 2026-11-30` and `--until 2026-12-31` say it. There can be a year between them.

The answer has

- how many invoices are the **same**, which means the same total and the same taxes for the same customer. Of those that have another
  date here, it says how many days earlier or later they are,
- each that **differs**, with its total, its taxes, its day and its lines on both sides, and each that only one side has,
- how many are for what was **ordered since**, and for customers who are not in the first folder or are in wsctl already. Nobody can compare these,
- what both sides come to, by currency.

It ends with the [code](operating.md#how-commands-end) 1 if something differs, and `--json` has all of it for a program. On the page,
**Days with both systems** below a trial does the same with the two later files.

What differs has one of few reasons: a cycle or a price that the files have otherwise, a tax that one of the two charges, services that one of them puts on one invoice
and the other one on several (`separateInvoices`), or an invoice that somebody has changed or cancelled there. If all of them have another day here, **Invoice renewals**
in **Settings → Billing flow** says how many days before its date wsctl invoices something. Correct it, and compare the same two folders again.

Take over in earnest only on the day on which you leave the other system. Customers who are here already are no longer compared.

## Passwords

A customer goes on with the password that they had, if `passwordHash` has what bcrypt, argon2id or PBKDF2 made of it. bcrypt
begins with `$2y$`, `$2a$` or `$2b$`, and most systems written in PHP use it. wsctl hashes the password anew as soon as its
owner signs in with it. Nobody ever sees it.

Whoever has another hash, or none, chooses a new password with **Reset password**. The password of somebody who
has an account here already stays theirs.

## Invoices of the past

An invoice from another system keeps its number, its day, its lines and its taxes, and [never changes](billing.md#what-an-invoice-is)
from then on. Its customer finds it among their invoices, and it is on their statement of account. The PDF is a **copy**, which says so: it
shows your address and that of the customer as they are now, not as they were then. Keep the originals for as long as your
country asks for them.

It is in **no sequence of wsctl**. If its number has the format of your invoices here, the sequence goes on behind it, so that no
number is given twice.

**Your books here begin with wsctl.** The invoices, payments and credit that an import brings are in no report, in no journal and in no
batch for DATEV, as your accountant has them from the other system. [Exports](operating.md#exports) leave them out too, unless a
filter asks for what is **From an earlier system**.

- What customers still owe on unpaid invoices, and the credit that they have, are the opening balances of your books.
- An unpaid invoice is reminded, charged and suspended for like any other from then on. The reminders whose day has passed are not
  sent again. When it is paid here, the payment and its tax are among those of wsctl.

## Old links

Links to the other system stand in old mails, in bookmarks, on websites and in search engines. They lead on to the same thing
here if two things are so:

1. **They reach wsctl.** If wsctl has the same host name as the other system had, nothing is left to do, and the folder in which
   that was does not matter: `/billing/viewinvoice.php` is read like `/viewinvoice.php`. Otherwise let the old web server send
   on every address as it is, with all behind it. For nginx that is `return 301 https://my.example.com$request_uri;`.
2. **wsctl knows what they mean.** The plan of an import says it, if a [reader](#from-another-system-by-its-api) made it, and
   **Settings → Imports → Old links** shows and changes it:

```json
{
  "addresses": [
    { "from": "/viewinvoice.php?id={id}", "to": { "_tag": "Record", "kind": "invoices" } },
    { "from": "/help/{id}/*", "to": { "_tag": "Record", "kind": "articles" } },
    { "from": "/cart.php", "to": { "_tag": "Page", "page": "/store" } }
  ]
}
```

- `{id}` is the ID that the record had there. What came by its ID with an import of the same `source` is found by it:
  products, help categories, help articles, news, downloads, affiliates, services, domains, invoices, quotes and tickets.
- `{name}` is a number or a name that is the same here: the number of an invoice, a quote or a ticket, the name of a domain, the
  code of an affiliate, or the end of the address of a product or an article.
- `*` is any text between two slashes, and at the end everything that follows.
- What stands behind `?` has to be there in any order. Whatever else an address has is not looked at.
- Of several that fit, the longest counts. One can be there for several kinds of records, which are tried in turn.

What everybody can see leads on for good, so that search engines take the new address. An ID leads to a product only if the store
shows it, as anybody could count through the IDs and learn what you sell to some alone. Give those who order an unlisted product its new
address. Whoever follows a link to an invoice, a
service or anything else of a customer signs in first, and finds it if it is in one of their accounts. To everybody else it is
not there. A link to a ticket by its number leads to the page that sends guests a new link.

## From another system by its API

wsctl reads another system and writes the files and the plan for you, if there is a [plugin](plugin-systems.md#a-reader-of-another-system) for it. Six come
with wsctl: for [WHMCS](#from-a-whmcs), [HostBill](#from-a-hostbill), [FOSSBilling](#from-a-fossbilling), [Blesta](#from-a-blesta), [Clientexec](#from-a-clientexec) and [WISECP](#from-a-wisecp). It reads at the command line,
on any machine that reaches the other system, and before wsctl is set up as well.

`wsctl import systems` says which systems it can read, and what each asks for, such as its address and a key. `wsctl import from` then takes the
name of the system and a new folder. What is no secret can stand behind `--with`. Everything can stand in a variable of the environment, and
secrets have to, as everyone on the machine can read the options of a program:

| It asks for  | Option                                       | Variable                  |
| ------------ | -------------------------------------------- | ------------------------- |
| `address`    | `--with address=https://billing.example.com` | `WSCTL_IMPORT_ADDRESS`    |
| `identifier` | `--with identifier=…`                        | `WSCTL_IMPORT_IDENTIFIER` |
| `secret`     | none, as it is a secret                      | `WSCTL_IMPORT_SECRET`     |

The address has to begin with `https://`, unless it is in one of your [own networks](configuration.md) that you have opened to wsctl.

## From a WHMCS

wsctl reads a WHMCS through its [API](https://developers.whmcs.com/api/) and writes the files and the plan for you. It only
asks, and changes nothing there.

1. Make a pair of API credentials there, for a role that may use every action whose name begins with `Get`, and allow the
   address of the machine on which you run wsctl.
2. Read it into a new folder:

   ```bash
   export WSCTL_IMPORT_SECRET='the secret'
   wsctl import from whmcs moving --with address=https://billing.example.com --with identifier='the identifier'
   ```

   `WSCTL_IMPORT_ACCESS_KEY` is for an access key, if you use one there. Nothing of this is kept. It asks one question for each
   account, invoice and ticket, so it takes a while.

3. Read what it says at the end, and look at the files. Some of what they say is [made out from other
   answers](#what-the-api-does-not-tell).
4. Go on as [above](#the-way) with `wsctl import try moving`. The names of servers, registrars and payment providers are those from
   there. Say in the plan what they are called here.

These come:

- **what you sell**: products with their groups, prices, configurable options and the custom fields that are asked for with an
  order, add-ons, domain extensions with their prices in each currency, and promotions that can still be used,
- currencies, client groups, departments and statuses of tickets,
- customers with their terms, the owner of each account and their password, and contacts. Further people who sign in to an account come with
  what they may do in it, and choose a [new password](#passwords), as the API only tells that of the owner,
- cards, accounts and mandates that a payment provider keeps, as `methods.csv`. If the provider goes by another name there, the
  plan has to say [which one here](#the-plan) it means,
- services and add-ons with what was chosen and filled in for each, tied to the products that came with them, and domains with
  their extras. A service that its customer has cancelled ends once what is paid is over, also if it was to end at once,
- invoices with their lines, transactions, and tickets with all replies and notes. An invoice without a number of its own goes by its
  ID, unless others have numbers: then it is only a request for payment, and becomes an invoice here when it is paid,
- files that were sent with tickets, each asked for by itself and written into `files`,
- quotes that nobody has accepted, and affiliates with their commission and what they have earned,
- canned replies with their categories, and announcements in the language in which they were first written.

### What the API does not tell

wsctl makes what it can out of its other answers, and says how much of it you should look at. Correct it in the files before you
take them over, or here afterwards.

| What is missing there                                                                               | What wsctl writes                                                                                                                                                           | What to do                                                                           |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| The names of product groups                                                                         | The name that services of the group have. A group without services is “Group 1”                                                                                             | Name it in `products.csv`                                                            |
| Whether a product is hidden                                                                         | Every product is a draft                                                                                                                                                    | [Put it on sale](#what-you-sell)                                                     |
| Which package a panel creates for a product                                                         | Only the panel. Staff set it up                                                                                                                                             | Choose the package under **Setup** on the page of the product                        |
| Products that are gone but customers still have                                                     | A discontinued product without prices                                                                                                                                       | Nothing. Its services go on at their own price                                       |
| Which add-ons there are                                                                             | One of each that customers have, with what most of them pay for it                                                                                                          | Check it in `products.csv` and `prices.csv`, and add those that nobody has           |
| What a custom field of customers is called                                                          | “Field 1”, by its ID                                                                                                                                                        | Name it in `fields.csv`                                                              |
| What kind a custom field is, and what there is to choose from                                       | A tick if only `on` stands there, a text if it has several lines, a password if it is called one, and otherwise a line. Only staff see it, unless it is asked with an order | Set `kind`, `choices` and `internal` in `fields.csv`                                 |
| Options and values that nobody can choose any more                                                  | Those that customers have, hidden                                                                                                                                           | Nothing                                                                              |
| At which registrar an extension is                                                                  | The one at which most of your domains with it are                                                                                                                           | Check it in `extensions.csv`                                                         |
| What ID protection, DNS and forwards of an extension cost                                           | Nothing, so they are not offered                                                                                                                                            | Enter it in `fees.csv`, or [for many at once](billing.md#several-extensions-at-once) |
| Prices for a client group                                                                           | Nothing                                                                                                                                                                     | Enter them in `terms.csv`                                                            |
| What an extension or an add-on is called in a promotion, and its cycles                             | What is understood. The rest stands in the notes of the promotion as it is told                                                                                             | Look at each promotion before you **Resume** it                                      |
| Conditions of promotions that wsctl cannot see to, such as a product that has to be ordered with it | They stand in its notes, such as `requires=2`                                                                                                                               | Leave the promotion stopped, or let it run without them                              |
| How many of a product are left                                                                      | Nothing, as it does not say whether that is limited at all                                                                                                                  | Enter it as `stock`                                                                  |

### What you have built yourself

Modules and hooks that you have written for it do not run here. Most of them have a counterpart:

| There                                                        | Here                                                                                                                                                       |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A file of hooks                                              | A plugin that [listens](writing-plugins.md#hearing-of-what-happens), or a [webhook](notifications.md#webhooks) to a program in any language                |
| A provisioning module                                        | [A system of your own](integrations.md#a-system-of-your-own) without any plugin, or [a panel](plugin-systems.md#a-panel)                                   |
| A registrar module                                           | [A registrar](plugin-systems.md#a-registrar)                                                                                                               |
| A payment gateway module                                     | [A payment provider](plugin-systems.md#a-payment-provider)                                                                                                 |
| A fraud module, a mail provider                              | [One that assesses orders](plugin-systems.md#a-service-that-assesses-orders), [one that delivers emails](plugin-systems.md#a-service-that-delivers-emails) |
| An addon module                                              | A plugin with [pages](plugin-pages.md#a-page), [tables](writing-plugins.md#tables) and [commands](plugin-pages.md#a-command)                               |
| A report, a widget of the first page                         | [A report](plugin-pages.md#a-report)                                                                                                                       |
| A hook that gives another price, or adds something to a cart | [A decider](plugin-pages.md#a-decider)                                                                                                                     |
| Templates, and hooks that write into a page                  | [A theme](plugin-looks.md#a-theme) and your own [texts](customizing.md). No plugin writes HTML                                                             |
| Calls of the API, from outside or within                     | [The API](api.md) with a key, and [what a plugin may use](writing-plugins.md#what-a-plugin-may-use)                                                        |

An event comes once it has happened, and once all of it is written down. Nobody is asked before, so what you know by a name that begins with
`Pre` or has `Validate` in it has none here, apart from what [a decider](plugin-pages.md#a-decider) is asked. These are the events that
most programs wait for. [Webhooks](notifications.md) and plugins know them by the same names, and the reference has all of them:

| The hook there                                                                  | The event here                                               |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `ClientAdd`                                                                     | `AccountCreated`                                             |
| `ClientEdit`                                                                    | `ProfileChanged`                                             |
| `ClientClose`                                                                   | `AccountClosed`                                              |
| `ClientDelete`                                                                  | `CustomerErased`                                             |
| `AfterClientMerge`                                                              | `CustomersMerged`                                            |
| `UserLogin`                                                                     | `SignedIn`                                                   |
| `UserChangePassword`                                                            | `PasswordChanged`                                            |
| `UserEmailVerificationComplete`                                                 | `EmailVerified`                                              |
| `AfterShoppingCartCheckout`                                                     | `OrderPlaced`                                                |
| `AcceptOrder`                                                                   | `OrderAccepted`                                              |
| `CancelOrder`                                                                   | `OrderCancelled`                                             |
| `AfterFraudCheck`                                                               | `OrderAssessed`                                              |
| `FraudOrder`                                                                    | `OrderMarkedFraud`                                           |
| `InvoiceCreation`, `InvoiceCreated`                                             | `InvoiceCreated`, and `InvoiceIssued` once it has its number |
| `InvoicePaid`                                                                   | `InvoicePaid`                                                |
| `AddInvoicePayment`                                                             | `PaymentReceived`                                            |
| `InvoiceRefunded`                                                               | `PaymentRefunded`                                            |
| `InvoiceCancelled`                                                              | `InvoiceCancelled`                                           |
| `InvoiceUnpaid`                                                                 | `InvoiceReopened`                                            |
| `InvoicePaymentReminder`                                                        | `PaymentReminded`                                            |
| `InvoiceChangeGateway`                                                          | `InvoiceWayChosen`                                           |
| `AddInvoiceLateFee`                                                             | `LateFeeAdded`                                               |
| `AcceptQuote`                                                                   | `QuoteAccepted`                                              |
| `AfterModuleCreate`                                                             | `ServiceSetUp`                                               |
| `AfterModuleSuspend`, `AfterModuleUnsuspend`                                    | `ServiceSuspended`, `ServiceUnsuspended`                     |
| `AfterModuleTerminate`                                                          | `ServiceTerminated`                                          |
| `AfterModuleChangePackage`, `AfterModuleChangePassword`                         | `ServiceChanged`, `ServicePasswordChanged`                   |
| `AfterModuleCreateFailed`                                                       | `JobFailed`, as for everything else that wsctl has given up  |
| `AfterProductUpgrade`                                                           | `UpgradeApplied`                                             |
| `ServiceEdit`, `DomainEdit`                                                     | `ServiceEdited`, `DomainEdited`                              |
| `CancellationRequest`                                                           | `CancellationRequested`                                      |
| `AfterRegistrarRegistration`, `AfterRegistrarTransfer`, `AfterRegistrarRenewal` | `DomainActed`. Its `action` is register, transfer or renew   |
| `TicketOpen`, `TicketOpenAdmin`                                                 | `TicketOpened`                                               |
| `TicketUserReply`, `TicketAdminReply`                                           | `TicketReplied`. `by` says who it was                        |
| `TicketAddNote`                                                                 | `TicketNoted`                                                |
| `TicketStatusChange`, `TicketPriorityChange`, `TicketDepartmentChange`          | `TicketEdited`. Its `changes` say what is different          |
| `TicketClose`                                                                   | `TicketClosed`                                               |
| `TicketMerge`, `TicketSplit`                                                    | `TicketsMerged`, `TicketSplit`                               |
| `AffiliateActivation`, `AffiliateWithdrawalRequest`                             | `AffiliateJoined`, `PayoutRequested`                         |
| `DailyCronJob`                                                                  | `DailyWorkDone`                                              |

### What stays there

| What                                                                                                               | What to do instead                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cards and bank accounts that it keeps itself**, and not a payment provider. wsctl counts them                    | Nobody may hand out such numbers. Customers keep a new one when they pay their next invoice, or by [a link that you send them](billing.md#kept-payment-methods). Until then they pay each invoice by hand |
| The access to servers, registrars and payment providers                                                            | Enter it here, before the import. No API gives such secrets away                                                                                                                                          |
| The access of people of whom the API does not tell what they may do. wsctl counts them                             | [Invite](security.md#how-far-a-member-gets) those who still need it. They are among the contacts of the account                                                                                           |
| Files of tickets that somebody has removed there. wsctl counts them                                                | Nothing                                                                                                                                                                                                   |
| Custom fields of tickets                                                                                           | They are told by nobody. Read them there                                                                                                                                                                  |
| Drafts of invoices. wsctl counts them                                                                              | Issue or delete them there before                                                                                                                                                                         |
| Promotions that are over, used up or for what is gone. wsctl counts them                                           | Nothing                                                                                                                                                                                                   |
| The end of a promotion that a service has for some renewals only. wsctl counts these services                      | They keep the price that they have. Raise it when the last of these renewals is over                                                                                                                      |
| Orders, and quotes that were accepted. wsctl counts the quotes                                                     | Nothing. Their invoices and services come                                                                                                                                                                 |
| Whom an affiliate has brought, and the code in their address                                                       | Write the `id` of the affiliate as `affiliate` into `services.csv`. Each gets a new code                                                                                                                  |
| Bundles, upgrade paths, tax rules, texts of mails, translations of announcements, the knowledge base and downloads | Set them up here. [Old links](#old-links) to articles and downloads lead to the help as a whole                                                                                                           |
| Logs                                                                                                               | Keep the other system for as long as you need them                                                                                                                                                        |

> **This was never tried with a real WHMCS.** It is written from the public reference of its API alone, and tested against a
> system that answers as the reference says. So look closely at the first trial. These are the points on which the reference says
> little or nothing: which addresses its pages have, how nested lists are written, by which numbers the kinds of options go and how the value of one is written, what
> the settings for several pieces of a product mean, how grace periods of domains are told, in which time zone times are, whether the total of an invoice is before
> or after credit, for what a line of an invoice is unless it is for hosting, what the price of a service is when there are several of it,
> whether the next due date moves when an invoice is written or when it is paid, what else than products a promotion names,
> which words but `[NAME]` stand in canned replies for something else, how the permissions of somebody are written, in which currency a fixed commission is, and whether special characters in
> passwords were changed before they were hashed. If something is not as wsctl expects it, [tell
> us](https://github.com/nmnmcc/wsctl/issues), without the data of your customers.

## From a HostBill

wsctl reads a HostBill through its [Admin API](https://api2.hostbillapp.com/remote.html) in the same way.

1. In its settings, under **System Settings**, **Security settings** and **API Access**, add access for the address of the machine on
   which you run wsctl, and let it use every function whose name begins with `get`.
2. Read it into a new folder:

   ```bash
   export WSCTL_IMPORT_SECRET='the API key'
   wsctl import from hostbill moving --with address=https://billing.example.com --with identifier='the API ID'
   ```

   All that is not a payment is a question of its own, so it takes a while, and HostBill writes each of them into its log.

3. Go on as [above](#the-way) with `wsctl import try moving`.

These come: clients with their credit, their password and their contacts, accounts with their add-ons, domains, invoices with their
lines, transactions, estimates that nobody has accepted, affiliates with what they have earned and whom they brought, tickets with
all replies and notes, and the knowledge base as plain text. So do the taxes of each country in which a client is. Whoever brought a
client gets their commission for all that the client has. Add-ons become services with a name of their own, which begin with
the account that they belong to, as HostBill does not tell when they did. A password comes if HostBill has it as bcrypt, and whose
does not chooses a [new one](#passwords). An invoice without a final number goes by its ID, unless others have one: then it is
only a request for payment.

wsctl counts what does not come: drafts of invoices, files attached to tickets, the options of accounts, and the protection of
the owners of domains. It also counts accounts that HostBill does not renew by itself, as they go on here. One whose customer has cancelled it ends once
what is paid is over.
[Old links](#old-links) to the store and to the client area lead on. The documentation names no addresses of invoices, tickets
or articles: if you know them, enter them.
Products, prices, the commission plans of affiliates and kept payment methods do not come, and neither do VAT numbers, of which the
reference says nothing. Nor does it say which of several messages a file was sent with. Nor does it say what a contact may do in the account, so [invite](security.md#how-far-a-member-gets) those who signed in
there.

> **This was never tried with a real HostBill.** It is written from the public reference of its API alone, and tested against a
> system that answers as the reference says. So look closely at the first trial. These are the points on which the reference says
> little or something that can mean two things: whether amounts are in the currency of the client or in your main one, in which time zone times
> are, what the price of an account is when there are several of it, and what the numbers of priorities mean, which are therefore not
> read. If something is not as wsctl expects it, [tell us](https://github.com/nmnmcc/wsctl/issues), without the data of your
> customers.

## From a FOSSBilling

wsctl reads a FOSSBilling through its [API](https://docs.fossbilling.org/extensions-and-development/api/) in the same way.

1. Sign in there as an administrator who may see everything, and copy the **API key** from your profile. If
   `allowed_ips` of the `api` in its `config.php` names the addresses that may ask, add that of the machine on which you run wsctl.
2. Read it into a new folder:

   ```bash
   export WSCTL_IMPORT_KEY='the API key'
   wsctl import from fossbilling moving --with address=https://billing.example.com
   ```

   FOSSBilling usually answers 1,000 questions in an hour, and each domain and each ticket is a question of its own. wsctl waits
   for as long as it is told to and goes on. To have it at once, enter your address there under `whitelist_ips` of the
   `rate_limiter` in `config.php` until you are done. If add-ons are hidden in the list of orders, each order is a question
   too: turn on **Show Addon Orders in Orders List** in the settings of the orders first.

3. Go on as [above](#the-way) with `wsctl import try moving`.

These come: customers with their balance as credit, services and domains from the orders, invoices with their lines, transactions,
tickets with all messages and notes, the knowledge base, and tax rules. Another address for invoices becomes a contact, and add-ons become services with a
name of their own. A domain that is suspended there comes as expired. An order that is to end with its period does so here. An invoice that reverses another one does not come:
the other comes as refunded.

- **Passwords do not come**, as the API does not tell what FOSSBilling has made of them. If you can read its database, add a
  column `passwordHash` to `customers.csv`, with `pass` of the table `client` for each `id`. Without it, everybody chooses a
  [new password](#passwords).
- **Orders without invoices.** FOSSBilling writes no invoices for an order with **Issue Invoices Manually**. wsctl does, so it counts
  them for you.
  Give those the cycle `free`, or cancel them.
- Orders for one week, four years or five years are rejected, as wsctl has no such cycle. Say in the plan which one they get.

[Old links](#old-links) to orders, tickets and articles lead to the same thing here. Those to an invoice or to news say nothing that the
API would tell as well, and lead to the list of all.

Drafts of invoices, files attached to tickets, custom fields and the protection of the owners of domains do not come either,
and are counted. Products, prices, promotions, subscriptions at a payment provider and the logs do not come.

> **This was never tried with a real FOSSBilling.** It is written from the public source of version 0.8.9, and tested against a
> system that answers as that does. An older one can answer otherwise. The plan says that its times are in UTC, as they are
> unless `i18n.timezone` in its `config.php` says something else. Then correct `timeZone`. If something is not as wsctl expects it, [tell
> us](https://github.com/nmnmcc/wsctl/issues), without the data of your customers.

## From a Blesta

wsctl reads a Blesta through its [API](https://docs.blesta.com/developers/api/) in the same way.

1. In its settings, under **System** and **API Access**, add a credential for the company that moves. It can do everything there,
   as Blesta knows no others, so delete it when you are done.
2. Read it into a new folder:

   ```bash
   export WSCTL_IMPORT_SECRET='the API key'
   wsctl import from blesta moving --with address=https://billing.example.com --with identifier='the API user'
   ```

   If its web server does not rewrite addresses, the address ends with `/index.php`. If the installation has several companies, add
   `--with company='its name'`, and bring one after the other. Each customer takes about ten questions, and each service, invoice,
   ticket and article one or two, so it takes a while.

3. Go on as [above](#the-way) with `wsctl import try moving`. The names of panels, servers, registrars and payment providers are
   those from there. Say in the plan what they are called here.

These come:

- **what you sell**: packages with their groups, prices, add-ons and configurable options, the extensions of its plugin for domains with
  their prices, and coupons that can still be used. An option that is written and not chosen becomes a custom field of each product.
  If renewing costs something else than the first term, the product gets the price of the renewal,
- currencies, client groups, departments, tax rules, canned replies, and the knowledge base in the language of the company,
- customers with their credit and their notes, and their contacts. A client that Blesta calls fraud comes as closed,
- cards and accounts that a payment provider keeps, as `methods.csv`,
- services with their add-ons and with what Blesta says that the next renewal costs, and domains,
- invoices with their lines, payments with the invoices that they went to, quotations that nobody has accepted, and affiliates with their code
  and what they have earned,
- tickets with all replies and notes.

**Everybody has one currency here.** An invoice, a payment or a service in another currency than that of its client is written
with the name of it, such as `12.00 EUR`, and the trial rejects it. Write the amount in the currency of the client there, or
[leave it out](#what-it-says).

wsctl counts what does not come: drafts of invoices, quotations that were accepted, files attached to tickets, the values of custom fields, the
options that services have, extensions with extras of which nobody tells what these cost, cards and accounts that Blesta keeps itself, and coupons that are over. It
also counts the contacts who can sign in, as the reference does not say how their permissions are written:
[invite](security.md#how-far-a-member-gets) those who still need it.

- **Passwords do not come.** Blesta mixes them with a key of its own before it hashes them, so nobody else can check them. Everybody
  chooses a [new password](#passwords).
- The names with which services sign in to a panel come, and their passwords do not, as the reference does not say whether
  they are told in clear.
- Declined, voided and returned payments, recurring invoices, downloads, orders, the commission of affiliates and whom they brought, the nameservers of domains and the
  logs do not come, and are not counted.

[Old links](#old-links) to the client area, the order forms and the knowledge base lead on. The documentation names no addresses
of single invoices, tickets or articles: if you know them, enter them.

> **This was never tried with a real Blesta.** It is written from the public reference of its API alone, and tested against a
> system that answers as the reference says. So look closely at the first trial. These are the points on which the reference says
> little or nothing: how many entries a list gives at once, whether a list has records of other companies, whether the rate of a currency is what one of
> yours is worth or the other way around, how the taxes of an invoice, the add-on groups of a package and the
> shares of a payment are written, whether the next price of a service counts all pieces of it, how a module calls its servers,
> and whether an article that is hidden can be read by anybody. Some installations need every parameter of a question, even those with a
> value of their own. If something is not as wsctl expects it, [tell us](https://github.com/nmnmcc/wsctl/issues), without the data of your
> customers.

## From a Clientexec

wsctl reads a Clientexec through version 3 of its [API](https://www.clientexec.com/api/) in the same way. It is there from Clientexec
7.3.0 on, and its maker still calls it a beta.

1. Make an API key for an administrator who may see everything, and whose language there is English, as it writes the units of its
   billing cycles in that language. Delete the key when you are done.
2. Read it into a new folder:

   ```bash
   export WSCTL_IMPORT_KEY='the API key'
   wsctl import from clientexec moving --with address=https://billing.example.com
   ```

   Each customer takes four questions, and each service, product, article and ticket one. An installation that its maker hosts answers
   about 200 in a minute. wsctl waits when it is told to.

3. Go on as [above](#the-way) with `wsctl import try moving`. The names of servers, registrars and payment providers are those from there.
   Say in the plan what they are called here.

**What customers have paid in advance does not come**, as the API does not tell it. Look in Clientexec for those who have credit, and write it into
the column `credit` of `customers.csv` before you take the files over.

These come:

- **what you sell**: products with their groups and prices, domain extensions with their prices, and coupons that can still be used. A
  coupon for add-ons, or one that ends after some months, comes with that in its notes,
- currencies, client groups, departments, the statuses of tickets, canned replies, news and the knowledge base,
- clients with their first group and their notes, and each further email address as a contact. Staff and guests are no customers,
- services and domains. Clientexec tells neither how often they are paid nor until when, so both are taken from the last invoices
  for them. One that was never on an invoice has neither, unless its product has only one cycle: the trial asks for them. The next price is the one
  that was agreed, or else what the product costs now,
- add-ons of services, as the last invoices name them and with what they have charged,
- invoices with their lines, and payments. If the transactions of an invoice do not add up to what was paid, one payment comes in their
  place, as the reference does not say which of them bring money and which take it back,
- affiliates who were let in, with what they have earned and the services that they brought,
- tickets with their messages.

**Look at private notes before you move.** The reference does not say whether notes of staff are among the messages of a ticket, and nothing
marks them. Customers see every message that comes.

**A coupon that customers keep does not come with their services**, as nothing says who has one. Their next invoice is without it: compare
the prices of `services.csv` with their last invoices.

**Everybody has one currency here.** An invoice in another currency than that of its client is written with the name of it, such as `12.00 EUR`, and the
trial rejects it. Write the amount in the currency of the client there, or [leave it out](#what-it-says).

wsctl counts what does not come: drafts of invoices, files attached to tickets, the values of custom fields of services, and coupons that are over.

- **Passwords do not come**, neither those of people nor those of services. Everybody chooses a [new password](#passwords).
- Tax numbers and whatever else you ask of clients in fields of your own, tax rules, kept cards, the other people of an account, how long a domain is
  registered, its nameservers, add-ons that nobody has yet, archived notes, affiliates who were not let in and the logs are not told
  or do not come, and are not counted.

[Old links](#old-links) of affiliates lead on. The reference names no other addresses: if you know them, enter them.

> **This was never tried with a real Clientexec.** It is written from the public reference of its API alone, and tested against a
> system that answers as the reference says. So look closely at the first trial. These are the points on which the reference says
> little or nothing: whether a period ends with its last day or with the next one, in which order days and months stand, which wsctl
> finds out from the invoices, what an invoice is that is called credited, on which clock times are, whether the price of a coupon
> on an invoice has a minus, and whether the group of a client is one of the client groups. If something is not as wsctl expects it, [tell
> us](https://github.com/nmnmcc/wsctl/issues), without the data of your customers.

## From a WISECP

wsctl reads a WISECP through its [API](https://dev.wisecp.com/en/the-wisecp-api) in the same way.

1. Under **Settings** and **API Credentials**, add a credential, whose key begins with `wak_`. Tick what begins with `Get` in the groups
   Affiliates, Clients, Financial, Invoices, Knowledgebase, Products, Reference, Services, Tickets and Website, but neither
   `GetTicketPrivateData` nor `GetDomainAuthCode`, which wsctl never asks for, and of Settings nothing but `GetLocalisationSettings`. A key can do no more than whoever it belongs to. Delete it when you are
   done.
2. Read it into a new folder:

   ```bash
   export WSCTL_IMPORT_KEY='the API key'
   wsctl import from wisecp moving --with address=https://billing.example.com
   ```

   Each customer takes six questions, each service and each ticket three, and each invoice, product and article one. A key may ask 120
   times in a minute, unless you give it more for that day. wsctl waits when it is told to.

3. Go on as [above](#the-way) with `wsctl import try moving`. The names of panels, servers, registrars and payment providers are those from
   there. Say in the plan what they are called here.

These come:

- **what you sell**: products with their categories and **without their prices**, as the API does not tell these. So they come as drafts: enter the
  prices here before you publish them. What a panel sets up comes with the package that the product names as its plan. Add-ons come with their prices, as one product for each of their choices, extensions with theirs, and
  coupons that can still be used. What a coupon is for stands in its notes, as the reference does not say how that is written,
- currencies, client groups, departments, the statuses of tickets, tax rules, news and the knowledge base in the language of the installation,
- customers with their default address, their credit and their notes, and their sub-users with what they may do. Who may see invoices there
  may also pay them here. Who may see the passwords of services, but not sign in to a panel, or the other way around, can do neither here,
- services with their add-ons and with what they cost, and domains. One that somebody has asked to end with its term ends with it,
- invoices with their lines, and payments with what was paid back. What was paid from the credit of a customer comes as that,
- affiliates with their terms, with what they have earned and the services that they brought,
- tickets with all replies, notes and the files that were sent with them.

**Everybody has one currency here.** An invoice, a service or a credit in another currency than that of its customer is written with the name of it,
such as `12.00 EUR`, and the trial rejects it. Write the amount in the currency of the customer there, or [leave it out](#what-it-says).

wsctl counts what does not come: the values of custom fields and the answers that customers gave with an order, add-ons of domains, extensions with extras of which nobody tells what these
cost, news in further languages, and coupons that are over. It also counts kept cards: WISECP tells that there is one, and not what the payment provider calls it, so
customers keep them anew with their next payment.

- **Passwords do not come**, neither those of people nor those of services. Everybody chooses a [new password](#passwords).
- Secrets that are kept with a ticket stay there, and wsctl does not ask for them.
- Whether somebody is exempt from taxes, further addresses, the priority of tickets, the discounts of resellers, a group discount that is only for some products, nameservers,
  orders, documents, canned replies and the logs are not told or do not come, and are not counted.

[Old links](#old-links) do not lead on by themselves, as every installation names its addresses as it likes. Enter those that you have.

> **This was never tried with a real WISECP.** It is written from the public reference of its API alone, and tested against a
> system that answers as the reference says. So look closely at the first trial. These are the points on which the reference says
> little or nothing: whether the rate of a currency is what one of yours is worth or the other way around, where the name stands with which a service signs in to a
> panel, what an invoice is that is called waiting, which comes as unpaid, whether a line below another one is part of its amount, whether a phone number begins with
> the code of its country, and under which names a domain finds its registrar. If something is not as wsctl expects it, [tell
> us](https://github.com/nmnmcc/wsctl/issues), without the data of your customers.

## From anything else

If you cannot use the API, or have another system, export what you can as CSV, say in the plan what the columns are called,
and leave out what you do not have.

## By a program

`POST /api/staff/imports` takes the same files as a form, and answers with the same report. `input` says how the files are read
and whether it is only a trial, and each file is in a field with the name of its kind. [Files that they name](#files-beside-the-tables) are in the field `files`, as many
as there are. A trial only needs to know which these are, so they can be empty there:

```bash
curl "$WSCTL/api/staff/imports" --header "Authorization: Bearer $KEY" \
  --form 'input={"plan": {"source": "old-system"}, "isTrial": true, "isPartial": false}' \
  --form 'customers=@moving/customers.csv' --form 'services=@moving/services.csv'
```

`POST /api/staff/imports/comparisons` [compares both systems](#days-with-both-systems). It takes the same files, `laterInvoices` and
`laterLines`, and in `input` beside the plan the `days`, such as `{"from": "2026-11-30", "until": "2026-12-31"}`.

`GET /api/staff/imports` lists the imports that were done, `GET /api/staff/imports/names` what the files can name here, and
`GET /api/staff/imports/origins` says which record of the other system each one here was. `/api/staff/imports/addresses` has the
[old links](#old-links). The [key](api.md#a-key) needs all
permissions, as an import can bring anything.

## What it does not do

- It brings no cards that the other system keeps itself, and none from another account at a payment provider. Ask Stripe or
  your other provider whether they move cards and mandates to your new account, or ask your customers to enter them again.
- Credit and debit notes come as what they left of their invoice, not as documents of their own.
- When somebody agreed to get news, and how, does not come along: only whether they did.
- An import cannot be taken back at once after it was done. That is what the trial and the backup are for.
