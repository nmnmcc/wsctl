---
title: First steps
description: From an empty installation to the first paid order, page by page, and how to bring in the customers that you already have.
order: 4
---

After the [installation](installation.md) there is one administrator, one currency, and two departments for tickets.
This page goes through the rest in an order in which each step finds what it needs. Names in bold are the names on the
pages, and **Settings → Taxes** means the page **Taxes** under **Settings** in the menu. The field **Search settings**
there finds every page and every single rule by what it is called, here or in other systems. The first page of **Settings** says for each page what is
set there now, and beside the others stands the list of all of them. What you change on a page of rules saves itself and waits in a draft until
you press **Publish**, unless you take **Save and publish**, and every version of the rules [can be
restored](operating.md#changing-the-settings).

**Settings → First steps** is the short way. It lists the four steps without which no customer can come: your
company with its address and its taxes, a way for mails to leave, a way to pay, and a product. Each has a page that asks for
what it needs, with all steps beside it, and leads to the next as soon as you save. Below them is what you may need later. Do
not put off the [backups](operating.md#backups) among it for long. A step is done once there is what it is about, wherever you
entered it, and one that you have begun says what it still lacks: a server counts once it has let wsctl in, and domain extensions
once one of them has a price. Each says what there is of it by now, such as the names of the payment providers, when that was saved
the last time, and **Test mode** as long as one of them only pretends to take money.

The pages for customers are not open yet: whoever comes reads that, and your email address once wsctl knows it. Staff who are
signed in see them as they will be. As soon as the four steps are done, press **Open the store**. Until then **Workbench**
begins with these steps, and those that are left stand at the top of **Settings**.

On a phone, **Workbench**, **Customers**, **Support** and **Sales** are at the bottom of every page, each with what waits there,
and **Menu** beside them opens everything else. Whoever may not see one of them has another area in its place.

Sign in at `/admin` first. Under your name there is **Sign-in and security**: set up two-step sign-in there before you
enter the credentials of your servers.

## 1. The company and its rules

Three pages should be right before the first invoice:

- **Settings → Company details**: name, address and tax number are printed on each invoice as they are on the day when it is issued. The
  country of the address is yours: addresses there are written without its name, and its taxes are those of home.
  Replies from customers go to the **Company email address**, and notices for the staff that nobody else would get. The
  **Time zone** decides when a day begins and when something is due.
- **Settings → Document numbers**: the format of the [numbers of your invoices](billing.md#numbers), and whether customers get a
  [pro forma invoice](billing.md#pro-forma-invoices) until they have paid. You can change both later, but numbers that were
  given stay, and the next ones go on from there.
- **Settings → Invoices**: when what is due is invoiced, and how it is paid.

What you change on such a page goes into the [draft](operating.md#changing-the-settings) by itself, and holds once you publish
it. **Save and publish** at the end of the page does that at once, and **Undo** beside it leads back to how it was. Whoever leaves
the page while something of it is not saved yet is asked first. A long page begins with links to its parts.

Read through **Settings → Orders and services** and **Settings → Invoices** once, with [Billing](billing.md) beside it. wsctl reminds, charges
and suspends by these rules from the first day, and it deletes only what you tell it to: **Terminate unpaid
services** is off at first.

If you sell to private customers in the European Union, or anywhere else where they can withdraw from a contract, add a rule in
**Settings → Right of withdrawal** before the first order. Without one, [nobody is told of that right](billing.md#withdrawal-from-a-contract).

## 2. Taxes

If you entered a rate when you set wsctl up, it is charged already, by a rule for your country. The step **Company** has
it with the rest that most companies need: whether you charge value added tax, at which rate, and whether prices include it. In the
European Union you also say there whether buyers in other member states pay the rate of theirs, as they have to from a certain
turnover on, or yours. wsctl makes the rules for that, and has them follow the rates that the states publish. For everything
else that you charge:

1. Switch on **Charge taxes** in **Settings → Taxes**. Decide about **Prices include taxes** there as well, before you
   enter prices, since it changes what a price means.
2. Add a rule for each tax there with **New tax rule**: its name on the invoice, its **Rate**, and where it applies. The
   rule for an area comes before the one for its country, and that before the one for everywhere. If some of what you sell has
   another rate, make a [tax class](billing.md#tax-classes) for it. The **Sample calculation**
   below the rules shows what a private person and a company in some country pay for one of your products by them.

If you are in the European Union, a rule for your own country is not enough, as private customers in the other member states
would pay no taxes. **First steps** calls that missing until you have decided. The page of your company there asks for
it, and so does **Add EU rules** among the tax rules: a rule for each member state with the rate that it publishes, which wsctl [keeps up
to date](billing.md#rates-of-the-european-union), your own rate in all of them, or no sales to private customers there.

Companies in another country can buy without your taxes, because they owe the tax themselves: the reverse charge. For
that, switch on the authorities that know their numbers in **Settings → Tax authorities**. **VIES** knows those of the
European Union and Northern Ireland and needs nothing but the switch. **HMRC** knows those of the United Kingdom and
needs an [application of yours](integrations.md#tax-authorities) there. **Brønnøysundregistrene** know those of Norway. [Billing](billing.md#reverse-charge) says what
follows.

If you charge sales tax in the United States, one rate for a state is not enough, as each city can have its own. Connect a
[tax service](billing.md#sales-tax-of-the-united-states) that computes the tax, and choose **By exact address** in the rule.

Who pays no taxes for another reason, such as a charity, gets **Tax-exempt** under **Billing** on their page. wsctl does
not decide that by itself.

## 3. Currencies

The currency from the installation is the default one. Others are added in **Settings → Currencies**, with an exchange
rate. The rate proposes prices and converts your late fee and the like. Each product has a price of its own in each
currency, and what has none is not offered in it. These prices can also [follow the
rates](billing.md#several-currencies) that are published.

## 4. Mail

Set `WSCTL_SMTP_HOST`, or add a [mail account](mail.md#mail-accounts) in **Settings → Email accounts** from which wsctl
sends. **Settings → Emails** says which way mails take now, and **Send test email** shows whether they arrive.
**Operations → Logs → Sent emails** shows what became of each. How to change the texts and to take in tickets by mail
is in [Mail](mail.md).

## 5. A way to pay

Press **New connection** in **Settings → Payment providers** and choose one. For **Bank transfer** you enter the account
that customers send the money to. **Stripe** and **PayPal** need keys from there, with which wsctl also has them tell
of each payment. Switch on **Offer to customers** and save. [Panels, registrars and
payments](integrations.md#payment-providers) has the details.

Begin with the test mode of the provider. The step **Payment methods** has all providers in one list, with what each can do,
and saves several at once.

## 6. A server

If a panel shall set up accounts, press **New server** in **Operations → Servers** and enter its **Panel**, **Host
name**, username and token. **Test connection** says how far wsctl comes, before anything is saved: whether the name has
an address, the port answers, the certificate is trusted and the panel lets wsctl in. If the server signed its
certificate itself, compare the fingerprint with the one on the server, and trust it. Once wsctl gets in, the form asks
for the rest, with the IP address already in it, and with the name servers if the panel is cPanel & WHM. A server that cannot
answer yet can be prepared with **Add without connection**. It takes no new services until you switch on **Accept new services**.

Servers with the same **Group** share the work: a product names the group, and below the list of servers each group
either fills its emptiest server first or takes the servers one after the other. **Data centre** is only for staff. With
its **Cost per month** in your currency, the report **Servers: income and cost** under **Reports** sets what a server costs against
what its running services bring in a month, at your exchange rates, and says from how many services on the cost is earned
and what a full server would leave.

Without a server, [staff set up services by hand](integrations.md#panels) and say so in wsctl, and the customer hears that the
service is ready only then. It waits for them in **Workbench → To do**. With a **Department for manual work** in
**Settings → Orders and services**, wsctl also asks them in a ticket each time.

## 7. A product

1. Choose **New product** in **Products → Products**. Its **Name**, its **Type**, a **Product group** and one **Price**
   are enough. Above every field for prices stands whether they are written **with taxes** or **without** them, which **Prices
   include taxes** in **Settings → Taxes** decides for all. The step **Products** asks for a description and for the price of
   each billing cycle as well, and puts it on sale unless you choose otherwise. From the list it begins as a
   [draft](billing.md#changes-of-a-product), which only staff see until you press **Put on sale**. Groups are the sections
   of the store, and **New group** makes one together with the product. If a server of yours has a panel, choose it as well, and say what the plan is called
   there. In your other currencies the product costs as much by their exchange rate, until you enter prices of their
   own. A product without a panel is set up by staff, unless you choose **None, nothing to set up**.
2. The page of the product has everything else, under **Content**, **Prices**, **Setup** and **Extras and changes**. What
   matters most:

   - **Payment type** and the **Prices**. A cycle without a price is not offered. With 0 it is free.
   - **Panel** and, below it, what the panel is told, such as the **Package** in cPanel. The package has to be there already:
     **Read again** asks the servers which ones they have.
   - **Setup timing**: **When ordered**, **When paid**, **When the order is accepted** or **By staff**. **When paid**
     is right for most. With **When ordered**, people get the account before you have their money.
   - **Domain required**. Panels of hosting accounts cannot make one without it. Whoever has none can be given a
     [temporary address](billing.md#temporary-addresses).

   **Test setup**, on the page **Setup**, [has the panel set up an account](billing.md#testing-the-setup-of-a-product) as the
   product says, before a customer orders one.

   If a panel of yours has the packages already, [**Import packages**](integrations.md#panels) makes drafts of many at once.

3. In the **Comparison table** of a product group, you say what tells its products apart, and the store [shows them side by
   side](customizing.md#plans-side-by-side). What their packages limit comes from the panel.
4. **Products → Options and add-ons** has what is ordered along with a product. [Options](billing.md#options) are what
   customers choose about it, such as the place of its data or some more storage. An option can change a setting at the
   panel: give it the **Name at the panel** that [its panel expects](integrations.md#options-that-change-a-setting).
5. Under **Order fields** of the product you say what else to [ask of those who order it](fields.md#fields-of-products). A
   product of the kind **Server** asks for its host name and an SSH key by itself.
6. [Add-ons](billing.md#add-ons) are on the same page as the options: products that are sold with others. Choose the
   products, and whether the add-on has an account of its own or changes that of the service.

With **Hide in the store**, in the menu of the product, the store no longer shows it. Whoever knows its address can still
order it.

## 8. Domains

1. Enter your account at a registrar with **Settings → All connections → New connection**, and switch on **Use for
   domains**.
2. Choose what you sell in **Products → Domain extensions**. The quickest way is to [make prices from what your registrar
   asks](billing.md#prices-from-a-registrar), with a markup. You can also write some with **New
   domain extension**, each with its **Registrar** and what a year costs to register, transfer and renew. The extension
   itself has the prices for several years, those for [extras](billing.md#extras-of-domains), such as hiding the
   registrant, and fees for [domains that have expired](billing.md#domains-that-expire).
3. The **Default name servers** are in **Settings → Domains**.

As long as you sell no extension, the store does not offer to register or transfer domains: whoever orders hosting names
one that they have.

An extension can do without a registrar. Then staff register each domain by hand, and
[wsctl tells them to](integrations.md#domains-without-a-registrar).

## 9. Colleagues

**Settings → Roles** has **Full access** and **Support** from the start. Add roles as you need them: each permission
lets its owner see a part of wsctl, change it, or [do something in it that more depends on](security.md#roles). Then add
people in **Settings → Administrators**: enter their addresses, up to 20 at once, and choose a role, the language of the mail
and for how many days its link works. Its page says who has made the account and which role it has. There they enter their
name and choose a [passkey or a password](security.md#two-steps), and are signed in. The language in which they read that page is
theirs from then on, whatever the mail was in. Until then they are listed by their address, and a link that has expired is sent
again on the page of that person. Nobody can give away permissions that they do not have themselves.

In **Settings → Departments**, give each department its address. For each person, choose whose tickets they see and
[what they get mails about](mail.md#what-is-sent-and-to-whom), which they can change in their profile.

The menu of your own name at the top has all that is yours. It says with what you sign in, how many keys for programs you have, and
whether wsctl is well. In **Profile** everybody also chooses their name as one field, the language of the pages and of their mails, their
time zone, their [signature](support.md#writing), whether [single keys](operating.md#making-something) do something, and a picture, which stands for them above every page and in **Settings
→ Administrators**. Whether the pages are light or dark is chosen in the menu of the account, for each device, as what
suits one screen may not suit another.

## 10. The first order

Press **Open the store** on the page of the first steps, if you have not yet. The pages can be [closed
again](customizing.md#close-the-pages-for-a-while) at any time.

1. Open the store in a private window, at `/store`, put your product into the cart and go to the checkout. Fill in who you are
   as a new customer would: the order makes the account.
2. Pay in the test mode of the provider. With bank transfer, open the invoice as staff and press **Record payment**.
3. Look at the result: the service is **Active** and its welcome mail is in **Operations → Logs → Sent emails**. What
   wsctl asked the panel and what the panel answered is in **Operations → Logs → Module calls**.

If the service stays **Pending**, look at **Operations → Status → Health**. What another system refused is given up
at once. What it did not answer is [tried again](integrations.md#when-another-system-does-not-answer) for about three
hours.

When everything is as it should be, put in the real keys of the payment provider and cancel what you ordered.

## Customers you already have

If they are in another billing system, bring them [from there](moving-in.md), with what you sell, their services, invoices,
tickets and passwords. If there is none, or it lets nothing out, the way begins at the panels.

Their accounts on a panel that [lists them](integrations.md#panels) bring them in. Add the server in **Operations →
Servers**, open it and choose **Account check**. wsctl asks the server for all its accounts, and shows a row for each
difference between them and its services. It does so every night too, and the list of servers has how many it found.

- An account that is **Only on the server** has the button **Import**. It becomes a service of the customer with the
  same email address, if they have shown that [it is theirs](security.md#whose-an-address-is), or else of a new
  customer, or of one whom you choose. An account without an email address stands for postmaster at its domain, and for a
  machine without one you choose the customer. Choose
  its product: one that is set up with its plan, or a new one with the name of the plan, which the store does not show.
  The service is paid until the day in its cycle on which the account was made, or until a day that you choose. Other
  accounts with the same plan can be taken over at once in the same way. Before you do it, the form says who becomes a
  customer, when each service is invoiced for the first time, and whether mails go out.
- A service that is **Only in wsctl** has no account on the server. Ending it asks nothing of the server.
- Where both are there and say something else, choose which of them is right. **Update server** has the panel give the
  account the plan or the state that the service has. **Update wsctl** has the service say what the server says: its domain,
  username, IP address, plan or state, or an older day on which it began.

Tick what you want to settle, and all of it is done at once. The accounts of resellers stay out, as their customers are
the resellers'. Taking an account over changes nothing on the server, besides
the mark that [a machine](integrations.md#machines-that-wsctl-did-not-make) gets, and nothing is invoiced before the day that the form
says. From then on such a service is like any other: wsctl invoices it before its next due date, and can suspend, change
and delete its account.

**Add services and domains** in **Sales → Services** has in one table what no record in wsctl knows: the accounts of every
server that lists them, with the space that each uses where the panel says it, and the domains of every registrar. Tick what
belongs to a customer, or all of it with **Select all**, and choose for each whose it is and its product with the cycle. The
next due date and the price are filled in then and can be changed: an account is due on the day in its cycle on which it was
made, a domain when it expires, and both cost what the price list says. For whom a domain is registered comes from the registrar, or else from the address of the customer.
**Add row** has a service of which no server tells, with the domain that it is for, if there is one.

Below the table you choose whether the panels set the packages of the products again, whether the customers get the mail with
which a service begins, and whether everything that you did not tick is hidden, such as the account of your own website. What
is hidden stands at the end of the page, and can be shown again. What cannot be entered says why, and the others are entered
all the same. A server or a registrar that does not answer is named with the reason. At most 200 are entered at once.

Domains, and whatever else is not on such a server, can also be entered one by one, or by a program [through the
API](api.md):

1. Add the customer in **Customers → Customers**. They get a mail with a link to choose a password, unless you switch that
   off until you are ready for them. They see the pages in the language in which they choose it, and mails and documents of the account stay in
   the one that you have entered.
2. Choose **New → Add existing service** on the page of the customer: the product, its options, its server and, once that is
   chosen, username and password as they are there, the price that was agreed, and the first day that is not paid for
   in **Next due date**. What is none of your products gets a name of its own. Add-ons follow from the page of the
   service with **Add existing add-on**.
3. Choose **New → Add existing domain** for each domain: its registrar, for whom it is registered, the day when it expires and the next
   due date.

There is no order, and nothing happens at the panel or the registrar. Until the next due date all of it counts as paid.
If the time before it has not been paid yet, choose **Invoice first payment now**, and the customer gets a mail with the
invoice. From then on the service is like any other: wsctl invoices it before the next due date, and can suspend, change
and delete the account that has this name on the server. So check the username twice. It works for the panels that
[list their accounts](integrations.md#panels), but not for machines and game servers, as [their panels do
not](integrations.md#accounts-that-wsctl-did-not-make).

## Lists

Most lists have the newest at the top, and that of customers begins with whoever signed in last. There, press the head of a
column to put it in order by the name, by the day when something is due again, by the last sign-in or by what is to be paid,
and press it again for the other way round.
The list of orders does the same with the customer, the day and the total, and the list of invoices with their day, the day on
which they are due, the total and what is still open.
Amounts in several currencies are compared by what they are worth in your default currency. The order and the filters
are in the address of the page, so a bookmark keeps them.

Above the customers stand the views **Overdue**, **New**, which are those of the last 30 days,
[**Duplicates**](billing.md#two-accounts-of-one-customer), **Inactive** and **Closed**.
Their numbers follow what you search and filter. A search finds a customer by name, company, email address, phone number or
tax ID, and by the domains and services that they have. If nobody is found for an email address, **New customer** begins
with it. **Export** has the customers that the list shows, on all its pages.

**New customer** needs an email address, a name and a country. All the rest can wait:

- Write the VAT number of a company, and the [tax authority](billing.md#reverse-charge) is asked as soon as it is
  whole. The field says whether it is valid, and the company and its address are filled in if the authority tells them. What
  you have written yourself stays.
- The language and the currency are those of the country, where you have them, until you choose others.
- The country alone is enough of an address. Once more of it is written, the form names what usually belongs to one there
  and is missing. It is saved as it is all the same.
- If somebody signs in with the email address already, the form shows their accounts, and the new customer is only saved
  once you tick **Link to this user**: they then have both accounts, and read what is meant for either.
- **Sign-in** has the switch for the mail by which they choose a password. Somebody who has one is welcomed instead. Without the mail
  nobody is told anything, and **Send password reset link** on the page of the person lets them in later.

Tick some rows, or all on the page with the box in the head, and a bar shows how many they are and what can be done with
them. With customers that is **Write email**, **Add to group**, **Mark as inactive** and **Export**. Lists of orders, of
[invoices](billing.md#what-is-owed-at-a-glance), of billable items and of the services and domains of a customer have
such a bar as well.

Once a row has the focus, these keys work:

| Key                                | What it does                               |
| ---------------------------------- | ------------------------------------------ |
| Arrow down or `j`, arrow up or `k` | Goes to the next row, or to the one before |
| Home, End                          | Goes to the first row, or to the last      |
| Enter                              | Opens the row                              |
| `x`                                | Ticks the row, or no longer                |

On a small screen each row is a block: its name first, and below it the rest with the names of the columns.
