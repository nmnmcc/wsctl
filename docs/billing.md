---
title: Billing
description: When customers are invoiced, reminded, charged and suspended, how every amount is worked out, and which settings decide.
order: 5
---

These are the rules by which wsctl charges your customers, and the settings that change them. The names of settings are
those on the pages in **Settings**. Days are days in your **Time zone**.

## A renewal from invoice to suspension

With the settings of a new installation, this happens to a service that is paid until 1 July and is not paid for after that:

| Day           | What happens                                                             | Setting                                            |
| ------------- | ------------------------------------------------------------------------ | -------------------------------------------------- |
| 17 June       | The invoice for the time from 1 July is issued and mailed, due on 1 July | **Invoice renewals**: 14                           |
| 24 June       | A reminder                                                               | **Remind before the due date**: 7                  |
| 1 July        | A kept card is charged                                                   | **Charge saved payment methods**: 0                |
| 2, 4, 8 July  | An overdue notice                                                        | **Overdue notices**: 1, 3, 7                       |
| 4, 7, 10 July | If the card was declined, it is charged again                            | **Charge again after a decline**: 3 days, 3 times  |
| 4 July        | The service is suspended                                                 | **Suspend unpaid services**: 3                     |
| never         | A late fee is added                                                      | **Charge a late fee**: off                         |
| never         | A mail names the day on which the service is deleted                     | **Announce the termination of unpaid services**: 7 |
| never         | The service is deleted with all its data                                 | **Terminate unpaid services**: off                 |
| any day       | The invoice is paid. The service runs again at once                      | **Resume after payment**: on                       |

All of this is done by the [daily work](operating.md#the-daily-work), at 3 in the morning unless you change **Time of the daily work**. It looks at the state of the records and not at the calendar. If wsctl did not run for a week, the
next daily work does what is left, and a customer who missed several notices gets one mail.

**Settings → Billing flow** has all these days on one page. A line shows each step at its distance from the due date, and
below it every step has its days, the mail that goes with it and a switch. There can be as many overdue notices as you add, up
to twenty. Below the name of a step stands with how many customers it is agreed that it is not done, for themselves or for their
group, such as **No suspension when overdue**, and leads to them. What you save waits in the [draft](operating.md#changing-the-settings): on the line a step of the draft is filled,
and where it is now is hollow. Before you publish it, look at what it would do:

- **Invoices with another suspension date** lists the unpaid invoices whose services would be suspended earlier, later or not
  at all, each with both days.
- **Simulation** shows for one unpaid invoice what is done about it on which day if nobody ever pays it, by the rules that hold
  and by those of the draft. It knows what is agreed with that customer, such as **No late fees**, and whether there is anything
  to charge. **By date** does the same for any renewal that is due on a day that you choose.

Neither sends a mail, charges anything or suspends a service.

**Skip customers who did not get the last invoice email** spares whoever may not know what they owe: as long as the last mail about an
invoice [came back](mail.md#mails-that-come-back) or was not taken by their mail server, nothing of theirs is suspended or ended. The next
one that is not refused lets it go on. So after you have corrected the address, send them a reminder, as the daily work may suspend
what is late for long on the day after. wsctl can only know of mails that come back if it reads the mailbox to which they do.

## What an invoice is

An invoice begins with staff as a [**Draft**](#drafts), which only staff see and can edit, or wsctl issues it at once. When it is
issued it gets its number, and from then on **nothing on it changes**: not the number, the lines and the amounts, not
your name and address or those of the customer, not the custom fields, the tax rates, the notes, the language or the day
when it is due. It can never be deleted either. The database refuses all of that.

What has to be different is said by another document, a [credit note or a debit note](#correcting-an-invoice). The invoice
lists them below its total, with what is left to pay.

An invoice over nothing is paid as soon as it is issued. No invoice is due before the day on which it is issued.

### Numbers

Invoices, credit notes, debit notes, pro forma invoices and [invoices for affiliates](#invoices-for-affiliates) can each have numbers of their own, in **Settings → Document numbers**. What you save there holds at once, and the **Preview** shows how the numbers go on over the turn of the year:

| In the format              | Stands for                     |
| -------------------------- | ------------------------------ |
| `{NUMBER}`                 | The number. It has to be there |
| `{YEAR}` `{MONTH}` `{DAY}` | The day on which it is issued  |

- A number is taken in the same transaction that issues the document. So there are no gaps, whatever fails and however many
  documents are issued at the same time.
- The numbering can be one that **Restarts every year** or **Restarts every month**. The format needs the year then, or the year and
  the month, as a number would be given twice otherwise.
- Credit notes, debit notes and invoices for affiliates without **Separate numbers** take the next invoice number. Without those of pro forma invoices, there
  are none.
- To go on from a higher number, such as after another system, enter it as the **Next number**. Numbers never go down. The
  database refuses a number that was given before.
- An invoice that [came from another system](moving-in.md#invoices-of-the-past) keeps its number from there. If that has the format
  of your numbers, they go on behind it.

### What stands on it

Each line has columns for the time that it covers, for how many of something it bills, and for the price of each. A service
has its domain and its options below its name. Words that you have written on an invoice yourself stay as they are.

### Custom fields on invoices

A [custom field](fields.md) that you mark as **On invoices** is printed: one of customers below their address, one of a
product below each line that is for a service of it. Setup fees, discounts and add-ons do not repeat the fields of
their service. Values are written as people read them, in the language of the invoice: the text of a choice, the name of a
country, “Yes” for a box that is ticked. What is empty or not ticked is left out, and passwords cannot be printed at all.

An invoice prints what was filled in when it was issued. Later answers, or another name for a field, are on the next
invoice. A draft and a pro forma invoice show what was filled in when they were written, and take the answers of the day
on which they become an invoice. Credit notes and debit notes print the fields as their invoice does. Lines that are
alike are only printed as one if their fields are alike too.

### Pro forma invoices

In some countries an invoice that nobody pays is a burden, as its tax is due all the same. Once pro forma invoices have
**Separate numbers** in **Settings → Document numbers**, customers get one of them first. It says what there is to pay, and it is in no books:
staff can edit it, and cancel it without a credit note.

As soon as all of it is paid, it becomes an invoice. It gets the next invoice number and the day of the payment as its date,
and names the pro forma invoice. From then on it never changes.

## Orders

The invoice of an order is issued with it and due on the same day, or **Time to pay for an order** later. Whoever pays by
transfer has at least as many days as **Wait for announced transfers** says, and so has whoever has not chosen how to pay
and may still send one. How the rest goes depends on the product, under **Setup timing**:

| Setting                        | The service is set up                                                            |
| ------------------------------ | -------------------------------------------------------------------------------- |
| **When ordered**               | at once, before anybody has paid. If nobody does, it is suspended like any other |
| **When paid**                  | when the invoice is paid, whether staff have accepted the order or not           |
| **When the order is accepted** | when the order is accepted                                                       |
| **By staff**                   | when staff press **Set up**                                                      |

Domains are registered and transferred as soon as they are paid, and never before. With **Accept paid orders automatically**,
which is on at first, payment accepts the order. Without it staff accept each order, which holds back only what waits for that.

Some extensions need a look first, such as those whose registry asks for papers. Set their **Registration** to **After payment
and order acceptance**: an order with such a domain is then not accepted by its payment but always waits for staff,
and the domain with it. If you want to look at every order before something happens, do this for [all extensions at
once](#several-extensions-at-once), choose **When the order is accepted** for your products, and switch the automatic
acceptance off.

**Check orders of new customers** holds back more: as long as a person has neither a service that runs nor a registered
domain, nothing of their orders is set up, registered or transferred until staff accept the order, whatever is paid. From
the first one on, everything goes by itself, in all accounts of that person.

A [service that looks for fraud](#fraud-checks) holds back only the orders that it finds suspicious.

A panel sets up no second website for a domain that it has already, and the customer has paid by then. With **Each domain hosted only once** in
**Settings → Orders and services**, a customer cannot order hosting for a domain that any service here has that has not
ended. If it is the service of somebody else, they read only that the domain is hosted here, and that support helps its owner. What somebody
else has ordered and not paid for keeps nobody from their domain, as otherwise anyone could do that for nothing. Two accounts can so have an
unpaid order for the same domain. Servers are not meant, whose names may be alike, and staff can still sell what they want.

### Suspicious orders

Each order has **Checks**: whether the card and the network are from the country of the customer, whether the mailbox is a free one
and somebody reads it, how old the account is, and so on. None of it proves anything by itself. In **Settings → Orders and
services → Suspicious orders** you say how many points each of it counts. An order that comes to 100 points waits for staff,
whatever is paid for it: nothing of it is set up, registered or transferred before you have accepted it. So 100 has an order wait for one
reason alone, 50 for two of them, and 0, as it is at first, does not count. The order says which rules hold it, and how much each of
them counted.

An order is looked at when it is placed, and again when it is paid, as only the payment tells from where the card is. Only
orders of people who have neither a service that runs nor a registered domain are meant, unless **Check orders of known customers for
fraud too** is on, and none that staff place. Services that are set up **When ordered** run before anybody has paid, so choose
another time for them if a rule needs the payment.

From where a network is, wsctl knows from the lists of the registries, which say who was given the addresses. It takes them only
once you have switched on **Load the countries of networks every month**, and [what speaks against that](operating.md#new-releases) is
for you to weigh. Without them, no order waits because of its network. Somebody who travels or uses a VPN orders from elsewhere too.

### Fraud checks

Whoever pays with a stolen card has a server for as long as it takes until its owner notices. A service that knows IP
addresses, mailboxes and cards from the orders of thousands of shops sees many of these before anything is set up. **MaxMind
minFraud** and **FraudLabs Pro** come with wsctl, and a [plugin](plugins.md#a-service-that-assesses-orders) can bring another
one. Only one of them checks an order, so switch on the one that you want.

With MaxMind:

1. Open an account at [MaxMind](https://www.maxmind.com) with minFraud. MaxMind charges for each order that it looks at.
2. Make a license key there on the page **Manage License Keys**, and note the account ID.
3. Choose **MaxMind minFraud** in **Settings → All connections → New connection** and enter both there. Say which of its services you have
   bought, and from which score an order is suspicious. A score is a probability in percent. 20 is a usual beginning.
4. Switch it on.

With FraudLabs Pro:

1. Open an account at [FraudLabs Pro](https://www.fraudlabspro.com). It counts each order that it looks at, and some are free.
2. Make your rules there, on the page **Rules**: which orders it approves, and which it wants to have reviewed or rejected.
   wsctl goes by what they decide, whatever the score is.
3. Copy the API key there, choose **FraudLabs Pro** in **Settings → All connections → New connection**, and enter it.
4. Switch it on.

From then on an order that a customer places waits for the answer, which mostly comes within seconds. If the service finds
nothing, the order goes on as it would have without it. If it finds the order suspicious, nothing of it is set up,
registered or transferred, whatever is paid, until you have accepted it. **Checks** in the order has the score, and why it is
so high if the service tells that. The customer reads nothing of it: for them the order waits, as others do.

The service never decides more than that. It refuses no order, and nobody's money goes back by its word: you
[accept or reject](#what-staff-do-with-an-order) what it has held back.

- Only orders of people who have neither a service that runs nor a registered domain are checked. **Check orders of known
  customers for fraud too** in **Settings → Orders and services** has all of them checked.
- Orders that staff place are never checked.
- If the service does not answer, the order waits, and wsctl asks again. After some hours it gives up, and the question is under
  **Operations → Status → Health** among the **Failed jobs**. You can accept the order without an answer.
- **Check for fraud again** beside the checks asks once more, for example after the customer has corrected their address. An
  order that waits goes on if the answer is a good one. For one that you have accepted already, the answer changes nothing.
- Rules that you make at MaxMind come before the score: **Accept** lets an order through, **Reject** and **Manual review**
  hold it back.
- FraudLabs Pro checks no order without an IP address, such as one that [a program](api.md) places without naming the address of
  the customer. It waits until you have decided.

What MaxMind learns: the number, the time and the sum of the order, the IP address, the postal address, the phone number, the
domain of the email address and an MD5 hash of all of it, and whether it is confirmed. It learns neither the name of the
customer nor what they ordered. FraudLabs Pro learns the same without the time and the confirmation, and gets an SHA-256 hash.
Your privacy notice has to say so.

MaxMind also has [rules for what you do](https://www.maxmind.com/en/minfraud-service-terms-of-use) with minFraud:

- **Tell nobody what it said of an order**, neither whoever has placed it nor anybody else. For MaxMind that is a material
  breach. The pages and the mails for customers never have the score or its reasons, nor has the copy of their data that they load
  themselves. Think of it before you have a [notification](notifications.md) about **Order checked for fraud** sent to somebody else.
- **The law comes first.** By its [agreement about personal data](https://www.maxmind.com/data-processing-addendum.pdf) you can
  answer whoever has a right to what you keep about them, such as by the GDPR. So you can add **Fraud checks of orders** to a [copy of
  the data](security.md#what-customers-can-do-themselves), but it is never ticked by itself.
- **Send it no made-up orders**, except to try whether it works.

> **This was never tried with a real MaxMind or FraudLabs Pro.** Both are written from the public references of their APIs.

### What customers see after ordering

If the account has credit and [new invoices take it](#credit), the checkout says how much of the order that pays, and asks only for
the rest. That is paid at once in the way that the customer chose: with a kept payment method, or on the page of the payment
provider. Then they are on the page of their order, which says that it was received, how far it is, from the payment to the
setup, and what is left to do:

- **To pay by transfer**, it says where the money goes, with the reference first, and a QR code for the apps of banks. Above
  that stands what happens next: the order is carried out as soon as the money is there. wsctl waits for the transfer as if the
  customer had announced it. That day is also the one on which the invoice is due, so that the mail, the invoice and the pages
  all name the same. If you
  [cancel unpaid orders](#what-staff-do-with-an-order), the page names the day on which the order is cancelled. They can still change the
  payment method, or cancel the order in its menu.
- **If the payment failed**, it says why and offers the payment methods again. The reason is in words of wsctl, such as
  "Insufficient funds or no credit left". What the provider said exactly stands in the history that staff see.
- **Once it is paid**, it has the receipt, how each thing in the order is getting on, and when what is paid next. An order
  is in progress until everything in it is set up and registered, and completed after that.

Somebody new, who has neither a password nor a passkey yet, finds there how to get one. Until then a code by email lets them
in, which the page for signing in says as well.

As long as a service is not set up, its own page has what is left to do as well: to pay, to review the order and to set it
up, each with who does it. If wsctl has failed at it, the page says that it takes longer and that you know of it, and nothing of
the reason, which [you see](operating.md#work-in-the-background). For a website whose domain is registered elsewhere it also says to which address or name
servers the domain has to lead, and whether it does.

Somebody else can pay an order as well, such as the accounts department of the customer. **Payment link or quote** at the
checkout asks for their address, and they get a mail with [a link](#when-somebody-else-pays) once the order is placed. The invoice is
then due on the last day of the link, so what they pay stays as it was ordered until then. Whoever is new, or has
[not confirmed their address](security.md#whose-an-address-is), makes the link on the page of their order instead, and passes it
on themselves. A transfer that they had chosen is not waited for any more then. If somebody has to decide first, the same form
makes [a quote](#a-quote-that-a-customer-makes) instead, and nothing is ordered yet.

By email they get one confirmation of the order. It says what was ordered, what is left to pay until when and what comes next, and
for a transfer the bank account and the reference. With **Email the first invoice** the invoice goes along as a file. Members of the
account who get the emails about invoices but not those about products get the invoice by itself.

Somebody new gets one email besides, which says that there is an account now and asks them to confirm the address. If they have
chosen no password, it also says how they sign in: with a code that comes by email.

### What costs nothing

A product that costs nothing, and has nothing to choose that does, is ordered on its own page, without the cart and the
checkout. Somebody new writes an email address, a name and a country there, and gets the account with the order. If the
product [ends by itself](#a-last-day), the page names that day, and the one on which a mail reminds of it, unless staff have to do
something before the days begin.

Some still take the way through the cart: whoever has to confirm an address first or may not order for the account, and whoever
can register or transfer a domain along with the product.

### A domain that comes with a product

Many hosting plans have a domain in their price. **Included domain** on the page **Setup** of a product says which, once **Domain
required** is on: enter its extensions, one per line, and choose whether it can be a new one, one that comes from another
registrar, or both, and with which billing cycles.

- It is the domain that the product is ordered for, for the shortest time that you sell its extension for. More years, a
  second domain, and names for which the registry wants more than for others cost what they always do, and so do extras
  such as a hidden registrant.
- **First term only** has it renewed at your usual price. With **Every term while the service runs** its renewals cost nothing
  either. Its registrar renews it all the same, with an invoice of nothing.
- The page of the product in the store names the extensions, and the cart, the invoice and the page of the domain say with
  what it comes. Where renewals cost nothing, the page of the domain says as well what they cost otherwise.

A domain with every term included pays your usual price again from the first term that begins once its service has ended, is
suspended or belongs to another customer. Whoever cancels the service reads that before, and so does whoever changes to a plan or a
billing cycle that brings no domain. A change to one that does includes the domain of the service from its next term on.

What you change at the product counts for new orders. For one domain, **Included in** in its form says with which service of
its customer it comes, or with none.

### Temporary addresses

Whoever has no domain yet can choose an address below a name of yours, such as `camille.tokyo1.example.net`. Enter that name in
**Temporary addresses below** on the page **Setup** of the product, and have every name below it lead to the server, with a DNS
record for `*.tokyo1.example.net`.

- With **Domain required** on, customers choose between such an address and a domain. With it off, the product is ordered
  with such an address only, as it suits a trial.
- What a customer chooses has 3 to 63 characters. An address belongs to one service, and is free again once that has ended. Those
  that people would take for yours, such as `www` or `login`, nobody gets.
- Nothing else can be ordered for a name below yours, so nobody comes by the address of somebody else with another product.
- A change to another plan keeps the address. The page where the plan is changed says so, and leads to
  [another domain for the website](integrations.md#another-domain-for-a-website).
- Take a domain that you use for nothing else. Browsers let websites below one domain set cookies for each other, and what
  one customer does there falls back on the name.

### What staff do with an order

The orders that are **Pending** are a queue. **Sales → Orders** begins with it, and [what waits](operating.md#what-waits) leads
to it as well. Those who have waited longest come first, and in a window with some room the first of them stands beside the
list. Whoever looks for an order finds it in all of them, whatever has become of it. **Accept** does the usual with one press:
it sets up everything whose time has come. What waits for its payment goes on waiting. The order stays where it is, in the list
as well, and shows what came of it, until you go to another one.

What an order says before you decide:

- **Items** says of each thing what was chosen with it, such as the operating system, on which server or through which registrar
  it is set up, whether that happens on acceptance, after payment or by staff, how often it is billed and what it costs. For
  domains it says whether the registry has them
  free, and whether they point to your servers.
- **Checks** has a line for everything that may be worth a look, also where there is nothing to see. None of it stops
  anything:
  - the country of the customer beside that of the card, which is known if Stripe or Mollie took the payment
  - the email address: whether somebody has opened a mail there, and whether it is at a provider where anybody opens a mailbox
  - when the account was opened, and whether that was less than a day before
  - how many orders came earlier, and how many of them were paid back
  - payments for this order that failed
  - orders and accounts of others from the same IP address within a day
  - earlier orders that were fraud
  - what the customer owes besides this order, and for how long
  - what a [service that looks for fraud](#fraud-checks) says of it, if you use one
- What the customer wrote with the order stands below.

The number of the order leads to its own page. There a line of time says when the order was placed, paid and accepted, how it
stands today, and when something in it is next to be paid for. **Source** says who placed it, from where, with which promotion,
after which [tracking link](#tracking-links), and who gets a commission for it. The menu at the IP address leads to all orders
from there and blocks it, which needs the permission to change settings. In IPv6 that is the network of one customer. **Activity log** has what was done with the order,
with its payments and with what could not be set up.

Once the order is accepted, **Items** says of each thing how it stands, on which server or with which registrar it is, and what
each further period costs, with the taxes and discounts of the customer.

**Accept with options** in the menu of the order decides more. For each service you say whether it is set up on acceptance,
after payment or manually, on which server, with which package of that server, which username, which password and which
language, and whether the welcome mail is sent. A server that is full or closed is in the list, but cannot be chosen, and
languages are there for panels that wsctl can tell one. For each domain you say when it is ordered, and from which registrar.
Below stands where something is set up at once and who gets a mail. What you leave as it is follows the product, the
customer and [the rules for choosing a server](integrations.md#panels). What waits for its payment is set up
later as you said it here.

With a keyboard, `A` accepts, `R` refuses, and `J` and `K` go to the next and the previous order. What you accepted can be
undone for some seconds, as long as nothing was set up. If a colleague accepts an order that you have open, you see that it is
done, and it is never accepted twice.

If a server or a registrar does not do what the order needs, the order is called **Setup failed**, on its page and wherever
else it is listed, from the first time on. **Items** says why, how often it was tried, and when wsctl tries it again by itself.
**Try again** has everything that failed done at once. That needs the permission to have panels do something.

**Reject** asks for the reason, which only staff read, in the log. If it is fraud, the order counts as fraudulent, and otherwise
as cancelled. What was not set up yet goes, and a credit note takes back what was unpaid for it. An order that you have
accepted already has the same form in its menu, as **Cancel order**.

- If the order is paid, you choose what becomes of the money for what goes. Through the payment provider it goes back to where
  it came from, and what came in another way becomes credit. **Sent back manually** is for a transfer that you make yourself:
  wsctl records it, and moves no money. **Convert to credit** lets the customer pay for something else with it, and **No
  refund** keeps it. Whoever gives money back needs the permission for refunds.
- The customer gets a mail, in which your **Message to the customer** stands if you write one, and how much goes back to them
  or became credit. Without the tick there is no mail, and it is off at first if the reason is fraud. A credit note is mailed
  in any case.
- What runs already stays, with its lines on the invoice. **Delete running services too** ends it as well, with
  everything on the servers, and needs the permission to have panels do something. Domains that are registered stay in
  any case.
- A domain whose transfer is still under way comes all the same, and you pay for it. Where [the registrar can stop
  it](integrations.md#registrars), **Stop transfers in progress too** is ticked, and the domain goes with the order. If the
  registrar refuses that, as the domain is about to come, the order stays as it is, and you are told why.
- Before you send the form, it says what comes of it: the credit note with its number and amount, invoices that go, and who
  gets a mail.
- If the provider does not pay back, the order is refused all the same and the money becomes credit, as the mail to the
  customer says then. You are told, and can pay it back from the payment.

As long as no money went back, nobody got a mail and nothing that ran was ended, this can be undone for some seconds too.

**Set back to pending** takes this back: what was cancelled waits to be set up again and is taken off the stock, and what is
not paid is invoiced once more. Accounts that were deleted do not come back. What the order was to renew or change does not
either: renewals are billed as usual, and a change has to be ordered anew. An order of nothing else therefore stays
cancelled. An accepted order can be set back too, which changes nothing but the status.

**Delete order** is for orders that are cancelled or fraud. The services and domains in it that never ran disappear with it.
Invoices stay, and so does everything that a paid one names.

**Labels** above the list of orders is where you make labels of your own, such as “Waits for documents”. Each is for orders
of one status. You add them, name them anew and drag them by their grip into the order in which they are offered; with the
keyboard, press the grip, choose the place with the arrow keys and press it again. Beside each is how many orders have it.
Nothing changes before you save. Only staff see labels. An order loses its label when its status changes, and keeps its
status when its label is deleted.

The list has a tab for the orders that wait for somebody to accept them, for those whose **set-up failed**, for those that
**wait for payment** and for those that were cancelled, each with how many there are. A set-up failed if the order was
accepted and a panel or a registrar could not do what it was asked for. An order waits for payment if it was accepted before
its invoice was paid, or if there is nothing in it to accept: one that only renews or [changes](#changing-a-plan) what the
customer has already is carried out by its payment alone. The list finds orders by their number, by the name or the email address of the customer, by a
domain in them, and by the IP address or the network that they were placed from. You can narrow it down to those that are paid, unpaid or have nothing to pay, to a label, and to the days on
which they were placed. **Export** downloads what the list shows then, all pages of it, for a spreadsheet.

Tick some orders [in the list](first-steps.md#lists) to accept, refuse or delete them at once, or to try those again
whose setup failed. Those for which a rule
forbids it stay as they are and stay ticked, and you read why. **Write to customers** begins a
[mail](mail.md#write-to-customers) to all who placed the chosen orders, each of them once. An order that waits can also be
accepted or rejected from the page of its customer.

**Cancel unpaid orders** cancels an order that is still unpaid so many days after its invoice was due. It is off at
first, so that unpaid orders stay. An order of which something runs already, because its product is set up **When ordered**,
is not cancelled but reminded, suspended and ended like an unpaid renewal.

### Orders that staff place

**New order** places one for a customer, such as on the phone. It is on the page of the customer, in the menu that makes
something new and above the list of orders. Its first field is the customer. Whoever has no account yet gets one from there:
type their name or email address, take **New customer**, and the order goes on once they are saved. Below that stand their country, their currency, the
taxes that they pay and what they have to pay already. It works like the store, and goes further:

- **Add product or bundle** finds one by its name or its group, hidden ones too, and `Enter` takes it. A
  [bundle](#bundles) brings all of its parts, and its domain is filled in for its product as well. Without bundles the field
  is called **Add product**.
- The domain of a product can be registered or transferred in the same order: **Order domain** is there as soon as you have
  entered a name with an extension that you sell. Its name is the same in both places.
- **Custom price** stands in the place of the one of the catalogue, with its own setup fee, and makes it possible to sell
  a product in a billing cycle that the catalogue has no price for. It includes the options that are chosen, and the
  discount of the customer's group is taken off it, as of any price. The service keeps it for its renewals.
- The discount can be a promotion code, or one for this order alone: a percentage, an amount or the setup fee, for the first
  payment only or for renewals as well. It is for the whole order, or for one of its products or its domains alone. It is
  listed with the promotions afterwards, as used up.
- The order is accepted at once, or waits like any other.
- A payment method that is kept for the customer can be charged at once, by whoever may change billing. If its bank declines
  that, the order stands all the same, and its invoice is there to be paid.
- Otherwise the customer gets the invoice by mail, or not, and so it is with the confirmation of the order. **Due date**
  is the day that follows from the payment provider. Enter another one if that is what you have agreed.
- With **No invoice** everything counts as paid until its first renewal, and is set up, registered or transferred at once.
- An **Internal note** stands on the page of the order, where staff alone read it.
- **Affiliate** is the customer who has brought the order, if there is an [affiliate programme](#affiliates).
- **Save as quote** orders nothing, and makes a [quote](#a-quote-of-an-order) of it instead.

Beside the form you see what the order comes to by now, taxes included, and what is still missing, such as the domain of
a product that needs one. Under **Renewals** is what the customer pays after that: how often, from which day on and how
much. You read all of it in your language, and it says in which one the invoice is written. What the stock or the limit
of a product forbids is refused for staff as well. For somebody who is no customer yet, add the customer first.

What a customer has already is not ordered but [entered](first-steps.md#customers-you-already-have), without doing anything
at a panel or registrar.

## When a period begins and ends

A service is paid from one **Next due date** to the next. That is the first day that is not paid for.

Without a **Billing day**, each period begins on the day of the month of the order. In a month that does not have it, the
last day counts: monthly from 31 January, the next periods begin on 28 February and 31 March.

With a **Billing day**, everyone pays on the same day, and the first period is shorter. It costs its share, by days, of the
full period that ends then:

> A product costs 9.00 a month, and its billing day is the 1st. Ordered on 21 June, it costs 3.00 until 1 July, as ten of the
> thirty days of June are left.

A first period with fewer days than you enter under **Also charge the next period if the first is shorter than** is
charged together with the period after it.

With **Bill on the day of registration**, every customer pays for everything on the day of the month on which they have
registered. This goes before the billing day of a product. Add-ons follow their service as always, and domains the day of
their registration.

The regular price of a service is agreed when it is ordered. What a product costs in the store can change without touching the
services that run. To change what one customer pays, edit the service.

### New prices for what runs

A **price change** is planned for a day. Every period that begins on that day or later costs the new price. What is invoiced
or paid already stays, so nobody pays more for a time that they have paid for.

There are two ways to plan one:

- **Change price** on the page of a product is about what it costs in the store. For each currency and billing cycle you
  enter what it costs from then on, and choose whether that is for new orders, for the services that exist, or for both. A
  service becomes as much dearer or cheaper as its product, once for each of its quantity, so that it still pays for its options.
- **New price change** on the page **Products → Price changes** is about what customers have, and leaves the store as it is. You choose
  services or domains by product or extension, billing cycle or years, status, currency and present price, and raise or lower their
  prices by a percentage or an amount, set them to one, or have them pay what the store asks for the same **As in the store**. What
  the store does not have any more keeps its price. **Rounding** makes the prices end with .90 or with a whole amount: up where
  they rise, down where they fall.

Beside the form stands what it would do: how many prices of how many customers change, what that brings in more or less by
the month, when the first invoice asks for a new price, when the first and the last of them renew, and what keeps its price for which
reason. A number of services or domains is a button that names them, up to 100. If any of this has changed by the time you press
**Schedule**, wsctl plans nothing, and you look at it again.

**Save draft** keeps the form for another time. A draft tells nobody and changes nothing, and what it would do is reckoned anew
whenever somebody looks at it.

- **Exclude prices that differ from the store** spares what was agreed with a customer. **Exclude prices lowered by a promotion** spares those as well. Otherwise the promotion ends with the new price.
- **Email to customers** tells each of them, once, which of their services and domains cost what from when on, in their language and with
  your **Reason**. The day of the change is so many days later as **Notice of new prices** in **Settings → Orders and services** says,
  which is 30 at first. Your contracts or the law may ask for more. Without a mail, a change can begin today. The mail has the words
  of **New prices**, or those of a [custom template](mail.md#custom-templates) about the customer, if you choose one.
- The prices are those before the discount of a customer's group, with the options and the quantity of the service in them.
  The mail names what the customer pays, with the discount.
- What is free stays free, unless you give 0 as the present price. Premium domains cost what their registry says, and
  domains that [come with a service](#a-domain-that-comes-with-a-product) keep the price that they have without it.
- Customers see the new price and the first day that costs it on the page of the service or domain.
- What has a [guaranteed price](#a-guaranteed-price) gets a higher one only with the first period after that. The mail and the
  pages name that day, and the form says how many there are.
- A service has one planned price at most. It is dropped if the service gets another price, plan or owner before, or ends.

The page of a price change shows who got the mail, who did not, and who pays the new price already. As long as its day has not come and
nobody was invoiced at a new price, it is yours to change:

- **Edit** gives it other prices, another day or another reason. If the mails are out, everybody whom it is for gets a new one, so that it
  counts as many days later again as your notice says.
- **Withdraw change** takes it back.

Nobody is told that a price stays as it is after all. If the mails are out, [write to these
customers](mail.md#write-to-customers). **Schedule again** on the page of one that was withdrawn begins another one with the same terms,
in which you put right what was wrong.

### A price that is lower than before

If a product becomes cheaper, the store can say so: **Show reduction until** on the page **Prices** of a product is the last
day on which the old price stands, struck through, beside the new one, with the difference in percent. You enter the day and
nothing else. What it cost before is the **lowest price of the 30 days before the reduction**, as the law of the European Union asks for.
wsctl writes down what each product costs, in every currency and billing cycle, as soon as it holds, so the price cannot be
made up:

- A price that was raised shortly before is not the one that is struck through, and if the product was as cheap as now within these
  30 days, nothing is.
- Where prices follow the [exchange rates](#several-currencies), it is the change in your default currency that
  counts as the reduction. That another currency has become worth less makes nothing cheaper.
- If you lower a price a second time, the one in between counts as well.
- Times in which nobody could order the product do not count.

Both are changed in one step: enter the new price and the day, look at the preview, and publish them together. The prices with the
discount of a customer's group and with or without taxes are shown as everywhere in the store.

**Price history** on the same page has all prices of a product since it is for sale, with the time from and until which each held.

Setup fees, options, add-ons and the prices of domains are not struck through. Neither is what a code takes off, which everybody
sees in the cart. If you advertise a reduction elsewhere, or give a code to everybody, the price that the law asks you to name is yours
to look up in the history.

### A guaranteed price

**Price guaranteed until** in the form of a service or domain is the last day on which a period can begin that costs no more
than now. Until then:

- a price change that raises prices waits for the first period that begins later, while one that lowers them counts as for others,
- a promotion goes on, even if its last renewal is over,
- and work on [several services at once](#several-services-at-once) refuses to raise the price.

The customer sees the day on the page of the service or domain. The store, another plan and another billing cycle are not
bound by it: whoever changes the plan pays what the new one costs, and that is guaranteed until the same day. You can still set any
price in the form of the one service. If a new price is planned already and you guarantee the present one afterwards, the new
one moves behind that day; nobody is told that by mail.

All of them stand below the price changes on **Products → Price changes**, where **Add** guarantees the price of another service
or domain.

### Services of all customers

**Sales → Services** has a view for each question that comes up every day, with how many services are in it:

| View                | What is in it                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Pending**         | Services that wait to be set up                                                                                     |
| **Setup failed**    | Those that the panel could not set up. They are not among the pending ones                                          |
| **To be suspended** | Those that run while something for them is overdue, unless you have exempted the service, its customer or the group |
| **Suspended**       | Those that are suspended, for whatever reason                                                                       |
| **To end**          | Those with a last day, those that customers or staff have end, and suspended ones that are deleted if nobody pays   |

**Suspension or end** is the day on which that happens if nobody pays and you change nothing. The search finds services by
customer, domain, address and username, and **Export** makes a file of what the list has just then.

### Domains of all customers

**Sales → Domains** has all names of your customers: the domains that are registered here, and those that customers have
registered elsewhere and use for a hosting service. These are **External**, and nothing is known of them but where they lead.
Temporary addresses are not among them, nor what is below a domain that is registered here. The list has views too:

| View                         | What is in it                                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Active**                   | Those that are registered and not expired                                                                         |
| **Expires within 30 days**   | Active ones that expire so soon, whether they are renewed by themselves or not                                    |
| **Late renewal**             | Those that have expired and can still be renewed, for a fee in their last days                                    |
| **Differs at the registrar** | Those of which [the registrar says something else](integrations.md#what-registrars-know) than wsctl               |
| **Pointing elsewhere**       | Those whose name leads [to another server](integrations.md#where-domains-lead) than that of their hosting service |

Under **Status** there are more, such as **Certificates with problems**: those with a hosting service whose certificate is not
trusted by browsers or ends within two weeks, or that have none.

The search finds domains by their name in any script and by their customer. You narrow the list down to a registrar, an extension and to
those that are renewed by themselves or not, put it in order by the day on which they expire, and **Export** makes a file of
the domains among what is left.

### One service

The page of a service says at its head what counts now: when it is due next and how that is paid, or since when it is late and
when it is suspended, or who suspended it, why, and what lets it run again. Below, a line leads from what was done about
the last invoice to what comes next if nobody pays and you change nothing: the charge, the overdue notices, the
suspension and the renewal.

- **Contents** has the service, its options and its add-ons, with what they cost in each period and the taxes in that.
- **Account** has the server, the package, the username and the password, [where the domain leads](integrations.md#where-domains-lead),
  and how much of the disk space, the traffic, the websites, the mailboxes and the databases is used.
- **Unpaid invoices** is there while something is late. It has all overdue invoices of the customer, as a payment is
  often for more than one of them. **Overdue** beside it says [what comes of that](#suspension-and-deletion) for this service.
- **Related** leads to its order, its domain, its tickets, and all invoices that it is on.

What you do with the service is in the menu at its head.

**Change password** there gives its account at the panel another password: a new one that wsctl makes, or one that you enter.
Panels that choose passwords themselves choose this one too. The customer gets a mail with a link that shows the password
once, within 24 hours, so no mail has the password itself. The link goes to the address of the customer alone, and stops working
when the password is changed again or the service is given to another customer. With **Not sent** nobody is told. The
password is kept with the service, and the log says who has looked at it.

The first password of a new service comes the same way: beside the mail that the service is ready, another one has the link,
which works for seven days. If you want the password in the mail itself, change the text of **Service ready** in **Settings → Email templates** so that it says `{{password}}`. Then there is no second mail. Members of the account whose permissions do not
reach that far read dots in its place.

**Edit** puts the record right, and changes nothing on the server. Beside each field stands what the server has now, in red
where it is something else, and **Use this** takes that over into the form. Nothing is kept before you save. wsctl finds the
account by the same signs as [when it compares a whole server](first-steps.md#customers-you-already-have). Below are the price, the cycle, the due date
and until when it runs. None of that makes an invoice. The username, the server and the password decide which account the
customer gets into, so they need the permission for passwords.

**Change server** is there at cPanel & WHM if you have several servers. It moves the account with all that is in it
[to another one](integrations.md#another-server-for-a-service), and says before what is missing there. At the other panels you move
the accounts, and wsctl [follows](integrations.md#services-whose-accounts-you-took-to-another-server) with all services at once.

**Edit** on the page of a domain is the same with its registrar, which tells the status and the day of expiry.

### Products of a customer

**Products** on the page of a customer has everything that they have and had in one list: services, add-ons and domains, with
what is in use before what has ended. You can narrow it down by type, server or registrar, and billing cycle. A domain that is
renewed for a year counts as yearly.

**Total** adds up what renews by itself, for each cycle and for 12 months. What is cancelled, was not set up yet or does not
renew is not in it. Prices are those of the list, before taxes that are added on the invoice. Beside it are the billable
items that wait for an invoice.

### Several services at once

Tick services in **Sales → Services**, domains in **Sales → Domains**, or both under **Products** on the page of a customer, and choose
below the list what is to be done with all of them:

- set the price for each period or guarantee it, set the next due date or the payment method, put off the suspension, or set
  another status. This changes the records and nothing at the panel or registrar. A due date moves no money: what was paid
  stays paid, and nothing is invoiced for the days that are skipped. A price can be set as long as all customers have the
  same currency.
- set the **Billing cycle**, as [described below](#another-billing-cycle-for-several-services).
- have it set up, suspended, resumed or deleted at the panel, or registered, renewed or compared at the registrar.
- lock or unlock domains against transfers, or give them other **Name servers**. The registrars do that at once, and wsctl
  asks for your password if you have not entered it for a few minutes. To unlock several, confirm it for the whole selection.
- delete the records of what has ended. That is possible only on the page of the customer.

Each of them is done on its own. If one cannot be done, such as a due date for something that is paid once, it stays as it
was, and the page says which one and why. All others are done.

### Another billing cycle for several services

**Billing cycle** below the list has all services that you ticked billed in another cycle, such as yearly instead of
monthly. For each of them the form shows the old price and the new one, and what both come to in 12 months, apart for each
currency. The new price is what the catalog asks for in that cycle, options and promotion included. Change it where you
agreed on something else, and enter it where the catalog has none for that cycle. All prices are before the discount of a
customer group.

- Without a **Start**, each service changes as soon as the period ends that has been invoiced.
- With a **Start**, all of them change on that day. The days until then cost what they do now and are invoiced at once, on
  one invoice for each customer.

**Effects** says which invoices follow, with their dates and amounts, and who gets an email. Each customer gets one email
for all of their services, unless you switch that off. Either all services change or none: if one cannot, the form says why.

### Renewals ahead of time

With **Early renewal by customers**, which is off at first, customers can pay for the next period of a service before they get
the invoice for it, with **Renew** on their page **Renewals**. It costs what the next invoice would cost, and the next due date
moves by one period as soon as it is paid.

How early that is possible depends on the cycle. At first it is one full period before the next due date, and less if
you say so. With 0 a cycle cannot be renewed early. A product or an add-on can have **Custom limits for early renewals**.

Only active services can be renewed, and not while an invoice for them is open or their cancellation is requested. If the
renewal is still unpaid on the day on which the service would be invoiced anyway, it is taken off the order, and the service
is invoiced as usual. An order that only renews services is accepted as soon as it is paid, whatever you have chosen for
other orders.

### Domains that somebody else renews

Whoever knows the name of a domain can pay for its renewal without signing in: an agency for its client, or a customer who has
no password at hand. In the store, **Renew domain** beside the search for domains leads there. For each name the page says when
the domain expires, for how many years it can be renewed, and what that costs. It never says who has it.

- The price is that of your list, with the taxes of whoever pays, and with a late fee if the domain has expired. It contains
  the extras that are renewed together with the domain, such as a hidden registrant, so that whoever has it owes nothing for
  them.
- A name that is not with you, one that cannot be renewed yet, and one for which the registry wants a price of its own all get
  the same answer, that they cannot be renewed there.
- The order and its invoice belong to whoever pays, with an account like that of anybody who orders for the first time. In the account of
  the domain nothing changes before the invoice is paid. Then the domain gets the years, an open invoice for the same time
  loses its line, the registrar renews the domain, and its customer gets the usual mail. Their log says that somebody else has
  paid, but not who.
- With **Check orders of new customers** the domain waits until you have accepted the order.
- If the domain has left you by the time that the money comes, the work is under **Operations → Status → Health** among the **Failed
  jobs**, with a link to the invoice, so that you can pay it back.

Whoever is signed in and renews one of their own domains there gets the usual renewal, at the price that you have agreed on.

### A price for some payments only

A product can have a **Number of payments**. After so many periods, of which the first counts even if it was shorter, the
service is **Paid in full**: it goes on running and is not invoiced any more. Staff see the day at the service as **Paid in
full from** and can move or remove it. If they set the status to **Paid in full**, that day is the next due date.

Nothing is left of such a service that could be priced, so its customer cannot change the plan.

### A last day

A product that **ends after** some days is deleted by the daily work when they are over, whatever was paid. They are
counted from the day on which it is set up. Nothing is billed for the time from that day on. The first period costs what
the store says, and a later one that would go beyond the last day costs its share by days. The customer gets a mail,
with the text that you choose at the product under **Farewell email**.

Some days before, a mail reminds the customer of the last day: as many as **Remind about the last day of a service** in
**Settings → Orders and services** says, 3 at first. It leads to the other plans, if customers can change to one. Nobody is reminded of what
they have cancelled, or of what lasted no longer than that from the beginning.

That makes a trial:

- For a trial of a product that costs nothing, make a free product that ends after 14 days. Customers [order it on its own
  page](#what-costs-nothing), and whoever has no domain chooses a [temporary address](#temporary-addresses). With **Possible
  changes** your customers can go on with one that costs something. Then the last day is gone.
- For a first period without charge, give a [promotion](#promotions) of 100 %. The order asks for a payment method then,
  because the next period has its price.

Staff can give every service a last day, under **Ends automatically on**, and take it away. What is already invoiced for
the time after it, and not paid, is taken off the invoices.

## Renewals

Every day wsctl looks for what begins within the days of **Invoice renewals**: services, their add-ons, and domains with
automatic renewal. All of one customer comes on one invoice, which is due on the first day that one of them begins.

The payment method that the customer chose when ordering is the first that the invoice offers, if everything on it agrees.
There are three such numbers: for what is paid for one to six months at once, for what is paid for a year or longer, and for
domains. Who pays for a year may need more time, for example 30 days.

Without **One unpaid invoice per service**, each period is invoiced at its time, also while earlier ones are unpaid. With it, a
service, an add-on or a domain gets no further invoice while one for it is unpaid. As soon as that is paid, the periods that
were missed follow, one with each daily work.

Staff can invoice earlier, with [a new invoice](#a-new-invoice). **Invoice due items** in the menu of a customer does at once what
the daily work would invoice today, for example after you have changed a setting.

### A new invoice

**Invoice** under **New** in the bar at the top makes one from whatever you want to be paid for. You choose the customer and the due date, and then what is
on it:

- **Billable items** lists what waits to be invoiced, with its quantity and its plan. What you tick is invoiced now and
  once, whatever the plan says.
- **Renewals** lists all services, add-ons and domains that go on, with the next period and its price. What you tick is
  invoiced for that one period. What is on an unpaid invoice or a draft already cannot be ticked, and the row leads there. So nobody
  owes two periods because a button was pressed twice.
- **Other** has lines in words of your own, or with the name and price of a product.

Beside it stands the invoice as the customer would get it, with the taxes, and it follows what you change. **Issue** gives it its
number and sends it, unless you take away the tick at the address. **Save draft** keeps it for later.

### Drafts

Nobody but staff sees a draft, and what is on it is not invoiced elsewhere. You write on its page, which saves itself as soon as
you pause: below the title stands when that was last done, or what is not saved yet because something of it is still missing. The
lines show at once what they come to with the taxes.

You can choose another customer, as long as all lines were written by hand and the customer pays in the same currency. They get
a new draft with their own taxes and in their language, and the old one is deleted. A draft with a service, a domain or a
billable item stays with the customer whom that belongs to.

**Issue** gives the draft its number, with all that you have written until then. Beside it you say how:

- **Use credit** pays what the credit of the customer covers. It is on if the customer uses credit for all new invoices. If you turn
  it off, the credit stays there until you give more of it or somebody pays this invoice with it.
- **Send email to** … mails the invoice.

If you delete the draft, all that is on it waits to be invoiced again.

### Work by the hour, and whatever else you are paid for

**Billing → Billable items** holds what is no service: an amount, or hours at a rate. You add one there, on the page of the
customer, or with **New** in the bar at the top, in words of your own or with the name and price of a product. The time worked on
[projects](projects.md#time) becomes such items when it is billed, and so does an amount that staff
[bill from a ticket](support.md#billing-from-a-ticket). The internal note is only for staff. **Export** makes a file for a
spreadsheet of the items that the list has. Each item has a plan:

- **Not scheduled** keeps it until you decide.
- **Next invoice** puts it on what the daily work invoices next for that customer, such as a renewal. The form shows the day on
  which that is.
- **On a day** has the daily work invoice it on that day. Today means with the next daily work.
- **Repeatedly** has it invoiced again every so many days, weeks, months or years, without an end or as often as you
  say.

**Done on** is the day of the work. The invoice says it before the words, and [e-invoices](#e-invoices)
have it as the time of the line. What is invoiced repeatedly has none.

**Enter hours**, beside the button for a new item and in the menu of the customer, is for the hours of a week, or of any other
days: a line for each with its day, what was done, the hours and the rate, up to 100 of them. Another line begins with the day
and the rate of the one before. Below stand the hours and what they come to. Each line becomes an item of its own, and all of
them get the same taxes and the same plan.

The form proposes what an hour costs this customer: the rate that is agreed with the customer, which stands under **Details** on their page;
without one that of their [group](#customer-groups); and without that the one for everybody under **Settings → Invoices**. The
last two are in your currency, and are converted for customers who pay in another one. The same rate holds for the hours of
[projects](projects.md#what-a-project-costs) and for work that you [bill from a ticket](support.md#billing-from-a-ticket). Whatever is
proposed can be changed, and what was entered already stays as it is when a rate changes. If the customer gets another currency,
the rate that is agreed with them is gone, as it says nothing in the new one.

With a day of its own you also say how many days the customer has to pay, and whether they get a mail about the invoice. What
is invoiced on the same day comes on one invoice: it is due on the earliest of these days, and is mailed if anything on it is to
be. Anything else is due after 14 days.

The list opens with all that is not invoiced yet, first what nobody has planned. The other views have what is planned, what was
invoiced for the last time, and everything. Each row says how many hours it is, who recorded it and when, and when it is
invoiced. Below stands what all of it comes to, for each currency.

Tick several items to deal with all of them:

- **Invoice now** gives each customer one invoice for what you chose, at once and once, whatever the plan says. The page of an
  item has the same button. [A new invoice](#a-new-invoice) takes them together with services, domains and other lines.
- **With the next invoice** and **On a day** plan them. What repeats keeps its days, so these are not there as long as such an item
  is ticked.
- **Delete** removes what was never on an invoice.

The page of an item shows the last invoices and the next days in a line, all invoices that it was on with what it came to there,
and what was changed and by whom. **Edit** shows below each field that you change what it was before. It changes only the
invoices that follow. What was on an invoice stays with the books: **Stop** has it not be invoiced any more, and you can plan it
again. If it is taken off an invoice, or the invoice is cancelled, it is back at **Not scheduled**, unless its plan goes on.

### Another due date

A customer may want to pay on the first of the month. **Move due date** on the page of a service takes the new day, which
is at most one billing period later, or a day of the month, of which the next one is meant. Below stand all services of
the customer that can be moved. Tick those that are to be due on the same day, so that they come on one invoice from then
on. One that cannot be due on that day stays as it is.

- **Issue invoice** bills the days from the next due date to the new one, at their share of the price. The page shows how
  that is worked out. All of them are on one invoice, and the services move as soon as it is paid. Until then nothing
  changes, and nothing has changed if you cancel the invoice.
- **No charge** moves them at once, and nobody pays for these days.

To move a service to an earlier day, [edit](#one-service) it and write down another due date.

Nothing is invoiced for a service whose end was asked for, and nothing for an account that is closed.

## Taxes

With **Charge taxes** on, wsctl looks for the [tax rules](first-steps.md#2-taxes) that fit the address of the customer.
There are two levels, for countries where two taxes are due. On each level the most specific rule counts: one for the
[tax class](#tax-classes) before one for everything, and then one for the area before one for the country before one for
everywhere. As long as the address of a customer is not known, they count as someone at the address of your company.

So do visitors until they choose a country, which they can beside the list of products, a product and a search for domains.
From then on their browser remembers it, and the checkout begins with it. Without a choice they are asked there, and what they
enter counts. The language of a browser decides nothing: who reads English can be anywhere. All prices for visitors say which
taxes are in them or come on top, and for which country. Where there are none, they say **No taxes**, or the name of the
[tax rule](first-steps.md#2-taxes) with a rate of 0 %.

- Taxes are charged on the sum of the taxed lines, and each tax is rounded once. Where the law wants it, **Round taxes for
  each line** rounds each tax on each line and adds up the results.
- With **Prices include taxes**, the total is the sum of the prices, and the taxes are taken out of it. The net amount is
  rounded, and the taxes are exactly what is left, so that they always add up.
- Prices that include taxes include those at the address of your company. Who pays no taxes does not pay them either: of 11.90 with 19 %
  in it, they pay 10.00. This is so everywhere, in the shop, in renewals, changes of plan and fixed late fees, and in the
  lists of what recurs. What you write on an invoice or a quote by hand for such a customer is charged as you write it. The form
  says below the lines what they come to with the taxes of whoever is to pay them.
- With **Second tax on top of the first**, the second one is charged on the amount with the first.
- Rates have up to three decimals.
- A credit note takes back the taxes of what it takes back, at the rates of the invoice. Several of them together never take
  back more or less than the invoice charged, to the last cent.
- A rule with a rate of 0 % stands on the invoice with its name. That is a place for the reason why no tax is due.
- Products and add-ons are taxed if they are marked as **Taxable**. **Tax domains** does the same for all domains, and is on at
  first. **Tax late fees** is off at first, as many countries see a late fee as damages, on which there is no tax.
- A line that staff write on an invoice or a quote has a box **Taxed** too. **Tax manually added lines** says whether it is
  ticked at first.
- Buying credit is never taxed. The invoice that is paid from it is.

The rates and the names are fixed when the invoice is written, for a draft on the day of the draft. A change of a rule
counts for the invoices that follow.

In their account, customers read what they pay in the end, with their taxes: for each service and domain, for a plan that they can
change to, and for a renewal. The prices say so, wherever you charge taxes. In the store it is as you enter your prices, with a line below them that names
the taxes. Staff read what was agreed.

Customers read in **Profile** which taxes they pay. Before they save another country, area or tax ID there, they see the
taxes and what they pay each month with them, as it is and as it will be, and on which day the first invoice says so.
Invoices that are issued stay as they are.

### Tax classes

Where not everything has the same rate, or where an authority wants to read what kind of thing you sell, make a
**tax class** in **Settings → Taxes**: a name for your staff, and its **Classification code**, if there is one. Then
choose the class where the box **Taxable** is: in the payment settings of a product, an add-on or a domain extension,
for several extensions at once, for a billable item, and for a line that staff write on an invoice or a quote. What has
no class is taxed as everything else.

- A tax rule can be for one class. It comes before every rule for everything, wherever that one applies: a rule for
  books everywhere also counts in a country with a rule of its own. So one state can tax hosting and another not, or a
  country have a reduced rate. What has a class for which no rule is, only has the code.
- An invoice, a quote or a credit note with several rates has the rate beside each line, and below them the sum of each
  tax with the amount that it is charged on. The same tax at the same rate stands there once, whatever classes it is
  for.
- The code stands below each line of the invoice, and in its [e-invoice](#e-invoices). In India it is the **HSN/SAC**,
  such as 998315 for hosting. It is fixed when the invoice is issued.
- Prices that include taxes include those of the class, so what is left for a customer who pays none depends on it.
- The [books](operating.md#books-for-your-accountant) have what was sold at each rate on the account for that rate.
- A class stays as long as anything is of it. Deleting it takes its rules with it. Invoices keep their taxes and codes.

### Goods and services tax of India

India has one tax that goes to two places. For a rule for all of India, choose **GST, divided by state** and enter the
whole rate, such as 18 %. wsctl does the rest by the state in the address of your company and the one of the customer:

- Within a state, half is charged as CGST and half as SGST. In Andaman and Nicobar, Chandigarh, Dadra and Nagar Haveli
  and Daman and Diu, Ladakh and Lakshadweep it is UTGST.
- From one state to another, all of it is IGST. So it is if your company is outside of India.
- Customers abroad pay none, unless a rule says so. A rule for everywhere with a rate of 0 % puts the words on the
  invoice that an export needs, such as “Supply meant for export under letter of undertaking without payment of
  integrated tax”.

With a **Tax ID**, which is your GSTIN, in the details of your company, invoices and credit notes also say the place of
supply, as the state with its number, such as Karnataka (29), and whether the buyer owes the tax. An invoice number of
India has at most 16 characters: mind that when you choose [how numbers look](#numbers).

### Sales tax of the United States

There the tax is that of the state, the county, the city and sometimes a district together, so one side of a street can
have another rate than the other. A tax service knows them all: Stripe Tax, TaxJar or Avalara AvaTax, with an
[account of yours](integrations.md#tax-services). Connect one, and choose **By exact address** as the **Rate** of a tax rule for
the United States or for one of its states. From then on the service computes the tax of each document for an address there, and
wsctl charges what it says.

- wsctl asks for each invoice and each debit note by itself, and whenever somebody decides what they are to pay: in the
  cart and the checkout, for a renewal, another plan, a quote, an extra of a domain or paid work in a ticket. Each of
  these is a question to the service, which [can cost you something](integrations.md#tax-services).
- It asks about what is left to pay for each thing: what a [promotion](#promotions) or a [bundle](#bundles) takes off comes off
  first.
- wsctl learns no rate from that and keeps none. So such a tax stands on invoices with its name and its amount, without
  a percentage. E-invoices need one, and get the one that the amounts come to.
- The rate in the rule counts where the service does not answer within a few seconds or does not know the address. So
  nobody waits for long, and the daily work bills on time. What is billed stays as it is.
- Lists, mails about what comes, and whatever else only looks ahead use the rate in the rule, and have the sign for
  _about_ before the amount, such as in ~$10.40 or ≈10,40 €. A file for a
  spreadsheet has the column _Estimate_ instead. A visitor of whom only the country is known reads that the tax depends on their exact address.
- Nobody is billed something else than what they have confirmed. If the service says another tax with the order than it
  did before, or does not answer any more, nothing is ordered: the page shows the new total first.
- A credit note gives back the same share of each tax on the invoice as of its price.
- Where your prices contain the tax, the service says how much of them it is, and no total changes.
- **Taxes** under **Billing** in the details of a customer says which service computes theirs.
- A [tax class](#tax-classes) has a field **Code at the tax service** then. With it the service says what the tax on that kind of
  thing is, as many states tax hosting and not domain names, or the other way round. Without it the usual product
  counts that you have chosen at the service.
- Whoever is tax-exempt pays none, and a rule that is more specific counts as before. A rule on the second level adds
  nothing to what a service computes, as that has all taxes in it.
- As such a tax has no rate, your [books](operating.md#books-for-your-accountant) have what was sold with it on the account for
  revenue without tax, and the tax on the account for taxes.

The service is also told what you have sold, so that it knows when you have to register in a state, and prepares your
returns. It gets each invoice once it is paid, each credit note, and each debit note once that is paid, with what was
charged and by the number that the customer sees. **Reports to the tax service** on the page of an invoice for staff shows them,
with the tax that the service has come to by itself. What it refuses is among the [failed
jobs](operating.md#work-in-the-background), with its reason, and can be sent again from there.

- An invoice that is cancelled before anybody has paid is never told. A credit note before the payment is told with it.
- The day that counts is that of the payment, and for a credit note the day on which it was issued. If you file by the
  day of the invoice, take the figures from the [reports](#reports) instead.
- Credit that a customer buys is no sale. What is paid from it is.
- Invoices from before the rule was there are not told.

In which states you have to charge the tax is for you to find out and to enter at the service. Where you have entered nothing,
the tax that it says is zero.

### Rates of the European Union

A company in the European Union that sells to consumers in other member states charges the tax of each of them, once it
sells enough there. **Add EU rules** in **Settings → Taxes** adds a rule on the first level for every member state that
has none for the whole country. The rates come from TEDB, the database in which the European Commission publishes what
the states report, under the licence [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Spain gets rules of 0 % for the Canary Islands, Ceuta and Melilla as well, which are outside of the
common tax area. The list shows your own country and those where you have customers, and has all others of the union in one row,
which opens and closes. A company that sells less than that charges everyone the tax of its own country: choose its rate in place of
the **Rate of each country**, and all of the rules get it.

If you do not sell to private customers in the other member states at all, choose **No sales**. That switches off
**Sell to private customers in other EU countries**, and nobody there can order in the store unless their VAT number was
[confirmed](#reverse-charge). The checkout tells them so. Staff can still enter orders for them, and services that they have
already are renewed as before.

As long as you do sell there and a member state has no rule, private customers in it pay no taxes. The page says of how many states
that is true, the **Sample calculation** shows what one of them pays, and **First steps** calls it missing.

Such a rule has a **Published rate** as its **Source**, that of its own country or of yours. With a **Fixed rate** it keeps what
you enter. wsctl asks for the rates when you save the rule, and then each day before it issues invoices. A rate that has changed is in the **Activity log**, and counts for the
invoices that are written from then on. If nobody answers, the invoices of the day have the rates of the day before, and
wsctl goes on asking for some hours. Then it shows that in **Operations → Status → Health**.

Some regions have rates of their own that are not published in a way that wsctl could follow, such as Madeira and the
Azores. If you sell there, add rules with a fixed rate.

An invoice names the number under which you pay the tax that it charges. That is your **Tax number** in **Settings → Company
details**, unless you enter others there as **Tax numbers in other countries**, for where you are registered as well: an invoice
with the tax of one of these countries names the number of there. If you are in one member state and charge the tax of another
without such a number, the invoice and its credit notes say that you declare it through the one-stop shop. A company from outside the European
Union enters the number that the shop has given to it, which begins with `EU`, for **European Union, one-stop shop**. Whose tax it is
says the rule: that of the country whose published rate it has, or else that of the country that it is for.

Two reports are for what you have to declare. Both begin with this quarter, and **Custom period** has any other time.
**Taxes by country** has the taxable amount and the tax for each country and rate, for the one-stop shop of the European
Union, and **Reverse charge** has the companies that owed the tax themselves, by their VAT number, for the recapitulative
statement. Both count an invoice on the day on which it was paid, each currency by itself.

### Reverse charge

A company in another country that buys from you owes the tax there itself, if it has a valid VAT number. Its invoice
then has no tax and says why, in the words that the law wants in the language of the customer. wsctl does this when all
of these are true:

- Taxes are charged, and the settings have the address of your company.
- The address of the customer is in another country than yours.
- A tax authority has confirmed their VAT number, the number is one of the country of their address, and that country is not Switzerland.

The numbers of companies are public, so one from elsewhere proves nothing: a customer with an address in France and a Spanish number
pays the tax of France. The same holds for a company that has a number only in another country than the one it is in, such as one in Monaco
with a French number. If you have convinced yourself that somebody like that owes the tax themselves, switch on **Tax-exempt** under
[**Terms**](#terms-for-one-customer) on their page. Their invoices then have no tax and do not say why, which a
[custom field that is printed](#custom-fields-on-invoices) can do.

Switzerland has a seller from abroad who is registered there charge its tax to companies as well, so a rule for Switzerland counts for everybody there.
If you have no such rule, nobody there is charged anything.

wsctl asks the authorities that are switched on in **Settings → Tax authorities**. It asks as soon as a number is
entered, and again when the last answer is older than 30 days. **Until a number is confirmed, taxes are charged.** A
customer sees in the account and at the checkout what is known about the number, as far as it decides about their taxes. If an authority does not know it and
they pay taxes for that reason, they get a mail. No customer is told anything while the authority does not answer: wsctl tries again for some hours, then shows it
in **Operations → Status → Health**, and asks again with the next daily work.

Somebody who orders for the first time does not have to wait for that. wsctl asks while they fill in the checkout, and the
sum there has no tax as soon as the authority confirms the number. The name and the address that the authority has for the
number are filled in where they have not written any, and can be changed. If it takes longer than eight seconds, they see
the sum with taxes, and that is what they are charged. The answer is kept with the account that the order makes.

Each answer is kept, with the name and address that the authority has for the number, and with a reference that proves
your question if your own VAT number is in **Settings → Company details**. You find them under **Details** of the customer, with **VAT number checks** beside **Billing**,
where you can ask again as well, and where you read which taxes the customer pays now and on which day the authority is asked
again. A day on which the authority did not answer stands there as well, and changes nothing about the last answer. Nobody can
change any of this. **PDF** makes one document of it, in the language of your installation, for an audit that asks why you
charged no tax. The customer reads on each invoice without tax for this reason
what the authority has last said about the number that is on it: whether it is valid, when that was checked, and the registered name.

What was charged only because the authority had not answered yet is given back. As soon as it confirms the number, a credit
note takes back each invoice that was written while wsctl was waiting, and a new one without the tax takes its place. What
was paid pays the new one, and the rest is credit. If an invoice is on hold, for example because [the money is on
its way](#payments-that-take-some-days), this happens within a day after that ends.

Other invoices keep their taxes: those from before the number was entered, those that were written after an authority had
said that it does not know the number, and those from a time in which no authority was switched on. If one of them should
have had no tax, [replace it with a corrected one](#correcting-an-invoice).

Whether your service falls under the reverse charge, and what you have to report about it, is for you and your tax adviser to
decide. With the authorities switched off, wsctl never applies it.

## Rounding

Amounts are whole numbers of the smallest unit of a currency, such as cents. Shares and percentages are rounded to it, and a
half goes away from zero: 0.5 cents become 1 cent.

## Paying

A customer can pay an invoice in parts. It is paid when the payments and the credit on it reach what there is to pay: its
total, less credit notes, plus debit notes. Only then are services extended, set up or reactivated.

A payment has a reference, and the same reference of the same payment provider is booked only once, however often it is
told. For money that comes without a payment provider, staff use **Record payment** on the page of the invoice. The
amount is what is still open, and what is more than that becomes credit. The same rule protects you from entering one
transfer twice: as soon as you type a reference that a payment has already, that payment is shown below it. Without a
reference it is one of the same customer, day, way and amount. A transfer can be entered without one, and wsctl gives it a number.
So it does with cash and cheques: choose **Other** for them, and say which. Only for a provider that tells of its payments by
itself, such as Stripe, the reference is needed, or the payment would be booked once more when it does. A
program writes `{ "other": "Cheque" }` as the `gateway`, where the name of a provider would stand.
The day of the payment is the day on which the money arrived, which may be before today, and reports count it there.
Above the button stands what will come of it: whether the invoice is paid, which automatic charge is called off, what
becomes credit, and to whom the mail goes.

**Collect** on the page of the invoice takes the money instead. Choose where it comes from, each with what it can pay:

- **A kept payment method**, which is charged at once.
- **Credit** of the customer. If there is none, it cannot be chosen.
- **Payment link**, with which [anybody can pay](#when-somebody-else-pays) what is left. The page shows the link once, and with
  **Send email to** the customer gets it.

The first two can pay a part. Write how much, and collect the rest later, also from somewhere else. Above the button stands
what comes of it. If a charge is declined, nothing is booked, and [the page of the invoice](#one-invoice-at-a-glance) says why.

For everything else, **Record payment** is on the page of a customer, and in **Billing → Payments**, where you first
choose the customer. The number of an invoice, as it stands on a bank statement, finds them as well, and only that invoice is
ticked then. **Direction** says which way the money went:

- **Received.** Beside the amount are the unpaid invoices of the customer, those due first at the top. Each gets what there
  is left to pay for it, until the money is used up. Untick what it does not pay, or write how much an invoice gets: the
  others share what remains. What is left over becomes credit if **Customer credit** is ticked, and is only noted if not.
  The last line says how much of the money is allocated.
- **Paid out**, for what you have paid a customer that belongs to no invoice. wsctl notes it and sends no money. It is taken
  from the credit, which has to be enough for it, or only noted.

With **Send email to**, the customer gets one mail for all of it, which names the amount, the invoices and the credit that
there is now, and has the documents of the invoices that are paid. Otherwise nobody is told, nor of an invoice that is
paid with it.

**Billing → Payments** has all of it, with the invoices that got the money and what became credit. Its views are the money
that came in, that went out, that became credit at least in part, and that is in a dispute that is not over. It can be
narrowed down to a period, a payment method and a currency, searched for a reference, a customer or the number of an
invoice, and [kept as a view](operating.md#saved-views). Below the list stands what all of it comes to, for each currency
by itself: what was received, what was paid out, the fees, and what is left of that. **Export** makes a file for a
spreadsheet of what the list has just then.

The page of a payment says who started it: the customer, your staff, or wsctl with an automatic charge. **Settlement** is
the way of the money: what the customer paid, in which currency if it was another one, what the payment provider kept, with
which payout Stripe, GoCardless, Square or Razorpay sent it to your bank, and the day on which it arrived there, if you [read in what your bank
tells of](#transfers-that-your-bank-tells-of). A payout has the money of many payments, so its amount is that of all of them.
**For** has the invoices that got something of it, with what is on them, and what became credit. **Receipt** is a PDF for
the customer, in their language, which says the same without the fee. The note beside it is for your staff alone, and is
saved where it stands. Below it is all that was done with the payment, and the mails that told of it.

**Edit** on that page puts right what staff have entered: the amount, what it is for, the day, the way, the reference, the
fee and the note. If the amount changes, or what it is for, wsctl takes the payment out of the books and enters it anew in
one step, and both entries stay. The same happens with a payment that your
[accountant has](operating.md#books-for-your-accountant) already, unless only its note changes. Before you save, you see
which invoices are paid then, which are owed again, and what becomes of the credit. A payment of which something was
refunded keeps its amount. What a payment provider told has no **Edit**: of that, only the note is yours.

**Reverse payment**, at the end of the same form or beside the receipt, is for money that never moved. Its invoices are unpaid again, and
the credit that it made is taken back. Both this and another amount need **Refunds** of billing.

A payment in another currency than that of the account is not booked, unless wsctl asked for it [in that
currency](#payments-in-another-currency). As the money has moved all the same, it is [kept for the staff to
decide](integrations.md#payment-providers).

### The first page of customers

Customers begin with an overview of four short lists: their websites and services, their unpaid invoices, their open tickets,
and what is paid for next. As soon as an invoice is overdue, the unpaid invoices come first, with the days since they were
due and the day on which a service is suspended for it. Orders that are pending and quotes that can be accepted are listed as
long as there are any. Contacts see of it what they may see.

### The list of products

**My products** has everything that a customer has and had: websites, other services and domains. A website is a service with a
domain whose product is **Web hosting** or **Reseller hosting**. Each has its plan with its add-ons, how much space it uses, until when it is
paid, whether it renews itself and what it costs. What has ended stays, with the day on which it did. The list can be narrowed
down by plan, status and renewal, searched, and kept as a CSV file.

Several that are ticked are renewed together with one invoice and one payment, or have their automatic renewal switched on or
off. Whatever cannot be changed stays ticked, with the reason. Domains that are ticked have
[more settings](integrations.md#registrars) that are changed together.

### The page of a website

A website has one page under its domain, such as `/sites/example.com`, and any other service has one under its ID. It says
how the service stands, when it is paid for next and by what, and which add-ons, domain and certificate belong to it, each
with its price and the day until which it is paid or valid. A line of days has what happened and what comes: the changes of
the plan, the next payment, and when the certificate and the domain end.

- **Before it runs**, the page shows how far its order is: payment, review and setup, and who has the next step.
- **While it is suspended** for an unpaid invoice, the page leads to paying that one, says that it runs again as soon as the
  payment arrives, and names the day on which the service is deleted with all its data. The mail about it says the same,
  with the amount and where to send it.
- **Once it is cancelled**, the page names its last day, and has **Withdraw cancellation** until then.

Beside it are the mailboxes, [the backups](integrations.md#the-backups-of-a-website), the use of the last twelve months, the sign-in details and the plan, as far as [the
panel](integrations.md) has something for them and a contact may see them. The use can be kept as a CSV file, day by day.

### The orders of a customer

**Orders** has everything that a customer has ordered: new products and domains, renewals paid ahead, and
[changes of a plan](#changing-a-plan). Each says what was ordered, what it is for, and how it stands: unpaid, in progress,
completed or cancelled. Customers do not read that an order was marked as fraud, but that it is cancelled. The list can be
narrowed down by status, product and day, searched by number and by what is in an order, and kept as a CSV file.

An order stays what it was. If a service gets another plan, quantity or domain later, its order and its invoices still say
what was ordered and billed then, for customers as for staff. So do the report on products, and what a
promotion has sold.

The page of an order has what each thing in it costs, its invoice, what the customer wrote with it, and what happened to it
and to its invoice. As long as nothing of an order is paid, runs or is on its way, the customer can cancel it, and its
invoice with it. A transfer that is only announced does not keep them from that. If you [cancel unpaid orders](#what-staff-do-with-an-order),
the page also says on which day that happens, which is never before the last day on which a transfer is waited for.
What the customer wrote can be changed until the order is accepted.

What happened names those who sign in to the account. Of your staff it says only that it was staff. Contacts read about
invoices, services and domains what they may see of them.

### All renewals of a customer

The page **Renewals** has every service with its add-ons and every domain that is paid for again and again: until when it is
paid, by which [kept payment method](#kept-payment-methods), and what the next period costs with the taxes. Below it is what each of the next
twelve months will cost, with what is overdue in the first of them. It can be kept as a CSV file. What does not renew itself has the
day on which it ends in the place of an amount.

**Auto-renewal** is a switch for each of them, and what it did can be undone right away. For a domain it says whether the domain is
renewed. For a service, off asks for its end after the time that is paid, and on withdraws that. So it can be switched for
services only with **Cancellation by customers**.

### The invoices of a customer

**Invoices** has every invoice of a customer, with what it is for, how it was paid or what will be charged for it, and how it
stands. Of an unpaid invoice the list has what is left to pay, and below that its total if it differs. Above them is what is unpaid, when the next payment is due, and what the customer has paid this year; as soon as
something is overdue, how many invoices are, and the day on which the first service is suspended for one. The list can be
narrowed down by status, website and year, searched by number, contents and amount, and kept as a CSV file. Invoices that are
ticked are downloaded as one PDF.

An invoice says how its amounts come about: **Calculation** beside its contents has the period of each line, and where a line
is for a part of a billing period only, the full price and the days of it. That is so for a first period that ends on a fixed
day of the month, for a change of plan, where the unused days of the old plan stand below the new one, for a last period
before a service ends, and for a due date that was moved. Below the lines are the net amount and the sum of each tax. A line
that stands [for several alike](#customer-groups) has only its amount. The payments beside them name also what credit paid, and
what of it came back. The lines can be kept as a CSV file.

**Scheduled** below the list says what comes next by itself: the day on which each renewal is invoiced, the day on which its
[payment method is charged](#kept-payment-methods) or, without one, on which it is due, and the same for what is unpaid now.
Contacts read there about services and domains what they may see of them.

Payments name the card or the account that was charged if the payment provider tells it, such as Visa •••• 4242, and
the provider otherwise. Each has a page of its own, to which its reference leads: which invoices got how much of it, what
became credit, what went back since, and for each service and domain that it was for until when that is paid and what is due
next. **Receipt** there is a PDF for all of it, and one for each invoice if it paid several. A refund has such a page too, which
leads to the payment.

### Several invoices at once

Customers with more than one unpaid invoice pay all of them with one click, on their first page or above their invoices, or
tick in the list which. They pay the sum with one payment, in any way that you offer. Each invoice stays as it is and gets its part. Nothing new is owed:
what brings the invoices together has no number, and neither lists nor reports know it. If one of them is paid in
another way meanwhile, only the rest is asked for, and what arrives too much becomes credit. The page shows the net sum and
each tax of all of them, as long as nothing of any was paid or corrected. It also lists the payments that have come for them, and
says which one is on its way, so that nobody pays twice. For each product that waits for them it says what happens next if nobody
pays, such as its suspension, and until when it is paid otherwise. Every form that pays names who gets the receipt by mail.
There they can enter another address for the receipt, such as that of their bookkeeping. It gets this one receipt in addition,
with the invoices as files and no link into the account. Those of the account still get theirs, nothing about the account or its contacts changes,
and wsctl forgets the address once the receipt is sent, when the payment fails or another one is begun, and after 60 days at the latest.

Staff can ask for it as well. **One payment with other invoices** on the page of an invoice lists what else the customer has not paid,
with a sum of what is ticked, and money at your bank that is probably from them. From there staff mail a
[link](#when-somebody-else-pays) to the customer, who finds the payment in their account as well, or to anybody else who
pays. They say for how long it is good and whether the invoices are attached. **Copy link** makes the link without a mail, for
staff to pass on. You can switch this off for customers under **Joint payment of several invoices** in the settings. Staff can always do it.

### When somebody else pays

**Payment link** on the page of an invoice, or of several that are paid at once, makes a link with which somebody pays them
without an account, such as the accountant of the customer. The customer chooses for how long it is good, 14 days at first, and
copies it or has wsctl send it by mail, with a few words of their own and with the invoices as files. Whoever may pay the
invoices of an account can do this. wsctl sends it only for those who have [confirmed their own
address](security.md#whose-an-address-is). Others copy the link.

Whoever has the link sees who the customer is, the invoices that it is for, their files and what is left to pay, and nothing else
of the account. They pay in any way that you offer, and get the receipt at the address that they enter. Nothing of what they pay
with is kept, neither by wsctl nor by the payment provider. A way that charges only what is kept for the customer, such as a
bank debit through GoCardless, is not offered to them.

Once everything is paid, the link says so and does nothing more. After its last day, or when the customer takes it back, which
they do beside the invoice, it says only that it is no longer valid. Of the link itself wsctl keeps a digest, so nobody can
read it from the database. An account makes at most 20 links in a day.

### Credit

Credit is money that the customer has with you. It comes from

- buying it,
- paying too much, paying twice, or paying an invoice that was cancelled,
- a refund that you give as credit,
- a downgrade, if you allow it,
- commissions that are paid out as credit,
- staff, who [enter an amount](#adjusting-credit) with a reason that the customer reads.

**Billing → Credit and corrections → Customer credit** lists every customer who has any: how much, what gave it last, when it
changed, and what will take it next, which is a draft, or the invoice of the next renewal on its day. **Manual** stands
there if the invoices of the customer take no credit by themselves. Below are all changes of all customers. The figures
above are in your default currency. **Credit given** under **Reports** lists day by day what came to the credit of each
account, and why.

With **Pay with credit**, which is on at first, each new invoice takes what it can from the credit. Otherwise customers
and staff decide for each invoice. Customers can turn this on or off for their account, on their page **Credit** and on
that of their payment methods, and what they choose there counts from then on, whatever the setting is. A customer who
pays can use the credit and pay the rest in another way in one step. Credit cannot buy credit.

**Credit** under **Billing** on the page of the customer lists each change with what it was for and its invoice. The list can be
searched, narrowed down to a kind or a year, and kept as a file for a spreadsheet. Above it stand the credit, and what was
added, used and earned as commission in this year.

Customers add credit in front of that page. They choose an amount and a payment method, and pay at once: a kept method is
charged, and otherwise the payment provider takes over. If the payment fails, the invoice for the credit stays, and can be
paid in another way. Under **Suggested amounts** you enter up to six amounts that they can choose with one click.

You decide how much credit customers can buy: the smallest and the largest amount at once, the balance up to which they can add,
and whether only those with an active order can add any. Amounts are in your default currency and converted for the others. What
a customer has ordered and not paid yet counts towards the balance. Credit that comes from refunds or overpayments is never
refused.

#### Adjusting credit

**Adjust credit** is on the list of all customers' credit and under **Billing** on the page of a customer. It has three kinds:

- **Add** gives an amount, with whether it is compensation, goodwill, a promotion or a correction. That word is for your
  staff. The reason that you write is what the customer reads.
- **Deduct** takes an amount away, never more than there is.
- **Invoice** mails the customer an invoice for the amount, which becomes credit once it is paid. The limits above do not
  bind staff.

If the invoices of the customer take credit by themselves, credit that you give pays the open ones at once, the one that is
due first before the others. The form shows which, and what is left, before you send it. With **Notify the customer by email**
a mail says what was changed, why, and how much credit there is now.

### Payouts to a bank account

With **Payout of credit** and **Payout of commission to bank accounts**, which are both off at first,
customers can ask you to send them their credit, or what they have [earned](#affiliates). They do it on their page
**Credit** or **Affiliate program**, with the amount and the holder and number of the account, and enter their password.
Next time they can choose the same account again, of which the page shows only how its number ends. A mail confirms what
was asked for, so that they notice if it was somebody else. What they had paid with a transfer for a contract from which they have
[withdrawn](#withdrawing) can be sent in any case, also while the first of the two is off.

wsctl sends no money. Each request waits in [**Workbench → To do**](operating.md#what-waits) for whoever may change
billing. Its page has the bank account to copy. Once you have made the transfer, **Mark as sent** takes the day and the
reference, books it, and tells the customer. **Decline** tells the customer why.

Credit leaves the account when it is asked for, so that nothing else is paid with it meanwhile, and comes back if you
decline or the customer withdraws the request. Commission stays where it is until you have sent it, and cannot be paid out
in another way while it waits. An account cannot be erased while a payout waits.

### Kept payment methods

Cards and bank accounts are kept at Stripe, Authorize.net, Adyen and Square, mandates at GoCardless, Mollie and Razorpay, and PayPal
accounts at PayPal, and never at wsctl. Only the mandates for [debits through your own
bank](integrations.md#sepa-debits-through-your-own-bank) are kept here. All but GoCardless keep them only if **Keep payment methods for
renewals** is on there. A customer gives one when paying at Stripe, or without paying with **Add** on their page of
payment methods, where they also choose its name, its place among the others and its address. While nothing keeps payment
methods, customers do not have this page in their navigation, and it says that each invoice is paid by itself.

Staff add one on the page of the customer, in **Payment methods** under **Billing**. Either they open the form of the
provider there, for what the customer tells them, except for PayPal: only the customer can sign in to their PayPal account to
approve it. Or they **ask for it with a link**, so that no number of a card passes through their hands. For the link they
choose

- who of the account gets it by mail, and for how many days it is good, at most 60,
- at which providers the method can be kept, and at Stripe also which kinds it can be, such as a card or a SEPA Direct
  Debit, of those that you have switched on there,
- which unpaid invoices are charged to it at once,
- whether it is charged before the others from then on, and whether renewals are charged automatically.

Whoever has the link leaves the method without signing in. They see who the customer is, which invoices are charged at once and
whether later ones are, and nothing else of the account. The link is good for one method. A customer has one such link at a
time: a new one takes the place of the one before, and staff can withdraw it. If the provider confirms the method only later,
as with some bank accounts, the method is kept then, and the invoices are not charged with the link. If a charge is declined,
the method stays and the invoice is still to be paid. The log of the account says when a link was sent and to whom.

There, a payment method gets a name of its own and an address for its bills, if that is not the one of the account. The end
of a card can be changed after the bank has sent a new one; Stripe learns both. When the bank tells Stripe of a new end
or number by itself, wsctl takes it over. A bank account has no end.

Customers put them in the order in which they are charged, and with **Set as default** staff put one first. Whether
customers can also remove one is **Deletion of saved payment methods by customers** in **Settings → Invoices**. If it is off,
only staff can, so that renewals are charged as agreed. Before one is removed, the customer sees what it would have paid and
what is charged instead. Removing one here removes it at the provider as well. wsctl charges the first one:

- on the day when the invoice is due, or so many days before as **Charge saved payment methods** says,
- and, if it was declined, again so many days after the first try and so often as **Charge again after a decline** says.
  Providers count declined tries and may block a card after too many, so wsctl does not try every day.

If the first one is declined, the next one is charged at once, and so on to the last. The customer gets a mail only if none
of them pays. A card whose last month has passed is charged after all others, wherever it stands. If the provider cannot be
reached, nothing was declined, and the same one is charged again a little later.

Customers decide on the same page how that goes for their account:

- **Automatic charges**: without them, the customer pays each invoice by hand. Staff see and change the same as **Manual
  payment only**, among the [terms of the customer](#terms-for-one-customer).
- **Notice before a charge**: a mail so many days before the first charge of an invoice, with the amount and the payment
  method.
- **Charge on day of the month**, such as the day after payday: whatever is due from that day up to the same day of the next month
  is charged together on it, so never later than it is due. In a month without the day, the last one counts. Renewals are
  invoiced as much earlier, so that the customer knows of each charge as long as others do. An invoice that is issued only after the
  day is charged when it is due, as is one whose due date you change. Another day holds for the invoices from then on.
- **Limit per charge**: an invoice above it is not charged by itself. It is in the currency of the account, and is gone if
  that changes.
- **After a decline, charge the next one**: without it, only the first one is charged.

Below that are the coming charges, and every charge that was made or declined. Staff read what a customer has chosen below
the payment methods on the page of the customer, such as when somebody asks why their credit was not used.

Customers can move the next charge of an invoice to a later day, from the menu of its page. **Postponement of charges by customers** in **Settings → Invoices** says how many days after the one on which the invoice is due that can be, seven at
first; if it is empty, customers cannot move any. They never get as far as a day on which a late fee is added, or something is
suspended or ends. Until the new day the invoice shows **Charge postponed**, the customer gets no reminders, and can still pay by
themselves.

It charges what a customer owes: renewals, and invoices that staff wrote. It does not charge the invoice of an order, of a
change of plan or of credit, which the customer pays by themselves or not at all. If a charge is declined, the customer gets
a mail. A payment that the bank wants the customer to confirm counts as declined.

What came of each attempt to pay stands on [the page of the invoice](#one-invoice-at-a-glance) and in its log, which the
[API](api.md) gives as well: when a customer went on to a provider, which kept payment method was charged with how much, by whom, and what
the provider said if it failed. A customer reads on the page of the invoice which attempts failed, when, and with
which payment method, and whether its card had expired. The page also names the days ahead on which it is charged, and on
which something is suspended or ends if nobody pays.

Each charge tells the provider who started it, as banks want to know: the customer, who pays an invoice on its page with
a kept payment method, or you, when wsctl charges by itself or staff charge one.
[Integrations](integrations.md#payment-providers) says what each provider is told. A mandate kept at Mollie is charged
only without the customer, so it is not offered on the page of an invoice; customers pay there on a page of Mollie.

**Card expiry notices** sends a mail for each card in its last month, on the day of the month that you choose, and
once more if the bank sends a card that ends later. A card whose last month has passed is removed here and at the
provider on the first of the next month if **Keep expired cards** is off. It is on at first, as some banks still
let such a card pay, and customers see on their page that it has ended.

### The payment provider of a service and of an invoice

A service has the payment provider that the customer chose in the order, and its renewals have it too, if all services on
one invoice agree. It decides what is charged: only a payment method kept at that provider, and nothing for a bank
transfer. If a customer who pays by card has none kept, they get one mail at the first try, which leads to the invoice.
Without a provider, any kept payment method is charged.

Staff change the provider of a service in its form, and that of an unpaid invoice with **Choose the payment provider**. In
the form of a service they can also choose a [kept payment method](#kept-payment-methods), such as the card of one
department. It is charged for the renewals of the service before the others, which follow if it is declined. Once it is
removed or its last month has passed, the others are charged in their order again.
Customers can pay an invoice through any provider, unless **Choice of payment provider per invoice** is off. Then they
pay through the one of the invoice.

A provider that is switched off is as if none had been chosen: customers pay the invoices of its services through any other,
and what is kept with it is charged no more, but another kept payment method is.

#### Leaving a payment provider

The page of a provider under **Connections** counts what depends on it: services, domains, drafts and unpaid invoices that are paid
through it, customers who prefer it, and customers with a kept payment method there. **Replace provider** ends that in one step:

- The provider is switched off. Payments under way still arrive, and [refunds](#refunds) of what was paid through it still work, as long as you have the
  account there.
- All of these are paid through the provider that you choose in its place, or, if you choose none, as each customer likes. Where the
  new one does not take the currency of a customer, it is as if none had been chosen.
- Customers who have a payment method kept there and at no other provider can be asked for a new one in an email. That is offered if another provider in use keeps
  payment methods for renewals.

What is kept at the former provider stays there, in case you switch it on again, until you or the customer remove it. wsctl does not
move cards from one provider to another: no provider gives their numbers to anybody but another provider. Each customer concerned
has an entry in the log.

### How customers see the ways to pay

**Settings → Payment methods** has the providers that are set up, in the order in which customers see them. Drag them into
another order, or move them with the arrow keys. The boxes in the table say what each way is for, and both hold at once:

- **Orders**: the order form offers it.
- **Invoices**: invoices that are paid by hand offer it. A way that was already chosen for an invoice still pays it.
- **Renewals**: wsctl charges what the customer left with this provider when an invoice falls due. If it is off, the
  customer can still pay with it by hand.

Choose a way to change more about it:

- **Name for customers**, in each language that you want. The button then says "Pay with" and the name, and the order form
  lists the name. In a language without one, customers read the usual text, such as "Pay with PayPal", which is one of the
  [texts of the pages](customizing.md#say-it-in-your-words).
- **Currencies of the invoices**: it is only for invoices in these currencies. None chosen means all that the provider takes.
- **Payment currency**: a currency that the provider takes instead of the currency of the invoice.
- **Money arrives within, in working days**: customers read it beside the way, such as "Up to 2 working days", and 0 says that it is
  there at once. Without a number they read nothing of that.
- **Customer groups**: it is only for customers in these groups. None chosen means everybody. Visitors who are not signed
  in are in no group, so the order form does not show them such a way.
- **Minimum amount** and **Maximum amount**, in your default currency. In another currency they are converted at the
  [exchange rate](#several-currencies) of the moment. They hold for what is paid at once, so for several invoices together
  their sum counts.

A **product** can rule ways out as well, such as cards for what is often charged back: **Only payable with** on its page **Prices**
has those that are left. Without any, all are. It holds for the order, for every invoice after it and for what is charged by
itself:

- An order with several products offers what all of them allow. If that is nothing, the order says so, and customers order them
  one by one. Several invoices that are paid at once are treated in the same way.
- An invoice keeps what held when it was made, so a change is for what you sell and renew from then on. If services on one
  invoice have no way in common, it can be paid in any.
- The provider that a service or an invoice [already has](#the-payment-provider-of-a-service-and-of-an-invoice), from its order or
  because staff chose it, pays it all the same.

What a way is not for, it neither offers nor charges by itself, whatever the customer left with it. As long as a way is only
for a currency or a group, that currency or group cannot be deleted, as the way would then be for everybody.

The boxes are for customers. Staff who enter an order can also agree on a way that the order form does not offer, and staff
can choose any for an invoice, but none takes what it is not for.

**Preview** shows what a customer is offered: choose one, and each way says whether it is available, or whether the currency
or the group is in the way.

### Payments in another currency

A way with a **Payment currency** asks the provider for what is owed in that currency, at the [exchange
rate](#several-currencies) of the moment. The customer sees the rate and the amount before they pay. That rate holds for a day for the same amount, so that what the customer saw
is what is taken, even if the rates change in between. The books stay in the currency of the invoice:

- A payment settles what it was asked for. If the provider takes less or more, it settles as much at the same rate.
- Its fee, a refund and a dispute in that currency count by the share of the payment: half of what was taken is half of
  what it settled. A refund from wsctl asks the provider to pay back in that currency, in the same share.
- What the provider took, and the rate, stand beside the payment on the page of the transaction, on the statement of the
  customer and in the description of the journal.
- A bank transfer names the amount in that currency. Staff enter what it settled, as for any payment
  that they enter.

The provider pays out in the currency that it took, on another day and maybe at another rate. wsctl does not book that
difference: what arrives in your bank account, and its gain or loss of exchange, is for your own bookkeeping.

### Payments that take some days

A bank debit or a transfer is under way for days. Payment providers tell wsctl when one begins, it knows of [its
own debits](#debits-through-your-own-bank) anyway, and
the invoice then shows **Payment under way** for at most 14 days, or as many as **Wait for a payment under way** in **Settings →
Billing flow** says. For a payment that only you know of, staff [put the invoice on hold](#invoices-on-hold). A customer who pays by bank transfer
can announce the transfer: the invoice then shows **Awaiting bank transfer**, and wsctl waits as many days as **Wait for announced
transfers** in **Settings → Invoices** says, seven at first, and never shorter than until the invoice is due. If that is empty, customers cannot announce any. Announcing it once more does not make
the wait longer, and as long as nothing has arrived they can take it back on the page of the transfer. Whoever has ordered with a
transfer can also press **Change payment method** at the order, if there is anything else to pay with. Until they have
chosen something there, the transfer is waited for as before. In the meantime

- the customer gets no reminders, is not charged and pays no late fee,
- what the invoice is for is neither suspended nor deleted, and
- nobody can begin another payment for it. Staff can still enter what has arrived.

When a provider tells of such a payment, the customer gets a mail that says so, and that nothing more is to be done. If the
provider says that it failed, the customer gets a mail as well and everything goes on at once. If it has not arrived on the
last day, everything goes on as well, and the log says so. A service that was suspended before runs again only when the money
is there.

### Debits through your own bank

With [SEPA debits through your own bank](integrations.md#sepa-debits-through-your-own-bank), wsctl takes the place of the
payment provider, and you hand in the files. They are in **Billing → Payments → Direct debits**.

1. An invoice is paid with a mandate, by the customer or because it is due. The customer gets a mail with the amount and the
   day on which it is taken, which is as many days away as the mandate says, and never a day on which banks are closed. The
   invoice shows **Payment under way**.
2. Two bank days before, the daily work makes a file of all debits that are due then. It waits for you in [**Workbench → To
   do**](operating.md#what-waits), which says until when the bank takes it. Load it down, upload it in the online banking of your bank, and choose **Mark as handed in**.
3. On the day itself, the daily work books the payments. Your bank writes one sum with the name of the file, and once
   you [read in its statement](#transfers-that-your-bank-tells-of) wsctl recognizes it.

If nobody has handed a file in by then, its debits go into a new one for the next day on which it is possible. Whoever wants it
sooner or later makes a file under **Waiting for a file** with a day of their own. **Leave out** takes a debit out before it is in a file: the invoice
is owed as before. A debit is left out by itself if its invoice was paid in another way in the meantime, or if the mandate has ended.

A bank account may be empty or closed, and its holder can have the money back for eight weeks without a reason. The statement of
your bank says so, and with automatic matching wsctl notes it by itself. Otherwise choose **Record return** beside the debit, and
the reason. If the money was not booked yet, the invoice is unpaid again and the customer gets a mail. If it was, the payment is taken
back as a lost [dispute](#disputes-and-payments-taken-back). An account that takes no debits, or a mandate that the holder
denies, is removed from the kept payment methods, so that it is not tried again. The fees of your bank are not booked.

A mandate that nobody has used for three years is over, as the rules of SEPA say. wsctl keeps an ended mandate for 14 months after its
last debit, also when its customer is [erased](security.md#erasing-a-customer), as the bank can ask for it for that long. One that was
never used is deleted at once then.

### Transfers that your bank tells of

wsctl reads the statements that your bank lets you download: open **Billing → Payments → Bank payments** and choose **Upload
statement**. It takes the formats CAMT.052, CAMT.053 and CAMT.054 of ISO 20022, MT940 of SWIFT, and tables in CSV, up to 10
MB. Before anything is kept you see which account and which days the file is about, how many payments are new, and how many
were imported before. So the days of two files may overlap. What went out of the account is only counted and never kept, as
your wages and your rent are nobody's business in billing. Only a [debit that came back](#debits-through-your-own-bank) is noted, if
wsctl has collected it.

Choose one of the first formats if your bank has them, as they say all of themselves. A table has other columns at every bank, so
wsctl guesses from their names and from what is in them what each one means, and shows it with an example:

- A payment needs a date and an amount. The amount can have its sign, a column beside it can say whether money came or went, or
  what came and what went have a column each. Several columns can be parts of the text.
- The number of your account and its currency are asked for unless the file says them.
- Whatever you change shows at once how many payments are found. Look at the period above all: days such as 05/12/2026 can be
  read in two ways.
- wsctl remembers it for the next file with the same columns.

Keep to one format for each account. Two files of different formats tell of the same payment in different words, so that it would
come twice.

**Record as** is the way to pay under which the payments get into the books. With automatic matching, a payment is booked at once
if all three agree: its text names unpaid invoices, whoever paid is their customer, and the amount is what is left to pay of them.
All others wait under **Unmatched**:

1. Tick the payment. The invoices that its text names are ticked beside it already.
2. Tick what else it is for. The search finds unpaid invoices by their number, customer or amount, and with a customer also
   their drafts and their credit. Each invoice gets what it needs as long as there is money left, and you can change how much.
3. If there is too little, choose what becomes of the difference: **Waive** takes it back with a credit note, and **Leave unpaid**
   leaves the invoice open. What no invoice gets becomes credit of the customer.
4. Look at the effects, such as a service that runs again, and choose **Match**. The customer gets one mail for each payment that
   you match, and one for an invoice that is issued by it and not paid in full. Without the tick at **Send email** they get none.

So that nobody is reminded of what they have paid, unmatched money is on the page of an unpaid invoice and beside its customer
under **Overdue** if it is probably from them: its payer was remembered for them, or else its text names one of their unpaid
invoices, or it was paid in their name. The amount leads here, with their money on one side and their invoices on the other.

A draft that gets some of the money is issued by that. With **Remember payer**, wsctl knows from then on that money from this
account is from this customer, whatever the name of the account is. Several payments in one currency can be ticked at once.

Money that is from no customer, such as a refund from the tax office, is out of the way with **Ignore**, and comes back with
**Reopen**. A matched payment leads to its page. If it is taken out of the books there, the money waits here again.

Stripe, GoCardless, Square and Razorpay send you the money of many payments at once, and wsctl asks them every day what they have sent. With
automatic matching, such a payout is recognized when it arrives: the amount is the same, the day is near the one that the
provider told, and the text has what the provider lets the bank write. It is then no payment of a customer, stands under **Matched**
with its number, and is on the page of each of its payments. If two could be meant, it waits for you as any other. If it was
recognized wrongly, tick it and choose **Reopen**. Mollie tells of its payouts only to whoever signs in there, and PayPal sends nothing by itself.

### What is owed at a glance

**Billing → Invoices** has its parts below the title: **All**, **Unpaid**, **Overdue**, **On hold** and **Drafts**, each with how
many are in it. The search and the filters narrow these numbers down as well, such as to the invoices of last month. A search for
an amount, such as `39.08`, finds the invoices over it and those of which just that is open. The last row says what all invoices of
the part come to, for each currency by itself, however many pages there are. **Export** makes a file of all of them for a
spreadsheet.

Unpaid invoices say how they are to be paid and what is **Scheduled**: what wsctl does next if nobody pays, and on which day. That
is a reminder, a charge, an overdue notice, a late fee, the suspension or termination of a service, or the cancellation of the
invoice, or the day on which a domain ends that the invoice would renew. It follows from your rules, from the terms of the customer
and from what was done before, so it changes as soon as one of them does. A card that has expired is said to be, as it cannot be
charged. **Overdue** can be narrowed down to what is late for at least 7, 14, 30, 60 or 90 days, and to what a colleague looks
after or nobody does. Above it stand how many invoices of how many customers match, since when the first of them is due, on which day
the first service is suspended, and what is owed: converted to your default currency, with each currency by itself and the rates
below. Each invoice has what it is for and the last mail about it. The report **Unpaid invoices**
and its file have the same step and day for each.

Tick some invoices to do something to all of them. A bar at the lower edge has the likeliest as buttons, and the rest in its menu:

| What                                 | With which invoices        | What happens                                                             |
| ------------------------------------ | -------------------------- | ------------------------------------------------------------------------ |
| **Send reminder**                    | unpaid, with exceptions    | As [below](#reminders-of-your-own)                                       |
| **Collect**                          | unpaid, with a method kept | Each is charged now, as on the day on which that happens by itself       |
| **One payment for several invoices** | unpaid, of one customer    | Leads to the form that makes a [link](#when-somebody-else-pays) for them |
| **Suspend services**                 | overdue, for a service     | Their late services are suspended now, and customers are told            |
| **Send again**                       | unpaid or paid             | Each customer gets the mail about the invoice, or the receipt, again     |
| **Put on hold**                      | unpaid                     | As [below](#invoices-on-hold), with the same day for all                 |
| **Assign**                           | overdue                    | A colleague looks after them, or nobody does any more                    |
| **Cancel invoices**                  | drafts or unpaid           | With one reason for all of them                                          |
| **Merge invoices**                   | unpaid, of one customer    | As [with others](#copies-parts-and-one-for-several)                      |
| **Open as PDF**                      | all that have a number     | One file with all of them                                                |

An action is offered only if it fits all that you chose. What is refused stays ticked, with the reason. All others are done.

**Collect** charges the payment method that each customer keeps for that, and after one that was declined the next one, if they
want that. Whoever does not pay by themselves, or not so much, is not charged. What came of it is on the page of each invoice
soon after. **Suspend services** does for the chosen invoices what [your rules](#a-renewal-from-invoice-to-suspension) would do
later. It spares whoever they spare, such as customers whose money is on its way or who have named a day.

**Send reminder** is on the page of an invoice as well, with the same form.

### One invoice at a glance

The page of an invoice says at its head how many days it is late, and with what it is to be paid. A card that has expired is red
there, as it cannot be charged. The line below leads from the last reminder, the last overdue notice and the last charge that
failed to what comes next if nobody pays: a charge, a notice, a late fee, the suspension of what it is for.

**Failed payments** has each attempt with its provider, its payment method and its reason, and below that the code and the words
of the provider, which only staff see. **Activity log** has who did what, and which mails went to whom.

The course of an unpaid invoice also says when the customer last opened it on its page. That counts once a day for each person of
the account, and not for staff who look at the account. Whoever only reads the mail or the PDF is not seen, so an invoice without
that line may well have been read.

**Related** leads to up to five other unpaid invoices of the customer with what is left to pay of each, and says in which format
the invoice goes out as an e-invoice, if its recipient gets one. **New project** in the menu begins a
[project](projects.md) that is linked to the invoice.

### Invoices as a file

**Export** above the list of **Billing → Invoices** makes one file of the invoices of some days. The form begins with what the
list shows, and can be narrowed down by status, payment method and customer. It says how many documents there are, and about how
large the file would be in each format:

- one PDF with all of them, of up to 500 documents
- a ZIP archive with a PDF for each
- a ZIP archive with the e-invoices alone, of those invoices that have one. What is delivered as Factur-X is a PDF, and
  everything else is XML in the syntax UBL.
- a CSV file with a line for each

Archives and CSV files have up to 10,000 documents. Drafts are never in a file, and pro forma invoices neither, as they are
issued again as an invoice once they are paid. With **Include credit notes and debit notes**, those that were issued on
these days are in it as well, whichever day their invoice is from. In a CSV file the amounts of credit notes are negative, so
that all amounts of a currency add up.

**Export automatically on the 1st of each month** has the invoices of the month before go to whoever files them, such as your
tax adviser, under the same conditions and in the same format. It needs the permission to change billing. Recipients who work for you
come to the form with their link. All others get a link to a page with this one file, for which they need no account. It is
valid for 60 days, and no longer than they are among the recipients. **Save** changes conditions, format and recipients without a download. The
mail is among those that go out regularly in **Reports**, where it can be paused or sent at once.

### Reminders of your own

**Overdue** lists the invoices below their customers: whoever has been late for longest comes first, with their address, how they
pay and what they owe. The filter **Group by** takes the customers away. Tick a customer to choose everything that is shown of
them, up to the 20 invoices that have been due for longest, and press **Send reminder**.

A customer gets one mail about all of their invoices that you have chosen, whatever the automatic reminders do. With **Payment
link** it leads to one page where all of them are paid at once, and with **Invoices as PDF** they go along as files, which is
ticked at first if other mails have them too. **Template** has the usual text and those of your own templates about invoices that
need no more than a reminder tells. If the customer has named a day on which they pay, enter it as **Agreed payment date**. Until that day has passed

- they get no reminders, are not charged and pay no late fee,
- what the invoices are for is neither suspended nor deleted, and
- they can pay at any time, unlike while a payment is [under way](#payments-that-take-some-days).

If the money is not there by then, everything goes on the next day, and the log says so.

Before you send it, the form shows who gets it, with their addresses, and the **Effects**: how many mails go out, and which services are suspended on another day than
before. wsctl finds them out by doing all of it and taking it back again, so they are what will happen, as long as nothing else
changes meanwhile. An invoice that is paid, on its way or in collection cannot be reminded of, and neither can one that the
customer objects to or whose charge they have postponed.

### Invoices on hold

**Put on hold** leaves an unpaid invoice alone. Meanwhile it is not reminded of, not charged and gets no late fee, and
nothing that it is for is suspended or deleted. There are three kinds:

| Type                | Until when                                            | What changes on the invoice              |
| ------------------- | ----------------------------------------------------- | ---------------------------------------- |
| **Later due date**  | The new day, from which reminders and notices restart | Only the day until which it can be paid  |
| **Awaited payment** | The day by which the money should have arrived        | Nothing. After that day, all goes on     |
| **Collection**      | No end, until you choose **Recall from collection**   | Nothing. The customer can still pay here |

If nothing but the day is another one, **Move due date** in the menu of the invoice asks for no more than that.

You can name the ticket in which this was agreed, which then links to the invoice and back. An internal note is kept
as a [note](operating.md#notes) about the invoice. With **Send email to** the customer hears of it as well: the new day, the
day until which you wait, or that somebody else collects the debt. Before you press the button, the form says on which day
reminders and charges go on, and to which day each suspension moves.

What was suspended before stays suspended. A payment that a provider has told of cannot be replaced by another hold before
it has arrived or failed. Staff find all that is on hold under **On hold**.

### Late fee

With **Charge a late fee**, it is a percentage of the total of the invoice, or a fixed amount in your default currency
that is converted for others. To a percentage you can add a minimum, which is in your default currency as well. The fee
is added once, so many days after the invoice was due, to invoices that a customer owes in the sense above. A customer
with **No late fees** is spared, and [rules of your own](#rules-of-your-own) can let it wait. The fee comes with a debit note. If the invoice is cancelled, its credit note takes
back the fee as well.

### Invoices that nobody pays

**Cancel unpaid invoices** cancels an invoice so many days after it was due, with a credit note, if nothing was ever paid
for it. It is off at first. It is meant for what nobody took in the end, such as work that staff have invoiced or credit
that somebody wanted to buy. These stay:

- invoices for services, add-ons and domains, as those are paid for or end, and their invoices with them,
- invoices that were paid in part, and
- invoices with a payment under way or in collection.

## Suspension and deletion

A service is suspended when

- its **Next due date** and the due date of the invoice for that time were both at least so many days ago as **Suspend unpaid
  services** says,
- that invoice is neither paid nor [on hold](#invoices-on-hold), and
- neither the customer nor the group is marked as **No suspension when overdue**, nor the service as **Never suspend for
  non-payment**, or with a day until which it is not suspended.

[Rules of your own](#rules-of-your-own) can let it wait beyond that.

The page of a service that is late or suspended lists all that its customer still has to pay. You decide there, under **Overdue**, when
it is suspended. With **Do not suspend before the end of** it is
spared up to that day, and its add-ons with it. The customer goes on to get reminders and overdue notices, unless you switch
**Send reminders in the meantime** off: then an invoice brings none as long as everything on it is spared.

What has no time of its own counts from the day by which its invoice is due: a service that is paid for once, what a service
[has used](#paying-by-use), and a change of plan that was made and whose payment [was taken
back](#what-comes-back-with-a-payment). The service is suspended for any of them.

All of this is looked at once more at the moment when the panel is asked, in case the payment came in between. As soon as
everything due for the service is paid, it runs again, if **Resume after payment** is on. A suspension [by staff](#suspension-by-staff)
is not lifted by a payment. An overdue notice says how many days the invoice is late, which notice it is, and on which day the first
service on it is suspended, if one will be. **Suspended services** under **Reports** lists what is suspended now, since when and why.

**Terminate unpaid services** deletes the account at the panel with all its data, so many days after the **Next due
date**, or after that day of the invoice. It only touches services that wsctl suspended for late payment and that are still not paid. It has to be later than
the suspension.

**Announce the termination of unpaid services** sends a mail so many days before, 7 unless you say otherwise. It names the day, what is
unpaid and how much, and its button leads to paying it. If you put the deletion of a service off, the new day is announced as well. The
page of the service tells the same day. Nothing is deleted before the day that was announced: where nobody could be told in time, as after an address that did not work, the mail goes first and the deletion follows as many days later. Without a number nobody is told, and the data are gone without a word.

Domains are not suspended. [What becomes of one that is not renewed](#domains-that-expire) depends on its extension.

### Suspension by staff

**Suspend** in the menu of a service, or for [several at once](#several-services-at-once), suspends whatever was paid, with all
add-ons of the service:

- **Reason shown to the customer** is in the mail and on the page of the service. **Internal note on the suspension** is only
  on the page for staff.
- **Resume on** is the day on which the daily work lets the service run again. The customer reads it too. Without a day, the
  service runs again only when staff choose **Resume**.
- **Billing during the suspension** goes on **As usual** at first, invoices and overdue notices included. **Paused** has the
  time of the service and its add-ons stand still: what is unpaid for their next periods is taken off the invoices, and nothing
  is invoiced for them. Once the service runs again, the next due date has moved on by as many days as it was suspended, and
  so have the day of its next invoice and the day on which it is paid in full. A [last day](#a-last-day) stays where it is. As long
  as the first invoice is unpaid, billing cannot be paused.
- Without **Notify the customer by email** no mail says that the service was suspended.

**Change suspension** opens the same form for a service that is suspended already. The time that has stood still until then is made
good when you choose **As usual** there.

## Prices of domains

**Products → Domain extensions** has what you sell. Each extension has prices to register, transfer and renew a domain,
for one to ten years and in each of your currencies. What has no price is not offered. The prices for several years follow
those of one year: a new domain costs a registration and then renewals. They are grey as long as they do. Write another
price for a number of years, and it stays when you change that of one year. **Longest period** says for how many years there
are prices.

With **New domain extension** you write one or several extensions at once, such as `.berlin .hamburg`. wsctl fills in what it
knows of each: the registrar that has it, what it costs there, and prices by the rule that most of your extensions have. Where
no registrar tells the cost, enter it, and the rule makes the prices from that. If you leave them as they are, the extension
keeps the rule. If you change one, the prices are yours, and those in your other currencies are made from them by the [exchange
rates](#several-currencies). An extension with **No price** is marked in the list, and nobody can get a domain with it. The store has
no search for domains before one extension has a price.

**Shortest name** and **Longest name** say how many characters a new name may have before the extension, counted as people
write them: `bücher` has six. The search marks names that are shorter or longer, and they cannot be ordered. Transfers bring
names that their registry has already, of any length.

**Other characters than a–z** says what else such a name may have, as far as a registry takes less than your registrar
offers: single characters such as `äöüß`, and whole scripts such as Cyrillic or Han. If you choose neither, only the letters a to z,
digits and hyphens are left. The store names them beside the extension, and marks names that have others.

A **label** (popular, new, sale) draws attention to an extension in the store. **Sale** is only seen where a registration costs less
than the renewal for as many years, so that everybody sees what is reduced. **Categories**, such as countries, let
customers narrow the list down. You name them in every language in **Extension categories**, say which extensions are in each,
and put them into the order in which the store shows them. An extension can be in several.

### Name servers

A new domain, or one that comes from another provider, gets the first of these that there are:

1. those that the customer or you have entered in the order,
2. those of the hosting that the customer has for this domain here: the **Name servers** of the product, on its page **Setup**, or else
   those of the server on which it is,
3. the **Name servers** of the extension, or of [several at once](#several-extensions-at-once),
4. those of the hosting that is ordered with the domain and is still to be set up, if every server on which that can be has the
   same,
5. the **Default name servers** in **Settings → Domains**.

Some registries register a domain only once its name servers answer for it. The name servers of its hosting do so as soon as that is
set up, which may be later. Enter some for such an extension that answer for every domain. When a domain and its hosting come
from one order, wsctl leads the domain to the name servers of the hosting once both are there, unless somebody has named others for it
by then.

The name servers of a product are also those of which its customers read on the page of the service and in the mail about it. Other
name servers for an extension, a product or a server hold for what comes from then on: domains that are here stay where they lead.

### The search for a domain

**Find a domain** in the menu has the prices of all extensions: for a registration, a transfer and a renewal, and for the redemption,
which is a renewal with the fee that is due [once the registry has shut the domain](#domains-that-expire). A search shows the name
with each extension, and below it names that come near to it. All of them are there at once, and each says whether it is available
as soon as its registry has answered. Customers narrow them down by extension, status and length.

For a name in other letters than a to z, such as `töchter`, the search has the code by which registries know it, and below it
the same name in the letters a to z. What somebody adds is in the cart at once. Beside the search is what all of it comes to, and
the way to the checkout or to the plans for a website, where the domain is filled in.

**Bulk search** looks up as many as 200 names at once, such as those of a company that comes to you. There is one in each line, and
a name without an extension gets the one that is chosen beside the list. What is available is selected for a registration, and what
somebody has already for a transfer, for as many years as are chosen. Of the first 40 names wsctl asks
the registry as well whether they can move. One that cannot today is not selected, and says so. Together they are one order. The list can be saved as a CSV
file. An address can look up 20 lists in an hour, as each of them asks registrars and registries about every name.

### Domains from other providers

A domain can also stay where it is. Whoever configures a product with **Existing domain** reads which name servers and which
address the domain has now, and which it needs for the product, each with a button that copies it. The name servers are [those of
the product](#name-servers), and the address is that of the server.
Either is left out if it is known only once the product is set up: where the servers of the group differ in it, and for the
address also where each account gets one of its own. A name below a domain, such as `shop.example.com`, needs only an address.
From one IP address, 60 domains can be looked at in a minute.

Whoever chooses **Transfer** instead, or presses it in the search, sees at once whether the domain can move. wsctl asks the
registry whether it is locked, when it was registered and transferred last, and when it expires. Generic extensions keep a
domain where it is for 60 days after either of the two. As long as something is in the way, the page says what, or from which
day on the domain can move, and the order cannot go on. Where the registry does not tell, it goes on without the table.

Nearly every domain has a **transfer lock** that its owner takes off at the present registrar. The order does not wait for that
either. Until it is done, the order and the page of the domain say **Locked**, and the page has it among what is left to do for
the customer. The mail **Order confirmation** names it as well.

Most registries want a **transfer code**, also called auth code or EPP code, which the present provider gives. The order does
not wait for it. If it is missing once everything else is settled, the customer gets a mail, and their order and the page of the domain
say so. They enter the code there, and the transfer begins at once. If a transfer comes to nothing, that page has the reason
in the words of the registrar, and they begin it again with another code. An account can do so 20 times in a day.

Staff stop a transfer that is still under way with **Stop transfer** in the menu of the domain, where [the registrar can do
that](integrations.md#registrars). The domain stays where it is. The customer gets a mail with the reason that you write, and can
begin the transfer again. The order stays as it is, with what was paid for it, until you [reject it](#what-staff-do-with-an-order).

What a customer has paid at the former registrar is not lost: the registry adds the years of the order to it. The domain is
due with you when all of that is over, which the registrar says once the transfer is done. The cart names no day before that.

### Names in other scripts

Names such as `bücher.example` or `例え.example` are sold with **Sell names in other scripts** in **Settings → Domains**,
where the registrar of the extension registers them, and by hand where there is none. Elsewhere the search marks them as
**Letters a to z only**. Transfers of such names need only the setting.

Some registries want to know the language of a new name. Customers see the language that its letters suggest, such as German
for `bücher`, and can change it or leave it out. Staff correct it at the domain until it is registered; the registrar is told
it with the registration. What else a registry asks, such as why somebody may have a name of `.us`, is [asked at the
checkout](fields.md#what-registries-ask).

### Costs and margins

The list of extensions shows what a year of each costs you beside what customers pay for it, and the **Margin** that is left once
the taxes in the price are taken off. A margin below nothing is red. **For** shows the prices for several years at once, and
**Currency** those in another currency. **Export** has all of them in a CSV file for a spreadsheet, for these years and in this
currency: cost, price and margin of a registration, a renewal and a transfer.

A registrar that tells its prices gives the cost. wsctl asks every such registrar once a day. **Cost changes** at the
list of extensions has a button that asks one at once. For all other extensions, enter the **Cost** at the extension itself. What a
registrar asks in another currency is converted by your [exchange rates](#several-currencies). If one is missing, the page
names the currency: add it with its rate.

**Cost changes** is the list of what registrars have changed, with the old and the new cost, your price and margin, and what
[your rule](#prices-from-a-registrar) would make of the new cost. It can be narrowed to what became **Dearer** or **Cheaper** and to
some days, and what you choose in it can be priced anew, edited or taken off sale at once. **Cost changed** in the list of extensions has those of the last
30 days.

An extension that is **Off sale** is not in the store any more: nobody can register or transfer a domain with it. Domains that
customers have are renewed at its prices as before. Choose extensions in the list, and **Take off sale** or **Put on sale**.

### Prices from a registrar

**Not sold here** has everything that a registrar offers and you do not. Choose some extensions there, or in the list of those that
you sell, and then **Set prices**. The page shows at once what your rule makes of each of them:

- The **Markup** is a percentage of the cost, or an amount for each year. The taxes that your prices contain come on top of
  that, so that the margin stays yours.
- A **Price ending**, such as 95, raises prices to the next one that ends so: 12.10 becomes 12.95. A currency without
  cents is raised to whole units.
- **Only raise prices** leaves each price as it is that is higher already.
- **Include the redemption fee** sets what a domain costs in [redemption](#domains-that-expire) in the same way.
- All your currencies get a price, by their [exchange rates](#several-currencies).

Take the tick from an extension that shall stay as it is. The rule is kept with the others. With **When costs change** at **Manual** nothing more happens until you set prices again. With **Automatic**, the prices follow by the same rule whenever a
registrar changes the cost.

- Extensions that you have not sold come to the end of the store, and are registered at the registrar in whose list you
  chose them.
- The prices of [customer groups](#customer-groups) stay as they are.
- Domains that customers have keep the price that was agreed, unless you tick **Existing domains too**. Then a [price
  change](#new-prices-for-what-runs) for them is the next step, filled in so that they cost what the store asks from now on. There you
  choose from which day, and what customers are told.

### Several extensions at once

Choose extensions in the list, and then **Edit**, to set the same for all of them: their registrar, categories, label and [name
servers](#name-servers), whether a transfer needs a code and a registration an accepted order, what [extras](#extras-of-domains) cost, and for how many
years they are offered. Below each of these stands what they have now, or **Several values**. Tick what you want to change.
Whatever has no tick stays as it is at each of them.

### Names that cost more

For some names, registries want more than for others, sometimes much more. wsctl calls them premium. Unless you sell
them, they are shown as such, and customers are asked to write to you.

With **Settings → Domains → Sell premium names**, the store shows what your registrar asks for the name at that moment,
with your markup. It can depend on the price: a name that costs you less than the lowest limit that fits has the markup
of that range, and all others have the last one. wsctl asks the registrar again when the order is placed, and refuses it
if the price has changed, so that nobody pays less than you do.

- Such a name is ordered and renewed for one year at a time, also where others can be had for longer.
- wsctl keeps what the registrar asks for a renewal. What the customer pays is made from it each day, with your markup
  and the exchange rates of that day.
- If the registrar raises its price, it refuses the renewal, and staff are told. Enter the new price with **Edit
  domain**.
- The store does not offer to transfer such a name here, as registrars do not say what that costs. Staff can sell the transfer at
  a price that they agree on.
- Registering needs both prices. Where the registrar does not say what a renewal costs, the name cannot be ordered.
- The discount of a [customer group](#customer-groups) applies to these names as well. See to it that your markup is larger.

## What the search shows

Visitors write a name or a few words. `tokyo ramen shop` becomes `tokyoramenshop` with the extensions that you sell, twelve
names at most. **Featured extensions** are at the top.

Below them, in the same list, are other names that are free: the words with hyphens, without one of them, in the letters a to
z, or with another word before or after them. **Number of suggestions** and **Extensions for suggestions** say how many
there are and how they end. For an extension without a registrar, wsctl asks the registry, twenty names at most for each
search. If the registry does not tell what is free, the extension has no suggestions.

Two choices above the list narrow it down: to one extension, and to names up to some length. A name that was written with
its extension is always in the list.

Before an order is placed, wsctl asks the registrar once more whether its names are free. If the registrar does not
answer, the order is taken all the same.

**WHOIS** beside a name that is taken shows what its registry says: its registrar, when it was registered and when it
expires, its status and its name servers, and beside that the whole answer as it came. Registries show little about the people
who have domains, and so does wsctl. The page says what a transfer costs, with the year that comes with it, and whether the
registry would let the name go today.

Whoever wants a name that somebody has presses **Notify when available** there. The [daily work](operating.md#the-daily-work) asks for
it once a day, and on the first day on which it is free the account gets a mail with the way to the order. It is the only one:
the name is not watched any more then. wsctl never orders it by itself, which registrars such as Namecheap do not allow. What an account watches stands above the prices in **Domains**. There can be 50 names, with
extensions that are on sale, and people who have [not confirmed their address](security.md#whose-an-address-is) cannot add one.

The registry is asked at the RDAP server that IANA lists for the extension, unless the extension has [its own
server](integrations.md#domains-without-a-registrar).

Staff look up names in **Sales → Domains → Look up a domain**, several at once with commas between them. A name without an
extension is tried with those in **Extensions**, or with the first ones of the store. Each line says whether the name is
free, what the registrar asks for the first year and what customers pay for it. **Register** opens a new order with the
name, and **WHOIS** shows what the registry says of one that somebody has, with **Raw response** for the whole answer.

## Extras of domains

A domain can have more than its name: its registrant can be hidden (**ID protection**), and where your registrar offers
it, customers can keep **DNS records** there and have mail forwarded (**Email forwarding**). **Products → Domain
extensions** has a price per year for each. 0 gives an extra away, and one without a price is not offered.

- Customers choose extras when they order a domain, or later at the domain. Later, they pay the share of the price, by days,
  until the domain is renewed. An extra is switched on once it is paid.
- ID protection that costs nothing has a switch at the domain instead.
- From then on it is invoiced with each renewal of the domain, at the price that was agreed when it was ordered.
- A customer who cancels an extra has it until the domain is renewed the next time, and one that is free ends at once.
- When forwarding ends, wsctl deletes the forwards at the registrar. Records stay as they are, so that nothing breaks,
  but they cannot be changed any more.

Staff give a domain extras at a price of their own with **Edit domain**. Nothing is invoiced for the time until the next
renewal then.

## Domains paid ahead

A domain is renewed by itself, for the years and at the price that were agreed. Its renewal is due on the day on which
it expires, or some days before with **Due date of domain renewals**: the invoice comes that much earlier too, so that a
late payment still leaves time. Customers can also renew it whenever they like: **Renew** on their page **Renewals** opens a
form with as many years as its extension has a price for, and pays with a payment method that is kept or in another way.
**Renew** on the page of a domain opens the same form, and so does **Renew** in [their list](#the-list-of-products) for
several at once.

- It costs what the price list says **today**, for the group of the customer. What each later renewal costs stays as agreed.
- The [extras](#extras-of-domains) of the domain are renewed with it, and so is the fee if it
  [has expired](#domains-that-expire).
- Nobody can pay for more than ten years from today.
- Some registries only renew for a while before the expiry, such as 180 days for `.uk` and 90 days for `.au`. wsctl
  knows these, and each extension can have another number in **Earliest renewal before expiry**.

A renewal that was invoiced already is withdrawn when the customer orders another one, so that nothing is paid twice. When the
order is cancelled, the domain is invoiced as usual again. If the domain renews automatically and nothing else is in the order,
its invoice is charged to a [kept payment method](#kept-payment-methods) like that of any renewal.

Staff do it with **Renew** on the page of a domain. Its form has the years with their prices, and says before what comes of
it: the fee of an expired domain, which unpaid invoice goes, and when the registrar is asked. The customer gets the invoice by
mail or without one, or whoever may bill has it charged at once to a payment method that is kept. The registrar is asked as soon as the
invoice is paid. Prices of the list hold there too, so give the domain another price with **Edit domain** if it is to have one.

**Costs** on the page of a domain has what its next renewal costs, line by line with the taxes, and names the extras that it
could still have.

## Domains that expire

A domain that is not renewed goes through two periods at its registry, which can be as long as nothing. wsctl knows how
long they usually are, and each extension can have other days:

| Period       | What it means                                             | What wsctl charges                                       |
| ------------ | --------------------------------------------------------- | -------------------------------------------------------- |
| Grace period | The domain is renewed like any other                      | The renewal, and the **Fee in the grace period**, if any |
| Redemption   | The registry is about to delete it, and wants more for it | The renewal, and the **Fee in redemption**               |

Without a fee for the redemption, a domain is lost here when its grace period is over, as you would pay for getting it back.

While a domain is in one of them, its page says until when it can be renewed, and what that costs in each period with taxes. The
customer and you see the same.

When a period with a fee begins, wsctl takes the unpaid renewal off its invoice, and writes a new one for it with the
fee. Where there is no invoice, because the domain does not renew automatically, the customer can still [renew
it](#domains-paid-ahead). Nobody is charged automatically for a redemption: the customer pays that invoice, or loses the
domain. When the last day is over, the renewal is taken off its invoice, or the invoice is cancelled if nothing else is
on it, the domain is **Expired**, and the customer gets a mail.

**Expiry notices** on the page of a domain has every mail that wsctl sent about it: to whom, when, and whether it came back.
Once the domain has expired, those that are still to come are there too, down to the one that says that it is lost.
**Download** makes a file of it, as registries may ask for the proof.

Most registrars put name servers of their own in place of those of an expired domain. wsctl notices that when it looks [where
domains lead](integrations.md#where-domains-lead), and the page of the domain says that its website and its mail have stopped.

**Settings → Domains → Renewal of expired domains** switches all of that off. The store shows until when and for which
fee a domain can still be renewed beside the prices of its extension, as ICANN demands.

## Refunds

A payment can be paid back whole or in part with **Refund**, from the page of the invoice that got it. What no invoice
got is paid back from the page of the transaction. There are three ways, of which the first that the payment allows is chosen
at first:

| Way                              | What happens                                           |
| -------------------------------- | ------------------------------------------------------ |
| The name of the payment provider | wsctl asks the payment provider to send the money back |
| As credit                        | The amount becomes credit of the customer              |
| Done already                     | wsctl only notes it, with your reference or without    |

If you have sent it back at the provider, enter the number that the refund has there. wsctl then knows it when the provider
tells of it.

No more can be paid back than is left of the payment, nor more than the invoice and the credit of the customer hold
together. A refund that you make at the provider itself is booked as well, once it tells wsctl. If the payment was
for several invoices, it comes first from what none of them got, and then from the newest. If the customer has spent the
credit meanwhile, the difference is noted as written off.

The form names what you can pay back at most, and before you press the button what comes of it: the credit note with its
number, the fee that the payment provider keeps, and the credit as it is afterwards. If the refund is not possible, it says
why. Whether the customer gets a mail about it is yours to choose, also if no invoice got the money. The mail says how the
money goes back, such as to the card with its last digits, and, if it became credit, how much of that the account has now.

The payment then says how much of it went back, or that it was refunded as a whole.

What a refund does to the invoice depends on what was paid:

- **Money beyond the invoice** became credit. It is taken from there, and the invoice stays as it is.
- **Money for a paid invoice** takes a credit note over the same amount, which wsctl writes at once with its share of
  the taxes. When nothing is left to pay, the invoice is **Refunded**.
- **Money towards an invoice that is not paid yet** takes none. The invoice is still owed as a whole.

**A refund ends nothing**: the service goes on until you end it.

A payment that was none, such as one that was entered at the wrong invoice or that the bank has called back, is not a refund.
**Reverse payment** on the page of the transaction books it out again, and its invoices are unpaid as they were before.
Credit that came of it is taken back. What staff entered by mistake disappears from the reports of its day. What a payment
provider told counts as gone today.

### What comes back with a payment

With a payment that is taken out of the books, wsctl takes back what the payment brought:

| What was paid for           | What becomes of it                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------ |
| Time of a service or domain | It is due again from the day on which it began. A paid instalment is open again.     |
| A service that is paid once | It goes on, and is suspended if its invoice stays unpaid.                            |
| A change of plan or options | It stays as it was made, and the service is suspended if its invoice stays unpaid.   |
| An extra of a domain        | It is switched off until it is paid.                                                 |
| What a debit note asked for | It is owed again. What the invoice was for stays, as long as the rest of it is paid. |

If the invoice is paid after all, everything goes on as before, and nothing is given or billed twice. Until a change of plan is
paid for, the plan cannot be changed again. If you give the change away with a credit note, the service runs again.

## Disputes and payments taken back

A customer can dispute a payment at their bank or at PayPal. The payment providers tell wsctl, and **Billing → Disputes** lists each
dispute with where it stands: **Response needed**, **Waiting** for the bank or the customer, **Won** or **Lost**. What you
have to answer first is at the top. The list can be narrowed down to a reason, a payment provider and the days on which
the disputes were opened, searched for a reference, a customer or the number of an invoice, and
[kept as a view](operating.md#saved-views). Staff who get mails about **Disputed payments** hear of each new one.

- A dispute at Stripe is answered on its page. wsctl fills in what the account says, such as the name,
  the address and what the invoices were for, and staff add the rest: when the service was given, that it was used, and
  your terms for cancelling and refunds. **Save** keeps it at Stripe as a draft. With **Send to the bank** it goes to
  the bank, after which it can change no more.
- **Add file** keeps a file that proves something, such as the invoice, your messages with the customer or a signed
  contract. Stripe takes PDF, JPEG and PNG files, one for each thing that they show, 4 MB in total, and a PDF should have fewer
  than 50 pages. They stay at wsctl until you send the evidence, and go to the bank together with it.
- **Give up** ends the dispute at Stripe at once: the customer keeps the money. Before you confirm, the form shows what that
  does to the invoices, and the fee that Stripe keeps.
- Disputes at Square and Razorpay are answered and given up in the same way.
- A dispute at PayPal is answered at PayPal, and one at Adyen at Adyen. Its page leads there.

As long as a dispute is open, the payment, its invoices and its order are marked as **Disputed** and say until when you can answer.
So does everything that shows the customer beside it, such as a ticket. The forms that give money back warn of it: if the
dispute is lost, the customer would have the money twice.

When a dispute at Stripe is lost, the money has gone back, and wsctl takes the payment out of the books as described above,
with the fee that Stripe kept for the dispute. The invoices are owed again from that day, the time that they were for is unpaid,
and the services follow your rules for unpaid invoices, so they are suspended unless the customer pays again. When PayPal decides
for the customer, it pays them back with a refund, which wsctl books as any other.

If the customer disputed only a part of the payment, only that leaves the books, and the rest stays. It is taken first from what
no invoice got, and then from the newest invoice, which is owed again by that much. Several disputes about one payment each take
their own part. If less is left of the payment than the customer got back, as you refunded some of it before, or if the customer
has spent the credit that came of it, wsctl leaves the payment as it is and says so on the dispute; staff decide on the page of the
payment.

A bank debit that fails days after Stripe or GoCardless said it was paid, or that the customer has their bank call back,
arrives as a dispute that is lost at once. Banks give no way to answer those. Neither does Mollie for any chargeback: each
is lost at once, and won if Mollie reverses it.

If a dispute is won after it was lost, the money is back in the books from that day, and with it what it paid for. An invoice
that was paid otherwise meanwhile leaves the money as credit. The page of the payment shows both, when it was taken out and
when it came back.

Authorize.net tells nothing of chargebacks, nor of bank payments that come
back: when your bank takes a payment back, **Reverse payment** on the page of the payment books it out.

The answer to a dispute begins with a draft from the records: what was sold, the name, the mail address and the address of the
customer, since when, and until when, they had what the invoices are for, and the latest hundred things that they did in their
account, each with its time and the address that it came from. Orders, tickets and sign-ins are among them. Read it before you send it,
as the bank shows it to the customer.

What the records do not have is your rules for cancelling and for refunds. You write them the first time, and later drafts take
them from the evidence that you sent last. The page says how much of what a bank asks for is there, and **Send to the bank** works
only once nothing of it is missing, as evidence goes there once and cannot change after that. **Save** keeps a draft until then.

Once a dispute is over, its page has what moved for it: the payment, what took it back, what the provider kept, and what the same
invoices got since.

Who sees disputes, who answers them and who gives them up are three permissions of their own: **See disputed payments**,
**Answer disputes with evidence** and **Give up disputes**.

## Statement of account

A statement shows what a customer owed when a period began, every change in it with what it was for or how it was paid and what they owed after it, and what they
owe at its end. What is negative, they have in credit. Customers find it as **Statement** beside their invoices, for the
last twelve months or for the days that they choose, and keep it as a PDF or as a CSV file. Staff find it under **Billing** on the page of the customer, where **Send** mails it to the
customer with the PDF in their language.

With **Regular statements** customers get the statement by themselves, for each month or for each quarter of a year: the daily
work mails it with the PDF on the first day after that. The page names the day of the next one. A month or quarter in which
nothing changed and nothing is owed is left out, and so is what was over before they chose it.

It is written from the same entries as the invoices, the payments and the credit, so it always agrees with them:

- An invoice counts from the day on which it is issued, without what it sells of credit, which is paid in advance. A
  draft or a pro forma invoice is in no books: a pro forma counts once it is paid and has become an invoice.
- A credit note takes back, and a debit note adds, on the day on which it is issued.
- Money counts on the day on which it moved, once, however many invoices it paid; what no invoice got counts if it
  became credit. Money that you only noted is nobody's, and is not on the statement.
- Credit that pays an invoice, or that an invoice gives back, changes nothing, as it is the customer's.
- A payment that is taken out of the books, as it never arrived, counts again with the opposite sign. So does one that a
  payment provider took back after a [dispute](#disputes-and-payments-taken-back), on the day on which it did. A bank
  debit that is still under way is on the statement only once it has arrived.

Invoices and payments that [came from another system](moving-in.md#invoices-of-the-past) are on it as well, on their days there.
Days are those of your time zone.

### Totals of a customer

**Billing** on the page of a customer begins with what is still to be paid, how many invoices are overdue, the credit, the
money received, what you paid back, what payment providers kept as fees, and what is left as net income. A payment that was
taken out of the books is in none of them. Below that are the statement, the payment methods, the credit and the
[terms](#terms-for-one-customer).

**Totals** below the statement count the invoices by standing: paid, unpaid and not due yet, overdue, drafts, cancelled and
refunded. Of unpaid ones they say what is left to pay, and of all others what they were issued for.
What a payment provider kept of a payment that a dispute took back, and what it kept for the dispute, stay among the fees.
They also say how many services and domains are active, how many quotes and tickets are open, and for how many months
the customer has been one.

**Invoice due items** in the menu on the page of the customer issues at once what the daily work would invoice today, and
asks whether the customer gets the invoices by mail. **Invoice credit** issues an invoice for an amount that becomes
credit once it is paid.

## Correcting an invoice

A [draft](#drafts) or a pro forma invoice can be edited. An invoice cannot, as your customer may have it in their books already. Two
documents correct it, with numbers, a reason, lines, taxes and a PDF, and they are as final as the invoice itself:

- A **credit note** takes back lines, or parts of their amounts. With an unpaid invoice, the customer owes less. With a paid
  one, they get it as credit, from which you can pay it back. Its PDF has a minus before all that it takes back. The e-invoice
  has none, as the kind of document says that there.
- A **debit note** adds lines. If the invoice was paid already, it is unpaid again for the difference, until the day that you
  choose. An unpaid invoice is due as a whole on that day then, and its reminders start again.

Beside the form stands the document as it would be, with its number, the taxes and the total. Below it is what comes of it: what
is left to pay of the invoice, what becomes credit, and the new due date.

The PDF of either names the invoice and the reason, and below its sums it says what the invoice comes to with everything
that corrects it, what was paid of it, and what is left.

Staff issue both from the invoice, and find all of them under **Billing → Credit and corrections → Credit and debit
notes**. That list says who issued each, and what became of it: whether it was deducted from the invoice, became credit, was
paid back, or cancelled the invoice, which another one may have replaced, and whether a debit note is paid. It can be
narrowed down by kind, year, issuer and currency, kept as a view, and exported as a CSV file.

wsctl issues them by itself where something changes an invoice:

| What happens                                                       | The document                              |
| ------------------------------------------------------------------ | ----------------------------------------- |
| Staff cancel an invoice                                            | A credit note over all that is left of it |
| Money for a paid invoice goes back                                 | A credit note over the amount             |
| A service is ended, a domain is not renewed or expires             | A credit note over its unpaid lines       |
| A service ends, and staff give back what is paid for longer        | A credit note over that part, as credit   |
| A cheaper plan gives back what it does not need of the paid time   | A credit note over that part, as credit   |
| An order is cancelled or marked as fraud, or a plan is not changed | A credit note over what was unpaid for it |
| An account is closed                                               | A credit note over each unpaid invoice    |
| A late fee                                                         | A debit note                              |

Customers get these by mail, with the PDF. For those that staff write, staff choose.

Customers find them as **Refunds and corrections** beside their invoices, together with money that went back without a
document, such as what was paid too much. Each says what it is about, why, and where the money went: it was taken off the
invoice, became credit, or went back to the card or account that had paid. Above them is what the documents and refunds of
this year come to, and how many there are. The list can be narrowed down by kind, by where the money went and by year, searched
by number, and kept as a CSV file. The page of a credit note or debit note has its lines and both parties, and shows the invoice
before and after it.

If a credit note gave credit, its page says what became of that: what it has paid for, and what is left. All credit is alike, so
what the account had first counts as used first. With **Payout of credit** in **Settings → Invoices**, customers can have what is
left go back to the card or account that had paid the invoice, instead of keeping it as credit. That needs a payment provider that
pays back, and is no more than came through it. wsctl takes the credit at once, so that nothing else is paid with it meanwhile,
and asks the provider for the refund. If the provider rejects it, the credit is there again, and the
[job](operating.md#work-in-the-background) that failed says why. What came by a transfer does not go back like this: for that there is the
[payout to a bank account](#payouts-to-a-bank-account).

All of this is on one page, which **Correct** on the page of the invoice opens: **Reduce** issues a credit note over the
amounts that you write beside its lines, **Charge more** a debit note, **Replace** another invoice, and **Cancel
invoice** a credit note over all of it.

To cancel, and to take back lines for a service or a domain, you choose what becomes of the time that the lines were for: **Invoice again**, because otherwise nobody would ever pay for it, or **Free of charge**. If an order still
waits for the invoice that you cancel, **Cancel order** is chosen at first: what was never set up goes with the invoice, and
what runs already is invoiced again. That needs the right to change orders. What was paid towards a cancelled invoice
becomes credit. Before you press the button, the form says what comes of it.

If more than a line is wrong, such as the address or the tax, **Replace** does it in one step. The form begins with the
details of the customer as they are now, and says below each what the old invoice had instead. You change what has to be
different, and wsctl issues a new invoice with the next number and the taxes for that address, takes the old one back with
a credit note, and pays the new one with what was paid for the old one. Services, orders and quotes belong to the new one from
then on. Other details than those of the customer are on this invoice alone, so change the account as well if they are to stay.
A tax ID that was not confirmed for the customer takes no taxes off.

Only the day until which an invoice can be paid is yours to change without a document: **Move due date** sets a later
one. The invoice keeps the day that it says, and reminders, late fees and suspension go by the later one.

### When a customer objects

With **Requests for corrections by customers** in **Settings → Invoices**, customers have **Request a correction** in the menu
of an invoice. You choose the department that looks into it, and for how many days the invoice is left alone meanwhile. The
customer says whether the amount, the contents or the billing details are wrong, which line it is about, and what it should
come to, and can add files.

- That opens a [ticket](support.md) which begins with these details. The invoice leads to the ticket, and the ticket to the
  invoice.
- Until the days are over, an unpaid invoice is **Under review**: the customer gets no reminders, is not charged and pays no
  late fee, and what it is for is not suspended. They can pay it all the same. If money for it is on its way, or it is left
  alone for longer already, that stays as it is.
- Each invoice can be objected to once, so that nobody puts off a payment again and again. Everything else is said in the
  ticket.
- Nothing is corrected by itself. Staff do it as above, or answer why the invoice is right, and take it [off
  hold](#payments-that-take-some-days) if it need not wait any longer.

Without the setting, customers write a ticket as about anything else.

### Copies, parts and one for several

- **Duplicate** writes a draft with the same lines. It sells nothing twice: a line for a service is only a text and an amount
  there.
- **Split** moves chosen lines of a draft to a draft of their own, with its own due date, and shows what both come to.
- **Delete draft** takes a draft away as if it had never been written. It needs the permission to **Delete** in billing.
  Only a draft can be deleted: an invoice that was issued is cancelled or taken back with a credit note, and a payment
  is [taken out of the books](#refunds).
- **Merge with other invoices**, on the same page as [one payment for several](#several-invoices-at-once), makes one invoice of those that
  are ticked. The others are cancelled with credit notes. What was paid for them pays the new one, which is due when the first of them was, but not before today. wsctl
  charges a stored card for it by itself only if it would have done so for all of them.

## E-invoices

Some buyers need an invoice that their program can read, and many public buyers in Germany take no other. wsctl writes
every invoice, credit note and debit note as EN 16931 describes it, the European standard of e-invoices. An account
receives its documents in one of four ways:

| Way               | What comes with the PDF                                                                                                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDF only          | Nothing                                                                                                                                                                                 |
| PDF with Factur-X | The PDF itself carries the e-invoice in CII, as Factur-X and ZUGFeRD want it, in their profile EN 16931                                                                                 |
| XRechnung         | The e-invoice as XRechnung in UBL, with the mail                                                                                                                                        |
| Peppol            | The e-invoice as Peppol BIS Billing 3.0 or as the [variant of your country](#variants-of-peppol), delivered [through your access point](#delivery-through-peppol). The mail has the PDF |

Accounts receive what **Invoice format** in **Settings → E-invoices** says, unless they chose for themselves: in
**Profile** under **Billing details**, or staff for them under **Details** of the customer. Peppol is there to choose once your
company has a **Peppol ID**.

What an account gives there goes into each of its documents:

- The **Leitweg-ID** is how a public buyer in Germany is reached, and only they give it out. Only customers in Germany are
  asked for it. In the profile all of this is only there for accounts with a company. wsctl checks its check
  digits, and XRechnung and Peppol documents name it as the reference of the buyer.
- The **Buyer reference** is what any other buyer wants a document to name, such as an order number. Peppol and
  XRechnung need one of the two.
- **Receives through Peppol** is the Peppol ID of the buyer, a scheme and a number, as their access point registered it.

An e-invoice is described once when its document is issued, from the same lines, taxes and totals as the PDF, and kept
with it, so that both say the same to the cent and the file never changes. Staff download it at the invoice, as
**XML (UBL)** and as **XML (CII)**, for the invoice and each of its credit and debit notes. Customers download it there
too, unless their account receives PDF only.

The code of a [tax class](#tax-classes) is in the lines of the e-invoice, with the name of the list that it is from:
eight digits are from the Combined Nomenclature, four or six from the Harmonised System, and everything else, such as a
CPA or a SAC, from a list for statistics.

[Custom fields that are printed](#custom-fields-on-invoices) are in the e-invoice too: those of the customer below the
notes, as the standard has no place of its own for them, and those of a service as attributes of what its line bills.

What it says of you is in **Settings → Company details**: the number in the trade register, your phone number and a contact. The bank
account is the one that you have entered for [bank transfers](integrations.md#bank-transfer). Only if you offer none, or pay
commissions from another account, you enter one under **Bank account** there. **Settings → E-invoices** has what e-invoices call
the lines that your tax rules do not tax, with the reason. The list **Formats** there says for each format whether
anything is missing, with a link to where it is set, and how many customers receive it. How to
pay follows the [way to pay](#how-customers-see-the-ways-to-pay) of the invoice: through the provider, or by a transfer
to your bank account. A credit note names no way, as its money goes to the account of the customer or back the way it
came.

A document that would break a rule of its format is not issued, and nothing of it is written. Whoever issues it is told
which rule, in their language. For an account that receives PDF only, nothing is refused: a document whose e-invoice
would break a rule of EN 16931 is issued without one, and its invoice page has no XML for it. What wsctl issues by
itself, such as a renewal, is left out of the daily work and tried again the next day, and **Operations → Status →
Health** says that some of the work could not be done. wsctl cannot write an e-invoice in a currency with more than
two decimals, or with lines that are not subject to VAT beside other lines. For those, choose PDF
only for the account.

EN 16931 knows one tax, the VAT. Where your [tax rules](#taxes) charge a second one, the e-invoice has the first as its VAT, and
the second as a charge on the whole document, by its name and with its rate. That is how the standard wants other taxes to
be told. The sums are those of the PDF.

### Delivery through Peppol

Peppol is a network of access points that pass e-invoices to each other. wsctl hands each document of an account that
receives through Peppol to your access point when it is issued, and asks until it has arrived. Set it up with
**Settings → All connections → New connection**. It sends from your **Peppol ID**, which it has to have registered for you.

Staff see each delivery at its invoice, with its state and when it changed: **Waiting**, **On its way**, **Delivered**
or **Failed**, with what the access point said. A delivery that failed is in **Operations → Status → Health**, and
the staff get a mail, as for one that waits because no access point is in use. Check the Peppol ID of the account, then
press **Try again**: the same document is sent again, and never twice once it is on its way.

Whoever chose **E-invoices through Peppol** in their profile gets a mail when a document arrives or
fails. A [notification](notifications.md) tells a program or a channel of each step, as the event **Delivery of an
e-invoice through Peppol changed**.

### Variants of Peppol

Some countries have a variant of Peppol for what their own companies send each other, and who receives there takes no
other. wsctl writes them where your company and the billing address of the account are in the same one of these places. Everything
else that goes through Peppol is Peppol BIS Billing 3.0.

| Where                     | The variant | What it needs besides                                                                                                           |
| ------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Australia and New Zealand | PINT A-NZ   | The Peppol ID of both sides with their ABN (scheme `0151`) or NZBN (scheme `0088`)                                              |
| Japan                     | PINT JP     | The registration number for qualified invoices as your tax number, a T and 13 digits                                            |
| Singapore                 | PINT SG     | Your UEN, in **Settings → Company details** or in your Peppol ID (scheme `0195`), and a street and a postal code for both sides |

- There is such a file in UBL alone, so the document has no **XML (CII)**.
- If an account pays in another currency than that of your country, the taxes are in both, at the [rate](#several-currencies) of the
  day. In Singapore the sums are as well. A credit note has the rate of its invoice. Without a rate, nothing is issued.
- Japan has no credit notes. A credit note is an invoice there on which everything counts less, with the
  number of the invoice that it is for. What is taxed at a lower rate than most things has a code of its own.
- In Singapore, all that you do not tax is written as the supply of a company that is not registered for GST, unless you
  have entered a tax number.
- None of them has a place for a second tax. Australia and New Zealand have a reverse charge only between both countries, which is
  an export there. Japan and Singapore have none, and Japan knows no zero rate. Such a document is refused, as one that
  breaks a rule is.

Your access point has to send the variant. [e-invoice.be](integrations.md#peppol-access-points) sends Peppol BIS Billing 3.0
alone, so these documents wait until an access point that does is in use, which a [plugin](plugins.md#an-access-point) can bring. Until then, staff
and the account can download the file.

> **No access point has taken one of these files from wsctl.** They are valid by the schemas of UBL 2.1 and by the
> rules that OpenPeppol publishes for each variant. How an access point answers is not tried.

### National invoice systems

In some countries the tax authority wants to know each invoice, and in some of them an invoice is none before the authority has
taken it. wsctl tells the [system of your country](integrations.md#national-invoice-systems) of every invoice, credit note
and debit note from the moment you connect it with **Settings → All connections → New connection**. What counts is the country in
**Settings → Company details**. Documents that were issued before are not told, and an invoice that only
sells [credit](#credit) never is, as it is a payment in advance.

What the system gets is written from the document as it was issued. An invoice for which something is missing is not issued,
and whoever issues it is told what: your address, your tax number, the address of the buyer, why a line is not taxed, or
the [rate](#several-currencies) of the currency of your country, in which the system wants to know the taxes.

Staff see on the page of the invoice, under **National invoice system**, how far each document is:

| State        | What it means                                                                                        |
| ------------ | ---------------------------------------------------------------------------------------------------- |
| **Waiting**  | It has not been sent, or the system did not answer. wsctl tries again for as long as it takes        |
| **Sent**     | The system works on it, and wsctl asks what came of it, after a minute at first and later less often |
| **Accepted** | The system has taken it, and **Number there** is by what it knows it                                 |
| **Rejected** | The system does not want it as it is, for the reason that stands there in its own words              |

- **File** is what the system gets, to the letter.
- **Due by** is the last day on which the law of the country lets you tell it.
- Where a document needs the number of the system, **Not with the customer yet** stands beside it until it is accepted. The customer
  sees the invoice and can pay it, but gets no PDF, and the emails that would bring it wait. Reminders of it wait as well. Once it
  is accepted, they go, and the PDF shows the number and the code that the country wants to see on it. No other way leads around
  this: a payment link has no file of it, and it goes [through Peppol](#delivery-through-peppol) only then. The page with the
  [invoices of a month](#invoices-as-a-file) counts what is not yet accepted, and has it as soon as it is.
- A note waits until its invoice is accepted, if the system has to know the invoice first.

When a document is rejected, the staff get an email, **Billing → Invoices** finds it with the status **Rejected by the tax authority**,
and a [notification](notifications.md) tells of it as the event **Document accepted or rejected by a national invoice system**. Correct
what the reason names, such as your settings of the connection or where the customer receives documents, and press **Try
again**: the file is written anew then. What stands on the document itself does not change any more. If that is what is
wrong, [take it back with a credit note](#correcting-an-invoice) and issue another one.

**Mark as accepted** is for a document that you have entered in the system yourself. Give the number that it got there, and
wsctl goes on as if it had told it.

If buyers have an address in the system of your country, accounts with a company enter theirs as **Address at the national invoice
system** in **Profile** under **Billing details**, or staff do so under **Details** of the customer.

If you switch the connection off, no new documents are told. What waits stays where it is and goes on when you switch it on
again.

### Invoices of suppliers

What your suppliers send you as an e-invoice arrives at your access point, or in the national system of your country. If that one hands it out, which
[Peppol access points](integrations.md#peppol-access-points) and [national invoice systems](integrations.md#national-invoice-systems) say of
themselves, wsctl looks there every hour and takes in what is new: invoices, credit notes and debit notes, each with the file that the supplier has made and
whatever came with it. The first time it looks 30 days back.

**Billing → Supplier invoices** lists them, the latest first, with the supplier, the day by which it wants its money, and the files. Above the list stands
when wsctl looked last. You find one by its number, or by the name or the tax ID of the supplier.

To have them go on to whoever keeps your books, enter an address with **Settings → E-invoices → Forward invoices of suppliers to**. Each then goes there in an email with
all of its files, once the [virus scanner](operating.md#a-virus-scanner) has looked at them. A file that is blocked stays behind. **Forward** in the list sends
a single one, also to another address and once more. A [notification](notifications.md) can tell a program of each, as the event **Invoice of a supplier
received**.

- wsctl shows what the access point or the system has read of a document. What counts is the file.
- It pays none of them, and does not tell the supplier whether you accept it. Once you have paid one, **Enter as expense** puts it among your [expenses](#expenses).
- It never deletes one, neither here nor where it came from, as the law says how long you keep them.
- If one of them cannot be read, the others come in all the same, and that one is among the [failed jobs](operating.md#work-in-the-background).

### Expenses

**Billing → Expenses** has what you pay yourself and what belongs to no customer: servers and racks, licences, domains, certificates, and the fees of a bank. They go into
[the books](operating.md#books-for-your-accountant) beside what you earn, and the report **Income** says what is left after them. **New expense** asks for:

- the day on which the money went, who got it, and what it was for, with the number of the bill;
- the **Amount with tax**, in one of your [currencies](#several-currencies), and the **Deductible tax in it**, which you get back from your tax office. Leave that at zero if you get none back.
  An amount below zero is money that a supplier has paid back to you, with its tax below zero as well;
- how you paid: from what a payment provider holds for you, or another way, under the name that you give it;
- the account in your books, if it is not the one for **Other expenses** in **Settings → Books**;
- the bill as a file, or several. They are kept [with the other files](operating.md#where-files-are-kept), and can also be added later.

What a supplier has sent you [as an e-invoice](#invoices-of-suppliers) need not be written twice. **Enter as expense** in their list fills in the form, takes the files of the invoice along, and
leads from one to the other from then on. Each can be entered once. **Enter again** on an expense fills in the form with the same facts for today, for what you pay every month.

The list is found by supplier, purpose or reference, and says which expenses have no file yet. Once a month was
[handed over](operating.md#books-for-your-accountant) to your accountant, its expenses stay as they are, apart from files that come later: correct one with a new expense, which may be below zero.

Whoever may see billing sees them, **Change** of billing enters and edits them, and **Delete** of billing removes them and their files. An
[export](operating.md#exports) of the kind **Expenses** has them in a table.

- wsctl pays nothing itself. An expense says what has left your account, on that day, and not what you still owe.
- It computes no tax that you owe for a service from abroad (reverse charge). Give such expenses an account of their own, by which your accountant knows them.
- Programs for accounting, files for Xero and QuickBooks, and the archive of DATEV get what you issue to customers, and no expenses. The journal and the batch for DATEV have them. The
  tax that you get back has a posting of its own there, so take accounts that do not take the tax out by themselves.
- What registrars, affiliates and payment providers take is not entered here by itself. Commissions and the fees of payments are in the books already, so do not enter them again.

## Changes of a product

A new product is a **draft**. Only staff see it, and what you save holds at once. **Put on sale** publishes it.

From then on, what you change in the product waits. Each part of its page says what is **Unpublished**, who changed it and
when, and **Undo** forgets it. **Publish** shows each of these changes with what holds now and what will, and you choose
which of them go to the store. The others go on waiting. Everything that was published is a **version**: the page of the
product lists them with who published them, and with the price if that was another.

With a time in **Publish at**, the changes go to the store then, by themselves and in your name. Until that time each of
them says for when it is **Scheduled**, and **Cancel schedule** has it wait for somebody again. Whoever changes it once more
takes its time away, as you have not seen what it says now. So does [signing out everywhere](security.md#how-long-and-where), which a
new password does too.

| State            | What it means                                                                          |
| ---------------- | -------------------------------------------------------------------------------------- |
| **Draft**        | was never published; nobody can order it                                               |
| **On sale**      | is in the store                                                                        |
| **Hidden**       | is not in the store, but whoever knows its address can order it, and so can your staff |
| **Discontinued** | cannot be ordered by anybody; the services that exist go on and are renewed            |

To end the sale, choose **Discontinue** in the menu of its page. **Discontinued from** is the first day on which nobody can
order it, today or later. The form says how many services continue, how many orders wait to be accepted, and how many
promotions name the product: all of them stay as they are. Until that day its page says so, and **Keep on sale** takes it back. With a **Replacement**, the
address of the product in the store leads to that one from then on, so that links and search results go on working. **Put
on sale** brings a discontinued product back.

- **Three things hold at once**, as nobody could wait for them: whether the product is for sale, how many of it are left,
  which **Change stock** on the page **Setup** changes, and what it [costs by use](#paying-by-use).
- **Prices** has a row for each billing cycle and a field for each currency. A cycle without a price is not offered. The
  **Factor** fills in a longer cycle for all currencies at once, as so many times the price of the shortest one: with 10 beside **Yearly**, a year costs ten times as much
  as a month. What is kept are the prices, so you can round one of them afterwards.
- **A new price is for new orders.** Who has the product keeps the price that was agreed, until you [change
  that as well](#new-prices-for-what-runs).
- A change that needs what is gone by now, such as a group that was deleted, is not published, and goes on waiting. If it
  had a time, it is [failed work](operating.md#work-in-the-background) as well.

The list of products has them by group, in the order of the store: when and on which servers each is set up and as which package,
what it costs, how many services have it, and how many are left. **Currency** shows the prices in another one. The search also
finds the names of packages.

The page of the product lists all its **Unpublished changes**. It also tells at which prices it is had, and its **Monthly revenue**: what its services with recurring
payment pay, with their discounts, for a month and in the default currency. Who may not see the reports does not see that.

A line of days shows what was published last, and what comes next: what goes to the store at a time that you have set, promotions
that begin or end, a new price for customers who have the product already, and the day from which it is no longer sold.

Programs can do both: `PUT /products/{id}` changes a product at once, `PUT /products/{id}/draft` has a change wait, and
`POST /products/{id}/publications` [publishes](api.md) what waits, at once or `at` a time.

### Texts of a product in each language

The page **Content** of a product shows one language at a time. In every language but the original, the original stands with
each text. The original is your **Default language**, or another one if the product has no name in that. **Translation**
says how far a language is, with what is still **Unpublished**:

| Translation    | What it means                                                    |
| -------------- | ---------------------------------------------------------------- |
| **Up to date** | has every text that the original has                             |
| **Incomplete** | lacks a text that the original has                               |
| **Outdated**   | the original of one of its texts was changed after that text was |
| **Missing**    | has no text; customers read the original                         |

**Preview** shows the product as the store will in that language, with what you are typing and with the prices that wait to be
published. It is there in each of your currencies.

`GET /products/{id}/translations` tells the same of all languages, and `GET /products/{id}/preview` what the store will show.

### What customers pay

**What customers pay** on the page **Prices** is the price of the product as it will be once everything is published, with
the taxes and discounts of some typical customers, for each billing cycle and currency:

- a private customer in your country, and one far away,
- a private customer in another member state, if you are in the European Union,
- a company in another country whose tax number was [confirmed](#reverse-charge),
- a private customer in your country, for each customer group that has a discount.

The taxes are those of your [tax rules](#taxes). If a private customer in another country pays none there, there is no rule for
that country. The table does not know of promotions, nor of prices that you agreed with one customer. Programs read it at
`GET /products/{id}/charges`.

### Testing the setup of a product

If a panel sets the product up, **Test setup** on its page **Setup** has the panel do that once, as for the next order: on the
server that would get it, or the one that you choose, and with what is still **Unpublished**. There is no customer, no
service and no invoice.

1. Enter a domain that you do not use, or a host name for a virtual machine. It need not lead anywhere.
2. wsctl creates the account, asks what it uses, and has the panel make a link to sign in, as far as the panel can do each of
   that. Then it sends you the welcome email of the product with that account, as a customer would read it, unless customers get none.
   The page of the test shows how long each step took.
3. After an hour wsctl deletes the account, or at once with **Delete account now**. Until then you can look at it in the panel.
   If the server does not answer then, wsctl [tries again](integrations.md#when-another-system-does-not-answer) like with any other work.

If the panel refuses something, the test says at which step, with the answer of the panel in its own words. If it did not
create the account, the settings are on the same page: change them, and **Save and test again** does both. What you save
there waits to be published, like any other change of the product.

- A test ends the one before it, so that the same domain can be used again. The last 20 tests of a product are kept.
- **Setups** beside the settings has the tests together with the last five times that the panel set the product up for customers: when
  that was, how long it took, and whether it worked.
- A panel that asks money for an account asks it for this one too, such as a cloud that bills by the hour.
- The [comparison with a server](integrations.md#accounts-that-wsctl-did-not-make) leaves these accounts out.
- Neither the product nor the server can be deleted while the account is there.

## Changing a plan

On the page **Plan** of a service, customers can switch to other products, to another cycle, and to other options. The plans stand
beside each other with [what the store compares them by](customizing.md#plans-side-by-side). Which
products these are stands under **Extras and changes** of the product that they have, in **Possible changes**, with what
each costs more or less, and how often services were changed to it this year. **Changed by** says for each whether
customers can do that by themselves, or only staff for them. It shows what is due for that now, and what each period costs from then on. Whoever chooses a
[kept payment method](#kept-payment-methods) there pays with the same button. The service has to be active, with no unpaid renewal and no cancellation. Only products that are set up in the same way can
be listed there, by the same panel or all by hand, as an account cannot move from one panel to another by itself. For
the same reason, a product keeps its panel once it has services at servers.

A plan with less space than the website uses can be seen and not chosen, as far as the panel has told how much its package has
and how much is used. Where an option adds space, nothing is compared. Staff can change to such a plan all the same.

- **In the same cycle**, the rest of the paid time is worked out by days, at the new price and at the old. The customer pays
  the difference now and the new price from the next renewal on. What the code of a promotion took off the old plan stays
  with them, as both are counted at their prices.
- **To another cycle**, a new period begins today. The customer pays for it, less what is left of the old one.

With the code of a [promotion](#promotions) for changes of services, the customer pays less for the change itself.

A change is an order, and stands among [the orders of the customer](#the-orders-of-a-customer) and those that staff see. It is
made as soon as it is paid, or at once if nothing is due, and nobody has to accept it. Until then the service and its page
**Plan** say that the change waits, with the ways to pay for it and to cancel it, and no other one can be ordered there. If a renewal is
invoiced before that, the order is cancelled, as its price no longer fits, and a mail tells the customer that the service stays as it is.

If the new plan is cheaper, it depends on **Credit for downgrades**. With it, the customer gets the difference as credit with
its taxes, but never more than was really paid for the time that is left. A credit note over the invoice that was paid says so,
and goes to the customer by email. Without it, which is how it is at first, the plan changes and nothing is paid back. A change of cycle that would leave something over is refused then.

The quantity of a service can be changed too, if its product has several in one service. It is priced like any other change.

Staff can make the same changes for a customer, with **Change plan or options** at the service. The plans stand below each
other with what the store compares them by, and the page shows how the difference is worked out: so many days of the price
now, less so many days of the price so far. **Takes effect** says when the service gets it:

- **Once paid**: the customer gets the invoice, and the change is made when that is paid, as if they had asked for it
  themselves. The invoice is due after 14 days, unless you choose another day under **Due date**.
- **With the renewal**: nothing is due now. The next renewal is billed with the new plan, and the service gets it on the
  first day of that period. This also works for a change that would leave something over that is paid already. If
  the due date moves until then, the change moves with it.
- **Immediately, without charge**: the service has it now, and the customer pays the new price from the next renewal on.

Under **Options** the add-ons of the chosen plan stand too, each with its price. What you choose there comes with the change,
in the same order and on the same invoice, or alone if you leave the rest as it is. Add-ons follow the term that the service
gets, and cost their share of it until it is due. If the change itself costs nothing or gives something back, it is made at
once, and only the add-ons wait for the invoice. With **Immediately, without charge** they cost nothing before the renewal
either. They cannot come with the renewal, and no quote offers them together with a change. If the change is taken back or
another one takes its place before it is paid, the add-ons go with it.

A change that costs something once it is paid can also be offered first: **Save as quote** writes [a quote](#quotes) for it and
opens that. See [what holds for it](#a-quote-for-a-change-of-a-service).

A change that waits stands at the head of the service and above this form, and customers see it on theirs. One that waits for
its payment names the invoice, which **Collect** leads to. **Keep current plan** takes the change back, and the invoice with
it. One that comes with the renewal can be taken back until the renewal is billed. After that, cancel the invoice first.

Of the changes of a service only one waits. Another one takes its place, and so does another due date. Before you order it,
**Effects** says which invoice goes for it, what the customer gets instead, and how many mails go out. A change that waits is
dropped when the service ends.

While a renewal is billed and unpaid, neither the plan nor the due date can be changed. The page then lists the invoices that are
to be paid or cancelled first.

To change a service without any of this, such as to a product that is not in the list or for a price of its own, edit it.
The customer gets a mail when a change was made, but not when staff edit the service.

## Quantities

A product says in **Quantity** what it means to order several:

- **One**: nobody can. That is how a product begins.
- **Several, as separate services**: each has its own account, its own username and its own end. They are on one
  invoice, with a line for each. One order can have up to 50.
- **Several in one service**: there is one service with a quantity, such as seats or gigabytes. Its price, its options and
  its setup fee are multiplied by the quantity, and the panel is [told the number](integrations.md#quantities).

Each unit is taken off the **Stock**. What is ordered and never delivered is put back.

### Products that are sold out

A product of which nothing is left stays in the store, with its prices and what it has. Its page says how many wait for it
and from when on there will be more, if you enter that day under **Change stock** on the page **Setup**.

Whoever wants it leaves an address there, and chooses how many they want, up to 10, and with which options. Customers who
are signed in need no address, as the mail goes to the people of the account. An address of somebody without an account
counts [once it is confirmed](mail.md#what-is-sent-and-to-whom) with the link that is sent there.

Once there is some of the product again, because you have changed the stock or an order was cancelled, it is kept for those
who have waited longest, for 24 hours each. They get a mail with a link, with which they order it like any other product:
with other options, for another term, or fewer of it. What is kept is off the stock, so that nobody else can order it. What
somebody has not ordered by then goes to the next. Whoever wants more than there is waits on, and those behind them get what
is there.

The page **Setup** says how many wait and for how many something is kept. If you count your stock again, count what is kept as
gone.

## Paying by use

A product can also cost something for how much of its server a service uses. That comes on top of the price of the product,
which can be 0. Disk space and traffic are measured in gigabytes of 1024 megabytes, and the others counted one by one:

| What                                                          | What a month comes to                                      | What it costs                                                                                            |
| ------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Disk space**, **Websites**, **Mailboxes** and **Databases** | the average of all days for which the panel gave an answer | the price is for a whole month. A service that has run on 10 of 31 days pays 10/31 of it                 |
| **Traffic**                                                   | all that went through                                      | each gigabyte costs the same whenever it went through. The first month includes as much as any other one |

You set the prices under **Prices** of the product, in **Billing by usage**. This makes a terabyte of traffic a part of the
product, and has each gigabyte beyond it cost 0.05 €, or 0.03 € beyond five terabytes:

1. Tick **Traffic**, and enter 1000 in **Included per month**.
2. Enter 0.05 as the price above 0.
3. With **Add step**, have 0.03 hold above 5000.

Mailboxes work alike: with 10 in **Included per month** and 0.50 as the price above 0, each one from the eleventh on costs
0.50 € in a month, and half of that if it was there on half of its days.

A program does the same [through the API](api.md):

```bash
curl --request PUT "$WSCTL/api/staff/products/$PRODUCT/usage-prices" --header "Authorization: Bearer $KEY" --json '{
  "disk": null,
  "traffic": {
    "included": 1000000,
    "scheme": "graduated",
    "steps": [
      { "from": 0, "prices": { "EUR": 50000 } },
      { "from": 5000000, "prices": { "EUR": 30000 } }
    ]
  },
  "websites": null,
  "mailboxes": null,
  "databases": null
}'
```

- In the API, **quantities** are in thousandths of a gigabyte or of a mailbox, and **prices** in ten-thousandths of the
  smallest unit of the currency. A gigabyte can cost a part of a cent.
- A **step** begins beyond its number of all that is used in the month, with what is included. With **Each step at its own
  price** (`graduated`), the units of each step cost what that step says. With **Everything at the price of the step
  reached** (`reached`), all of them cost what the last step says that was reached.
- Every step needs a price in your default currency. What has none in another currency follows the exchange rate.
- Who has [several in one service](#quantities) has what is included as many times. The steps stay where they are.
- What a plan costs by use is shown on its page in the store and with a change of plan, at the price of that customer.

**It is invoiced after the month.** With the daily work of the first, wsctl adds up the month and puts the sum on an
invoice, together with whatever else is due on that day, and that whatever the billing cycle of the service. The invoice
says how the sum comes about, so that everybody can check it with a pocket calculator:

```text
Traffic: Web hosting – example.com (1–31 Mar 2026)
· Used: 1,250 GB, included: 1,000 GB
· 250 GB × €0.05 = €12.50
```

- Each step is rounded to the smallest unit of the currency, and the rounded amounts are added up.
- The discount of a [customer group](#customer-groups) is in the prices already. [Promotions](#promotions) and
  commissions of affiliates are for what the product costs, not for its use.
- What came to nothing is not on the invoice. An invoice for use alone is due after 14 days, and one that is not paid
  [suspends](#suspension-and-deletion) the service from its due day on.
- **Prices are agreed for a month.** New ones hold from the next month on, for everybody who has the product, and so does a
  price for something that cost nothing until now. New orders and changes of plan have them at once. Tell your customers
  in time.
- **If the plan or the quantity changes**, both parts of the month are added up on their own. Of traffic, each includes the
  share of its days, and its steps begin so much earlier.
- **When a service ends**, its panel is asked a last time before the account is deleted, and the last day counts. If the
  panel cannot be reached, the account stays until it can. What was used is invoiced with the next daily work.
- **Nothing is billed twice.** A month that is added up is closed: an answer that comes later counts for the next one. If the
  invoice is cancelled and its time is to be billed again, the use of that month is on the next invoice, as it was. If you
  let it go, it is gone.
- A service whose use is unpaid cannot [go to another customer](#another-customer-takes-over). When you [close an
  account](#closing-an-account), what is not invoiced yet is let go.

**The page of the service** tells staff what was used in this month, what that costs until now, and what the last twelve
months came to, each with its invoice.

- **Read from the panel now** does what the daily work does every four hours.
- **Enter a reading** is for what a panel does not tell. Of traffic it is what a counter shows: the first number says only
  where it begins, and each later one what went through since then. Of everything else it is what is there now.
- If the panel gives no answer, the page says since when, and why.

**Customers see the same** under **Usage** of the service, and what this month costs until now on its first page.

**They get a mail** when they have used 80 percent of what a month includes, and when they have used all of it. With
**Set limit**, customers say for themselves what the use of a service may cost in a month. Staff can do that too, and so can
a program of yours:

```bash
curl --request PUT "$WSCTL/api/staff/services/$SERVICE/usage-limit" --header "Authorization: Bearer $KEY" --json '{
  "amount": 2000,
  "stops": true
}'
```

As soon as the use of a month costs that much, without taxes, the customer gets a mail. If the limit `stops`, the service is
suspended instead until the month is over, or until somebody raises the limit or lifts it with `null`. wsctl learns of what
is used only [every four hours](integrations.md#what-services-use), so it can cost some more than the limit says, and all of it
is invoiced.

## Options

What customers choose about a product stands in **Products → Options and add-ons**. **New options** makes a group of them, and
the group says which products have them. The store asks for its options in the order in which they stand here. There are
three kinds:

- **A choice** has several values, and each has its name, its value at the panel and its prices. One that is not
  **Selectable** any more is no longer offered, and the services that have it keep it. **Services** says how many those are.
  A value that a service has cannot be deleted, not even when the service has ended. The first one that is selectable is
  the default.
- **A switch** is on or off, and costs something only when it is on.
- **A quantity** is a number, priced per unit. **At least** and **At most** limit it, and **Step** says in which steps it
  goes: from 20 to 500 in steps of 10, for example. The **Unit**, such as GB, stands beside the number in the store, on
  the pages and on invoices. With **Existing services can only increase it**, a later [change](#changing-a-plan) can raise the number
  and not lower it, as befits a disk that a server cannot make smaller.

What an option costs is added to the price of the product, for each cycle and each currency. A price that is left empty adds
nothing. The list shows beside each group how much its options add to a price, from the least to the most.

A change of the options and their prices holds for new orders and for later changes of a service. The services that are there
keep what they have, at the price that they have.

## Add-ons

An add-on is a product that is sold with others instead of standing in the store by itself. So it has all that a product
has: prices, a panel, a moment when it is set up, a welcome mail, options, quantity and stock. For the customer it is a
service below a service.

**Extras and changes** has the add-ons of a product, and how many of its services have each. At an add-on it has the
products that it goes with. The store offers it while such a product is ordered, unless **Shown when ordering** is off:
then customers find it only at a service that they have. Staff can add it to any order.

- What is set up for an add-on is an account of its own, or [a change of the
  account](integrations.md#add-ons-that-change-an-account) of the service, or nothing that wsctl does.
- It is billed in the cycle of its service and on the same day, on the same invoice. One that is ordered later costs its
  share until the next renewal, and its setup fee. If there is no price for the cycle of the service, it is not offered.
- It is suspended with its service and runs again with it, and it ends when its service ends.
- An add-on that is not paid is suspended alone. With **Suspends its service when overdue**, the service is suspended as
  well.
- **New add-on** on the page of a service sells one of these, as a [change](#changing-a-plan) of it does. Anything else can be an
  add-on too, even if it is none of your products: **Add existing add-on** in the menu there notes its name and its price, and
  invoices it at once if you want.
- If the service goes to another cycle, the add-on stays in its own until it is changed to that of the service.

**Products → Options and add-ons** lists them with the products that they are sold with, their prices, how many services
have one, and what they bring in within a month. Options count there as they cost now, since a service has one price for all of it. It can be narrowed to those of one product, and to the add-ons that a panel, the account of the service or your staff set up, or
that are in one state.

## Recommended products

**Recommended products**, below **Extras and changes** of a product, are those that the store shows beside it: on its own page, in the
cart of whoever has put it there, and on the page of the order for the rest of the day on which it was placed. Each has its
price, and a sentence of yours that says why it goes well with it. Without such a sentence it has the [line below its name](customizing.md#what-stands-out), or the beginning of its description.

- Three are shown at most, in your order. With several products in the cart, the first of each comes before the second of any.
- What is in the cart, what is sold out or not for sale, and what the customer has already, also if it is only ordered, is left out.
- An add-on needs no recommendation. The store offers it with the product.
- They are not shown at the checkout, where nothing is to lead away from the order.

## The end of a service

With **Cancellation by customers**, customers end a service by themselves, at once or at the end of the time that is
paid, with **Cancel service** in the menu of its page. Nothing more is invoiced for the service and its add-ons, and a
credit note takes back what is unpaid for them. Nothing is paid back for the rest of the time. Before anything happens,
the form says on which day [the data are deleted](#the-data-of-an-ended-website), and whether an unpaid invoice is withdrawn or only becomes less.

Staff end one with **End service** in the menu of its page, whatever that setting says. They choose

- **the day**: the last one that is paid for, today, or any other. If it is later than that, the service is invoiced until
  then, and no longer. To end a service today, staff need the right to work at the panels too, as its data can be deleted
  at once.
- **the reason**, which only staff see, and what the customer reads about it.
- **for how long the data stay**, if it is a website. It says at first what [your rules](#the-data-of-an-ended-website) say, and
  0 days delete them with the end.
- **what becomes of the time that is paid for after that day**, if there is any. With **Credit unused time**, a credit
  note gives it back by days, with its taxes, when the service ends. After a change to a cheaper plan it is what that time
  costs now, as [the change](#changing-a-plan) has settled the rest.
- **the mail**. Without it, the customer hears neither that the service will end nor that it has.

Below, the form says which invoice is withdrawn or reduced, how much is deleted, and what becomes credit.

The mail says when the service ends. If the domain of the service is with you too and renews itself, the form offers to
stop that as well. Until the end comes, staff can move it with **Change the end**, or take it back with **Keep service**
on the page of the service. Whoever has heard of the end gets a mail that the service goes on, unless you take the tick away.
Customers have **Withdraw cancellation** there, and switching **Auto-renewal** on again on
[their page of renewals](#all-renewals-of-a-customer) does the same. Both take back only what the customer wanted. An end
that staff have decided for another reason, they cannot take back.

When the time comes, the account is deleted at the panel with everything in it.

### The data of an ended website

With **Keep the data of ended websites** in **Settings → Orders and services**, the account of a website is not deleted on
that day, but stopped, and deleted so many days later. For the customer the service has ended: nothing is invoiced any more, and
nobody gets into the panel or reads mail there. The forms, the mails and the page of the service name the day on which the data
are deleted, and a mail reminds of it seven days before, if they are kept for longer than that. Staff who end a website can say
another number of days for this one, also where the setting is off.

- Until then staff can have the service go on, with **Resume** on its page. It is invoiced from the day until which it was paid, so
  [move that day](#changing-a-plan) first if the time in between is not to be paid. Add-ons that ended with it do not come back.
- If staff choose another state in **Edit**, such as **Active**, nothing is deleted any more either. As that changes nothing on the
  server, the website stays stopped there until **Update server** settles this difference in the
  [comparison with the server](first-steps.md#customers-you-already-have).
- **Terminate** there deletes the data at once, as a customer may want.
- It is the same whoever ended the website, its customer or staff, and for one whose [last day](#a-last-day) has come. One that is
  deleted because [nobody pays](#suspension-and-deletion) was suspended for some days before, and goes at once. So does an order
  that is withdrawn.
- Only websites are kept: products of the kinds **Web hosting** and **Reseller hosting** that have a domain and a panel. A machine that
  is kept would cost you as much as one that runs.
- The account counts among those of its server until it is deleted. A panel that knows the domain already refuses it for a new
  website there, so have the old one go on, or delete it first. Until then neither the server nor the record of the service can be
  deleted, and nobody else can have the account.

Several services of a customer can stand for one account, such as when you have entered a website anew. The account then stays, and
runs on, until the last of them has ended. If one of them ends before that, or is terminated, only its record ends. The forms for
that say so, with the name of the other service, and customers read it as well when they cancel.

- An account of a customer is not [erased](security.md#erasing-a-customer) as long as data of theirs are kept.

### All changes and cancellations

**Sales → Changes and cancellations** has the [changes of plan](#changing-a-plan) and the cancellations of all customers in
one place. What is still to come is there first, by the day on which it happens. Beside it is what one of them means:

- for a cancellation the reason, in the words of the customer, and all that ends with the service: its account with the space
  it takes up, its add-ons, and its domain if that is not renewed any more,
- for a change the plan, the cycle, the options and the price, before and after,
- how the customer stands: since when they are one, what they have paid, what is unpaid, and any open dispute.

Both can be taken back there until they happen. A cancellation can also be moved to another day.

The other views have the cancellations and the changes of the last 30 days, and all that is done. Each says who has asked for
it, and by how much the income of a month changes. A cancellation that was taken back stays in the list with the day on which
that was, and brings nothing about. No report counts it.

The record of a service or domain that has ended stays, so that everybody can look up what it was. Staff can delete it
with **Delete record**, unless an invoice that is open or paid names it. The add-ons of a service go with it.

## Withdrawal from a contract

In the European Union, whoever buys something online for themselves can withdraw from the contract within 14 days, without giving
a reason. Since 19 June 2026 a function for that has to be on the pages where they have ordered. Other places have periods of their own, or
none. wsctl knows the rules that you set, and none of its own: **you are responsible for what the law asks of you**, and for the
texts. Ask somebody who knows that law before you rely on what is described here.

**Settings → Right of withdrawal** has a list of rules, which is empty at first. Then nobody is told of such a right or asked
about it. A rule has

- **the countries** in which it holds. **European Union** stands for all of its members. A rule for one country comes before the
  one for the Union, and each country can be in one rule only.
- **the withdrawal period** in days. It counts from the day on which you accept the order, so the first day of it is the
  next one. If it ends on a Saturday or a Sunday, it lasts until the Monday after. wsctl knows no public holidays: if the last
  day is one, take the withdrawal that comes on the next working day and record it yourself.
- **the instructions** that customers get. Without a text of your own they get the model from the law of the Union with your
  address, in their language. The model form is part of it. Yours can have the marks of [Markdown](https://commonmark.org/help/),
  on the page as in the mail. That text is official in English, German and French, and a translation in the other
  languages.

The country is that of the customer's address, or yours as long as they have none. A rule holds for **customers with neither a
company nor a tax number** in their account. For all others nothing changes.

### Before the order

Whoever has the right reads beside the button that orders for how many days they can withdraw, with a link to the
instructions, and what they cannot withdraw from. They are also asked whether the order is to start before the period ends.
The box says what follows from it, and is empty until they tick it:

| They                                                         | What happens                                                                          | What a withdrawal costs them |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ---------------------------- |
| tick the box                                                 | The order starts as usual                                                             | The days that they have used |
| do not tick it                                               | It waits until the period has ended, even if it is paid. **Start now** is on its page | Nothing                      |
| do not tick it, but want to renew something or change a plan | It is refused, as neither can wait                                                    | –                            |

The confirmation of the order has the instructions and what they have ticked, so leave the mail **Order confirmation** on. A customer who
accepts a [quote for an order or a change](#a-quote-for-a-change-of-a-service) is asked there. For an order that costs nothing now and
later, nobody has to be asked.

Once the order is accepted, the pages of the customer say **Waiting until** with that day wherever they show the order, a service or a
domain of it, and the mail about the payment has the day too. A new domain is neither registered nor reserved before then,
which they read beside the box and until the order starts. If something in the order has a setup fee, they read there as well that it is for
the setup, which is done in full at the start, and is not refunded after a withdrawal. The confirmation of the order says it too.

What waits gets the time that it was paid for from the day on which it starts. An order that [staff place](#orders-that-staff-place)
does not wait. With **Immediate start requested** you say that they have asked you for it. Without that, all of the money goes back
if they withdraw. The same question is in the form with which staff [accept a quote](#quotes) for a customer, if the quote orders something or
changes a service. Whoever can withdraw gets the confirmation with the instructions then in any case, also if you choose that no mail
goes out about the quote.

### Withdrawing

**Withdraw from contract** is at the end of every page, in the list of what they can withdraw from, and on the page of each order,
service and domain for which it is possible, as well as where they cancel a service. It needs no reason. The page says what the
order has, what stays paid of it for the setup and for its use, and what goes back and how. They can choose parts of an order. With **Confirm withdrawal**,

- the services end at once, with their add-ons, and their data are deleted [as after a cancellation](#the-data-of-an-ended-website),
- a changed plan is what it was before, for as long as that was paid,
- [credit notes](#correcting-an-invoice) take back what was not used, with its taxes, and what is unpaid is not owed any more,
- a mail confirms what they have withdrawn from, with the date and the time, and names the day by which the money is back. Another one goes to staff.

What was used is counted by days: the day on which they withdraw is not charged any more, and neither are the days before it was set up. A
setup fee and what was [used and measured](#paying-by-use) stay paid, if they had asked for the start. Of a setup fee that a promotion
has lowered, only what they have paid stays paid.

A setup fee that stays paid in full is for a service of its own that is done at the start, for a price of its own. In the European Union, the
customer has to read that before they order (judgment of the Court of Justice, C-641/19), so wsctl says it beside the box. Ask somebody who
knows the law of your country whether the work that you do for it is worth the price, or sell without a setup fee.

The money goes back the way it came: through the payment provider if it can do that, and as credit if it was credit. That is so as well for
what has come for an invoice that is not paid in full. What came by a transfer becomes credit, as the law lets you ask for no more
to withdraw than who they are, the contract, and where the confirmation goes. The page says so before they confirm, and
**Refund to a bank account** opens as soon as they have. That is a [payout](#payouts-to-a-bank-account) like any other: whoever asks for it shows again who
they are, and waits for you to send it. For this money it is there also if you send no credit otherwise. The same goes for a letter
that you record. A transfer that arrives later becomes credit as well. The law gives you 14 days to pay back, so ask those who name no bank account.

A member of the account withdraws from what they may order. To withdraw from what runs already, they need what ending or changing it
needs, and to have money sent to a bank account they need **Invoices and payments**. The owner may do all of it. Staff in the account of a customer
do not withdraw in their place, but [record what they were told](#withdrawals-that-reach-you-otherwise).

A domain that was registered is ended here as well, but only you can give it back to its registry. A
[to-do](operating.md#to-dos) reminds you of that.

### What cannot be withdrawn from

Each product has **Right of withdrawal** under **Prices**, and the rules have the same for all domains:

- **Throughout the withdrawal period** is for what goes on, such as hosting.
- **Until performed in full** is for what is done once. If the customer has asked for it to start, they lose the right once that is done. For domains
  this is so at first, as a registry does not take a name back.
- **No right of withdrawal** is for what the law exempts, such as something made for one customer alone. They read so before they order.

What counts is what the product said when it was ordered. A renewal of a domain is done as soon as it is paid.

Nobody can withdraw here from work that you have agreed on in a ticket, or from the lines of a quote that are only billed. What renews by
itself is no new contract. A renewal that a customer orders is one.

### Withdrawals that reach you otherwise

A letter or a mail counts as well. Open the order, choose **Record withdrawal** in its menu, and enter the day on which it was sent. What was
used counts until that day, and all else follows as above. This also works once the period is over, as only you can judge whether it came
in time. It needs the rights to change orders, to give refunds and to work at the panels. The page of the order has every withdrawal from it.

## Another customer takes over

### A domain that a customer hands over

Customers hand a domain over by themselves under **Transfer** on its page: they enter an email address below **Hand over**.
Whoever reads the mails there gets one, with the domain, who hands it over, and until when it can be accepted: 14 days. The
customer sees that the offer is open, can withdraw it, and offers the domain to somebody else by offering it anew.

Whoever signs in with that address finds the domain above their own ones in **Domains**. It says who offers it, until when it
is registered, what the next renewal costs them, taxes included, from which day on they pay for it, and whether it is renewed by
itself. With **Accept** it goes at once into the account that they have open, for which they need the permission to order.
If the price has changed since the page was opened, nothing happens, and they read the new one first. With **Decline** it
stays, and its customer gets a mail.

- It is the same as when staff move it: the renewals that are unpaid go along, the price is the one that was agreed with the
  discount of the group of whoever pays now, and records, forwards and extras stay as they are.
- The registrar learns nothing. Whoever takes it over sees the contacts of the domain and changes them under **Contacts**.
- Whoever has no account yet makes one with that address. The customer is not told whether there is one, and once the domain is
  taken over they get a mail that does not name the account to which it went.
- Both accounts must have the same currency, and nothing about the domain but renewals may be unpaid.
- It takes the permission to give domains away, a [confirmed address](security.md#whose-an-address-is), and that somebody
  [shows once more who they are](security.md#before-what-weighs-much). Staff who
  [act for a customer](security.md#staff-in-the-account-of-a-customer) neither offer nor take over a domain there.
- The offer ends sooner if whoever made it leaves the account or may give no domains away any more, and once they
  [choose a new password or sign out everywhere else](security.md#how-long-and-where).
- Within a day an address gets ten such mails at most, and an account can send 20 an hour.

### What staff move

Staff can give services and domains to another customer with **Move to another customer** on the page of any of them, for
example when a company is sold. The form lists what has the same domain, and the tickets about it. All that is ticked goes
at once, or nothing of it if one cannot go. A service takes its add-ons and options along, and everything takes the time
that is paid for.

- Invoices stay with the customer whom they were written for. Renewals that are unpaid are taken off them, and the new
  customer gets an invoice for that time at once. So if the old customer owes you for a time that has passed, have it paid
  first.
- What is renewed costs the new customer what was agreed with the old one, with the discount of the new customer's group.
- Both customers must have the same currency, so that customers with another one cannot be chosen. The first invoice must
  be paid.
- A ticket that is ticked goes along with all that was written in it, and shows the address of who has written it. Whoever
  had it cannot open it any more. Who may not change tickets is not offered any. All others stay with the old customer, as
  orders do, and do not name the service any more. [Paid work](support.md#billing-from-a-ticket) that was proposed in it is
  deleted, and the form says how much that is.
- With **New password for the control panel**, whoever knew the old one gets in no more. Only panels that can change a
  password have it. The new customer sees the new one on the page of the service. A suspended service
  keeps the one it has until somebody changes it.
- At Enhance and Pterodactyl, where [a customer is one user](integrations.md#whose-user-it-is), the service goes to the user of the
  new customer. The old one gets in there no more, and needs no new password for what they keep.
- With **Notify both customers by email**, both get [a mail](mail.md) that does not name the other one, and the new customer
  gets the invoice. A credit note for what was taken off an invoice is mailed in any case.
- The registrar learns nothing. The holder of a domain stays the same until somebody changes it.
- A machine at [Virtualizor](integrations.md#whose-user-it-is) cannot go to another customer.

## Discounts

- **Customer groups** give a percentage off everything that their customers order and renew: products with their options,
  setup fees, add-ons and domains. It is taken off when something is invoiced. Whoever joins a group pays less from the next
  invoice on, and whoever leaves it pays the full price again.
- [Promotions](#promotions) are codes for an order. They lower prices by a percentage or an amount, replace them by a lower one, or
  waive the setup fee.
- [Bundles](#bundles) are products and domains that cost less together.

Staff see and change the price that was agreed, before the discount of the group. The customer sees what is left of it.

## Promotions

**Products → Promotions** lists every code with what it takes off, for what and how long, how often it was used, what
the orders with it have brought in and what was taken off. Only staff who may see reports see the last two. Both are in
the default currency and without the taxes that are added to prices. An order counts as income once it is paid.

The search finds codes and your notes.

The page of each code copies a **Link to the store**. Whoever follows it has the code in the cart and reads so, and each product
shows what the code takes off, or why it takes off nothing. A code can also stand in
[any other link into the store](customizing.md#links-into-the-store), such as one to a single plan.

A code is running, planned, or ended: its days are over, it was used as often as allowed, or staff have stopped it. A
code that is used up is as unknown to customers as one that never was. All others who cannot use a code read why.

### Adding a promotion

**New promotion** has the terms on one side, and on the other what they would do to an order: what each thing costs first,
the taxes, what the renewals cost and when, and what the promotion takes off that order, and off as many of them as it is
limited to.
Say there who orders, one of your customers or somebody new from a country, on which day, and what is in the cart. The prices
are those of the store on that day. If they could not use the promotion, the trial says why, with the prices without it. How
often it was used already does not count.

- **Amounts** are written for each currency. Where there is none, the code is of no use to customers who pay in that
  currency.
- With **Also for renewals**, the lower price stays for as many renewals as you say, or for all. After that, the regular
  price of that day is agreed.
- It applies to products, to changes of services or to domains. Among products, add-ons get cheaper only if they are named.
- For **changes of services** it can be limited to what they change to. Customers enter the code where they
  [change the plan](#changing-a-plan). It lowers what is due for the change now, and not what the service costs afterwards.
  Where nothing is due, the code has no effect and says so.
- For **domains** it can be limited to some extensions, to registrations, transfers or renewals, and to some numbers of
  years. It lowers what the order costs. Later renewals cost what they always do, and so do names for which the registry
  asks more. Renewals that wsctl bills by itself have no order, and so no code.
- **Minimum order** is what the order has to cost before the promotion and without the taxes that are added to prices, renewals
  included. It is written for each currency, and where there is none, the code is of no use. Whoever orders for less reads
  how much is needed.
- **Only with one of these products** asks for another product in the same order, such as a server for a cheaper backup. It can
  be enough that the customer has an active service for one of them already.
- It can be limited to some days, to a number of orders, to one for each customer, to first orders, to customers with an
  active service, and to groups of customers. All accounts that one person owns count as one customer.

**Several codes** makes up to 1000 at once, each for one order, such as for a mailing or for a partner. All begin with
what you write, and nobody can guess the rest. Copy them when they are made. The list finds them by how they begin.

### Changing and ending a promotion

The page of a promotion shows when it was used, for what, and the latest orders. **Rejected** counts how often its code did not
count for what somebody wanted to order, and why: for example that it was for another billing cycle, or that they had used it
before. Each visitor counts once in a day for each reason. wsctl does not keep who it was. Another discount holds for further
orders. Renewals keep the price that was agreed, for as many of them as the promotion says by then. The duplicate of a
promotion begins with the same terms and needs another code.

**End** stops a code at once, and **Resume** lets it go on. What was ordered with it is renewed as was agreed. Only a
promotion that nobody has used can be deleted.

## Bundles

**Products → Bundles** has what you sell together at a price of its own, such as a plan with a domain and a certificate. **New
bundle** puts one together from two parts or more:

- A **product** comes with the billing cycle, the options and the add-ons that you choose. What you leave open, customers choose
  themselves. They can order other add-ons besides, at the usual price.
- A **domain** gets its name from the customer. You can say with which extensions, whether it is registered or transferred, for
  how many years, and what it has besides.

**Price** is one of two. **One price for the bundle** is an amount in each currency that covers everything that the bundle has,
setup fees included. wsctl divides it over the parts in proportion to what each costs by itself, to the last cent, so every line
of the invoice, its tax and its renewals go by the part. **Discount on each part** takes a percentage or an amount off some parts
or all of them. One price for the bundle, and an amount off a part, need a cycle or a number of years that you have chosen, as they
would be too much or too little for another one. Beside the form you see what each part costs by itself and in the bundle, in every currency. A currency without an
amount, or in which a part has no price, does not have the bundle.

With **Also for renewals**, each renewal costs as much less as the first payment. Otherwise the parts are renewed at the usual
price. The page of the bundle tells customers which of the two it is.

A bundle stands in the section of the store that you choose, below the products. Without one, only those find it who have its
link, which its page copies. **First day**, **Last day** and **Maximum orders** limit it, and **End** ends it before.

Customers go through what you have left open, part by part, on one page. The price holds as long as every part is in the cart. If
they take one out, the cart says how much discount that costs, the others stay at the price of each by itself, and **Undo** brings
the bundle back. If the bundle ends while it is in a cart, the order is refused with the reason, and whoever wants the parts all
the same takes the bundle off them. A promotion code takes nothing off the parts of a bundle, only off what is ordered beside it.
Staff find a bundle by its name when they place [an order](#orders-that-staff-place) or write a quote of one, and fill in what it leaves open.
Once they take a part out, the others cost what each does by itself.

The page of a bundle shows when it was ordered, with what, and what those orders have brought in. An order has its bundles under
**Source**. A change counts for new orders: whoever has ordered already keeps the price that was agreed. A bundle that
was ordered, and a product that is in one, cannot be deleted.

## Rules of your own

Where no setting says what something is to cost or what is to wait, a plugin can decide it. Three with such rules come with wsctl, and
[others](plugins.md#a-decider) can be written:

| Rule                   | What it does                                                                                                            |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Products by number** | The more of a product are in the cart, the less each costs                                                              |
| **Domains by number**  | The more domains somebody has, with those in the cart, the less each new one costs, also when it is renewed if you want |
| **Large orders**       | From a sum on, a percentage comes off the whole order, in one currency                                                  |
| **Regular customers**  | Late fees and suspensions come later for whoever has paid some invoices already                                         |
| **Weekends**           | Late fees and suspensions that would come on a weekend wait for the day after it                                        |
| **Rising commissions** | An affiliate earns a higher percentage, the more referred services run                                                  |

Switch one on with **Settings → All connections → New connection**. **Steps** has a line for each: a number and the percentage from there on, such
as `5 3` and below it `10 7.5` for 3% from five on and 7.5% from ten on.

- The cart says what is less and why, and so do the order and the invoice. Every price is worked out anew when the order is placed.
- What is decided takes the place of the price that you have set: a promotion and the discount of a customer group come off it as well.
- A [bundle](#bundles) goes by what was decided about its parts. A discount on a part comes off that. One price for the bundle stays what it
  is, and is only divided differently, unless its parts by themselves have become cheaper: then they cost that. The store shows a bundle at the prices that you have set, as it
  does with each product, and the cart what the rules make of it.
- What a rule adds to a whole order or takes off it comes last, once bundles, promotions and discounts have their say.
- What is added to a whole order or taken off it is divided among the things in it, by what each costs, as a line of its own below each. So the
  taxes are right, and whoever withdraws from one of them gets back what was paid for that.
- A renewal costs what was agreed. No rule changes that later, nor the price of a [quote](#quotes) that was sent. Whoever changes to another plan
  pays what the rules say about that one.
- What staff enter as a price of their own, and domains that are included in a service, are left alone.

If a rule cannot say what something costs, such as when its plugin has a mistake, nothing is sold at another price: whoever orders reads that it
does not work just now, and the failure stands in **Operations → Logs → Module calls**. A late fee or a suspension about which nothing could be decided
waits for the next day, and a commission until the rule can say what it is.

**Settings → Decisions by plugins** shows who decides what, in the order in which they are asked. The first that has an answer decides, and only what
several of them add to an order or take off it adds up. Below it are all decisions: whose, about what, by which plugin, why, and what it would have been
without. The pages of an order, an invoice, a service and a domain have those about them under **Decided by plugins**.

## Tracking links

**Products → Tracking links** tells you what a flyer, an advertisement or a newsletter has brought. **New tracking link** makes a
link of its own for each of them:

- **Address** is what the link ends with. `spring` gives `https://my.example.com/l/spring`, which is short enough to print.
- **Leads to** is the page that opens: the path of any page of the store, also with [everything
  chosen](customizing.md#links-into-the-store), or the address of a page anywhere else, such as your own website.
- A **Promotion** puts its code into the cart of whoever follows the link, as long as the code can be used.
- **Days in which orders count** says for how long what somebody orders is counted for the link that they have followed.

The page of a link shows the visitors of each day, how many of them have put something into their cart, and their orders: how
many, how many of them are paid, what was ordered, and what that costs. As with promotions, amounts are in the default currency
and without the taxes that are added to prices, and only staff who may see reports see them. An order has the link under
**Source**, and the list of orders can show those of one link.

If somebody follows several such links, the last one counts. It stands beside the link of an
[affiliate](#affiliates), so an order can count for both. For a link of your own and an affiliate at once, have it lead to the link
of the affiliate, such as `/a/lena`.

wsctl counts each visitor once a day, and does not keep who it was. Only the browser of the visitor remembers the link, until it
does not count any more. Programs that only fetch the page, such as search engines, are not counted. If the address of a link changes, the old one leads
to the store and counts nothing. A link that is deleted takes its figures with it, and the orders stay.

## Who pays

An invoice is written to the customer: name, company, address and tax number stand in the account. If somebody else
pays, such as the parent company or the client of an agency, add them in **Contacts** with their address. Customers turn
**Name on invoices** on there, or choose the name below the table of their contacts. Staff choose it under **Details** of the
customer, or with **Use name on invoices** in the menu of the contact. From then on new invoices have the name and the address of that contact, and the taxes of
their place. Those that were issued stay as they are. The mails still
go to the account, and to the contact if they get copies of those about invoices. If the contact is deleted, leaves the account
by themselves or becomes its owner, invoices are written to the account again, and its log says so.

## Closing an account

**Close account** in the menu of a customer is for whoever leaves. The page lists what is still open: services and domains
with the day on which each ends, orders, invoices and disputes, with a way to each, and what the customer wrote when they
cancelled something. Beside it you choose the **Closing day**, the reason, and whether the customer gets a mail.

The account can close once the last service and the last domain in it are over, so the first day that you can choose is
the last one for which something is paid. If you want it sooner, end that first. If nothing runs, it closes at once when
you choose today. Otherwise

- each service that would go on ends when the time that is paid for ends, on its server too, and no domain is renewed any
  more. Whoever does that needs the permission to change services as well,
- the customer is told the day, so that they can save what they need,
- the page of the customer says when it closes, and **Keep open** takes that back. The customer gets a mail about that if they
  were told the day. What was to end by then still ends, unless you take that back at the service or the domain,
- the [daily work](operating.md#the-daily-work) closes it on the day. If something still runs, such as a service that the
  server did not delete yet or one that was ordered since, it waits until that is over.

When it closes, all who are in it are signed out and cannot get in any more, and its unpaid invoices and pending orders
are cancelled. Credit, invoices, tickets and mails stay. The page of the customer then says when it closed and what comes
next, and **Reopen account** lets them in again, but what has ended stays ended.

**Erase data on** has the customer [erased](security.md#erasing-a-customer) on a later day by itself, 30 days after the
closing day unless you say otherwise. It is there for whoever may delete customers. Leave it empty to do that by hand, or
never. Once the account has closed, **Erasure date** in the menu changes it.

Owners close their account themselves in **Profile**, once nothing is left in it: no service or domain that runs, no order
or invoice that waits, no credit, no payout on its way and no open dispute about a payment. Until then the page lists what
is still there, with the day on which it ends if that is set, and leads to each. **End all services and domains** there has
every service and domain end with the time that is paid for, where you let customers end services at all. They confirm that it
is them, and get a mail that it is closed. Nothing of theirs is cancelled for them by that, and only staff reopen the account.
With the same form they can ask you to [erase](security.md#what-customers-can-do-themselves) what is stored about them.

To forget a customer for good, [erase](security.md#erasing-a-customer) them once the account has closed.

## Two accounts of one customer

Some people sign up twice. **Duplicates** in **Customers → Customers** lists accounts two by two that have the same email
address, phone number or postal address, and says what else is the same. Spaces, capitals and accents make no difference.
What more than ten accounts have in common, such as the number of an agency, says nothing and is left out. If two of them
are not the same customer, press **Ignore**. They stand below the others from then on, with who has decided it, and
**Restore** lists them again.

**Merge** there, or **Merge with another account** on the page of a customer, makes one account of two. You choose the
other one, and see both beside each other: how much each has, and how much it is together. Where they say different things,
you choose whose words count: which of the two remains, then its name, address, email address, language, group and so on, and
what is filled in for [custom fields](fields.md). The page also says what comes of it before you do it, and why two accounts
cannot be one as soon as both are chosen.

Everything of the other account moves: services, domains, orders, invoices, payments, credit, quotes, tickets, mails, notes,
files, projects, contacts and payment methods. Invoices keep the name and address that they were issued with. The owner of
the account that goes becomes a contact of the one that remains, with every permission, unless they are in it already. If
they have never shown that their address is theirs, they get an invitation there instead, and otherwise both owners get a
mail about it. Then the other account is no more.

For seven days the two can be split again: the page of the customer says until when, and has the button **Split
accounts**. Each account then gets back what it had, as it is by then: an invoice that was paid meanwhile stays paid. What
is new goes with what it belongs to, such as a payment with its invoice or a ticket with its service, and what belongs to
nothing of the other account stays. Whoever came in with the other account gets into that one alone, and both owners get a
mail. A payment method that was added meanwhile goes to the account of whoever added it. It is deleted if nobody can say
who pays with it: because staff added it, or because whoever did is in both accounts and owns neither. Somebody who
was in both accounts and was removed meanwhile gets into neither, and a payment method that both had and that was removed
is in neither. If something was taken from such a person meanwhile, they get back into the account that returns with no
more than they may still do in the other one, and not at all if that is nothing.

Until then everything can be done with the account that could be done before, and wsctl itself keeps the two apart: each
has renewal invoices of its own, which take only its own credit and are charged only to its own payment methods, or to those
that were added since. But if you put invoices of both together, or somebody pays
two of them at once or pays for the one with the credit of the other, nobody can say any more what belongs to whom. Then
they stay one, and the page names the record because of which.

After seven days, or as soon as the account is merged into another one, takes in another one or is erased, they are one for
good. The credit of both then pays what is open, the invoice that is due first before all others, unless new invoices of the
customer [do not take it by themselves](#credit) either.

What an account can have only once, and was not chosen, is that of the one that remains: its details, its terms and its
settings, and its code as an affiliate, which gets what the other one has earned. Its payment methods are charged before
those that come to it. A custom field that was filled in only for the other comes along. If the account gets [one mail with
news per quarter](mail.md#news-and-offers), the one that either of them has had counts. The link in a mail with news that went to
the other account before is for the one that remains from then on, and after a split for the other one again.

Both accounts must have the same currency, as wsctl converts no amounts. Services stay as they are at their panels, where
they may still have the name of the account that is gone. Merging needs the permission to **Delete** customers and, as people
get into an account by it, the one to **Sign-in and contacts**. Splitting needs only the first.

## Customer groups

A group in **Customers → Customer groups** says what holds for all customers in it. You put them into it one by one on
their page, or several at once: tick them in **Customers → Customers** and choose **Add to group**. The form says what each of
them pays in a month for all that renews, now and in the other group, and which terms of the former group end for whom. With
**Keep terms of the previous group** these are agreed with each of them from then on. Invoices that are issued stay as they
are.

- **Discount**, as above.
- **Rate per hour**, if [an hour of work](#work-by-the-hour-and-whatever-else-you-are-paid-for) costs them something else
  than it costs everybody.
- **Tax-exempt**, **Manual payment only**, **No overdue notices** and **No late fees**, as for
  [one customer](#terms-for-one-customer). Whoever is in a group that pays manually reads that instead of the settings for
  automatic charges.
- **No suspension when overdue**: their services are neither suspended nor ended, and they still get their reminders.
- **One invoice per service and domain**: each is renewed with an invoice of its own. Otherwise everything that is to be
  renewed on one day is on one invoice. A service keeps its add-ons on its invoice.
- **Invoice lines not grouped**, as below.

The list of groups says how many customers are in each, whether it has extension prices of its own, and what its discount
takes off in a month of all that renews for them, in your currency. All but the discount can also be agreed with one customer alone. The group stands beside a customer in their list, on their page, and
where the page of something else says whose it is.

The page of a group has these terms on one side, and on the other its customers: what renews for each, the day of the next
invoice, and what they pay in a month by the price list and with the discount. **Add** puts another one into the group. Of a
large group the first 50 are listed by their names, and the sum counts all of them. Whoever has closed their account is
neither listed nor counted. Only staff who may see invoices see what somebody pays.

As you write another discount, one more column says what each would pay, and **Effects** what it comes to. It holds from
their next invoice on. With **Notify … customers by email**, each of those who pay something else gets
[a mail](mail.md) that names the new price and the former one of everything that renews.

Whoever has five hosting packages that cost the same reads “5 × Web hosting” on the invoice, in mails and on the PDF. That is
**Group similar lines** in the settings. Some customers want to see each line, and so does staff on the page of the invoice.
An invoice that is issued already stays as it is.

A domain extension can have prices for a group: choose the group above the prices of the extension. Where a
field is empty, the group pays what everyone pays, which stands in the field in grey. A domain keeps the price to renew it that was agreed when it was
ordered.

## Terms for one customer

**Terms** under **Billing** on the page of a customer are what is agreed with them apart from all others. Each is a switch that holds at once,
and **Undo** takes it back. The log says who agreed on what, and two of you can agree on different things at the same time.
What the group of the customer has already is on, and is changed there. Whoever may not change customers sees how all of
them stand.

- **Tax-exempt**: new invoices have none, whatever the tax rules say.
- **Manual payment only**: kept payment methods are never charged automatically. The customer pays each invoice
  themselves, with a kept one if they like.
- **No overdue notices**: the reminder before the due date still goes, and nothing after it.
- **No late fees**.
- **No suspension when overdue**, **One invoice per service and domain** and **Invoice lines not grouped**, as for a
  group.
- **Stays active**: wsctl otherwise marks those as inactive for whom nothing runs, who have nothing to pay and who have not
  signed in for the time in **Mark customers as inactive**, 90 at first. This only sorts your lists, and an order makes
  them active again.

The **Preferred payment method** is under **Billing** in the **Details** of a customer. It is proposed first on all open and
new invoices, unless the customer chose another in the order. Beside it is the [day of the month](#kept-payment-methods) on which
the customer is charged, for whoever asks you for that.

## Several currencies

Each account has one currency, for good once there is an order, an invoice or credit. Products, options and domains have
their own price in each. What has no price in a currency is not offered in it.

The exchange rates are yours to enter, or those that are published. In **Settings → Currencies**, **Look up published
rates** shows them beside yours, with who has published each and when, and changes nothing. If prices follow the rates, the page also shows what each product would
cost by them. **Apply published rates** has them hold. With **Update exchange rates every day**
both happen with the daily work. wsctl tells them in your default currency, which has to be among them. A currency for which nobody
publishes a rate keeps the one that you entered.

The European Central Bank publishes about 30 currencies on working days, each for one euro. If your default currency is another one,
wsctl converts them, and the page says so, as the bank wants that of whoever shows its rates. For others, such as many of Africa, South America and the Gulf,
set up **Open Exchange Rates** in **Settings → All connections → New connection**, which needs an account there, or [a
plugin](plugins.md#a-source-of-exchange-rates) for the bank that your country goes by. Such a source goes first, and the European Central
Bank has what it lacks. As long as one of them does not answer, all rates stay as they are.

The rates propose prices that are missing, and convert what you have set once for everybody in your default currency, such as
the late fee and the fixed commission. With **Adjust prices to the exchange rates** they set prices as well: whenever rates are taken, each price in
another currency is calculated anew from the same price in your default currency, for products, add-ons, options,
domains and their extras, those of customer groups included. The prices of a product have a **Source** for each currency then: **Exchange
rate** makes them as soon as you enter those in your default currency, and **Manual** leaves them as you write them, such as 9.99
in another currency. A price that exists only in another currency stays as it is, and services and domains that were ordered cost what was agreed.

**Make default** gives another currency the place of the default one. All amounts that were set in that are converted by the
exchange rate, so that they are worth the same: fees, limits, commissions, the rates for work by the hour, what servers and
domains cost you, and markups. The page names each of them, before and after, and asks for the code of the currency. Prices stay
as they are, and so does what was agreed: invoices, quotes, commissions that were earned, and what services cost.

Reports show each currency by itself. Only the list of the reports adds them up, at the exchange rates of now.

## Reports

A report about a period begins with a usual one: this month for most of them, this quarter for taxes and support, and this year for
churn and the comparison with the year before. Above it are other periods, and **Custom period** has any days. Beside each sum
stands how much more or less it is than in as many days before.

**CSV** has all rows of a report for a spreadsheet. **PDF** has it for paper, with its sums, what it is about and the day on which it was made,
on pages that lie across. It is there for reports of up to 500 rows, which is as much as the page shows. The log says who took
either of them.

Most reports can be about a part of your business: the customers of one **Group** or one **Country**, and those about services and what they bring also
one **Product** or one **Server**, with the add-ons of its services. The days, the sums, the file and the reports below are then about the same. Customers count where and in which group they are
now, and services with the product that they have now. What was written down for all at the end of a month cannot be taken apart later, so the months of the recurring revenue and of what was expected
are only there for the whole, as are the returns below **Taxes**. What goes [out by itself](operating.md#regular-reports) is always about all.

What a report is made of stands below its figures, for the same period: below **Income** each payment, below **Taxes** the
taxes by country, the companies that owe the tax themselves, and the invoices, below **Unpaid amounts by age** who owes how much,
each unpaid invoice with the day of its last reminder, and what was overdue at the end of each month, and is so far in this one. Above it stand what is unpaid and overdue in your default currency, how many customers are late, and who is the longest. Each is a report of its own as well, with a file. Months are drawn, and a press on one shows its days. The names of
customers, services, invoices and tickets lead to them. Any of them can go [out by itself](operating.md#regular-reports) every
month. A [plugin](plugins.md#a-report) can bring reports of your own. They stand under **From plugins**, with the
same periods, sums, pictures and files.

Amounts in several currencies are never added up in a table. Above **Income** stands what all of them come to in your default
currency, beside the time before, and the list of payments says it of each payment in another one. That goes by the rate that
the [currency](#several-currencies) had at the end of the day on which the money moved, so it stays as it was when the rates change.
`GET /api/staff/income` and `GET /api/staff/trend` of the [API](api.md) count the same way. Of days before the first rate that wsctl has kept, that first one holds.

Taxes and the sales of products count when they are paid, and in the period of the payment. A credit note or a debit note
counts on its own day, and only if its invoice was paid. So the numbers of a month that is over stay as they were reported,
and a refund lowers those of the month in which it was given. What [came from another
system](moving-in.md#invoices-of-the-past) is in none of them.

Some reports look ahead or compare:

- **Churn** lists the services and domains that ended in the period, with the cause and what each brought in a month, and those
  that are still to end. A domain ended when it expired, was deleted or was moved away. If nobody asked for the end of a
  service, its cause is that it was not paid if the time that was paid for was over, and **Other** if not. Below stand the
  causes, and how many services and domains there were at the start of each month and which share of them ended in it. The
  months leave add-ons out. Above it stand how many have ended in the period and this year, how many are to end, each with what
  they brought in a month, and how much expires within 30 days.
- **Expiring without renewal** has the domains that expire within 30 days without anybody having paid for more, and the stored
  cards that expire by the end of the next month.
- **Monthly recurring revenue** has what each product, add-on and domain extension brings in a month, and its share. Below it
  stand the months before and this one so far, what changed it this month, and what will: orders that nobody has paid or set up, plans that
  change, and services whose end was asked for. How it was at the end of a month nobody can tell later, as prices change, so
  the daily work writes it down. The months begin with the one in which wsctl did. Above it stand what it is now beside the end of
  last month, what came and what went this month, and what it will be at the end of the next one if all that is planned happens, in
  your default currency at the rates of now.
- **Support by department** has the tickets of the period above it as a whole: how long half of the customers waited at most for the
  first reply, how many tickets came and are not closed, and the mean of all ratings.
- **Expected renewals** counts what renews in the next twelve months by the month in which it is due: active services,
  add-ons and domains that renew by themselves, at the price agreed less the discount of the group. A service that is to
  end is in it up to that day. What was due before this month is not, as that is among the unpaid invoices.
  Below it stands what was expected of each month before it began, and how much of what was due in it has been paid by now.
- **Year-on-year comparison** puts the net income, the new customers and the orders of each month beside those of
  the same month a year earlier.
- **Daily activity** counts orders placed and accepted, invoices issued and paid, tickets opened and answered, and
  cancellation requests on each day, less those that were taken back.
- **Customers by country** counts the accounts that are neither closed nor erased by the country of their address, how
  many of them have an active service, and how many active services there are. Add-ons are not counted.
- **Origin of customers** counts who registered in the period, by month and by their answer to the custom field
  that is marked as **Origin of customers** under **Settings → Custom fields**. Choices are named in the language of
  whoever reads, and customers who left it empty are counted as **No answer**. Those who were
  [erased](security.md#erasing-a-customer) are not counted, as nobody knows what they said. As long as no field is
  marked, the report is empty.
- **Lifetime of services** gives, by product and billing cycle, how many services still live, how many have ended, and
  for how many months those that ended lived, on average and as the median. Add-ons have lines of their own, and domains
  are listed by their extension and the years for which they are registered. A service lives from its registration until
  the day on which it was terminated, a domain until it expired, or until it was deleted or moved away if that came
  earlier. What never ran, such as an order that was cancelled before it was paid, is not in it.

## Quotes

Staff write a quote for a customer or for somebody without an account, and send it with a day until which it can be accepted.
The first field takes both: a part of a name finds the customer, and an email address that is of none stands for somebody
without an account, whose name, currency and language are asked for then. Above its lines stands what you propose in your own words, and each line can say more below its description. **Take from
product** fills in a line with the name, the description and the price of a product, which is then [ordered with the
quote](#a-quote-that-sells-products). **Internal notes** are seen by nobody else, and can be changed on the page of the quote
also once it is accepted. Beside the lines you read what they come to with the taxes of the recipient, what is due when, and
what each further period of a product costs.

Until it is sent a quote is a draft, which only staff see. Its page saves itself while you write, says when it did that last, and
has **Preview**, which opens the PDF, and **Send quote**. The quote goes out as a mail with the PDF.

If nobody has answered it, mails remind of it. **Reminder** says how many days before the end the first one goes out and
how many there are, which are spread evenly over these days. So with 10 days and 2 reminders they go out 10 and 5 days before
the end. A new quote has one, so many days before as **Remind about open quotes** in **Settings → Invoices** says, or none.
Whoever gets a quote only then is not reminded of it on the same day. After its last day nobody can accept it.

**Close quote** notes that a quote waits, that nobody wanted it or that you have withdrawn it, and why. Nobody can accept it
then until you send it again. The customer gets no email and reads no reason.

**Sales → Quotes** has a view for each state with how many quotes are in it, and says what each comes to with the taxes of its
recipient. The list says how often the customer has opened a quote and when last, until when it can be accepted, and when the
mail reminds of it. You narrow it down to who has sent the quotes, to the days on which they end, and to what they come to in
one of your currencies. **Save current view** keeps such a list under a name. **Export** makes a file of those that the list has. The page of a quote says when it was sent and opened, what comes next, and what was done with it since.

A quote counts as opened once somebody of the account sees its page in a browser, once an hour for each person. Staff who look
at the account do not count, and neither does the PDF in the mail, of which wsctl does not know whether anybody reads it: its mails
have nothing in them that tells. For somebody without an account it is the page behind [their link](#a-quote-for-somebody-without-an-account).

**Schedule** says in which steps the work is done, what each begins with and how long it takes. It stands below the sums,
on the page and in the PDF. At the end of the PDF are the address of the page on which the customer can accept the quote,
and lines for a signature, for those who send it back on paper.

When it is accepted, by the customer or by staff, it becomes an invoice that is due as that of [an order](#orders) is,
and the form of whoever accepts it names the day. Staff who accept it for a customer can give more time. They write down
how the customer has said so, who it was and on which day, with a note, and find that on the page of the quote
afterwards. The customer does not see it. The customer gets a mail that says what was agreed on and when it is to be paid, unless staff accept the quote and choose that no mail goes out. If
**With deposit** is on, it becomes two invoices: one for the share of the deposit, due then, and one for the rest, due
the given number of days later. Each line is divided between them, so that both are together what the quote costs, and
each has its own taxes, which may differ by a cent from those of the whole. The quote shows both amounts before it is
accepted. A customer who has a [kept payment method](#kept-payment-methods) can choose it there, and what is due at once
is paid with the same button.

Whoever accepts a quote can give the number of their own order, and so can a company at the checkout. The invoices name
it as **Purchase order number**, on paper and in electronic invoices, and keep it when they are merged or split.

For staff a quote that was sent has **Put on hold**, **Mark as lost** and **Withdraw quote**, and the customer can decline it. Then
nobody can accept it, until it is sent again. One that was accepted cannot change any more.

A quote that was sent can still be changed, and changes for its reader too. If that happens while somebody has it open, they see
the changed quote before they can accept it, so nobody accepts what they have not read.

Below the quote both sides write to each other. A customer can also **Request a change**: another quantity of a line,
or a day for the work, with a message and files. That changes nothing by itself, and the quote can be accepted as it is until
you change it. When a quote has expired or is not offered any more, its customer can **Request again** what it offered.
Whatever a customer writes goes to staff as a mail, and is among [what waits](operating.md#what-waits) until somebody
answers it, sends the quote again, or closes it. The answer goes to the customer as a mail too.

### A quote for somebody without an account

Whoever writes it says in which country the recipient is, as the taxes of the quote follow that, and in which state where the
country has a list of them. The rest of the address can be left to the recipient.

The mail of such a quote has a link with a secret of its own, and so have its reminders and the answers of your staff. Whoever
opens it reads the quote, downloads it, writes to you, declines it or requests it again, and needs no account for any of
that. Only quantities and days of work are changed with an account.

- **To accept it**, they complete what the quote knows of them already, as at the checkout. That makes their account in the
  currency of the quote and accepts the quote, both or neither, signs them in, and leads to the invoice. They choose no
  password, and sign in with a code from a mail until they set one up. This works also where
  **Account creation** in the settings lets nobody register, because you have written to them. Taxes follow the address that they
  give, and they see what the quote comes to with these before they accept it.
- **Whoever is signed in** takes the quote into their account instead, if that has the same currency, and accepts it there.
  Somebody who has an account already is asked to sign in first.
- **The link works** as long as the quote is for the address to which it was mailed. Once the quote belongs to an account,
  the link says only that, and the quote is read by those who are signed in. A draft cannot be read with it.
- **Another recipient** cannot be given to a quote about which somebody has written already, as they would read that. Duplicate
  the quote for them.

They can still say so by phone, by mail or on paper. Once staff accept the quote, wsctl makes an account of what it says of
them and mails them a link to choose a password. For that, whoever accepts needs the permission to change customers. If
somebody signs in with the address already, the form shows their accounts, and the new one is only made if you say that
it is to be theirs too. If the quote is for one of the accounts that they have, change its recipient first.

### A quote that sells products

As long as **Order and set up after acceptance** is on at a line that was taken from a product, accepting the quote orders it:
as many services as the line says. The order needs nobody to accept it once more. Its services are set up when the product
says so, which is mostly once the invoice is paid, and the page of the quote leads to the order, as the order does to the
quote. Without that box the line is only billed, like one that you have written yourself. If the product has a setup fee, **Take
from product** adds a second line with it, which you can change or remove.

- The first period costs what the line says. Its discount is for that alone: each renewal costs the unit price, less what the
  [group](#customer-groups) of the customer pays less by then. The quote says so on the page and in the PDF.
- A line can name the domain or host name of what it sells. A product that needs one and has none waits, also after it is
  paid, until staff have entered the name on the page of the service and set it up.
- With a deposit, the services are set up once the deposit is paid, for all of their first period. If the rest is not paid,
  they are suspended as long after the day on which it is due as any other service that is late.
- Whoever accepts the quote on the page has to be allowed to order. Private customers can [withdraw](#withdrawal-from-a-contract)
  from what they order with a quote, as from any other order, and are asked whether it is to begin at once.
- A product that is billed until a fixed day of the month costs something else on each day, so it can only be billed.

### A quote for a change of a service

**Save as quote** on the page that [changes a plan](#changing-a-plan) writes a draft with one line: what is changed, what is to be
paid for that today, and what each period costs from then on. You can change its words, give a discount and add other work
before you send it. Nothing is ordered before the quote is accepted, and the service is changed once its invoice is paid.

- The price holds as long as the quote, although a later day leaves fewer days to pay for, and although the products may
  cost something else by then.
- It ends no later than the day before the service is due again, as the change costs something else after the renewal. For
  the same reason nobody can accept it once the service has another plan, quantity, price or due date than on the day of the
  quote. Write a new one then.
- It stays with the customer of the service, has no deposit, and cannot be duplicated.

### A quote of an order

**Save as quote** on the page of a [new order](#orders-that-staff-place) writes a draft of all that is filled in there, with
your prices and your discount. The customer sees it once you send it. When it is accepted, the order is placed as it was
written, and needs nobody to accept it once more.

What is said below of quotes that customers make holds for it as well: its prices stay, nothing is reserved, and it has neither
passwords nor what costs something else on another day. Its lines cannot be changed, as they stand for the order. Make a new
one for that.

### A quote that a customer makes

A customer who has filled the cart can have a quote made of it at the [checkout](#what-customers-see-after-ordering), for a
supervisor or a client who decides. They name an address and for how many days it holds, and can add a message, which
stands in the mail and below the quote. The mail has the PDF, and no link, as the quote is accepted in the account. A member of
the account who may not order can send the quote to nobody but its owner, who gets a link to it. Members who get to
[one website only](security.md#how-far-a-member-gets) make no quote, as it is about the whole account.

Accepting it places the order, with everything as it was filled in, which is kept sealed until then. Only somebody accepts it
who may order, and they can read all of it before. Besides the lines the page of the quote says, below **Order details**, for
whom the domains are registered, the name servers that they get, what was answered to registries and to the
[fields of your products](fields.md), the message for you, and the code of the affiliate who gets a commission. Of a domain that
moves here it says whether the transfer code is there already, but not which one it is. The mail and the PDF say no more than the
lines, as they can go to somebody outside. So the PDF has no lines for a signature either, only the address of the page.

- The prices hold as long as the quote, whatever the products and domains cost by then. So do the discount of the
  customer's group and a promotion code that ends meanwhile. If the code was withdrawn or used up, the quote cannot be accepted.
- Nothing is reserved. If a product is sold out by then, if somebody else has registered a domain or its registry wants more
  for it, nothing is ordered, and whoever accepts reads why. Whether the domains are free, the page says before that.
- What costs something else on another day cannot be in such a quote: products and add-ons that are paid until a fixed day of the
  month, add-ons of a service that runs already, and premium domains.
- It carries no passwords, as nobody could read them before they accept. A product with a password among its required fields
  cannot be in such a quote. The SSH key of a server is on the page of the quote.
- Neither you nor the customer can change or duplicate it. You can withdraw it, send it again and accept it.

## Affiliates

**Customers → Affiliates** begins the programme: it asks what affiliates earn and how it is paid out, and **Turn on** starts
it. From then on **Settings** there has all of that. Customers can get a link of their own, or staff make them affiliates with
**New affiliate**. Without **Customers can join by themselves** only staff do that. When someone orders through it, they earn a **Commission**: a share of the price without
taxes or a fixed amount, for the first payment of each service, or for renewals too if the commission **Applies to** every payment. What you agree with an
affiliate with **Edit** on their page is paid for what they bring from the day in **Effective from** on, and what they have
earned before stays as it is. If you agree on something for an earlier day than what is already scheduled, the later one is
dropped. A mail tells them, unless you switch that off. There you also say whether they can have it sent to a bank account,
whatever holds for the others, and change the code of their link. For all others, a product can have a **Commission** of its own or none, as there is less left of a
certificate than of a server: it stands on the **Prices** page of the product, and holds from the next payment on. What the
settings say is for the rest, and changes for all of them at once. Nobody earns by their own orders, whichever of their accounts they are for.

With **Commission on add-ons** what is added to a service earns as well, by the same rules, for whoever brought that service:
also an add-on that is ordered later, which is a first payment of its own. **Commission on domains** is nothing at first, as
little is left of the price of a domain. It can have a share or an amount of its own, also for renewals, or be the same as for
products. What you agree with an affiliate holds for domains too, unless domains earn nothing. Both settings count from the next
payment on, for everything that was ordered through an affiliate. What comes with a domain, such as the protection of its
contacts, earns nothing.

A commission can be paid out after the **Waiting period**, from the **Minimum payout** on. Affiliates turn it into credit or
[have it sent to their bank account](#payouts-to-a-bank-account), or [staff pay it](#paying-commissions). At the beginning of
a month each affiliate gets a mail with what the last one has brought: what was ordered, earned and paid out. Who had none
of it gets no mail, and nobody does without **Monthly affiliate report**.

Whoever has not joined sees on the page **Affiliate program** what each product earns, and by which conditions, and chooses
the code of the link when joining. It can be changed later, and then the old link leads nowhere any more. The link leads to
the store, or to the product that the affiliate chooses on the page, which has a QR code of it as well. For just what they want to
recommend, such as a plan by the year with certain options, they choose that in the store and press **Copy affiliate link** below
the order. On the page **Affiliate program**, below the link, are the visits
of the last six months, and the commissions, also as a file for a spreadsheet. An affiliate reads which product earned
something, and of a domain only how it ends, and not who bought it.

A **Joining bonus** is there as soon as somebody joins, so that nobody begins at nothing. It is **Pending** until the first commission
can be paid out, and is paid out with that: it counts for the **Minimum payout**, but nobody gets it for joining alone. An
account in another currency gets as much in that. A change counts for whoever joins afterwards.

[Rising commissions](#rules-of-your-own) pay more to whoever has brought more.

They earn for the services of an order, and not for add-ons and domains. A link counts for the **Attribution period**, 90 days unless you
change that, in the browser in which it was opened, for every order in that time. If somebody has followed several, the last one counts.

A commission follows its payment:

- If the customer gets a part back, by a refund or a credit note, the same part of a share goes back. A fixed commission stays
  whole until nothing is left of the price.
- If the payment turns out to be none, such as after a lost dispute, the commission is gone. If the customer pays after all, or
  the dispute is won, it is back, and the waiting begins anew.
- What was paid out already is made up for by the next commissions. Until then the affiliate is in the minus.

Staff can also take a commission back with **Reverse**, or end its waiting with **Approve**.

If an order came without the link, staff can say on its page under **Affiliate** who has brought it. The affiliate then gets
the commission as if the link had been used, also for what is paid already. An affiliate who is taken off an order loses the
commissions for it. If one was paid out already, their next commissions make up for it.

**Stop** in the menu of an affiliate ends that for one of them, such as somebody who brings themselves under other names. From
then on their link brings them nobody, no payment earns them anything, and they cannot have anything paid out by themselves. What
they have earned before stays theirs unless you reverse it, and you can still pay it. Their page says that they are stopped.
**Resume** has them go on; what was paid meanwhile earns nothing afterwards.

### Paying commissions

**Customers → Affiliates** says how much can be paid out now, what is still waiting, and what was paid out this year. The
view **Minimum reached** has everyone who can be paid. **Pay out** there pays them all, and after you have chosen some of
them it pays those. Each gets it in a way of their own:

| Payment       | What happens                                                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Credit        | It becomes credit at once, and a mail says so                                                                                                                 |
| Bank transfer | You send it to the account that the affiliate has named, and wsctl notes it and tells them                                                                    |
| Already paid  | You have paid it in another way, such as at a payment provider. wsctl only notes it, and sends no mail unless there is [an invoice](#invoices-for-affiliates) |

wsctl moves no money itself. For the transfers the form has a file with exactly the amounts that it shows, before you book
them: a **SEPA file** (pain.001) for the online banking, if all of them are in euros and all accounts, [yours](integrations.md#bank-transfer)
included, have an IBAN, and otherwise a **Table of transfers**. The reference and the day that you enter stand in the file,
on the page of the affiliate, and in the mail. Whoever cannot be paid any more, such as because they have turned it into
credit meanwhile, stays in the list with the reason, and the others are paid.

### Invoices for affiliates

An affiliate with a business supplies you with something, and you need an invoice for what you pay. With **Self-billing invoices
for affiliates with a business** in the settings of the programme you write it yourself, in the name of the affiliate, as
the law of many countries allows once both have agreed: in Germany as a _Gutschrift_, in France as an _autofacturation_.

The affiliate agrees on the page **Affiliate program**, under **Self-billing invoice**, with the number under which tax authorities know
the business, and says there whether it charges taxes. That is in the activity log, with the day and who it was. From then on every payout has an
invoice, however it is paid. Whoever has not agreed, such as somebody without a business, gets their commission as before,
and so does everybody while the setting is off.

- It names the affiliate as the supplier with the address and the number of the account, and you as the recipient. Without an address there is no
  payout.
- A commission is without taxes, and they come on top. An affiliate in your country gets the taxes of your own [tax rules](#taxes) added, and
  the payout is higher by that: the form, the files for the bank and the mail have the sum with them. Whoever charges none gets none, and the invoice says so.
- An affiliate abroad is paid without taxes, as you owe them under reverse charge, which the invoice says.
- It covers the time since the payout before, and has [a number of its own](#numbers).
- It never changes. The affiliate gets it with the mail about the payout and finds it on the page **Affiliate program**, and you have it on the
  page of the affiliate.
- An account that [receives e-invoices](#e-invoices) gets it as a PDF with the data of Factur-X in it, if both of you have
  what the standard asks for, such as a VAT number.

While a [national invoice system](#national-invoice-systems) is in use, affiliates are paid without these invoices. The system
would have to get each of them in the name of the affiliate, which wsctl cannot do. They write you an invoice themselves
then. What they have agreed to holds again once the system is off.

wsctl takes the word of the affiliate for the number and the taxes. Look at both on their page before you pay, and ask your tax
adviser whether this way holds in your country. If something on an invoice is wrong, correct it outside of wsctl.

In [the books](operating.md#books-for-your-accountant) each payout is an expense, with or without an invoice.
