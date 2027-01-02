---
title: Operating wsctl
description: What wsctl does each day, how to watch, update, back up and restore it, and what to do when something has failed.
order: 11
---

## The daily work

Once a day, from the **Time of the daily work** on, wsctl does this, in this order:

1. follows the [tax rates](billing.md#rates-of-the-european-union) that are published,
2. takes the [exchange rates](billing.md#several-currencies) that are published, if **Update exchange rates every day** in **Settings → Currencies** is on,
3. asks the registrars what [extensions cost](billing.md#costs-and-margins), and sets the prices whose rule says so,
4. books the [debits](billing.md#debits-through-your-own-bank) that your bank takes on this day, and makes the files for the next ones,
5. asks the payment providers what they have [sent to your bank](billing.md#transfers-that-your-bank-tells-of),
6. brings the prices of premium names of domains up to date,
7. tells customers of [new prices](billing.md#new-prices-for-what-runs), and puts them into the store on their day,
8. gives services the [plan](billing.md#changing-a-plan) that comes with their renewal, on its first day,
9. adds up what services [have used](billing.md#paying-by-use) in the month that is over, on its first day,
10. issues the invoices for renewals,
11. stops waiting for payments that were promised and did not come,
12. charges kept payment methods, tells whose card ends this month, and removes those that have ended,
13. sends reminders and overdue notices,
14. reminds of quotes that [end soon](billing.md#quotes),
15. adds late fees,
16. cancels invoices on which nothing was paid for long, if you have set that,
17. reminds of services that [end by themselves](billing.md#a-last-day) soon,
18. ends the services whose cancellation is due,
19. ends the services whose [last day](billing.md#a-last-day) has come,
20. starts the orders whose [withdrawal period](billing.md#withdrawal-from-a-contract) has ended, if their customers did not want that before,
21. reminds of [data of ended websites](billing.md#the-data-of-an-ended-website) that are deleted in some days, if you keep them,
22. deletes the data of ended websites whose day has come,
23. lets suspended services run again whose [day](billing.md#suspension-by-staff) has come,
24. suspends services,
25. announces the [deletion of services](billing.md#suspension-and-deletion) for which nobody pays, some days before,
26. deletes services, if you have set that,
27. cancels unpaid orders, if you have set that,
28. marks domains as in their grace period, in redemption or expired, and ends their extras that were cancelled,
29. sends the notices about domains that expire or have expired,
30. orders renewals of domains again that were paid and did not happen,
31. tells staff where registrars knew something else of domains,
32. has the domains looked at, those of hosting services and those that are registered: where their names lead, and which
    certificates their websites show, unless **Check domains every day** in **Settings → Automation** is off,
33. asks whether names are free that [customers wait for](billing.md#what-the-search-shows),
34. marks customers as inactive who have nothing running and have not been here for long, if you have set that,
35. has the [tax authorities](billing.md#reverse-charge) asked about the numbers whose last answer is old,
36. asks each server what its running services [use](integrations.md#panels), if **Check servers every minute** in
    **Settings → Automation** is on,
37. compares the [accounts of each server](first-steps.md#customers-you-already-have) with the services here, if its panel can list them,
38. [tests the connections](integrations.md#whether-a-connection-works) that are on,
39. looks whether the [files to download](content.md#files-to-download) are where they should be,
40. tells of [planned work](content.md#mails-about-the-network) that begins in seven days or tomorrow,
41. sends the [follow-ups](mail.md#follow-ups) that are due,
42. tells [affiliates](billing.md#affiliates) once a month what the last one has brought,
43. sends the [statements](billing.md#statement-of-account) that customers want for each month or quarter,
44. writes down the [figures of the month](billing.md#reports) that nobody can tell later,
45. deletes old entries of the log of calls, old deliveries of notifications, old sessions, the mails that came in long
    ago, and what you have set an age for,
46. closes the accounts whose [day](billing.md#closing-an-account) has come and in which nothing runs any more,
47. [erases](security.md#erasing-a-customer) closed accounts on the day that you chose, and inactive and closed ones in which
    nobody has paid for long, if you have set that,
48. removes files that belong to nothing, in every [file store](#where-files-are-kept) as well,
49. takes up moves of files that stopped,
50. makes a [backup](#backups-by-wsctl), if you have set where they go and no hour of their own for them.

There is no cron job to set up. Every process looks once a minute whether the hour has come, and the work is still done
only once. In the same way it orders the questions to registrars about domains whose turn it is, at any hour. If wsctl
was not running at that hour, it begins as soon as it runs again on that day. After several days without it, the first
daily work does what is left.

The records decide and not the calendar. So it does no harm to have it done twice: **Operations → Automatic tasks**
has the button **Run all tasks**. The trouble of one customer does not stop the others. What has failed is tried again
then, and only what is missing is done.

### The plan

**Operations → Automatic tasks** begins with what will be done in the next days: which invoice is issued, whose card is
charged, who gets a reminder or an overdue notice, which suspended service runs again, and what is suspended, deleted or
cancelled, which is red. Each line has
the day and the hour, the customer, the invoice and the amount. It is as true as the records are now. Once somebody pays,
the reminder and the suspension are gone from it, and an invoice that is not issued yet has no reminders in it. If a card is
kept for an invoice, only the charge is listed, since what comes after it only comes if that fails. The filter shows only
one task, a customer group, only the next run, or the next 14 or 42 days.

**Postpone** at the end of a line has wsctl do this later, on the day that you choose or after it. Tick several lines to
postpone them together. The pages of the customer, the invoice and the service then say the new day as well, and customers
see it wherever they are told what comes next. A reminder, a late fee and a charge can also be left out with **Skip once**:
the next reminder comes on its own day, the next charge at the next try, and the late fee not at all. The note is
for the log of the customer.

What can be postponed is what staff decide about: invoices, charges, reminders, late fees, suspensions, deletions,
the cancellation of unpaid invoices and orders, notices about domains, and the erasure of an account. An invoice is
postponed for the whole customer, because everything that is due in the same days stands on one. What a customer has asked
for, such as a cancellation, is changed where it was entered, and so is the day on which a suspended service runs again,
as its customer was told it. You need the same permission for it as for changing the record
itself.

### What was done

**Operations → Automatic tasks → Runs** keeps what was done each time. The bars at the top are the last 30 days: black if all
went well, red if something failed or waits for you, and grey if nothing was done. Each bar and each line of the list leads
to the page of that time.

It has what each task did, for how much and how long it took, and the records: which invoices were issued and reminded
of, which cards were charged, which services were suspended or deleted. What could not be done stands above them with the
reason, and with what became of it since: how often it was tried again, when the last time, and whether it was done then.
**Run again** has the same tasks done once more, and the arrows beside it lead to the days before and after.

What was done stays for as long as **Settings → Data retention** says for the calls of other systems. Who chooses **Summary of the daily work** in their
profile gets the numbers by mail every day, once the work that began at its hour has ended. The first run comes right after the
setup and sends none, unless something in it has failed.

### Each task

**Operations → Automatic tasks → Tasks** has all of them by what they are about: when each does something, for how much it
did the last time, and for how much it will the next time. Those that a rule of yours decides about have a switch. Switched
off, a task does nothing until it is switched on again, and has the rules then that it had before. The switch changes the
settings, so that it needs the same permission, and it is in [their versions](#changing-the-settings). How long accounts are
kept is only changed in the settings.

A task that is opened tells what it will do next and for whom, for how much it was done in each of the last 12 weeks, and
for which records the last times. Nothing is done by looking. **Run task** does this task alone, as after a mistake in a
setting was put right, and shows what comes of it.

### Limits

A rule with a mistake in it, or a payment provider that has not told of any payment for days, can make a task do too much:
suspend everybody in one night. **Settings → Automation** lists all tasks in the order in which they are done, with what each did
the last time and how long it took, and has a **Limit per run** for suspending, deleting, erasing accounts, and cancelling
invoices and orders. If there is more to do than that, none of it is done. The task waits for your approval, the page
**Operations → Status → Health** says so, and so does the summary by mail. Look at the records on the page of the task. If they are right,
**Run task** does it for all of them. **Run all tasks** keeps to the limits.

Only one daily work is under way at a time, so nobody is reminded or charged twice. What is ordered meanwhile waits for its
turn. If wsctl is stopped in the middle, the page says **Interrupted**, and the work goes on once wsctl runs again, unless it
was begun on the command line.

Programs do the same through the [API](api.md): `GET /api/staff/daily-schedule`, `GET /api/staff/daily-tasks`, `GET /api/staff/daily-tasks/remind` and
`POST /api/staff/daily-work` with `{"tasks":["remind"]}`. On the machine there is a [command](#the-daily-work-by-hand).

If the work has not been done two hours after its time, [the first page of the staff](#what-waits) says so. Nothing is invoiced then, so look
whether wsctl was running.

[Billing](billing.md) has the rules for each step.

## What is done every minute

Tickets do not wait for the daily work. Once a minute wsctl follows your [rules for
tickets](support.md#tickets-left-waiting), does what [was planned](support.md#planning-something), and
[closes](support.md#silent-tickets) those in which nobody answers any more.

It shows the files that wait for it to [the virus scanner](#a-virus-scanner).

It also looks whether it is time to ask the servers what services use that are [paid for by
that](integrations.md#what-services-use), which is every four hours, publishes the [changes of
products](billing.md#changes-of-a-product) whose time has come, and tells the [invoice system of your
country](billing.md#national-invoice-systems) what waits for it, or asks what came of it.

## Work in the background

Mails, calls to panels and registrars, charges, and what [plugins](plugins.md#hearing-of-what-happens) do about what
happens are jobs in the database. Each process of wsctl does them beside the requests. A job that fails is tried 8 times
within about three hours, and a try counts as well if wsctl ended during it. Then it is on **Operations → Status → Health** under **Failed jobs**, and among [what
waits](#what-waits) for those who may see it.

Each entry has a page of its own: every time that it was tried, how long that took and why it failed, what was to be done,
what the other system answered last, and the way to where that system is set up. **Operations → Logs → Module calls** has
all questions and answers. If something went wrong in wsctl itself, the cause is in [the log](#watching-it), in a line with
`message="A job was given up"` and the ID of the entry as `failure`. Then

- press **Try again** once the cause is gone, such as a full server or a wrong password, or **Try all again** in the list after
  a system was away for a while. What was tried before stays with it, should it fail once more.
- or press **Dismiss** if you did it by hand or it is not needed any more.

For a service that could not be set up, both ask a little more:

- **Try again** shows how its invoice, its order and the server are now, and takes another server, package, domain, username or
  password. Without **Notify the customer by email**, the mail about the new service stays away.
- **Dismiss** leaves the service **Pending**. **Active** is for an account that you made at the panel by hand: say its username
  , its domain and until when it is paid. wsctl keeps with the service what the panel knows to be its account, and creates
  none. If nothing is to come of the order, cancel it on its own page, which also pays back what was paid.

Such a service says so on its own page as well, and in **Sales → Services** under **Setup failed**. If its server did not answer,
wsctl tries it again by itself for some hours, and the page says so from the first time on, with when the **Next attempt** is:

- **Attempts** has the last answers of its panel, with the server that was asked and how long that took.
- **Try again** at the head does it at once, as it was. **Set up** below does it with what you correct.
- **Mark as set up** is for an account that you made at the panel by hand.
- **Test connection** says whether wsctl gets into the server now. What else has failed there is listed below it, and is
  done again together.

An entry that is not touched stays for as many days as **Settings → Data retention** says for the calls of other systems. Money that a payment provider told
of and that [could not be booked](integrations.md#payment-providers) stays until somebody has decided about it.

## What waits

**Workbench → To do** is the first page of the staff. It lists everything that somebody has to do something about:

- tickets in which the customer has written last,
- orders that somebody has to look at,
- services whose order is accepted and that have to be set up by hand, among them all that
  [no panel sets up](integrations.md#panels),
- payouts to their bank account and cancellations that customers ask for, and disputes that the bank wants to have answered,
- [requests of customers about their data](security.md#what-customers-can-do-themselves), for whoever may close accounts,
- quotes about which a customer has written, as long as nobody has answered,
- files of [debits](billing.md#debits-through-your-own-bank) that your bank has not got yet, for whoever may see billing,
- [tax returns](#tax-returns) of which a period is over and not filed yet, for whoever may see billing,
- [permissions that a colleague asks for](security.md#asking-for-a-permission),
- invoices that are late, as one entry for each colleague who looks after several, which leads to the
  [list of them](billing.md#what-is-owed-at-a-glance). It is due on the day on which the first service is suspended for one of
  them, and whoever it is given to looks after all of them,
- domains of which the registrar says something else, to-dos that are not done, and [work that has failed](#work-in-the-background).

What is due first comes first, and then what waits longest. What could not be set up is due since then, as a customer waits for
it, and an order that is not paid on the day of its invoice. An entry comes by itself, and goes once the thing is done, so
nobody has to put anything into the list. It leads to the page on which it is done. Above the list each kind has a view of its
own with how many there are, and disputes, requests about data and of colleagues, failed work and what registrars say have one only while there are some. The list
renews itself while it is open, and the number beside **Workbench** is what waits for you. The numbers beside **Sales** and
**Support** are the part of it that is done there.

In a window that has room for it, **List with preview** at the top of the page puts the page of an entry beside the list, so that
you can do what is to be done without leaving it. `J` and `K` or the arrow keys go through the list, and **Open** leads to the
page itself. Once something is done it stays where it was until you go on, and leaves the list then. wsctl remembers the choice for you
on every device. On a phone each entry opens its own page.

At first the list has what you look after and what nobody does. **Assigned to** shows that of a colleague, or of everyone.
Everyone gets only what their role may see. Whoever may change administrators can also take kinds off the list for a role, in
**Settings → Roles** on the page of a role, under **Workbench**, so that a colleague in support begins with what support needs.
They still find all of it on its own page.

Select entries to give them to a colleague who may see them, or to set a day until which they have to be done. For that you need the
permission to do the work yourself, except for to-dos. The day moves an invoice or a to-do to another day, but not the moment until
which a bank waits for an answer. The colleague is told [at the bell](#what-you-are-told), and by mail if they want that. **Mark as done** takes to-dos off the list.
**Undo** in the message below takes back what you have just done to several, so that each has again whom and what day it had. Their own view has [more of each](#to-dos).

**Export** makes a file of what the list has just then, all pages of it, or only of the entries that you have selected, for a spreadsheet: what kind of work each entry is, what it
is about and whose, the amount, the reason, who looks after it, until when, and since when it waits. Each late invoice has a row of
its own there.

**Done** lists what the staff did on a day, from the activity log: when, with what and whose, what was done, and by whom.
**Action** shows only one kind of it, with how often each was done, and the way from there leads to the entry of the log. How
they sign in themselves is not in it. **Undo** takes back what was done by mistake: a to-do or one of its steps that was ticked,
work that was given to somebody else, and a note that was changed. It is there as long as nothing newer was done with the same
thing, for whoever may do the work, and what is taken back is in the log as well.

Programs have the same in the [API](api.md): `GET /api/staff/queue`, `GET /api/staff/queue/file`,
`GET /api/staff/queue/done` and `POST /api/staff/queue/done/{id}/undo`.

### Saved views

**Save current view** beside the views of a list keeps it under a name as you have narrowed it down. What waits, to-dos, customers, people, orders,
services, domains, invoices, payments, disputes, tickets, projects and their tasks, mailings, products, promotions, help articles, news and network issues have such views. In the form you give the view a name, change its conditions and add others, and
see how many entries it has. A condition says what something **is** or **is not**, and of a day before or after which it does not lie:
**Status**, **is not**, **Closed** leaves out the closed accounts. The filter above the list then shows **All but “Closed”**. The order of the list is kept as well. **Edit view** changes the one that is open.

A view is yours alone unless you may change settings: then you can also make one for everybody with a role, or for all staff. Everyone
finds in it what their role may see, no more. **Mine and unassigned** means the work of whoever looks at it.

Turn on **Email me about new matches** to hear of what comes into a view. wsctl looks once an hour and writes one mail with the names
of what is new, and none while there is nothing. What is in the view when you turn it on is not new. wsctl counts the entries
of a view up to 1,000, and looks for new ones among the 1,000 that were made last.

### To-dos

The view **To-do list** has all that is to be done with who does it, how many of its steps are done, and who wrote it down. **Save
current view** keeps it as you have narrowed it down. Tick a to-do in front of its name once it is done. **Status** shows those that are done, where taking the tick away brings one back.

**New to-do** stands above all these lists, and needs no more than a title. It is yours unless you choose somebody else, who gets a mail, or nobody. In **Related to**
you find what it is about by a name or a number: a customer, a service, a domain, an invoice, an order, a quote, a ticket, a project,
a payment or a server. **New to-do** in the menu on the page of a customer, a service or a ticket fills that in. Whoever may not see
such records finds the to-do only if it was given to them, and does not learn what it is about.

Each step can have somebody of its own in **Assigned to**. Without that, whoever has the to-do does it. The to-do then also waits
for whoever has a step of it, in their list and at the bell, until they have ticked that step, and says there which one it is.

The page of a to-do has its steps with who does them, which you tick one by one, and what was done with it by whom. What was done is also in the history
of the record that it is about. wsctl adds what it cannot do about a domain itself, with **System** as its source, and marks it as
done once the domain says so.

### Without a connection

If the server cannot be reached, a line at the top of the page says so, and from when the data on the page is. What is on it
stays there to be read, and wsctl asks again by itself until the server answers. A page that you have not opened before cannot be
loaded until then, and neither can one that you reload.

Some work does not need an answer, so you can go on with it: answers and notes in a ticket, without files, new to-dos and new
notes of your own, and ticking off to-dos and their steps. wsctl keeps it on this device, in this browser, and sends it in the
same order as soon as the server is there again. **Unsent** in **Workbench → To do** lists what waits, with its text, and
**Delete** takes one of them back. Everything else says that there is no connection, and what you have entered stays in its form.

- Nothing is done twice. If the server has done something and only its answer was lost, it knows it again when it is sent once more.
- An answer to a ticket in which something has happened since you read it is not sent. It stays in the list with the reason, and so
  does whatever else is refused. **Send anyway** sends it all the same.
- What was tried once and could not be sent for 22 hours is not sent by itself any more, as the server knows a call again for a
  day. Look whether it is there already before you press **Send anyway**.
- What you have begun to write in a ticket stays on this device in the same way, and becomes a [draft](support.md#drafts) as soon as
  the server is there again.
- What you have done is sent in your name only. If a colleague signs in with the same browser, they do not see it. If you sign
  out, it is deleted from the device, and wsctl asks you before.
- A browser that must not keep anything for this site has no place for all this. What cannot be sent then stays in its form.

### What you are told

The bell at the top of every page opens your notifications, and the number at it says how many are new. Those have a red square.
You have read them once you close the window. All stay for two weeks, and what you have not read yet stays until then.

- **Assigned** is what a colleague or a rule has given you to look after: a ticket, a to-do, or anything else that waits. It has
  the note that they left you. A mail says the same, unless you turn off **Assigned work** in your profile.
- **Mentions** are the notes and messages in which a colleague has named you with an `@` before your name. You get a mail about
  each as well. Colleagues do not see that you have read what they wrote.
- **Watched** is what others did to the records that you watch. **Watch** is in the menu on the page of a customer, a service, a
  domain, an order, an invoice, a quote, a ticket and a project. Whoever watches a customer is told of all that they have. What was
  done before you began to watch is not in it. Whoever watches a [ticket](support.md#watching-a-ticket) or a
  [project](projects.md) gets mails about it as well.
- **System** says how the daily work went, to whoever may read the logs, and that a [newer release](#updates) of wsctl is out, to
  whoever may do everything. It also says that a colleague [who has lost the second step](security.md#a-second-step-that-is-lost)
  waits, to whoever may let them in. Whoever looks after a [network issue](content.md#network-status) is told once the next
  update is due.

You are told nothing about records that you may not see. **Notification settings** leads to your profile, where you choose
what you get mails about.

### Who is online

Below the list stands which colleagues are online, each with the way to what they look after. The view **Customers online** in
**Customers → Customers** has the customers. Someone is online if they asked for a page in the last 15 minutes. wsctl writes down when a session was last
used, to about five minutes, and nothing about what they looked at.

### How the business goes

**Reports** has everything that can be counted, about money, about customers and sales, and about operations and support, and says
beside each report what it comes to in its usual period. Amounts in several currencies are added up there at the exchange rates of now, in your
default currency. Everyone finds only the reports that their role may see. [What each of them counts](billing.md#reports) is with
billing.

## Finding things

The field **Search everything** stands in the bar at the top of every page of the staff, and in a narrow window it is the
magnifying glass there. The key `/` opens it, and so does Ctrl+K, or ⌘K on a Mac. It shows what it finds while you type,
the arrows choose, and Enter opens. It knows

- customers and their contacts by name, company, email address, phone or tax number, and customers also by street, postcode and
  town, alone or together with their name,
- services by domain, username or IP address, and domains by name,
- invoices, orders, quotes and tickets by number, quotes and tickets also by subject and by the name of who has no account.
  The number that a ticket had before it was merged leads to the one that remains,
- invoices, orders and payments by their amount, written with its decimals or its currency, such as `267.75` or `€80`,
- payments and disputes by the number that the payment provider gave them, and stored cards by their last four digits,
- articles of the help by their titles and what they say in every language, drafts included,
- the pages of the staff, among them each report and each email template, by their names, by other words for the same, such
  as `coupon` for the promotions, and by what is set on them,
- everything that can be made, such as a new product,
- and the systems that plugins work with, such as cPanel, each with the place where it is set up.

Parts of words are enough, and capitals and accents do not matter. _Mueller_ finds _Müller_, and the other way round. Everyone finds only what their role may see, and tickets
only of their departments. The pages come first and then the records, always in the same order with the customers first. Only what is called just
as you typed it, such as an invoice by its number, moves ahead of them, so Enter opens what you mean. Whoever may see customers also finds what a customer has by the customer: a name brings the services,
domains, invoices, orders, quotes, tickets, projects and disputes of whoever is called that, after all that says the name itself.

Below what fits best stands how many results there are. **Show all results** leads to one list of all of them, with what fits best first, and so does Enter as long as nothing is chosen.
Pages have a view of their own there. The list says whose each thing is, how it stands, when something was last done with it, and how much it is about. Above it each kind
has a view of its own with the number of results, of which no more than 1,000 are counted.

Who has only a number can write it into the address, such as `/admin/orders/1042`, and comes to that order. The same goes for
`customers`, `invoices`, `quotes` and `tickets`. If nothing has the number, the page says which one the newest has.

## Making something

**New** in the bar at the top leads from every page to what you make every day: customers, orders, invoices, quotes, tickets, to-dos,
events and notes. Below stands what is there already and is only entered: a payment that came in, work or anything else to be billed, a service,
or a domain, or everything that servers and registrars have and wsctl does not know yet. On the
pages of a customer all of it is for that customer. Elsewhere you are asked for whom it is. The keys beside the names lead there too,
one after the other, such as `N` and then `T` for a ticket, or `N` and then `P` for a payment. `?` lists all keys, and so does
`Ctrl+/`, or `⌘/` on a Mac. Where something is made, the cursor stands in the first field that is still empty.

In every list `J` and `K` lead to the next row and the one before, `X` selects a row, and with the shift key all rows from the one that you
selected last. `.` leads to what can be done with them, and `A` gives them to a colleague, in **To do** and in the table of tickets. What was done and can be undone tells so
for some seconds, and `Z` undoes it.

Whoever dictates, or whose hands hit keys that they did not mean, switches off **Single-key shortcuts** in **Profile**, for
themselves alone. Then no key does anything on its own but those that move on the page, and those pressed with `Ctrl` or `⌘` stay.

## Changing the settings

What you change on a page of rules, such as **Settings → Invoices**, waits in the **Draft**, which all administrators share. It
gets there by itself once you stop typing for two seconds, and **Save** puts it there at once.
Nothing of it holds yet: customers see the pages as they were, and the daily work goes by the rules as they were. A line above every page of the settings and above **To do** says how much waits, and **Draft** there leads to
it. On the first page of the settings **Publish** says how much of it holds after one press more. What a page works out by the draft, such as the sample calculation of the taxes, says so. **Save and publish** beside
**Save** has the rules of that page hold at once, and leaves what else waits in the draft where it is. The draft has a line for
each rule: where it is set, what it is **Before** and **After**, who wanted it so and when. **Undo** takes one out, and
**Discard** all of them. Beside some rules stands how much there is of what they are about, such as how many customers have credit or a
saved payment method. The rules with a tick are published together:

- A rule that does not fit another, such as services that would be terminated before they are suspended, is an error. Beside it
  stands the other one with its value, and on its page the field says the same. It cannot be published until one of both is
  changed, and the others can.
- The rules of **Sign-in and security**, **Search, statistics, scripts** and **Data retention** have no tick at first, unless
  nothing else waits. Whoever publishes them needs full access and [shows again who they are](security.md#before-what-weighs-much).

If **Suspend unpaid services** is among them, the unpaid invoices whose suspension moves stand below. **Email customers who were told
another suspension date** sends the new day to everybody who got an overdue notice with the old one, and says how many mails that is. It has a
tick until you take it away. Whoever is not suspended any more gets no mail. **Undo** and **Restore** tell them in the same way.

A time under **Publish at** has the chosen rules hold from then on, in one version with your note, such as other fees from the
first of January. Until then each of them says when, and does not count as something to do. **Cancel schedule** has a rule
wait for somebody again, and so does another change of it, as nobody has said when that is to hold. The rules without a tick
cannot wait for a time, because somebody has to say who they are for them. A plan ends as well when whoever made it is [signed
out everywhere](security.md#how-long-and-where), such as with a new password or when they leave. If a rule does not fit the others any more when its
time comes, nothing is published, and it stands under [**Failed jobs**](#work-in-the-background).

**Search settings** finds a rule by its name, wherever it is set. The first page of **Settings** then lists what was found with the
value, what it was **Before** if the draft has another, and the page where it is set. A switch, a choice or a number can be
changed in that list, and **Save** puts all that you changed into the draft. What takes more, such as a text in several
languages, is changed on its page, to which the name leads. Below the rules stand the pages of the settings, the systems that
plugins work with and the mail templates, and below those the **Pages** outside the settings, each by its name or another word for
it, as **Search everything** finds them.

Each time a **Version** of all rules is kept, with its day, whoever published it, and your **Note** on what it is about. The page
**Versions** shows for each what it changed and how it differs from what holds now. **Restore** has some or all of that as it
was. Before it does, it shows each setting as it is and as it will be, and the unpaid invoices whose suspension moves. That makes a new
version and leaves the old ones as they are. It changes the rules and nothing that was done by them: a mail
that has gone out and a service that was terminated stay so. **Undo** in the message after you published does the same for what
has just been changed.

Some of what is under **Settings** is no rule but a list, such as currencies, tax rules, departments, mail accounts and roles, and
the files of the look. That holds as soon as it is saved, and is in no version. The numbers of documents hold
at once as well, and are in a version. So does what the first steps
ask for, and what [another program](api.md) saves, which makes a version as well.

## What the staff plan

The other pages of **Workbench** are for the staff themselves. Everyone who can sign in as staff has them:

- **[Calendar](#calendar)** has the events that you write down, and what else happens or has to be done on a day.
- **[Notes](#notes)** are what you write down for yourself, for a role or for everyone.

### Calendar

**Workbench → Calendar** shows a month or a week. Beside the month stands everything that the chosen day has. What is
shown is up to you, by the ticks beside it:

- **Events** that the staff write down, [notes](#notes) that are put on some days, and
  [planned work](content.md#network-status) at the servers.
- **To-dos and deadlines**: what [waits for you](#what-waits) and has to be done by a day, and when each
  [tax return](#tax-returns) is due that is not filed, although its period may still run. Invoices that are late are not
  there, as they are in the queue by customer.
- **Automatic tasks**: what the [daily work](#the-daily-work) has done on a day, and what it will do in the next 42 days, so that
  the whole month is there. That is told by what is known now, so it changes as customers pay and order, and the later days the most.
- **Renewals and expiry** of services and domains. They are only there once you tick them, and only for who may see services.

An **event** takes a day or several, with times or without, and can come again from every day to every year. What begins on the 31st
begins on the last day of a shorter month. The times are on the clocks of the operator, and all staff see and change the same
events. In a week you drag an event to another day or time, and can take that back for a moment. One that comes again is changed
in its form, with all of its repetitions.

An event at a server can be **published under "Network status"**, if you may change issues. It is planned work from then on: customers
read of it, get a mail at once if you say so and others 7 days and one day before it begins, and it is changed on its page under **Operations → Network issues**. In the calendar it stays where it
was.

Other calendar programs, on a phone say, get the calendar at your **iCal address**, which **Copy** makes under **Subscribe**
beside the month. It has the events, the notes with days, the planned work and what waits for you by a day, from a month ago to a year ahead. Whoever has the
address reads that without signing in, so give it to nobody. **Revoke address** ends it, and the next one is another.

The address answers only in the [networks from which staff get in](security.md#how-long-and-where). If you have entered some, a
calendar service that fetches it from its own servers gets nothing. A program on a computer or phone in one of these networks does.

### Notes

**New note** in **Workbench → Notes** takes a title and a text in Markdown, with lists and tables. Under **Readable by** you
choose who reads it: only you, one role, or all staff. With **Editable by its readers** they can change its title and text as well, and
tick its boxes. Who reads a note, what it is about, on which days the calendar has it, whether it is pinned and when it is deleted is only decided by whoever wrote it, and
by whoever may do everything. These can always read and change it. Notes that a colleague wrote for themselves are in nobody else's list:
those who may do everything find them by that colleague's name under **Author**. The log says nothing of them.

- **About** names a customer, a service, a server or another record. The note is then on the page of that record too, for all who
  may read the note. The menus of customers, services and tickets have **New note** as well, which fills this in.
- A line that begins with `- [ ]` has a box. You tick it where you read the note, and the list says how many are ticked. The arrow
  beside such a line makes a [to-do](#to-dos) of it.
- With **Show in the calendar** a note stands in the [calendar](#calendar) from a first to a last day, such as who is there
  during the holidays, for all who read the note.
- **Pin** puts a note before all others.
- Each time that the title or the text is saved, a version is kept, with its time and who saved it. **Compare** shows what it changed, and
  **Restore** puts what it said into the form. To tick a box makes no version. Whoever may change the note sees its versions, also those
  from before it was shared. Whoever may only read it sees what it says now.

## Watching it

**Operations → Status → Health** is the page to open first. It says what is not well, with the way to where you see
more: a server does not [answer](content.md#how-the-servers-are), the daily work did not run, jobs wait, no mail server
is set up, mails did not leave or [came back](mail.md#mails-that-come-back), work was given up, a panel, registrar or
payment provider does not answer, nobody has told for two days [what a service
uses](integrations.md#what-services-use) that is paid for by that, a notification does not arrive, an [API key](api.md#a-key) ends within a week or has
ended, a [key or password](integrations.md#a-key-that-ends) at another service ends within two weeks or has ended, less is
left [at a registrar](integrations.md#what-is-left-at-a-registrar) than the next renewals cost, something is in test mode, a task of the daily work has more to do than its
[limit](#limits), a [backup](#how-often) that was planned is two hours late, nobody has set where they go, one could not be [restored to test
it](#tested-every-week), work is [paused after a restore](#restore), or
somebody who may do everything signs in with a password alone. It also looks at what wsctl
stands on:

- no file can be stored where [new files go](#where-files-are-kept), on this server or in a file store,
- a variable begins with `WSCTL_` and wsctl does not know it, as it is misspelt,
- less than a tenth of the disk is free that has `WSCTL_DATA_DIR`,
- the mail server in `WSCTL_SMTP_HOST` does not let wsctl in,
- a domain that mails come from has no record for SPF, DKIM or DMARC in its DNS,
- one of these did not hold in the [last test email](mail.md#whether-mails-count-as-genuine) from such a domain, or that did not
  arrive,
- `WSCTL_TRUSTED_PROXIES` does not name the web server in front, so that a few failed sign-ins lock everybody out,
- the clocks of wsctl and its database are a minute or more apart, which makes codes for signing in and links wrong. Let both
  machines take their time from the network.

wsctl looks at all of this every minute, and the menu beside every page says how much it has found. The mail server and the
DNS are asked at most every five minutes. Of DKIM it says something only where wsctl knows the [selector](mail.md#whether-mails-count-as-genuine) of the key.

The page has three lists:

- **Failed jobs** is what wsctl [has given up](#work-in-the-background).
- **Connected systems** has every server and panel, registrar, payment provider and mail server, and whatever else wsctl
  speaks to: how it is now, when it was heard of last and how long its answer took. The bars are the half hours of the last
  day: black if it answered, red if it did not at least once, and grey if wsctl had nothing to ask it. Servers are asked
  every minute, and the others whenever there is something to do there. **Check again** asks all of them at once, also the panel of each server, and looks at this installation.
- **This installation** has what wsctl looks at in itself, what is wrong first, and then the versions of wsctl and PostgreSQL,
  how large the database and all files are, how much of the disk is free, when the daily work ended the last time, when
  wsctl made its last backup, and when it was last [updated](#updates) and from which version. wsctl cannot know of the backups
  that you make [by hand](#backups-by-hand), so tell it that you do.

Whoever may do everything also sees there when a [newer release](#updates) is out. **Copy as JSON** and **Download (JSON)**
hand on what is found and measured, for example to somebody who helps you. It has the names of your servers, your mail server,
your domains, your notifications and the API keys that end in it, with those of their owners, but no secrets and nothing of
your customers. It also tells where you are weak, such as how many administrators sign in with a password alone, so do not put
it where everybody reads it.

**`/healthz`** answers 200 when the database can be reached and pages can be made of what is in it, and 503 otherwise. It does
not tell whether mails leave or panels answer.

**While the database is away**, visitors and customers read in place of every page that it is not available for now, in their
language and under the name of your company. Staff read there as well where to look for the cause. The API answers with status 503
and `Retry-After`. wsctl goes on by itself once the database is back. Nobody has to start it again. If you stop it meanwhile, it
ends within 15 seconds, and a job that it was in the middle of is done again after the next start.

**The log** goes to the standard output, so that systemd keeps it: `journalctl -u wsctl`. Outside of a terminal each
event is one line of names and values:

```text
timestamp=2026-12-20T13:43:49.553Z level=INFO fiber=#190 message="Sent HTTP response" http.span=6ms http.method=GET http.url=/healthz http.status=200
```

Addresses are there without what is behind the question mark, and scripts and styles only if they were not there. `--log-level`
after `serve` changes how much is written.

What does not answer is in the log with one sentence that says what to do about it, whether it is the database, a panel, a
mail server or a file store. The sentence comes again every minute in which somebody needs it in vain, and at last how long it took:

```text
timestamp=2026-12-20T13:44:02.118Z level=ERROR fiber=#62 message="The database cannot be used at 127.0.0.1:5432 (connect ECONNREFUSED 127.0.0.1:5432). Start PostgreSQL there, or correct WSCTL_DATABASE_URL."
timestamp=2026-12-20T13:47:09.480Z level=INFO fiber=#88 message="The database is back after 3m 7s."
```

With `--log-level debug` everything that failed for it is there as well, with where in wsctl that was.

**Operations → Logs** has everything that happened in one list, the latest first: what people and wsctl did (**Activity
log**), what other systems were asked (**Module calls**), which mails were sent (**Sent emails**), and
[which came in](mail.md#what-became-of-a-mail) (**Received emails**), which work was given up (**Failed jobs**), and at what
wsctl itself has failed (**Errors of wsctl**). You can search all of them at once, or only one, and leave out what went
well or what is of other days. **Export** has what the page finds in a CSV file for a spreadsheet, the latest 10,000 entries of it,
and never more than you may read on the page. Its times are in the time zone of your profile, or else in that of the company, and
the title of their column says which.

**What belongs together** is on the page of each entry, below **From the same cause**. When a customer pays, wsctl books the
payment, asks the panel for an account and sends a mail, perhaps minutes later, if the panel did not answer at first.
Whoever opens one of these entries finds the others: from a mail to the payment that led to it, and from a call that failed
to whoever ordered what it was for. Each record that the daily work deals with is a cause of its own.

**What happened to one record**, such as a service whose panel did not create it, is in all of these under its ID. What
happened to an invoice is also among what happened to the services and domains on it. The pages of products, option groups,
promotions and roles end with who saved them last, for those who may read the logs, and **See all** leads there.
[The API](api.md) has it as one list, the latest first: `GET /api/staff/history/Service/<ID>` says who did what with the
service, what its panel was asked, which mails went out about it, and which work for it was given up. It
answers the same for a `Customer`, `Domain`, `Invoice`, `Order`, `Quote`, `Ticket`, `Project`, `Payment` or `Server`. With
`?only=deeds` it leaves out what other systems were asked, as the page of a service does.
`GET /api/staff/timeline` has everything of everyone, by days or by words, and `GET /api/staff/timeline/<ID>` one entry
with all that it says, such as what a panel has answered, and what else has the same cause. Whoever may not read the logs
gets from a history only what was done, as far as they may see such things. That a mail was sent, with its subject, is
there only for whoever may read that mail.

**What happened with a customer** is on their page under **Records**: what was done, which mails went out and which work
has failed, the latest first, each with the way to what it is about. **Tickets**, **Billing** and **Sign-ins and changes**
show one part of it, and **Emails**, **Notes** and **Files** are beside them. Each says how much there is, of what you may
see. The newest files stand beside the list. A note is written above the list, for instance while a customer is on the phone. What only moves a ticket along, such
as another status, is in the history of that ticket and not here. In the API the parts are
`GET /api/staff/history/Customer/<ID>?part=billing`, with `tickets` and `access` as the others.

**A code** such as `4f2a1b3c` is what people see when wsctl itself fails. Enter it in the search at the top of the pages: it
leads to the page of that error, which says at which page or call it was, for which customer, with which browser and in
which version of wsctl, how often the same has happened there and to how many customers, and what else belongs to it.
**Copy** has all that you need to report it. The cause is only in the journal, as it can name anything:
`journalctl -u wsctl --grep=code=4f2a1b3c`.

**[Notifications](notifications.md)** tell a program, a chat or an address of failed payments and whatever else you want to
know of at once.

**OpenTelemetry**: with the [variables for it](configuration.md#watching-it), wsctl sends traces, metrics and its log to
a collector, over HTTP and in protobuf. These metrics are its own:

| Metric                         | What it tells                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------ |
| `http.server.request.duration` | How long requests take, by method and status                                               |
| `wsctl.job.duration`           | How long jobs take, by kind and by whether they were done, will be tried again or given up |
| `wsctl.call.duration`          | How long panels, registrars and payment providers take, by host and whether they answered  |
| `wsctl.answers`                | How many answers were made, and how many could be given again                              |
| `wsctl.change.checks`          | How often the database was asked what has changed                                          |

Queries are sent without their values. The addresses of visitors and the IDs of records are sent, so the collector holds
personal data.

An alarm is worth having for three things: `/healthz`, jobs that were given up (`message="A job was given up"`), and a day
without `message="The daily work is done"`.

## On the command line

### How it is

`status` tells which version runs and from which commit, the version of PostgreSQL, whether the tables are up to date,
when the daily work ended the last time, how many jobs wait, and what **Operations → Status → Health** finds:

```bash
wsctl status
```

`doctor` tells what wsctl [needs to run](installation.md#check-it), and if it has all of that, the same findings. Neither
changes anything, so both can be run at any time. With `--json` they answer in JSON on the standard output, and whatever
else there is to say goes to the standard error:

- `status --json` has `program` with the versions, `migrations` with the number of those that are `applied` and the names of
  those that are `pending`, or `unknown` as a newer version made them, and, if there are neither, `findings`, `fine` and
  `vitals` as the page has them, and `isSetUp`, which is false until [somebody can sign in](installation.md#make-the-first-administrator).
- `doctor --json` has `checks`, a list of what was looked at, each with its `name`, whether it is `ok`, and what it `says`.

### The daily work by hand

`work` does the daily work at once. With the names of tasks it does only those, and with `--dry-run` it does nothing and
lists what it would do, and for whom:

```bash
wsctl work remind --dry-run
```

```text
remind: Send reminders and overdue notices (2)
  2026-0131 (Lena Fischer)
  2026-0140 (Yuki Tanaka)
```

With [Docker](installation.md#with-docker), that is `docker compose exec wsctl wsctl work remind --dry-run`.

`work --help` has the names of all tasks. While wsctl does the daily work by itself, and until somebody lets work go on after a
[restore](#restore), the command is refused with the code 65. Mails, and calls to panels and registrars, are only ordered by it as they are by the page, so wsctl has to run
for them to happen. What the command has done is in **Operations → Automatic tasks → Runs** as well.

With `--json` it answers in JSON on the standard output. `work --json` has `run`, with how much was `done` and how much has
`failed`, and `counts` with the same for each task and with how many milliseconds it `took`. `work --dry-run --json` has
`due`, a list with the `count` of each `task` and the first 50 of its `subjects`.

### Moving in

`import` takes over the customers of another system, with all that belongs to them, from CSV files. [From another
system](moving-in.md) says how.

### How commands end

A command that cannot do its work says why in a line, or in one line for each thing that is missing, and ends with a code:

| Code | Meaning                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------ |
| 0    | It was done. For `status` and `doctor`: all is well                                                                      |
| 1    | wsctl runs, but there is something to look at. For `work`: something has failed. For `import`: something is refused      |
| 64   | The command was typed wrong                                                                                              |
| 65   | It is not possible, such as `rollback` without an update before, or `restore` into a database that is not empty          |
| 69   | The database does not answer, or something else listens on the port. It may help to try again later                      |
| 70   | wsctl has made a mistake, or an update failed. `--log-level debug` shows where. `serve` writes it into the log by itself |
| 78   | Something is missing or set up wrong. For `status`: the tables are not up to date                                        |
| 130  | It was stopped                                                                                                           |

`receive` has [codes of its own](mail.md#from-the-mail-server) for mail servers.

## Exports

**Reports → Exports** puts together tables for a spreadsheet: of customers, the people who sign in, services, domains and orders, of invoices, their
lines, credit and debit notes, payments, refunds and disputes, and of quotes, billable items, commissions of affiliates and expenses. An export has a name, the columns that you choose and up to five filters. It is kept, and its file has what is
there on the day it is downloaded. **Order in the file** says which column comes first: drag them, or use the arrow keys on
the grip. **Preview** shows the first rows while you choose, and how many there are. Each filter asks one column for a text that it
contains, a value that it is, a number or an amount that it reaches or does not exceed, or a day on or after, or on or before,
which it falls. A day can also be **in the last** or **in the next** days, counted from the day on which the file is made, such as
the payments of the last 30 days, so that the same export serves every month. An amount is compared in whole units of the currency of its row. A filter
that chooses, such as by status, country or payment provider, takes several values, and one of them is enough. A row is in the file when it passes all filters.

Drafts and pro forma invoices are no invoices yet, so that a file of invoices leaves them out and no sum contains them. For a
file of drafts, filter by **Status**, and for one of pro forma invoices by **Pro forma invoice**. **Total** is what an
invoice was written for, **Credit and debit notes** what changed about that since, and **Balance due** what is still to be paid.
In a file of credit and debit notes, the amounts of credit notes are negative, so that they add up with the invoices of the same
days. A file of lines has those of debit notes as well, and what credit notes took back of each. There is no export of tickets,
as not everybody [sees all of them](support.md).

The file is written for the spreadsheet of whoever downloads it: in their language, with their decimal sign, and with a
semicolon between the fields where the decimal sign is a comma. Days are written as 2026-12-31, which every spreadsheet reads
as a date, and amounts without their currency, which has a column of its own. The file is UTF-8 with the mark by which Excel
knows it. A text that a spreadsheet would take for a formula begins with an apostrophe, in these files and in all others that are tables.

Lists have an **Export** of their own, which makes a file of what they show, or of what is chosen in them. Whoever takes one is in the
**Activity log**, as a file can go where nobody sees it any more: also with a report, the books, the recipients of a campaign,
the transfers of commission, or many invoices in one PDF. A program that does so with [its key](api.md) is there as well.

Saving, changing, downloading and removing an export are in the **Activity log** too, and the list says when each was downloaded last and
by whom, or that it went out with a [regular report](#regular-reports). Who may not see the records of a
kind, such as invoices without **View** of billing, finds no exports of it. Making, changing and removing one needs **Change** of
that part, and the books belong to billing too. For the people who sign in, all of it needs **Export people**.

## Regular reports

**Send regularly** above the reports, a report or an export has them go out by themselves: every day, on a day of the week, on
a day of each month, or on the first day of each quarter, at an hour of your time zone. One mail can have any number of
reports and exports. It says what each comes to, such as the net income of last month, and has a CSV file of each. The [PDF](billing.md#reports) of a report is only on its page. A report is about the
time that you choose, which is the time since the last mail at first: yesterday, the last 7 days, the last month or the last quarter. An export has
what is there at that moment.

The mail goes to colleagues, and to any other addresses, such as that of your accountant. Staff find links to the reports in
it, and the others only figures and files. The files are written in the language of your settings and for the spreadsheets of
your country. All files of one mail together have up to 10 MB. What would be more is left out, and the mail says so.

They can also go to a server by SFTP, instead of a mail or besides it, such as for a program of your accountant that reads
them there. **SFTP server** on **Reports → Exports** sets it up: **Create key** makes the key with which wsctl signs in, which is
another one than that for the [backups](#backups-by-wsctl), and shows the line that goes into `~/.ssh/authorized_keys` of the user there. Before
wsctl saves the server, it writes a file there, reads it back, lists the folder and removes the file. All of this needs a role
with **Everything**. From then on **Send regularly** has a box for the server. Each report and each export becomes a CSV file of any
size, called like it with the day behind it, such as `income-2026-12-01.csv`; of the name of an export only letters and digits stay, with
hyphens between them, and a report of a plugin has the name of that plugin before its own. A file that is there already under that name is replaced. If the server does not answer, wsctl tries again,
and then the job is among the [failed ones](#work-in-the-background).

Below the reports, **Regular reports** lists all of it, with when it goes out next and when it did last. There you change it,
send it now, or pause it. What would have gone out in a pause is not sent afterwards, and what was due several times while
wsctl did not run goes out once. While the plugin of a report is off or removed, the mail says that the report is not available, and the
server gets no file of it. The same is so if a plugin makes a mistake with its report: all the rest arrives. The mail says so, and
the files for the server are among the failed jobs, as that program cannot be told. What is wrong is in the log of wsctl.

Whoever sets it up needs **Change** of the settings, and must be allowed to see every report and every record that goes out. The same
is true of each colleague who gets it. Whose role no longer has one of them gets no more of these mails, which the list says beside
their name. Other addresses and the server get no more either once whoever saved it last has left or may no longer see all of it:
the list says so, the sending is among the [failed jobs](#work-in-the-background), and it goes on once somebody saves it who may. **Operations → Logs → Sent emails** has each of them without its figures and files. An export that goes out regularly cannot be deleted.

## Books for your accountant

**Reports → Books** has every month with its entries, each with its postings, and writes them as files that accountants import. **Settings →
Books** says first which account of your chart of accounts each kind of money goes to: what customers owe and what they
have paid in advance, credit that you give away, revenue for each tax rate, and, if you like, for a rate in one country, each with an account of its own for its tax where one for all tax will not do, revenue without tax and under reverse
charge, which also gets what a [service](billing.md#sales-tax-of-the-united-states) has taxed without telling a rate, the tax, where the money of each payment provider arrives, money that staff entered under another name or only
noted, the fees that providers keep, commissions of affiliates at home and under reverse charge, [what you spend yourself](billing.md#expenses), and the tax that you get back. All accounts have the same number of digits. **Chart of accounts** fills in the usual ones of
SKR 03 and SKR 04 from Germany or of the plan comptable général from France. Have your accountant look at them before you publish.

All customers share the account of what they owe, unless you fill in **Customer accounts from**. Each then has an account of their own, as
a debtor: that number plus the [customer number](support.md#a-customer-at-a-glance). With 10000, customer 1007 owes on account 11007. These accounts have one digit
more than the others, by which programs for accounting tell them apart, and begin with 1 to 6, as those from 7 on are of suppliers. Whoever comes after the last of
them, here 69999, stays on the shared account, so take longer numbers if you have more customers than that. Credit stays on one account for all.

Beside the form stands what the accounts lead to that wait in the draft: each tax rate of the last twelve months that has none yet,
with how many entries need it, and the postings of your newest invoice. What your accountant has already is not in it.

An invoice whose tax rate has no account cannot be booked, and wsctl does not guess. Its month says **Account missing**, with the rate, the
country of the buyer, and **Set account**, which takes the number there and then. Until then the month has no files and cannot be handed over.

A rate can have an account for each country, such as one for 21 % in Belgium and one for 21 % in the Netherlands, as the
one-stop shop of the European Union wants them apart. It gets what is charged to buyers of that country at that rate, and the account
for **Everywhere** gets the rest.

Once a month is over, press **Mark … entries as handed over**, and give your accountant the files of this handover, which have
exactly these entries. wsctl knows from then on what the accountant has. What comes into that month later, such as a transfer that arrived on the 31st
and was entered on the 2nd, shows as **Later entries**: the month then has a file of these entries alone, so that nothing is booked
twice. Mark them as handed over in the same way. The files of each handover can be had again at any time, with the same entries and
the same accounts, even if you have changed the accounts since. **Undo handover** in its menu takes back one that was a mistake. Marking and
undoing need **Change** of billing.

**Custom period** writes the files of any other days, such as a quarter.

The postings come from the same entries as the statements of account, so the two agree:

- An invoice or a debit note moves what it charges to what customers owe, from its revenue, its tax, and what it does not
  tax, on the day on which it is issued. A credit note moves it back on its own day. What an invoice sells of credit is no
  revenue. Drafts and pro forma invoices are in no books.
- Money moves from where it arrived to what customers owe, as far as invoices got it, to their credit, as far as it became
  credit, and to the account of noted money for the rest. A fee moves from where the money arrived to the fees.
- Credit that pays an invoice, or that an invoice gives back, moves between what customers owe and their credit. Credit
  that you give or take moves between that and the account for credit given.
- What an affiliate is paid is an expense on the day of the payout. It goes to their credit if they were paid with that, and otherwise comes from
  where money is that staff entered under another name. The tax on [an invoice for an affiliate](billing.md#invoices-for-affiliates) goes to
  the account for tax that you get back.
- An [expense](billing.md#expenses) moves from where the money was to its account, and the tax that you get back out of it to that for such tax. What a
  supplier pays back moves the other way.

Each month has two files:

- **Journal**, a CSV file as the exports are written: day, document, description, debit account, credit account, amount and
  currency, one posting in each row and in every currency. Programs for accounting import it with a mapping of the columns.
- **DATEV**, a batch of postings (_Buchungsstapel_) in the format that DATEV publishes for its import of CSV files, with the
  consultant and client numbers and the first month of your fiscal year from **Settings → Books**. Its revenue accounts take
  the tax out by themselves, so they get revenue with its tax, and no tax account. Revenue on an account for another country of
  the European Union has that country and its rate in the fields that DATEV has for them, and revenue under reverse charge the VAT number
  of the buyer. It has the days of one fiscal year,
  only what is booked in euros, as DATEV would need the rate of each day for other currencies, and no document with two
  taxes, which one account cannot take out. The month lists all that it lacks, with the reason. The [API](api.md) says so too, with what the
  documents in it come to together. Book the rest by hand. Its texts are German, and its signs those of Windows-1252, which DATEV reads
  by default.

Two more go with the batch, if you want them:

- **DATEV debtors**, once customers have accounts of their own: the customers of these days with their account, name,
  company, address, email address, phone number, language and VAT number of today, in DATEV's format for debtors (_Debitoren/Kreditoren_).
  Import it before the batch, so that the accounts have names. What is longer than DATEV takes is cut, and a postcode
  with letters stands before the town, as DATEV takes only digits. A phone number begins with 00 in place of the plus, and a name with an
  equals sign gets an apostrophe, as in every other file. Of a customer who was erased nothing is in it. Only staff who may see
  customers can take this file.
- **DATEV documents**, with **Settings → Books → Documents for the archive**: a ZIP file with the PDF of each invoice, credit note and debit note of these days, which **Belegtransfer** or
  _Unternehmen online_ takes. They are filed there by year and month under _Buchführung_, as outgoing invoices, and each posting of the batch has the link to its
  document. Load them before your accountant imports the batch. There are at most 5,000 in a file, and DATEV advises against more than about 100 MB: take
  shorter periods with **Custom period** if you have more. Documents that the batch lacks are in it as well, for whoever books them by hand.

These files follow the formats that DATEV describes for other programs. None was ever tried with DATEV itself, so have your accountant try
the files of one month first.

### Files for other programs for accounting

**Xero** and **QuickBooks Online** import invoices from files. Set up what you need with **Settings → All connections → New connection**: what each asks for is in
[Files for Xero and QuickBooks](integrations.md#files-for-xero-and-quickbooks). From then on each month and each handover has a
file for it beside the others, and **Custom period** has one of any days. They need none of the accounts above. As such a file says who
each customer is, only staff who may see customers can take it.

Such a file has the invoices, credit notes and debit notes of these days, as far as the program takes them, and no payments: those reach the program from your bank. If the
program takes only so many at once, you get a ZIP file with several, which you load one after the other. The month lists the documents that are not in the file, with the reason.
Enter these by hand.

A [plugin](plugins.md#a-format-of-files-for-accounting) can bring the format of another program.

### Straight into a program for accounting

wsctl can enter each invoice, credit note and debit note into the program with which you keep your books, with its PDF and
whoever pays it, and then what it got of each payment, if the program takes that. [Lexware Office, sevdesk and Moneybird](integrations.md#programs-for-accounting) come with wsctl, and a
[plugin](plugins.md#a-program-for-accounting) can bring another one. Xero and QuickBooks get [files](#files-for-other-programs-for-accounting) instead. Set it up with **Settings → All connections → New
connection**. From then on each document goes there once it is issued, mostly within a few minutes, and only once.

- **Send earlier documents** on the page of the program has it get those that it lacks since a day of your choice, such as
  the first of the year, and the payments since that day. It needs **Change** of billing.
- The page says how many documents and payments were entered this month, how many wait, and how many failed, and names the last
  ten with a link to each in the program. Only staff who may see invoices see that.
- A payment goes there after the document that it pays. Money for an invoice is for that first, and then for its debit notes, as
  the program keeps each of them by itself. What a credit note gives back is told for that. Money that came back another way,
  such as by a dispute, is told for the invoice, as less than nothing. Each comes with its day, the way on which it came, and its reference.
- A document that the program refuses is among the [failed jobs](#work-in-the-background), with the reason in the words of the program.
  Have it tried again there once the reason is gone, or enter it by hand. If the program does not answer, wsctl asks
  again for some hours before it gives up.
- Whoever pays is known there as they are in wsctl now, and is brought up to date with each document. Of a customer who was
  [erased](security.md#erasing-a-customer) the program only learns what the document says.
- If you use several programs, each of them gets every document.

Not everything goes there: no drafts and pro forma invoices, no invoices that only sell credit, as that is no revenue, no
documents in a currency in which the program keeps no books, and no payments to a program that takes none. What a document got from
the credit of a customer or went back to that is told to none, as no money moved: mark such a document as paid there by hand.
The page of the program does not count these. Use either this or the
files above for the same months, or everything is booked twice.

## Tax returns

**Reports → Books → Tax returns** has the returns that you file, each with its periods until today: what is due when, what was
charged, and which of them you have filed. wsctl knows the law of no country and files nothing itself. **New tax return**
takes what yours tells you:

- the period: a month, a quarter or a year, and the first one that you file here;
- the taxes: those charged to buyers in some countries, those charged to all others, or what was sold under
  [reverse charge](billing.md#reverse-charge);
- when it is due: so many months after the month in which the period ends, and on which day of that month. A month that is
  shorter has it on its last day.

A company in Germany that also files at the one-stop shop of the European Union would have one return with the taxes
charged in Germany, one with those charged in all countries except Germany, and one with what it sold under reverse charge.

The figures are those of the report **Taxes**: by country, tax and rate, with how many documents are behind them, on the day on
which an invoice was paid. A return that wants the day of the invoice instead needs the figures of your accountant.

Once a period is over, file the return with your authority, and press **Mark as filed**, with a note such as its reference. The figures
of that day are kept with it. If they are others later, for example because a transfer of the last day of the period was entered
after it, the period says **Changed since filing** and shows both. File a correction, and mark the period again. **Undo
filing** in its menu takes back a mark that was a mistake. As long as anything is filed, the period, the taxes and the first period of
the return stay as they are, and it cannot be deleted; give it a **Last period** once you no longer file it.

A return whose period is over is among [what waits](#what-waits), and the [calendar](#calendar) has the day on which each is due.

Whoever may see billing sees all of this, and **Change** of billing is needed for the rest. The report on taxes shows the
returns of its days as well.

## Where files are kept

Files of tickets, of canned replies and of projects, attachments of mails, files to download, pictures, files of accounts, [documents of suppliers](billing.md#invoices-of-suppliers), bills of [expenses](billing.md#expenses), pictures of
staff, and the logos and fonts of the look lie on the machine in `WSCTL_DATA_DIR`, until you choose a file store for them on
**Settings → File storage**. A file store is a place at a service that keeps files. You can have as many as you like, at one
service or at several:

- **Amazon S3 and compatible**: S3 itself, and whatever speaks its API, such as Ceph, Garage, Backblaze B2, Cloudflare R2, Wasabi and
  others. It needs the address of the service, its region (most services without regions take `us-east-1`), the name of
  the bucket, and keys that may write, read, list and delete there. Most services other than AWS want **Bucket in the path**.
- **Azure Blob Storage**: it needs the address of the Blob service, the storage account with one of its keys, and the
  container.

Others come with [plugins](plugins.md#a-service-that-keeps-files). Files larger than 8 MiB are sent in parts.
With a **Name prefix** such as `wsctl/`, a bucket or a container can hold other things too. Both stay as they
are once saved, since the files are there. Before wsctl saves a file store, it writes a file there, reads it back, lists
the files and removes it. If the service does not allow one of these, the page says which one, and what the right to it is
called, such as `s3:ListBucket`. What you enter is [sealed with your key](configuration.md#the-secret-key). If you change the address
of the service, enter the key anew: wsctl sends none to a server for which it was not entered. All of this
needs a role with **Everything**.

If you switch off the plugin of a service, the files that lie there can still be read, and new ones go there as before. Only
new file stores can no longer be added. A plugin cannot be removed while there is a file store at its service.

Each kind of file has one home: this server or a file store. New files go there at once. Those that lie elsewhere follow in
the background, twenty at a time. Each is copied first, then its record says where it is, and only then is the old copy
removed, so a move that breaks off loses nothing. The page has the number and the size of each kind, and a bar for each that moves. A file that
cannot be moved is tried again like all [work in the background](#work-in-the-background), and is then in **Operations →
Status → Health**. **Move again** on the page, or the next daily work, goes on from where it stopped.

Let wsctl have the place, or at least its name prefix, to itself. The daily work removes what nobody refers to there
after a day, among the names that wsctl gives, which look like `0190a9b8-6c1e-7f3a-9d2b-4e5f60718293`. Other names it
leaves alone. A file store can only be removed when no file lies in it and no kind goes into it.

With every kind in a file store, processes on [several machines](#several-processes) need no directory that they share.

### A virus scanner

Customers and strangers send files that your staff open, and staff put up files that customers load. With
[`WSCTL_SCANNER`](configuration.md#a-virus-scanner), a scanner of yours looks at each of them before anybody can have it:
the files of tickets, projects, quotes and accounts, downloads, what goes along with mails, what suppliers send, and the bills of expenses.

| The scanner says | What happens                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Nothing is in it | Nobody notices more than a moment                                                                                                                                                    |
| Malware is in it | The message arrives and the file is **Blocked**. Whoever may change the settings gets a mail with the names of the files and of what was found, which also stand in the activity log |
| It is too large  | The same, as nobody can have the file until you let it through or the scanner takes larger ones                                                                                      |
| Nothing at all   | The file is there and waits. wsctl asks again every minute, and **Operations → Status → Health** says that the scanner does not answer                                               |

Nobody can load a file that waits or is blocked, by the pages, by the API or with a mail: a mail goes out without it. A version of a
download is not in the help until it has passed, and until then everybody has the one before it. Logos, fonts, pictures for texts and pictures of staff are refused at once
instead, so that no page ever lacks one.

**Settings → File storage** says which scanner answers, and lists what nobody can have, with the ticket, the account or whatever else
each file belongs to. **Check again** is for when the scanner has learnt something since or takes larger files, and **Release** for
when it is mistaken. Both need the permission to change settings.

Four things to know:

- **ClamAV takes files of up to 100 MB** as it comes from its makers. For larger downloads, raise `StreamMaxLength`,
  `MaxFileSize` and `MaxScanSize` in its `clamd.conf` together, and set `AlertExceedsMax yes`. Without that, it passes
  what is beyond one of its limits as if it had looked.
- **A scanner over ICAP is believed that nothing is in a file only once it has had all of it.** Some give the beginning
  of a large file back while they still read the rest, so that nobody waits in vain. wsctl reads that to its end, and
  takes a file that comes back shorter than it went for blocked. If the scanner breaks off or answers too early, the
  file waits.
- What was stored before there was a scanner was not looked at, and is not looked at later.
- A scanner knows what is known. It says nothing of a file with a password, unless it is set to do that.

With [Docker](installation.md#with-docker) or on any other machine that has it, ClamAV can run in a container beside wsctl, in a network that
nobody else gets to. It needs 4 GB of memory:

```yaml
services:
  scanner:
    image: clamav/clamav:1.4
    restart: unless-stopped
    volumes:
      - signatures:/var/lib/clamav
volumes:
  signatures:
```

Put this into `compose.override.yaml` beside `compose.yaml`, and `WSCTL_SCANNER=clamd://scanner:3310` into `.env`. It takes some minutes until it has loaded
what it knows, and files wait for so long.

## Backups

Three things belong together:

1. **The database.** It has everything but the files.
2. **The files** of tickets and projects, attachments of mails, the files that customers can download, pictures, and the logos and
   fonts of the look. They lie in the directory `attachments` in `WSCTL_DATA_DIR`, and in your [file stores](#where-files-are-kept).
3. **The secret key.** Keep it somewhere else than the other two, since with all three one can read the passwords of your
   panels.

### Backups by wsctl

On **Operations → Status → Backups**, wsctl makes a backup of the first two once a day or [more often](#how-often), and sends
it to a server by SFTP, into a [file store](#where-files-are-kept) or [into a directory](#into-a-directory). **Settings** on that page says
where they go. Before wsctl saves it, it writes a file there, reads it, lists it and removes it again, and **Test**
does the same without saving. If you make copies in another way, choose **By other means** there: then nobody is told any more that there are none, and
wsctl does not look after yours. **Back up now** makes one at once. Only administrators who may do everything see the page. Each backup there has a
button to download it, and each download is in the activity log.

As long as there is no destination, **Download backup** on that page makes one for you alone, such as before an update. It is a
backup like the others and lies nowhere else, so wsctl goes on telling you that there are none.

A backup is made in four steps: the export of the database, the connection to the place, writing, and verification.
For the last one, wsctl reads the whole backup again from where it lies and compares it with what it has written. Only
then does the page call it verified. A copy that differs is removed. If a step fails, the page says which one, what the
other side answered, how much was written until then, and how often it has failed since the last good backup. What is
known of a backup, also of one that failed, stays in the list for as many days as the backups do.

A backup is one tar archive, named after the moment at which it was made, such as `wsctl-20261221T030000Z.tar`:

- `database.dump` is the whole database as `pg_dump --format=custom --no-owner` writes it. It holds everything: customers,
  invoices, tickets, the hashes of passwords, and the secrets that wsctl keeps sealed, such as the passwords of panels and
  the keys of payment providers and file stores.
- `attachments/` holds the files that lie on this server.
- `stores/` holds the files that lie in file stores, in a folder for each store. wsctl has to load them for that every time. If that is
  too much, or the service keeps copies itself, switch off **Include the files in file stores** in the settings. Then these files are not in the backup.

It does not hold the [secret key](configuration.md#the-secret-key). Without the key, the sealed secrets in a backup cannot be read; with the key and a backup,
anybody can read them. So keep the key elsewhere, and guard the backups as you guard the server, or [encrypt](#encrypted) them.

wsctl has [`pg_dump`](installation.md#what-you-need) make the dump. It gets the password of the database in its environment, where other users of the machine cannot see it.

#### How often

A backup is made after the daily work, or from an hour that you choose every 24, 12, 8, 6, 4, 3, 2 hours or every hour. What happened since
the last one is lost if the server is. If wsctl did not run at the time, it makes the backup as soon as it does. **Operations →
Status → Health** says so if none has come for two hours longer than you chose.

All backups of the last two days stay. Of the days before, the last one of each stays, for as many days as you choose, and the newest stays in any case.
The list says until when each one is kept.

#### Encrypted

Whoever gets to the place of your backups can read everything in them but the sealed secrets. To prevent that, have wsctl
encrypt each backup for a public key of [age](https://age-encryption.org). Nobody can read one without the private key then, not even
wsctl. Keep it where neither a fire nor a thief takes it together with the server, and better in two places. **Without it, all encrypted
backups are worthless**, and nobody can help.

So wsctl encrypts only for a key whose private half you have shown to have. **Encryption** on the page of the backups does both:

1. **Create key pair** makes a key in your browser and shows the private one once. **Download** saves it as `backup-key.txt`, as
   `age-keygen --output backup-key.txt` does. If you have a key already, leave this out.
2. Put the private key where you will keep it, and choose **Private key stored**. It is gone from the page then.
3. Take it from where you keep it, paste it, and choose **Confirm**. You can paste the whole file.

The private key does not leave your browser: wsctl encrypts a short text for the public key, the browser opens it with the
private one, and only what was in it goes back. If it does not fit, nothing changes.

To never have the private key on a computer with a browser, open **With age on another computer**, enter the public key, and run the command
that you see where the private key is. It prints one line, which you enter as the response within a day.

The names of these backups end in `.tar.age`. What you change holds from the next backup on. With another key, keep the old
one for as long as there are backups from before.

##### Do you still have the key?

Keys get lost later too. The page says when the private key was last confirmed, and so do **Operations → Status → Health** and
`wsctl status`. **Encryption** confirms the same key again in the same way, at any time. Do that once in a while with the copy
that you would use after an accident, and after you have moved it. wsctl cannot do that for you, and no test that it makes by itself says
anything about your key.

A program does the same through the [API](api.md), here with a [key](api.md#a-key) that has all permissions of its owner. Nothing but
`age` reads the private key:

```bash
RECIPIENT=$(age-keygen -y backup-key.txt)
ANSWER=$(curl --silent "$WSCTL/api/staff/backups/seal/challenge" --header "Authorization: Bearer $KEY" \
  --json "{ \"recipient\": \"$RECIPIENT\" }" | jq --raw-output .sealed | age --decrypt --identity backup-key.txt)

curl --request PUT "$WSCTL/api/staff/backups/seal" --header "Authorization: Bearer $KEY" \
  --json "{ \"recipient\": \"$RECIPIENT\", \"answer\": \"$ANSWER\" }"
```

#### Tested every week

Once a week, wsctl reads a backup that it has just made from its place, as you would after an accident, and restores it into a
second database beside its own, which has the same name with `_test` at the end. It counts customers, invoices and files, looks whether a
file is missing that the database names, and removes the second database again. The page shows what came of it, and **Operations → Status → Health** reports
a test that failed.

**The test does not use your private key**, as wsctl does not have it. It encrypts a backup that it is about to test for a second key
too, which is only in its memory and is gone when the test is over. So the test passes just as well if you have lost yours.
[Confirm your key](#do-you-still-have-the-key) for that.

PostgreSQL does whatever a backup says, so wsctl tests only what it has written itself. If the file at that place is another one by then,
the test fails, and nothing of it gets to PostgreSQL. wsctl also marks the second database as its own. If you have a
database of that name yourself, it stays as it is, and the test fails and says what to do.

For the test, the user of the database has to be allowed to make one. If yours is not, allow it, or switch off **Weekly restore test**:

```bash
sudo -u postgres psql --command 'alter role wsctl createdb'
```

The test shows that the archive is whole and that PostgreSQL takes it. It does not show that you have the
[secret key](configuration.md#the-secret-key) either. To be sure of everything at once, [try it yourself](#try-it).

#### The place

For SFTP, wsctl signs in with a key of its own. **Create key** shows the line that goes into `~/.ssh/authorized_keys` of
the user on that server. Enter the fingerprint of the server as `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` shows
it there, so that the backups reach no other server. The folder has to exist. In a file store, backups lie in a folder `backups`
after the name prefix, apart from the files of wsctl. That file store cannot be removed while backups go
there.

A backup that fails is tried again like all [work in the background](#work-in-the-background), and is then in
**Operations → Status → Health**. Until it is whole, it is called `wsctl-unfinished.tar` on an SFTP server and in a directory. If the
connection breaks off, that file can stay there, and the next backup replaces it. The old backups are removed after a
new one is made. If that fails, it is tried again by itself, without another backup.

#### Into a directory

Name a directory of this server in [`WSCTL_BACKUP_DIR`](configuration.md#a-directory-for-backups), such as one on a second disk
or on a NAS that is mounted here. Then **Settings** on that page offers **Directory of this server**; until then, it says that the variable is missing. A copy on the disk that has the
database is gone together with it, so take another one.

Make the directory while the disk is mounted, for the user that runs wsctl:

```bash
install -d -o wsctl -g wsctl -m 0700 /mnt/backups/wsctl
```

wsctl does not make it. If the disk is not mounted one day, the directory is not there, and the backup fails and says so instead of
filling the disk below. `wsctl doctor` and **Operations → Status → Health** say so as well, even before a backup goes there. The [unit for systemd](installation.md#run-it-as-a-service) lets wsctl write only into its own directory, so
add a line to it, and with Docker mount the directory into the containers of wsctl:

```ini
[Service]
ReadWritePaths=-/mnt/backups/wsctl
```

### Backups by hand

Without wsctl, as root. With `umask 077` nobody else on the machine can read them. Files in file stores are not in them:

```bash
umask 077
sudo -u postgres pg_dump --format=custom wsctl > /var/backups/wsctl.dump
tar --create --gzip --file=/var/backups/wsctl-files.tar.gz --directory=/var/lib/wsctl attachments
```

With [Docker](installation.md#with-docker), in the directory of `compose.yaml`:

```bash
umask 077
docker compose exec --no-TTY database pg_dump --username=wsctl --format=custom wsctl > /var/backups/wsctl.dump
docker compose exec --no-TTY wsctl tar --create --gzip attachments > /var/backups/wsctl-files.tar.gz
```

Save the database first and the files after it, as wsctl does. Then no file is missing that the database knows. A backup is
as old as the last time one was made. If you cannot lose a day of payments, let PostgreSQL archive its log as well, for
recovery to a point in time.

### Restore

`wsctl restore` brings back everything from a backup that wsctl made: the database and the files. It works with the version
of wsctl that made the backup and with every later one, and only into an empty database, so that nothing is overwritten by accident.

1. Stop wsctl if it still runs, and [install it](installation.md) if the server is a new one. Give it the
   [secret key](configuration.md#the-secret-key) that it had when the backup was made, in `/etc/wsctl/wsctl.env`. With Docker, that is `.env`, unless it is
   the one in `secret-key` already. With another key wsctl does not start. If the key is lost, go on
   [as described there](configuration.md#the-secret-key).
2. Make an empty database, under another name if the old one is still there, and name it in `WSCTL_DATABASE_URL`:

   ```bash
   sudo -u postgres createdb --owner=wsctl --encoding=UTF8 --template=template0 wsctl
   ```

3. Restore the backup, as the user that runs wsctl and with its environment, as for [other
   commands](#on-the-command-line):

   ```bash
   wsctl restore wsctl-20261221T030000Z.tar
   ```

   For an [encrypted](#encrypted) one, name the file with the private key:

   ```bash
   wsctl restore wsctl-20261221T030000Z.tar.age --key backup-key.txt
   ```

   With `--key`, wsctl refuses a backup that is not encrypted. Whoever can write to the place of your backups could have put
   one of their own there, and a restore does whatever it says. So name the key for every backup that should be encrypted,
   whatever its name ends in, and leave it out only for those from before. To make an encrypted one, somebody has to
   know your public key, so keep that to yourself as well.

   Instead of a file, `-` reads the backup from the standard input, so that it never has to lie on this disk:

   ```bash
   ssh backups@nas.example.com cat backups/wsctl-20261221T030000Z.tar | wsctl restore -
   ```

4. Start wsctl. Everybody is signed out and can sign in again, but **wsctl does not work by itself yet**: it sends no mails, calls no panel,
   charges nobody and does no daily work. All pages for staff say so.
5. Think of what happened after the backup. wsctl does not know it any more:
   - Invoices that were issued since then are gone, and their numbers would be given again. Choose higher ones on
     **Settings → Document numbers**. PayPal refuses numbers that it has seen before anyway.
   - Payments that the payment providers took since then are missing. Enter them by hand, with the same provider and its
     reference: if the provider tells wsctl as well, the payment is booked only once.
   - Accounts and domains that were made since then exist at the panel and the registrar, but not in wsctl.
   - Whoever was locked out since then gets in again: passwords count as they were, administrators and contacts who were removed are
     there, and so are API keys and the access of other programs. Take it from them again, and change a password that somebody knew.
   - Jobs that waited when the backup was made are done once work goes on, so a mail may go out a second time. Look through
     [what waits](#work-in-the-background) and delete what was done.
6. Choose **Resume work** on **Operations → Status → Health**. Only administrators who may do everything can, and the activity log keeps who did.

With [Docker](installation.md#with-docker), the database of a new installation is empty until wsctl starts for the first time. So start
only the database, restore, and then start everything:

```bash
docker compose up --detach --wait database
docker compose run --rm --no-deps --no-TTY wsctl restore - < wsctl-20261221T030000Z.tar
docker compose up --detach
```

If wsctl ran there before, this empties the database first. **It removes all that is in it:**

```bash
docker compose stop wsctl
docker compose exec --user postgres database sh -c 'dropdb --force wsctl && createdb --owner=wsctl wsctl'
```

For an encrypted backup, lend the file with the private key to the container:

```bash
docker compose run --rm --no-deps --no-TTY --volume "$PWD/backup-key.txt:/backup-key.txt:ro" \
  wsctl restore - --key /backup-key.txt < wsctl-20261221T030000Z.tar.age
```

What the command says:

- It names the moment to which everything is back, and what this machine lacks, as `wsctl doctor` does.
- Files that lay in a file store stay there if the store still has them. Those that it no longer has, and those of a store that does
  not answer, are put on this machine. You can [move them](#where-files-are-kept) again later.
- If the backup is from an earlier version, the tables are brought to the current one.
- If the database is not restored to its end, it is as empty as before. If only files are missing after a disturbance, run the same command again.

#### By hand

A backup that wsctl made is an ordinary archive. So it can be restored without wsctl too:

```bash
umask 077
restore=$(mktemp --directory)
tar --extract --file=wsctl-20261221T030000Z.tar --directory="$restore"
sudo -u postgres createdb --owner=wsctl wsctl
sudo -u postgres pg_restore --no-owner --role=wsctl --dbname=wsctl < "$restore/database.dump"
cp --recursive "$restore/attachments" /var/lib/wsctl/
chown --recursive wsctl: /var/lib/wsctl/attachments
rm --recursive "$restore"
```

`age --decrypt --identity backup-key.txt` opens an encrypted one first. From a [backup by hand](#backups-by-hand):

```bash
sudo -u postgres createdb --owner=wsctl --encoding=UTF8 --template=template0 wsctl
sudo -u postgres pg_restore --dbname=wsctl < /var/backups/wsctl.dump
tar --extract --gzip --file=/var/backups/wsctl-files.tar.gz --directory=/var/lib/wsctl
```

After that **wsctl works as soon as it starts**, and does not wait for anybody. So see to the fifth step above before.

#### Try it

Restore a backup yourself before you need to, on another machine: only that shows that you have both keys, and how long it takes. wsctl
does nothing there until somebody chooses **Resume work**, so leave that alone. But whoever opens pages and presses buttons there can still reach your panels,
registrars and payment providers, so cut that copy off from the network, or only look at it.

## Updates

The numbers of a version are its line and its fixes: 0.1.3 is the third release with fixes only of the line 0.1. Read [what
has changed](https://github.com/nmnmcc/wsctl/releases) before you go to another line.

With [Docker](installation.md#with-docker), one command brings the newest version of your line:

```bash
cd /opt/wsctl
docker compose run --rm update now
```

To go to another line, write it into `.env` first, as `WSCTL_VERSION=0.2`. A whole number, such as `WSCTL_VERSION=0.1.3`, holds that
version. `docker compose up --detach` alone brings what `.env` says too, but stops wsctl for as long as the update takes, and leaves
it stopped if that fails.

From the files of a release, put the new one beside the one that runs:

```bash
cd /opt
curl --location https://github.com/nmnmcc/wsctl/releases/download/v0.1.1/wsctl-0.1.1.tar.gz | tar --extract --gzip
/opt/wsctl-0.1.1/bin/wsctl migrate
ln --symbolic --force --no-dereference wsctl-0.1.1 wsctl
systemctl restart wsctl
```

From the source, take its newest state:

```bash
cd /opt/wsctl
git pull
pnpm install --frozen-lockfile
pnpm build
wsctl migrate
systemctl restart wsctl
```

Do not leave out `pnpm build`. The browser goes on with the page that the server has drawn, and with scripts of another source
nothing on it would react, so `serve` does not start with them and `doctor` says so.

In all three it is `migrate` that brings the tables up to date, those of the [plugins](plugins.md#tables) after those of
wsctl. It does nothing if they are, so to add or update a plugin is an update too. It may run while wsctl does:

1. Whoever is in the middle of writing something comes to an end with it. After that, whoever wants to write waits until the
   update is done, while everyone can go on reading.
2. It makes a [backup](#go-back) of the database and of the files.
3. It changes the tables. Until that is done, whoever wants to read waits as well. If anything goes wrong, all of it is
   undone, the command says why, and the version that runs goes on as if nothing had been.
4. Then the version that ran ends by itself, with code 78, as it does not know the new tables. What it was in the middle of
   fails, and is not half done.

Pages that are open meanwhile stay as they are, with what was entered there, and the next page that somebody goes to is of
the new version. For that, wsctl keeps the scripts and styles of its last four builds in `WSCTL_DATA_DIR/builds`.

`serve` changes no tables by itself: as long as a migration is missing, it names it and does not start. **Operations →
Status → Health** and `status` say when the last update was, from which version it came, and the name of the backup. It
is in the [activity log](#watching-it) as well.

### By itself

With Docker, wsctl can take the fixes of its line as they come. Write this into `.env`, and then `docker compose up --detach`:

```ini
COMPOSE_PROFILES=updates
```

Once a day the container `update` does what `update now` does. The activity log says that wsctl did it and not one of you, and from
which backup it can go back. If an update fails, the version before goes on, and `docker compose logs update` says why.

The images of the versions before stay on the machine, so that the way back is short. They take about a gigabyte each. `docker
image prune --all --filter until=720h` removes those that nothing has used for a month.

This is off unless you want it, and no setting on the pages: that container can do everything on the machine, as it speaks to
Docker, so only whoever has the machine turns it on. It has no network, and it runs nothing but Compose with your `compose.yaml`.

### Go back

A backup before an update lies in `WSCTL_DATA_DIR/backups`, in a directory named after the moment, such as
`wsctl-20261221T030000Z`. It has `database.dump` and `attachments/`, like the [backups that wsctl makes each
day](#backups-by-wsctl), and the three newest are kept. Its files are the same ones as those in use and need no space of
their own, but they are on the same disk: it is a way back from an update, and does not replace a backup somewhere else.

`rollback` puts everything back as it was at the moment before the last update, the database and the files. Then start the
version that it names. With Docker, that is a line in `.env`, which also keeps the same update from coming again by itself:

```bash
cd /opt/wsctl
docker compose stop wsctl
docker compose run --rm wsctl rollback
echo WSCTL_VERSION=0.1.3 >> .env
docker compose up --detach
```

From the files of a release:

```bash
systemctl stop wsctl
wsctl rollback
ln --symbolic --force --no-dereference wsctl-0.1.0 /opt/wsctl
systemctl start wsctl
```

From the source, the commit of the version before stands beside its number:

```bash
systemctl stop wsctl
cd /opt/wsctl
wsctl rollback
git checkout <commit>
pnpm install --frozen-lockfile
pnpm build
systemctl start wsctl
```

It says to which version it goes and as of when, and asks first, unless you add `--yes`. What was done since the update is not in
the data any more, so go back soon or not at all, and think of what a [restore](#restore) leaves to you. What you give up is
not lost: it is kept as another backup, whose name the command ends with. If the database cannot be put back as a whole,
nothing changes.

The database has to belong to the user of wsctl, as [installed](installation.md#install-it), and hold nothing else.

### New releases

**Workbench → To do** and **Operations → Status → Health** tell those who may do everything when a release is newer than the
version that runs, with a link to what is new. Each process that serves asks `api.github.com` for the newest release of
`nmnmcc/wsctl` when it starts and then once a day. GitHub learns from where wsctl asks, and nothing else about the
installation. What it answers is kept in memory, not in the database. To have GitHub asked nothing, switch off **Check GitHub for new releases** in **Settings → Automation**: from the next question on, no request is made at all.

**Outgoing requests** on the same page has everything that wsctl asks of others without anybody waiting for it: whom, how often,
when it did so last, and a switch for each or the way to it.

One of them is off until you switch it on: **Load the countries of networks every month**. With it the daily work takes a list of
about 60 MB from `ftp.ripe.net` once a month, in which the registries of the internet publish to whom they gave which addresses.
By it the report [Attempts turned away](security.md#who-was-turned-away) knows the countries, and so do the
[checks of an order](billing.md#suspicious-orders). wsctl takes the whole list, so nobody
learns whom it looks for in it. It is taken only after somebody was turned away or has signed in, and takes about 15 MB of the database.

It is off because the RIPE NCC, from whose server it comes, does not clearly allow it. Its [copyright
statement](https://www.ripe.net/about-us/legal/copyright-statement/) lets everyone use its material for private purposes, for
research and for what is public and not commercial, and wants to be asked for what is passed on to others. wsctl passes the list
on to nobody, but a hosting company is none of these. So ask the RIPE NCC before you switch it on.

Until 1.0.0 nothing is promised to stay as it is, neither the API nor the database. A migration need not carry data over,
and one that is already there may be changed as well. So read what is new before each update: it may want an empty database.

## Several processes

One process uses one core. [Installation](installation.md#several-processes) shows how to start more and how to share the
requests among them. What they must agree on is in the database:

- Each job is done by one of them, and the daily work once.
- A change that one of them makes is seen by the others at once.

- [Attempts to sign in](security.md#limits), and what else has a limit, are counted together. So it does not matter which of
  them a visitor comes to.

Two things are for each process itself. It opens its [own connections](configuration.md#the-database). And on several machines,
`WSCTL_DATA_DIR` has to be one directory that all of them share, unless every kind of file lies in a
[file store](#where-files-are-kept).

For an update, migrate once, while they run. Each of them then [ends by itself](#updates), and starts again as the new version.

## Locked out

If nobody can sign in any more, because the password, or the authenticator with the recovery codes, is lost:

```bash
wsctl recover ada@example.com
```

This removes two-step sign-in from the administrator with that address and prints a link to choose a new password, which
works for an hour. Other administrators can be [helped by a colleague](security.md#a-second-step-that-is-lost).

If staff get in [only from certain networks](security.md#how-long-and-where), and none of them is left, `unlock` in place of
`recover ada@example.com` lets them in from everywhere again. It also lifts that they need [the service of your
company](security.md#staff-with-the-account-of-your-company), for a day on which that does not answer and nobody gets in with an
emergency account. Require it again when it is back.

## When something is wrong

| What you see                                          | Where to look                                                                                                                |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| wsctl does not start                                  | [`doctor`](installation.md#check-it) says what is missing. So do the last lines of the log                                   |
| `/healthz` answers 503                                | Is PostgreSQL running? The log says how it refuses wsctl                                                                     |
| The log says that wsctl has made a mistake            | The trace beside it says where. Please report it at [GitHub](https://github.com/nmnmcc/wsctl/issues)                         |
| Links in mails lead nowhere, or every page is missing | Is `WSCTL_URL` the address in the browser, with its path? Does the web server pass on the path?                              |
| Sign-in is refused for everybody after a few errors   | `WSCTL_TRUSTED_PROXIES` does not name the web server, so all visitors count as one                                           |
| No mail arrives                                       | **Settings → Emails**: is **Send emails** on, and does the test arrive? Then **Operations → Logs → Sent emails**             |
| Messages to the support address make no tickets       | **Settings → Email accounts** says whether the mailbox can be read. **Operations → Logs → Received emails** has what came in |
| A paid service is not set up                          | **Setup failed** in **Sales → Services**, and the page of the service. Is the product set up **When paid**?                  |
| A payment is at the provider and not in wsctl         | **Operations → Logs → Module calls**, and [the notifications](integrations.md#if-notifications-do-not-arrive)                |
| A customer was not invoiced                           | Is the day within the days of **Invoice renewals**? Is there an open cancellation? Did the daily work run?                   |
