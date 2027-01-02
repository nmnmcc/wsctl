---
title: Panels, registrars and payments
description: What each panel, registrar, payment provider, tax authority, tax service and access point can do, what to set up on its side, and what happens when one does not answer.
order: 6
---

wsctl speaks to the panels, registrars, payment providers, tax authorities, tax services, access points and other systems
below. Each is a plugin that comes with wsctl, and [Writing a plugin](plugins.md) says how another one is added.

**Each of these services has terms of its own.** You agree to them with the account that you have there, and they hold for what
you do with wsctl as well. wsctl is neither made nor approved by any of them, and their names and marks are theirs.

All of these connections are tested against simulated systems and not against live accounts so far. Try yours in its test
environment first, with each thing that you will need: set up, suspend, reactivate, change, delete.

## Whether a connection works

**Settings → All connections** has everything outside that wsctl works with in one list: payment providers, registrars,
mail accounts and services that deliver mails, notifications, services to sign in with, your own applications, access points, tax authorities, tax services, sources of exchange rates, programs for newsletters, and the other systems of
yours that [a plugin](plugins.md#a-connector) tells of what happens. What does not work, or waits for
somebody's consent, stands at the top, and the number in red beside **Connections** says how much of that there is. Each
connection has

- a small bar for each of the last 14 days: black if everything was answered, red if nothing was, half red if some of it
  was not, and grey if nothing happened,
- when something last went well,
- **Test**, which asks the other system for something that changes nothing. A mail account that sends writes you a mail, and
  the receiver of a notification gets an event that is only a test.

**Not used yet** means that nothing has gone well there so far, nor wrong: a notification that has not been sent, for example. A connection
fails when the other system does not answer, or when a test shows that it does not let wsctl in, and until
something goes well again. A card that is declined and a domain name that is taken are answers, so they do not count.

wsctl tests every connection that is on once a day, and whenever you save its settings. **Test all** does it at once.
Neither sends a mail or a message to anybody. So notifications are not among them: whether they arrive is seen by those
that were sent. Bank transfer has nothing that could be tested: it is **On**, and that is all that wsctl
knows of it.

**New connection** has all services that wsctl can be connected with, what each asks for, and the way to its form. **Test** in a form
asks the other system with what you have just filled in, and saves nothing of it. A secret that you leave empty is then the one that is
stored, unless you have entered another address for it to go to.

The page of an account at a payment provider, a registrar, an access point, a tax authority, a source of exchange rates, a service that delivers mails or another system shows more: the last 30
days, how many calls there were today and how many got no answer, how long an answer took on average in these days, whether
the account is one for tests where the provider tells, the last test, the settings, and the last calls. The test has a line for
each thing that was asked, with how long it took: whether wsctl is let in, whose account it is at a payment provider that
tells, and what is left at a registrar. Only the first decides whether the connection works. That of a registrar
also says [what is left there](#what-is-left-at-a-registrar).

### Replace a key

A key that ends, or that somebody has seen who should not have, is replaced on the page of the account. Each secret that is
stored there has the day on which it was entered and who did that, but never the secret itself. **Replace** takes the new
one and leaves every other setting as it is:

1. Make the new key at the provider, and leave the old one valid for now.
2. Press **Replace** at the key in wsctl, and enter the new one. wsctl tries it first. One that does not work is not
   stored, and the old one stays in use. Neither is a key of another account at Stripe, Mollie or GoCardless, as the
   cards and mandates that customers keep belong to the old one. If you do want to change the account, press **Edit**.
3. Delete the old key at the provider.

A provider that signs its notifications may have sent some with the old secret just before. For those, choose how long the
**Previous value** stays valid: not at all, for an hour, or for a day. Until then, wsctl takes notifications that were signed with either of
them, and nothing else uses the old one. If somebody else knows it, choose **Invalid immediately**. After that time
wsctl deletes it. Replacing a secret again ends the former one at once.

### A key that ends

Many services let a key or a client secret end by itself, and few of them say so to a program. Enter that day as **Valid
until**: at mail accounts and services to sign in with where you enter the secret, and at payment providers, registrars and the
others above with **Replace** on the page of the connection. Two weeks before, the connection says **Expires soon** in the list and on its page, and
**Operations → Status → Health** says it too, until there is another secret. Nothing is switched off because of
that day: what the service still takes goes on working.

## When another system does not answer

wsctl first writes down what is to be done, in the same transaction as the reason for it, and does it in the background
after that. So a payment is booked whether or not the panel is there at that moment.

What happens then depends on the answer:

| The other system                                | wsctl                                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| does it                                         | notes it, and tells the customer by mail                                                                |
| cannot be reached, or answers with nonsense     | tries again after 10 seconds, 30 seconds, 90 seconds and so on, 8 times in all within about three hours |
| refuses, such as for a package it does not know | gives up at once, as asking again would not help                                                        |

What was given up is in **Operations → Status → Health**, and the staff get a mail about it. Once the cause is
gone, press **Try again**. If you did it by hand, press **Dismiss**.

Each call and its answer is in **Operations → Logs → Module calls**, without passwords and keys, for as many days as
**Settings → Data retention** says for the calls of other systems. A customer is only told that something did not work, and there you see why. Below a call
stands how the same went before and after it, so you see at once whether it works again. The
searches for free names and the daily look at what services use are not in there, as they would hide the rest: what goes
wrong with them is in the log of wsctl. wsctl waits a minute for an answer. If one got lost, it finds out whether the
thing was done, so that no account is made twice and no domain is ordered twice.

## Panels

A server is added in **Operations → Servers**, where wsctl [tries the connection](first-steps.md#6-a-server) before it is
saved. The product says what the panel is told, and which group of servers it can be set up on. The page of a server has
its last day, what its services bring in, those that fill their storage most, and the switch **Accept new services**.
Servers on which that is off take nothing new, nor do those that are full, and what they have already stays as it is. A
server is full once it has its **Maximum accounts**: those of the services here, and all others that its panel listed in the
last nightly check. It is also full from a share of its storage on, if you enter one and the server
[tells how much is in use](content.md#how-the-servers-are). While its panel does not answer, a server gets nothing new
either, unless none of the others has room. Then the work waits until it answers again. Of the rest, each group takes, as **Operations → Servers** says below the list of servers:

- **Least full first**: the server with the smallest share of its limit if all servers of the group have a limit, and else
  the one with the fewest accounts. Groups fill so unless they are told otherwise, and so do products without a group.
- **Round robin**: each server in turn, in the order in which they were added, after the one that took the latest service.

If none has room, the work fails with a message that says so.

wsctl chooses the username, from the domain and four random characters, and a password of 20 characters with signs such
as `!` or `%`. Both are in the welcome mail. In **Settings → Orders and services**, under **New panel accounts**,
names can be eight random characters instead, and passwords longer, or without signs for panels and programs that handle
them badly. A suspension that staff give no reason for says that it is a decision of the staff.

Each panel sets up, suspends, reactivates and deletes accounts, changes their plan and their password. Beyond that:

| Panel         | Usual port | Signs in with                  | Shows what is used      | Signs the customer in | Limits from options            | Start, shut down, restart, reinstall | Lists its accounts |
| ------------- | ---------- | ------------------------------ | ----------------------- | --------------------- | ------------------------------ | ------------------------------------ | ------------------ |
| cPanel & WHM  | 2087       | user and API token             | everything              | yes                   | 11                             | no                                   | yes                |
| CyberPanel    | 8090       | administrator, password        | no                      | no                    | no                             | no                                   | no                 |
| DirectAdmin   | 2222       | user and login key or password | everything              | yes                   | 20                             | no                                   | yes                |
| Enhance       | 443        | organisation and access token  | everything              | yes                   | no                             | no                                   | yes                |
| HestiaCP      | 8083       | access key and secret key      | everything              | no                    | no                             | no                                   | yes                |
| InterWorx     | 2443       | email and password, or a key   | disk and traffic        | no                    | 14                             | no                                   | yes                |
| ISPConfig     | 8080       | remote user and password       | everything              | no                    | no                             | no                                   | yes                |
| KeyHelp       | 443        | API key                        | everything              | yes                   | no                             | no                                   | yes                |
| Plesk         | 8443       | user and password, or a key    | everything but websites | yes                   | add-on plans                   | no                                   | yes                |
| Virtualmin    | 10000      | master administrator, password | disk and traffic        | yes                   | 7                              | no                                   | yes                |
| Proxmox VE    | 8006       | API token                      | disk of containers      | no                    | cores, memory, disk, addresses | yes                                  | yes                |
| Virtualizor   | 4085       | API key and API password       | disk and traffic        | yes                   | cores, memory, disk, traffic   | yes                                  | yes                |
| SolusVM 1     | 5656       | API ID and API key             | no                      | yes                   | plan                           | yes                                  | no                 |
| SolusVM 2     | 443        | API token                      | disk and traffic        | no                    | plan                           | yes                                  | yes                |
| Hetzner Cloud | 443        | API token                      | traffic                 | no                    | server type                    | yes                                  | yes                |
| OpenStack     | 5000       | application credential         | no                      | no                    | flavor, disk                   | yes                                  | yes                |
| Pterodactyl   | 443        | API key                        | disk                    | no                    | all of its settings            | yes                                  | yes                |
| TCAdmin 3     | 443        | API key                        | no                      | yes                   | game, slots, place             | yes                                  | yes                |
| Your own      | 443        | path and signing secret        | as you choose           | as you choose         | any                            | no                                   | no                 |

What can be shown is disk space, traffic, websites, mailboxes and databases.

cPanel & WHM, CyberPanel, DirectAdmin, InterWorx, Plesk and Virtualmin need a domain, except for a reseller at Plesk. Proxmox VE
changes cores and memory, and a larger disk for containers, and the password of virtual machines only if they have
cloud-init, from their next start. Virtualizor changes neither the plan nor the password of a machine. SolusVM 2 and
Hetzner Cloud choose a new password themselves: staff and customers ask for one instead of typing it, wsctl keeps it as
the password of the service, and the customer who asked sees it once.

Hetzner Cloud, OpenStack, containers of Proxmox VE and its virtual machines with cloud-init are made with the [SSH key](fields.md#servers) of
whoever orders them. At the others customers sign in with the password.

Customers have no user of their own at Proxmox VE, SolusVM 2, Hetzner Cloud and OpenStack. At CyberPanel, HestiaCP, InterWorx, ISPConfig and
Pterodactyl they have one, but these panels document no link that signs somebody in, so customers go there with their password.

The page of a machine tells its customer how to sign in to it, and at Proxmox VE, SolusVM 2, Hetzner Cloud and OpenStack also what it does
[at the moment](#what-a-machine-does). Of the server on which machines run customers see nothing but its **Name for customers**.

At cPanel & WHM, Enhance and HestiaCP customers [restore backups](#the-backups-of-a-website) themselves, and at DirectAdmin
and Enhance they download them.

Only cPanel & WHM puts [links back to wsctl](#links-back-to-wsctl) into its accounts, and takes them
[to another server](#another-server-for-a-service).

**Packages become products.** cPanel & WHM, DirectAdmin, Enhance, HestiaCP, InterWorx, ISPConfig, KeyHelp, Plesk and Virtualmin tell wsctl which
packages or plans they have. **Import packages** in **Products → Products** lists those of a server, with what each allows, how many
accounts have it, and the products that use it already. Tick what you sell, give it a name and a price per month or per
year, and choose the product group. Each package becomes a [draft](billing.md#changes-of-a-product) that names it, asks for a domain and is set up on
the servers of the same group. If you choose a new product group, the store compares its products by [what the packages
limit](customizing.md#plans-side-by-side). Nothing changes at the panel.

**The package of a product is a choice** among those that its servers have. wsctl reads them every night, and at once with
**Read again** on the page **Setup** of a product. Beside the form stands what the chosen package holds, and which servers can
have the product, with how many services each has. **Package missing** marks a server that does not have it: a service that gets
there cannot be set up. Until a server of a panel has told its packages, and at all other panels, you type the name.

If a server has a certificate that it made itself, switch off **Check certificate** for it. wsctl then speaks to it only
through the one certificate that you trust. Until there is one, the page of the server shows the SHA-256 fingerprint of
the certificate that the server shows, and **Trust certificate** takes it. Compare it first with what the server itself
says, at the port of its panel:

```bash
openssl s_client -connect localhost:2087 </dev/null 2>/dev/null | openssl x509 -noout -fingerprint -sha256
```

A server that later shows another certificate is not reached until you trust that one: it has a new one of its own, or
somebody stands between wsctl and the server. The page of the server asks for it again, and the log keeps who trusted
which. Its status address is read in the same way, so it has to show the same certificate. A real certificate spares you
all of that.

The page of a service begins with how its customer gets in: **Control panel** signs them in, with links to parts of the
panel beside it, such as webmail and files. Below are the username, the server, its address and the name servers, each
with a button that copies it, the password behind **Show**, and the way to another one. If the panel does not answer, the page says so and shows
the rest.

**A product without a panel** says under **Panel** who sets it up:

- **None, set up by staff**: when the time of the **Setup timing** has come, the service stays **Pending** and is in **Workbench →
  To do**, and the staff get a mail. Once somebody has done the work, **Mark as set up** on the page of the service takes its
  username and domain, makes it **Active** and tells the customer. Nothing says before that it is ready.
- **None, nothing to set up**: for what needs no work, such as a support plan. The service is **Active** as soon as its time
  has come, and nobody is asked for anything.
- **License key for software**: for a program of yours that asks wsctl whether it may run. [Licenses for software](licenses.md)
  says how. There is nothing to set up here either.

When such a service of the first kind is suspended, reactivated, deleted or changed after a payment, a debt or a wish of the
customer, its status changes at once, and the staff get a to-do for the rest. With a **Department for manual work** in
**Settings → Orders and services**, they are asked by a ticket there each time instead, also for setting it up. The ticket belongs to
the customer and names the service. Its message is a note for staff, so the customer hears of it only when staff answer.

### cPanel & WHM

Make an API token in WHM, for `root` or for a reseller, with the right to create, change, suspend and delete accounts, to
create user sessions, and to perform cPanel API and UAPI functions through the WHM API. **Package** is the name of the package in WHM, with the prefix of the reseller if there is one.
With **Keep the DNS zone**, the domain of a deleted account stays in the DNS of the server, for instance if its mail is
elsewhere. With **Dedicated IP address**, each account gets a free address of the server.

A new account is in the language of the customer if that is English, German or Japanese. For the others, cPanel takes
the language that is set at the server.

A **Reseller account** may have a number of accounts in all, and disk and traffic in all, which WHM limits only together.
With **Overselling**, it may give its customers more of these than it has. wsctl sets these limits again at every change,
so changes made in WHM last only until then. The name servers of a reseller are those of the server, as WHM gives them.

Customers go from the page of their service to cPanel, or directly to its mailboxes, files, databases, backups or
domains, or to webmail, without a password. [The mail of the website](#the-mail-of-a-website) they look after without cPanel.

Staff whose role has **Server panels** go from the page of the server to WHM with **Sign in to the
panel**, as the user of the token, without its password. The log says who did.

#### Links back to wsctl

cPanel can show links to pages of wsctl in each account, such as to the invoices or to contact support. Choose them
under **Links in cPanel** in the settings of services, in the order in which cPanel shows them. Each has
the usual name in the language of the owner of the account, unless you give it another one in that language. When you
save, wsctl puts them into every account that runs, and into each new one when it is set up.

Each link has a token of its own, which changes whenever the links are put into the account again. When somebody follows
one, cPanel asks wsctl with the token at `/panel/entrance` where to send them. If **Sign-in links for customers** is
switched on and the customer has not refused them, they come in as the owner of the account, without a password and
without a second step, and the log has an entry for that. Otherwise they come to the page and sign in themselves. So
whoever can sign in to the account at cPanel can then do in wsctl what its owner can: switch those links on only if that
is what you want. The links of other programs in cPanel stay as they are. The API token needs the right to manage
integration links.

#### Another server for a service

If you have several servers of cPanel & WHM, staff move a service from one to another with **Change server** on its page.
The new server gets the account from the old one by itself, with the transfer tool of WHM, and the service follows once the
account is there.

> **This was never tried with a real server.** It is written from the public reference of WHM and tested against a server that
> answers as that reference says. Try it with an account of your own first, and read what WHM says of it.

The new server signs in to the old one as `root` with an SSH key, which wsctl neither has nor sees. Prepare that once:

1. In WHM of the new server, open **Manage root’s SSH Keys** in the **Security Center**, and generate a key with the name
   `wsctl` and without a passphrase.
2. Import its public part in WHM of the old server at the same place, and authorize it there.
3. Let the new server reach the old one on the port of SSH and on port 2087. The old one must take `root` by SSH with a key.

Whoever has the private key of a server gets into the others as `root`. Take the authorization back when you are done.

Before a move is ordered, and once more when its time comes, wsctl asks the new server for what it needs. If anything is
missing or unknown, nothing begins:

| Requirement    | What it means                                                                                |
| -------------- | -------------------------------------------------------------------------------------------- |
| **Package**    | The package of the product is there by the same name                                         |
| **Disk space** | Twice as much is free as the account uses, since WHM packs it before it unpacks it           |
| **Username**   | No account has the username there, and no service in wsctl stands for one that is to have it |
| **SSH key**    | The key `wsctl` is there. Whether the old server takes it shows only when the copy begins    |

Below them stands who answers for the domain. If these are the name servers of the old server, its records follow by
themselves; otherwise somebody has to change them where they are.

A move begins at once or at the time under **Start**. Until then it can be cancelled without a trace. Once it has begun,
**Cancel move** tells the new server to stop, and the service stays locked until that has ended. If the copy was finished
before, the service has moved.

What happens then is up to WHM, whose _live transfer_ copies and switches in one go. That is why **Start** is the time at which
the copy begins, and why wsctl cannot say for how long the website is interrupted:

- **Visitors**: Once the account is there, the old server changes the DNS records in its own zone and sends on to the new one
  whoever still comes to it.
- **Mail** that arrives during the move is taken by the old server. At the end WHM copies the mailboxes once more. After that the
  old server sends new mail on to the new one, until the domain leads there. Mail at another provider is not touched.
- **DNS elsewhere**: If the zone is not at the old server, nobody changes it. The customer has to enter the new address,
  which the page of the service and the mail about the move say.
- **Passwords** stay as they are, and so do the username and the plan. An address of its own changes.

While an account is copied, nobody can change it in wsctl: not its state, its plan, its password, its mailboxes, its redirects nor its backups. A move whose time comes while a backup is restored waits until that is over. If
the copy fails, the service stays at the old server and goes on there. That is also so if the servers do not both confirm that the
account runs at the new one and is suspended at the old one, or if the service was changed in the meantime. After 48
hours wsctl gives up. The page says why, and whoever ordered it hears of it at the bell. Look then whether the DNS zone at the old
server is as it was, and delete what was copied to the new one before you try again.

The old account is kept for as many days as you say, 7 if you say nothing. wsctl then deletes it, but not as long as

- any service in wsctl stands for this account at that server, whosever it is,
- the domain does not lead to the new server, or that is not known, for example because **Check domains every day** is off,
- the account is not found at the new server, for example because somebody deleted it there, or that server does not answer.
  The old one may be the only one left then,
- the old account is not suspended, or its server does not answer.

It looks again every day, and the page says what is in the way. With **Delete old account** staff delete it at once, wherever the
domain leads, but not if anything else of this list is so. The zone stays at the old server, so that nobody who still asks it is left without
an answer. Until the old account is gone, neither the service nor one of the servers can be deleted in wsctl.

A service cannot move while it is suspended, while it has a [temporary address](billing.md#temporary-addresses), or if
several services have the same account. A **Reseller account** cannot either, as the accounts that it has made would stay
behind. The add-ons of a service that are in its account move with it. The tokens of both servers have to be those of `root`.

Ordering a move and deleting the old account ask for the password again, and the log has both.

### CyberPanel

In CyberPanel, give an administrator **API access** under **API Access** in **Users**, and no two-step sign-in, as wsctl signs in with the
username and the password of that administrator for everything that it does.

Each service is a user of its own with one website, with the username from wsctl and the email address of the customer.

- **Package** is the name of a package in CyberPanel. It holds all limits of a website, so an option can only choose another one.
- **PHP version** is written as CyberPanel does it, such as `PHP 8.3`, and has to be installed there. It stays when the product
  changes.
- CyberPanel makes a website in the background and does not say what stops it. wsctl waits up to three minutes until the website is
  there, and else tries again.
- wsctl makes nothing if the domain or the username is somebody else's in CyberPanel, as CyberPanel would not say so itself.
- To delete means to delete the user with all websites.
- CyberPanel refuses a password with `;`, `|`, `$`, `&&` or a backtick. In **Settings → Orders and services** new passwords can be
  made without signs.
- CyberPanel does not tell other programs what a website uses, nor whose it is, so wsctl shows no use and compares no accounts.

CyberPanel documents no link that signs somebody in, so customers go there with their username and password.

This was written from the source of CyberPanel, and never tried with a real one.

### DirectAdmin

Make a login key for an administrator or a reseller. The account gets the **IP address** of the product, or that of the
server if the product has none. One of them has to be there.

With **Reseller account**, each service is a reseller, made with the reseller package that **Package** names. Only an
administrator makes resellers, so wsctl needs the login key of one. The reseller's own domain is at the main address of
the server, and the product has no IP address.

- Options can set the disk space and the traffic of a reseller, which DirectAdmin then calls a custom package. It takes
  its other limits only together with everything else that a reseller may do, and its documentation does not say what
  that is. So they stay those of the package, and wsctl makes or changes no reseller whose options set one.
- To suspend a reseller also suspends all users that it made, and to delete a reseller also deletes all of them.
- What a reseller uses is what it and its users use together, of the limits of the reseller. DirectAdmin tells this only
  through its newer interface, under `/api`.

Staff whose role has **Server panels** go from the page of the server to DirectAdmin with **Sign in to
the panel**, as the user of the login key, without its password. DirectAdmin makes a login URL for this, which it keeps
among the login keys of that user, so login keys have to be allowed for it. The URL is bound to no address, as the one
that wsctl sees need not be the one that DirectAdmin sees. The log says who signed in.

Customers go from the page of their service to DirectAdmin in the same way, with a login URL that wsctl has made in the name
of their user, and that DirectAdmin keeps among the login keys of that user.

> **Signing customers in was never tried with a real DirectAdmin.** It is written from its public documentation, and tested
> against a server that answers as that says. Try it with an account of your own first.

### Enhance

wsctl speaks to the API of the control panel of Enhance. Make an access token with the role SuperAdmin there, and enter
it with the ID of your organisation as the **Organisation ID**. The reference of the API does not name its address;
wsctl uses `/api` at the address of the control panel, at port 443.

- Each customer is an organisation of its own, a customer of yours, owned by a login with the email address of the
  customer. wsctl makes both with the first service of a customer, with the password of that service and the language of
  the customer, and uses the organisation again for all [that they order](#whose-user-it-is), so that a customer signs in
  once for all their services. This address is the username of each service. If Enhance has a login with that address
  already, it becomes the owner. Organisations and logins stay when services are deleted. If the answer to the making of an
  organisation gets lost, the organisation stays behind without an owner, and wsctl makes another one: delete the empty
  one in Enhance.
- Each service is a subscription of that organisation to the **Service plan** of your organisation, named by the ID of the
  service, which is how wsctl finds a subscription that an earlier attempt made. A service with a domain gets a website
  for it in the subscription.
- Enhance keeps all limits in plans, so an option can only choose another plan.
- To suspend and to reactivate are those of the subscription; Enhance keeps no reason. To delete deletes the subscription
  with its websites and all their data.
- A new password is that of the login, so it is the same for all services of the customer.
- If a service [goes to another customer](#whose-user-it-is), the organisation of the new customer gets a subscription to the
  same plan, the websites move into it with all that is in them, and the subscription that they came from is deleted once it
  is empty.
- Customers go from the page of their service to Enhance as the owner of their organisation, through a link that signs
  them in once.

wsctl does not show what a subscription uses: Enhance tells it, but does not document in which unit it counts disk space.

### HestiaCP

Make an access key as the first administrator of HestiaCP, under **Access Keys** with all permissions, or on the server
with `v-add-access-key admin '*' wsctl json`, where `admin` is the name of that administrator. A key with the permission
`billing` alone is not enough to import packages, as it lets nobody list them. Enter the access key and its secret key. In the settings of the server, the API has to be on and to allow the address of wsctl's server.

Each service is a user of its own, with the username from wsctl and the email address and the language of the
customer. Its domain gets a website, a DNS zone and mail, as far as the package allows, at the **IP address** of the
product, or at one that HestiaCP chooses.

- **Package** is the name of a package in HestiaCP. It holds all limits of a user, so an option can only choose another
  package. HestiaCP refuses a package that is smaller than what the user uses already.
- HestiaCP keeps no reason for a suspension, and changes no password while a user is suspended.
- To delete means to delete the user with all its domains, databases and cron jobs. Its backups stay on the server.
- A name loses its quotes and angle brackets, which HestiaCP does not take. A password that begins with `/tmp/` is
  refused, as HestiaCP would read it from a file of that name.
- HestiaCP counts what a user uses from time to time, so a new user shows nothing at first.

wsctl cannot sign the customer in to HestiaCP: it has no documented way.

### KeyHelp

The API of KeyHelp is off at first. Switch it on in the admin area under **API** in **Configuration**, make a key there, and let
it in from the address of wsctl's server only. The key is all that wsctl needs.

Each service is a user of its own, with the username from wsctl and the email address and the name of the customer. Its domain is a
main domain of that user, with mail. The page of KeyHelp is in German or English where the customer reads one of these, and else in the
language of the server.

- **Hosting plan** is the name of a hosting plan in KeyHelp. It holds all limits of a user, so an option can only choose another
  plan.
- KeyHelp keeps no reason for a suspension.
- To delete means to delete the user with all that belongs to it.
- KeyHelp has its web server read the domains anew after each change, and answers nothing in those seconds. wsctl then tries again
  by itself.
- Some of what KeyHelp offers needs KeyHelp Pro. What is refused for that is in the job with the words of KeyHelp.
- KeyHelp does not document how it writes a mail server or a text in a DNS zone, so wsctl copies no records there.

Customers go from the page of their service to KeyHelp through a link that signs them in once, within an hour.

This was written from the documentation of version 2 of the API, and never tried with a real KeyHelp.

### ISPConfig

In ISPConfig, add a remote user under **Remote Users** in **System**, and let it in from the address of wsctl's server only. It needs the
functions for clients, websites, databases, FTP users, cron, mail domains, mail users, mail forwards, catch-all addresses, DNS zones
and records, servers and quotas. Its name and its password are what wsctl signs in with.

Each service is a client of its own, with the username from wsctl and the email address, the name and the company of the customer, and
with the language where ISPConfig has it. wsctl adds the website of the domain on the default web server of the client, and its mail
domain on the default mail server. The website has the space and the traffic of the client template, and PHP by FPM where the
template allows that.

- **Client template** is the name of a main template under **Limit Templates** in **Client**. It holds all limits of a client, so an option
  can only choose another template.
- wsctl adds a DNS zone by the template of ISPConfig with the ID 1, if the server in wsctl has an IP address and two name servers,
  and the client template allows zones.
- After a change of the template, the website gets its space and its traffic as well, unless the client has several websites, whose
  space they have divided themselves.
- ISPConfig keeps no reason for a suspension. It closes the websites and the mail of a client who is locked.
- To delete means to delete the client with all that belongs to it.

ISPConfig documents no link that signs somebody in, so customers go there with their username and password.

This was written from the documentation of the remote API, and never tried with a real ISPConfig.

### InterWorx

wsctl speaks to NodeWorx, where administrators and resellers work. It signs in with the email address and the password
of a NodeWorx user, or with an API key from **NodeWorx › API Key**: leave the **Email address** empty and paste the key
with its first and its last line. The key of a reseller lets wsctl do what that reseller may do.

Each service is a SiteWorx account with the domain of the service as its master domain and the username from wsctl as
its Unix user. Its owner signs in to SiteWorx with the email address of the customer. The account gets the **IP
address** of the product, or that of the server, and the language of the customer where InterWorx has it.

- **Package** is the name of a SiteWorx package. InterWorx copies the limits of a package into an account and keeps them
  when the package changes. So wsctl reads the package and sends all its limits when it makes or changes an account, and
  what was changed by hand in NodeWorx is then lost.
- To suspend shows the reason to the customer at the sign-in of SiteWorx. After a reactivation, InterWorx needs up to
  five minutes to let the customer in again.
- A new password is also that of the account's own FTP account.
- To delete means to delete all files and data of the account.
- A limit of `unlimited` is 999999999 at InterWorx, as in its package Unlimited.

wsctl cannot sign the customer in to SiteWorx: what InterWorx answers to that is not documented.

### Plesk

wsctl signs in with a user and a password, or with a secret key. For a key, run `plesk bin secret_key --create` on the
server and leave the **Username** empty. With `-ip-address` and the address of wsctl's server after it, Plesk refuses
the key from anywhere else.

Each service becomes a customer of its own in Plesk, with one subscription to the **Service plan**. When the service is
deleted, so is this customer, if wsctl made it. An IP address is needed as with DirectAdmin.

With **Reseller account**, each service is a reseller instead, with the reseller plan that **Service plan** names. It gets
no website, so it needs no domain, and the product has no IP address. Only the administrator of Plesk manages resellers,
so wsctl has to sign in as the administrator, or with a key of theirs.

- Options can choose another reseller plan. Plesk gives add-on plans only to subscriptions, so wsctl makes or changes no
  reseller whose options name one.
- To suspend a reseller disables it, and to delete one removes it with all its settings. Plesk's documentation does not
  say what becomes of the reseller's customers and their subscriptions when it is suspended or deleted. Try both with a
  reseller that has a customer of no value before you sell resellers.

Staff whose role has **Server panels** go from the page of the server to Plesk with **Sign in to the
panel**, as the user that wsctl signs in as, or as the owner of its secret key, without a password. Plesk makes a session
for this, for the address from which they asked, but holds the session to that address only if **Allow IP address
changes during a single session** is switched off in its settings. The log says who signed in.

Customers go from the page of their service to Plesk through such a session of their own:

- It is one of the customer whom wsctl made for the service, or of its reseller.
- A subscription that wsctl [took over](#accounts-that-wsctl-did-not-make) has another customer, who can have more of them at
  Plesk. wsctl signs in as them only if this is their only one, as it does not know whose the others are.
- Plesk can still ask for the second step of a user who has set one up there.

> **Signing customers in was never tried with a real Plesk.** It is written from the public reference of its XML API, and
> tested against a server that answers as that says. Try it with an account of your own first.

### Virtualmin

wsctl signs in as the master administrator of Virtualmin, such as `root`, with its password, at the port of Webmin:
Virtualmin lets nobody else use its remote API. Each call runs one of Virtualmin's programs for the command line.

Each service is a top-level virtual server for the domain of the service, with the username from wsctl, the password of
the service, the email address of the customer as its contact and the name of the customer as its description. It gets
the features and the limits of the **Service plan**, which names an account plan of Virtualmin.

- Options can choose another plan, and set the disk space of the server and of its owner, the traffic, and how many
  domains, parked domains, mailboxes, forwarders and databases the owner may have. Virtualmin calls these sub-servers,
  alias servers, mailboxes, aliases and databases.
- A change gives the server the limits of its plan, and then those of its options. Its features stay as they are, as
  Virtualmin deletes what a feature holds when it is switched off.
- To suspend disables the server with the reason. To delete deletes it with its sub-servers, mailboxes and alias servers.
- What a server uses is told only where Virtualmin keeps disk quotas, and its traffic only where Virtualmin counts it.
- Virtualmin takes each line of a value for an argument of its own, so wsctl gives it no password of several lines. A
  name loses its colons, which Virtualmin does not take in a description.
- Customers go from the page of their service to Virtualmin as the owner of the server, through a link that signs them in
  once within an hour.

Virtualmin documents its programs and their options, but not the names in its answers in JSON. wsctl reads them as
Virtualmin's own code writes them. wsctl cannot sign staff in to Virtualmin: its links for that sign in as `root`, who need
not be the user of wsctl.

### Proxmox VE

Make an API token, such as `root@pam!billing`, and enter this as its name. If the token has its own permissions, it needs
those to make, change, start, stop and delete guests, on the storage as well. For [what a machine
does](#what-a-machine-does) it needs `VM.Audit`, and for the addresses of virtual machines `VM.GuestAgent.Audit`. To
[stop connections](#connections-of-a-machine) it needs `VM.Config.Network`, and `Sys.Audit` for the whole data center.
For [snapshots](#snapshots-that-customers-make) it needs `VM.Snapshot` and `VM.Snapshot.Rollback`, and for discs `VM.Config.CDROM`,
`VM.Config.Options` and `Datastore.Audit` on their storage. For the [console](#the-console-of-a-machine) it needs `VM.Console`.

- A **Container (LXC)** is made from a **Container template**, with an address from DHCP or [one of
  yours](#addresses-from-your-ranges). Its user is `root`, who also gets the SSH key of the customer.
- A **Virtual machine (QEMU)** is a full clone of a template. It keeps the disk and the network of that. With **Use
  cloud-init** it gets a user, a password and, if the customer has given one, an SSH key.
- wsctl marks each guest with the tag `wsctl-` and the ID of the service. Leave the tag there. wsctl does nothing to a
  guest that does not have it, as Proxmox gives the ID of a deleted guest to the next one.
- To suspend means to stop the guest, hard.
- To delete means to delete its disks too, and to take it off the lists of backup jobs and replication. Backups themselves
  stay.
- If making a guest fails for good, look for one that was left behind.
- To reinstall means to stop the guest and make it anew from the template, with the same ID and the same settings. A
  virtual machine is deleted and cloned again. What was on its disks is lost, and so are its snapshots.
- To go back to a snapshot brings back what was set of the guest on that day as well. wsctl then gives it the processors, the memory, the network cards with their addresses and
  the [stopped connections](#connections-of-a-machine) that it had before. Customers see only the snapshots that they have
  made, whose names begin with `wsctl-`, and none of yours. The storage has to be one that can make snapshots, and ZFS goes back only to
  the latest one.
- The **Storage of the discs** of a virtual machine is one with ISO images, all of which every customer can insert. So have one for that
  alone. Without it, nobody inserts a disc.

Staff start, shut down, restart and reinstall a guest on the page of its service. Customers can do on theirs what
**Machine actions for customers** in **Settings → Orders and services** allows. Each of these is in the log.

### Virtualizor

Make an API pair in Virtualizor under **API Credentials**, and enter its key as the **API key** and its password as the
**API password**. If you restrict the pair to some addresses, allow the one of wsctl's server. wsctl speaks to the master,
at port 4085, which has a certificate that it made itself until you give it another.

A product names the **Plan ID**, the **Operating system ID** of the template, the **Server ID** where machines are made, of
which the master is 0, and how many **IPv4 addresses** a machine gets. **CPU cores** and **Memory (MB)** count instead of
those of the plan, if they are given.

- A machine belongs to a user of Virtualizor, who signs in to its panel with the email address of the customer. wsctl
  makes the user with the first machine of a customer, with the password of that service, and all later machines of the
  customer belong to the [same user](#whose-user-it-is). Users stay when their machines are deleted.
- The host name of a machine is the domain of its service, or else the username that wsctl chose. If the answer to the
  creation of a machine gets lost, wsctl takes the machine of the user with this host name. So give the machines of one
  customer different domains.
- wsctl keeps the ID of each machine and of its user, and does nothing to a machine that has another user now. So a
  machine cannot [go to another customer](#whose-user-it-is): Virtualizor changes its user only together with settings
  that it would reset to their defaults.
- To suspend and to reactivate are those of Virtualizor, which stop a machine and keep its user from starting it.
- To shut down asks the system of the machine to end. To reinstall installs the template anew, with the password of the
  service; what was on the disk is lost.
- What a machine uses is what Virtualizor counts on its active server.
- Customers go from the page of their machine to the panel for end users of Virtualizor, as its user and at that machine.
  That panel is at port 4083 of the same host, so let wsctl and the customers through to it. Customers see all of their machines
  there, so whoever may get to one website only is not let in.

> **Signing customers in was never tried with a real Virtualizor.** Its documentation shows the call, and the program library
> that Virtualizor publishes how an administrator makes it. It is tested against a server that answers so. Try it with a machine
> of your own first.

wsctl cannot set the password of a machine later, as Virtualizor changes it only together with settings that it would
reset to their defaults, such as ACPI and the firmware. A machine keeps the plan that it was made with: when the product or an option changes, only the cores, the memory,
the disk and the traffic change with it. Virtualizor does not answer with what it made, so wsctl looks for a new machine
in the list of all machines, and tries again later if it is not there yet.

### SolusVM 1

In SolusVM, add an API user under **API Access** in **Configuration** for the IP address of wsctl's server, and enter its
ID as the **API ID** and its key as the **API key**. SolusVM lets the pair in from that address alone. wsctl speaks to the
master, at port 5656, which often has a certificate that it made itself.

A product names the **Virtualization**, the **Node** by its name or else a **Node group ID** of which SolusVM chooses a
node, the **Plan name**, the **Operating system template** by its file name without the extension, and how many **IPv4
addresses** a machine gets.

- Each service has a client of its own in SolusVM, with the username and the password of the service and the email
  address of the customer. With them, the customer signs in to the panel of SolusVM. wsctl makes the client with the
  machine and deletes it with the machine, and takes over no client of the same name with another email address.
- The host name of a machine is the domain of its service, or else the username. The root password is the one of the
  service, and a new password is that of root and of the client.
- wsctl keeps the ID of each machine and of its client, and does nothing to a machine that has another client now. If the
  answer to the creation of a machine gets lost, wsctl looks for the machine of the client on the nodes of its
  virtualization.
- To suspend and to reactivate, to shut down and to restart are those of SolusVM. To reinstall builds the machine anew
  from the template of the product; what was on the disk is lost, and SolusVM takes no password for it.
- A change of the plan changes the disk with it.

Customers go from the page of their machine to the panel of SolusVM as the client, with a key that SolusVM makes for that. It
leads to the same host and port that wsctl speaks to, so customers have to get through to it.

> **Signing customers in was never tried with a real SolusVM 1.** Its documentation has the call that makes the key, and the
> modules that SolusVM publishes for other systems show where it goes. It is tested against a server that answers so. Try it
> with a machine of your own first.

wsctl does not show what a machine uses, as SolusVM does not document the units in which it tells that.

### SolusVM 2

Make an API token of an administrator of SolusVM and enter it as the **API token**. The server is the one of SolusVM's
management, at port 443; it needs no username.

A product names the **Project ID** of a project of that administrator, in which all machines are made, and the **Plan
ID**, the **Location ID** and the **Operating system ID** of the image.

- Customers have no user in SolusVM and do not sign in there, as with what SolusVM calls prepaid billing.
- wsctl writes `wsctl-` and the ID of the service as the description of each machine, which is how it finds a machine
  that an earlier attempt made. Leave the description as it is: wsctl does nothing to a machine that does not have it.
- The host name of a machine is the domain of its service, or else the username that wsctl chose. The root password is
  the one of the service.
- To suspend and to reactivate are those of SolusVM, which stop a machine and keep it from being started.
- To shut down asks the system of the machine to end, and so does a restart. To reinstall installs the image of the
  product anew; what was on the disk is lost, and SolusVM takes no password for it.
- What a machine uses is its disk and the traffic in both directions. SolusVM does not document the units of its
  traffic limits, so wsctl shows none.

- **Snapshots** of the product says how many [snapshots](#snapshots-that-customers-make) its customers may have. The plan has to
  allow them too. Customers see those that they have made, whose names begin with `wsctl-`, and none of yours.
- Customers who may change the service name the [addresses](#the-names-of-addresses) of their machine, if the block of addresses
  has reverse DNS in SolusVM.

> **Snapshots, names of addresses and the rescue system were never tried with a real SolusVM 2.** They are written from its
> documentation, and tested against a server that answers so. Try them with a machine of your own first.

A new password of root is one that SolusVM chooses. A change of the plan
resizes the machine; SolusVM refuses to make a disk smaller. SolusVM does its work after it has answered, so a machine
may still be being made, or deleted, for a while.

### Hetzner Cloud

In the Hetzner Console, choose the project where the machines shall be, and generate a token under **API Tokens**
in **Security**. A token belongs to one project, so a server in wsctl is a project: its host name is `api.hetzner.cloud`, at port
443, and it needs no username.

A product names the **Server type**, such as `cpx22`, the **Image**, such as `ubuntu-24.04`, and the **Location**, such
as `nbg1`. It can say how many [snapshots](#snapshots-that-customers-make) a customer may have.

- Customers have no access to Hetzner, as all machines are in the project of the operator.
- wsctl gives each machine the label `wsctl-service` with the ID of its service, which is how it finds a machine that an
  earlier attempt made. Leave the label there: wsctl does nothing to a machine that does not have it.
- The name of a machine is the domain of its service, or else the username that wsctl chose. Hetzner wants it to be
  unique in the project, so give the machines of all customers different domains.
- Hetzner takes no root password. wsctl gives the machine cloud-init user data that sets the password of the service for
  `root` as it starts for the first time, and again when it is reinstalled. So the image needs cloud-init. Hetzner keeps
  the user data with the machine, and every program on the machine can read it there, so it has only a hash of the
  password. The SSH key of the customer comes in the same way, and does not appear among the keys of the project.
- A new password of root is one that Hetzner chooses. It can set it only on a machine that runs, with the QEMU guest
  agent.
- To suspend means to turn the machine off, hard, and to reactivate to turn it on. Hetzner has nothing in between.
- To shut down asks the system of the machine to end, and so does a restart. To reinstall makes the machine anew from the
  image of the product; what was on its disk is lost.
- Before that, customers can have a **snapshot** made, which is chosen at first. The machine is made anew once the snapshot is
  there, and nothing is lost if none can be made. It stands on the page **Backups** of the machine, from where the customer goes
  back to it. wsctl deletes it after as many days as **Snapshot before reinstalling, kept for** in **Settings → Orders and services**
  says, seven at first, and all of them with the machine. Hetzner bills you for each by its size, so a machine has no more than
  three. Without a number none are made. To go back to one, wsctl gives Hetzner no new user data, and the passwords of that day
  count again.
- Customers get to the screen and the keyboard of their machine on its page **Console**, such as when it does not start any more or
  its network is set up wrong. Hetzner gives an address and a password for that, which are good once and for a minute. wsctl hands
  them to the browser, which connects to `console.hetzner.cloud` itself. See
  [The console of a machine](#the-console-of-a-machine).
- To change the server type, wsctl shuts the machine down, waits until it is off, and lets Hetzner copy it to the new
  type, which starts it again. The disk grows with the type, so a type with a smaller disk is refused later.

What a machine uses is its traffic in both directions in the current billing period of Hetzner. Hetzner does not tell how
full its disk is, and the traffic that it includes is not a limit of the service, so wsctl shows none.

### OpenStack

wsctl makes machines in every cloud that speaks as OpenStack does: one of your own, one of a provider, or
Virtuozzo Hybrid Infrastructure, whose compute API is that of OpenStack.

Make an **application credential** in the project where the machines shall be, in Horizon under **Identity**, with the role `member`. Its
ID and its secret are what wsctl signs in with. A server in wsctl is such a project: its host name and its port are those of the
identity service, often port 5000, or 443 where one port has all services. wsctl asks there at which addresses the other services
are, and goes to those that are public, only by TLS. If they are in your own network and not on the host that you entered, name that network in
[`WSCTL_REACHABLE_NETWORKS`](configuration.md#where-notifications-and-plugins-may-go).

A product names the **Flavor**, the **Image** and the **Network**, each by its name or its ID. Of several images with one name, the
newest counts. Besides, it can say:

- **Disk in GB**: the machine gets a volume of this size, which is deleted with it. Without it, a machine has the disk of its
  flavor. Virtuozzo wants it, and so does every flavor without a disk. An option can only change the disk of a product that has one.
- **Network for floating IPs**: where the network of the machines has only internal addresses, each machine gets one of these, and it
  goes back with the machine.
- **Region**: needed if the cloud has several.
- **Snapshots**: how many a customer [may have](#snapshots-that-customers-make).

What wsctl does with them:

- Each machine has a tag that begins with `wsctl-service-`, and ends with the ID of its service. wsctl finds the machine by that and does nothing
  to one without it, so leave it there.
- The image needs cloud-init and Linux. cloud-init sets the password of the service for `root`, as a hash only. Without an SSH key it also
  lets `root` in by SSH with the password, which most images do not. With a key, the password counts on the screen of the
  machine only.
- A new machine gets a security group that lets everything through, as a cloud lets nothing in without one. See
  [Connections of a machine](#connections-of-a-machine).
- A new password later needs the QEMU guest agent in the machine, and a cloud that can do that. wsctl shows what the cloud says if it
  cannot.
- To suspend turns the machine off. To shut down asks its system to end, and after a while turns it off.
- To reinstall a machine with a volume needs OpenStack Zed or later. An earlier one refuses it, and the machine stays as it was.
- There are no snapshots of machines with a volume, as OpenStack would leave parts of them behind when they are deleted.
- After a change of the flavor the machine starts again. A disk can grow and never shrink.

A cloud does not tell with this what a machine uses, so wsctl shows neither traffic nor how busy it is.

This was written from the documentation of OpenStack and of Virtuozzo, and never tried with a real cloud.

### Pterodactyl

wsctl speaks to Pterodactyl 1.x and 2.0. On 2.0, enter the Client API key of a root administrator, which opens both the
Application API and the Client API. On 1.x, enter an Application API key: it makes, suspends, changes, reinstalls and
deletes servers and changes passwords, but Pterodactyl refuses it for starting, stopping and restarting a server and for
what a server uses, as those are in the Client API alone. The server needs no username; its port is the one of the web
server of the panel.

A product names the **Egg ID**, the **Docker image** and the **Startup command** of the egg, its **Variables** as a JSON
object such as `{"SERVER_JARFILE": "server.jar"}`, the **Location ID** where Pterodactyl chooses a node and free ports,
and the limits: memory, swap, disk, processor, block I/O weight, databases, additional ports and backups.

- A server belongs to the user of Pterodactyl with the email address of the customer. wsctl makes the user with the
  first server of a customer, with the password of that service, and all later servers of the customer belong to the
  [same user](#whose-user-it-is). Users stay when their servers are deleted. Pterodactyl 2.0 sends a new user a mail.
- Pterodactyl wants the name of a user in two parts. wsctl proposes them from the name of the customer, as for domains; a
  person with one name has it in both.
- Each server has the ID of its service as its external ID, which is how wsctl finds it, also when an earlier attempt
  made it. Leave the external ID as it is.
- To suspend and to reactivate are those of Pterodactyl. To shut down sends the signal that stops a server gracefully,
  and to restart one that stops it and starts it again.
- A new password is that of the user, so it is the same for all servers of the customer.
- If a server [goes to another customer](#whose-user-it-is), it gets the user of that one, and whoever the old customer has
  let in there is removed. That needs a key that opens the Client API; without one, a server with such guests stays with
  its user until you have removed them in Pterodactyl.
- What a server uses is its disk. Pterodactyl does not say for which time it counts traffic, so wsctl does not show it.

When the product or an option changes, the limits change with it; the egg, the image, the startup command and the
variables stay those that the server was made with.

### TCAdmin

wsctl speaks to TCAdmin 3. TCAdmin 2 does not document what its billing API answers, so wsctl does not speak to it.

Make the API key as an administrator of TCAdmin, and let it do no more than wsctl needs: read, create and delete users, set their
role and their password, read, create, change, control and reinstall game services, suspend, unsuspend and terminate by billing ID,
and sign users in with tokens. The server needs no username; its port is the one of the web page of TCAdmin.

A product names the **Game ID**, the **Slots**, and where the game server is made: the **Data centre ID**, in which TCAdmin
chooses one of its servers, or a **Server ID** instead. The **Variables** are a JSON object with what the game is told when it is
installed.

- A game server belongs to the user of TCAdmin with the email address of the customer. wsctl makes the user with the first game
  server of a customer, with the password of that service, and all later ones of the customer belong to the
  [same user](#whose-user-it-is). Users stay when their game servers are deleted.
- Each game server has the ID of its service as its billing ID, which is how wsctl finds it, also when an earlier attempt made it.
  Leave the billing ID as it is.
- Customers go from the page of their service to TCAdmin through a link that signs them in once, within a minute.
- To reinstall deletes the files of a game server and installs the game again.
- TCAdmin does not document in which units it counts memory, disk space and what is used of them, so wsctl sets no such limits and shows
  no use.
- It does not document either what becomes of those whom an owner has let in when a game server gets another owner. So a service
  cannot go to another customer.

This was written from the definition that TCAdmin publishes of its API, and never tried with a real TCAdmin.

### A system of your own

A system of your own needs no plugin: a product of the panel **A system of your own** has wsctl call one address of yours each time
that something is to be done for a service, and takes the answer for what came of it. So a script of a few lines can set up a
licence, a mailing list, or a machine that no panel here knows.

Add a server with the host name and the port where your system answers. Its **Path** is the rest of the address, such as
`/wsctl`, and its **Signing secret** is one that you make yourself:

```bash
echo "whsec_$(openssl rand -base64 32)"
```

A product names the **Plan**, which goes to your system as you write it. Then tick what your system can do besides: **Takes new
passwords**, **Signs customers in**, and **Tells what is used**. A program that makes products through the [API](api.md) finds what each of these is called there,
and the same for every other panel, in the answer of `GET /api/staff/panels`.

Each call is a `POST` of JSON, signed like a [webhook](notifications.md#check-the-signature), with the same headers. Check the
signature before you do anything. Each call has these fields:

| Field      | What it is                                                                                         |
| ---------- | -------------------------------------------------------------------------------------------------- |
| `action`   | What is to be done, one of those below                                                             |
| `service`  | The ID of the service. It never changes, and no other service has it                               |
| `username` | The username of the account: the one that wsctl proposes, and later the one that you answered with |
| `domain`   | The domain of the service, or `null`                                                               |
| `data`     | What you answered as `data` when the account was made                                              |

| `action`    | What is asked                                                | Fields besides                                                            |
| ----------- | ------------------------------------------------------------ | ------------------------------------------------------------------------- |
| `test`      | Whether wsctl gets through. It comes without a service       |                                                                           |
| `create`    | Make the account                                             | `plan`, `quantity`, `options`, `fields`, `sshKey`, `customer`, `password` |
| `find`      | Whether you have made the account already                    |                                                                           |
| `change`    | Make the account what was ordered now                        | `plan`, `quantity`, `options`, `fields`, `sshKey`, `customer`             |
| `suspend`   | Close the account, and keep all that is in it                | `reason`, which the customer may read                                     |
| `unsuspend` | Open it again                                                |                                                                           |
| `terminate` | Delete the account                                           |                                                                           |
| `password`  | Give it a new password, if the box is ticked                 | `password`                                                                |
| `signIn`    | Make a link that signs the customer in, if the box is ticked | `address`, the IP address of whoever asked                                |
| `usage`     | What the account uses, if the box is ticked                  |                                                                           |

`options` has what the customer chose, by the **Name at the panel** of each [option](#options-that-change-a-setting), which can be
any name here, and `fields` what they filled into the custom fields that have such a name. `customer` has `name`, `company`,
`email`, `isEmailConfirmed`, `language` and `country`.

`isEmailConfirmed` is `true` once the customer has shown that they read the mails that go to `email`. Until then it can be
[the address of somebody else](security.md#whose-an-address-is), so do not take whoever has it in your system for this customer. wsctl does not call
again when they confirm it. A [webhook](notifications.md) hears of it with the event `EmailVerified`.

**What to answer.** Any status from 200 to 299 says that it is done. The rest of the answer is JSON:

- To `create` and `find`: `username`, `password` and `ip` if they are others than wsctl sent, and as `data` whatever texts you
  want to have back with each later call. Leave out what stays as it was. To `find`, an empty answer says that there is no account.
- To `signIn`: `url`, an address that begins with `https://`. Make it good for once and for a short while.
- To `usage`: `disk`, `traffic`, `websites`, `mailboxes` or `databases`, each with `used` and `limit`, which is `null` if there is none.
  Disk space and traffic are in megabytes. What you leave out is not shown.
- To the others: nothing.

```json
{ "username": "u-1009", "ip": "203.0.113.9", "data": { "licence": "L-17" } }
```

**What goes wrong.** A status from 400 to 499 is a refusal. wsctl does not ask again by itself, and staff read the `message` of
your answer, as `{"message": "No licence is left."}`, with the failed job. If there is no answer, or one with 429 or from 500 to
599, wsctl asks again later.

- A call comes a second time if your answer to the first got lost. So look for the service first: an account that is there
  already is made, and one that is gone is deleted. Answer both as if it had just happened.
- wsctl waits a minute for an answer. If the work takes longer, begin it, and answer at once.
- wsctl follows no redirects.
- `create` and `password` have the password of the account in them, so the address has to begin with `https://`. If your system has
  a certificate of its own making, wsctl takes it once you [trust it](#panels).

### What services use

Once a day, wsctl asks each server what its running services use, and keeps the answer of each day. The page of a
service shows staff what it uses now and the most disk space and traffic of the last 30 days, and its customer each of the last twelve months. The
report **Highest usage** in **Reports** has every service that
answered in the last week, those nearest to their limits first. Without **Check servers every minute** in
**Settings → Automation**, only what follows is asked for.

What is [paid for by its use](billing.md#paying-by-use) is asked for every four hours, whatever that setting says. One of these
times is in the hour before midnight, as most panels begin to count traffic anew with the month.

- **Traffic** is what a counter shows. What it shows more than the last time was used in between. If it shows less, it has
  begun anew, and all that it shows is new. What went through between the last answer and that moment cannot be known, and
  is not billed. What a counter shows the first time is not billed either, unless wsctl has just made the account.
- **Disk space, websites, mailboxes and databases** are those of the last answer of each day.
- A server that does not answer is asked again as [any other work](operating.md#work-in-the-background) is, and then with the
  next turn. No traffic is lost by that, as its counter goes on, and a day without an answer does not count for the
  averages. An account that its panel does not tell of does not stop the others.
- If two days pass in which nobody has told what a service uses that is paid for by its use, **Operations → Status → Health** says so.
  Until an answer comes, there is nothing to invoice.

What a panel tells is in the table above, with this beside it:

- **cPanel & WHM** tells the disk space alone if its version or the package does not let the account see its other statistics.
- **Plesk** counts the traffic by itself, usually once a day, so what went through on the last day of a month can be on the
  invoice of the next one. It does not say how many websites a subscription has.
- **Hetzner Cloud** counts traffic by its own billing period, and a new one is noticed as any counter that begins anew.

For what no panel tells, a program of yours can report what it has measured, with `PUT` to `/api/staff/services/{id}/readings`. It is
kept in the same way, so report what a counter shows, and not what came since the last time.

### What a machine does

Proxmox VE, SolusVM 2, Hetzner Cloud and OpenStack tell at any time whether a machine is on and which addresses it has. Proxmox VE and
Hetzner Cloud tell how much of its processors is in use, Proxmox VE also that of the memory and of the disk of containers, and
SolusVM 2 that of the disk. The customer sees it on the
page of the service, and staff on theirs, which ask once a minute while they are open. However many people look, wsctl asks for each machine once
a minute at most, and for each server a thousand times an hour. After that, and as long as the server does not
answer, customers see what the machine has used last, without its state, and staff that the panel does not respond.

At Proxmox VE and Hetzner Cloud, the page **Usage** of the service also has what the machine did in the last hour, day, week or
month: how much of its processors was in use, what came from the network and went there, and what was read from its disk and written
to it, at Proxmox VE its memory as well. wsctl keeps none of that and asks for it when somebody looks. Proxmox VE has it for
whoever may see the guest, with `VM.Audit`.

Staff start, restart, shut down and reinstall it there, as far as that makes sense: what is off can only be started. While
the service is suspended, customers get to nothing of the machine, and staff still see it. They cannot start it then, but
they can reinstall it, such as after a break-in, before they resume the service. It is off again after that.

- The addresses of a virtual machine at Proxmox VE come from the QEMU guest agent in it. Without the agent, the page
  shows the address that staff have entered at the service. Of what the guest tells, only the network cards that Proxmox gave it count.
- An address in a network of your own, such as `10.0.0.5` or `fd00::5`, is left out: customers cannot reach it, and it says how
  your network is laid out. If you want them to know it, enter it at the service.
- Hetzner gives each machine a network of IPv6. The page names it, such as `2001:db8::/64`, as the machine chooses its
  addresses in it.
- The names to which the addresses lead back are those at Hetzner and in SolusVM 2. Proxmox VE and OpenStack do not tell them.

### The console of a machine

Customers get to the screen and the keyboard of their machine on its page **Console**, such as when it does not start any more or its
network is set up wrong. wsctl has the panel let in one browser, once and within a minute. Customers have to confirm that it is them,
each time is in the log of the account, and it is given 20 times in an hour at most. Staff who act for a customer with
[View as customer](security.md#staff-in-the-account-of-a-customer) cannot open it, and neither can a program with a key.

- At **Hetzner Cloud**, the browser connects to `console.hetzner.cloud` itself, and wsctl sees nothing of what is typed or shown.
- At **Proxmox VE**, only whoever has the token gets to the screen of a guest, and no browser may have that. The browser connects to
  wsctl, which passes on what comes from both sides, and neither looks at it nor keeps it. Your customers need no way to
  the server. The address at wsctl lets one browser in, once, so each connection is one of those 20 in an hour, and whoever reads
  the address later gets nowhere with it. Such a connection ends within a minute after the customer has signed out or the service is theirs no more, and after
  four hours in any case. The [web server in front of wsctl](installation.md#put-a-web-server-in-front) has to let WebSocket through.
  The console was never tried with a real server of Proxmox VE.
- At **OpenStack**, it goes through wsctl in the same way, as a cloud lets in no page but its own. wsctl connects to the host that the
  cloud names for its page with the screen, by TLS. It was never tried with a real cloud either.
- At **Virtualizor** and **SolusVM 1**, it is in the panel, where the customer gets by signing in from the page of the service.
- At **SolusVM 2** there is none yet: it documents a call for that, and not where a browser would connect to.

### What only one panel can do

Some panels have more that can be done, such as starting a machine in a system for repairs. Staff find it in the menu of the
service. Customers find it in theirs if **Machine actions for customers** in **Settings → Orders and services** has it: each
stands there with the name of its panel, and none is on at first. Whoever has one done confirms that it is them, staff too. Customers need the permission
**Services: control panel, passwords, mailboxes, backups**. Each time is in the log, and there are 30 in an hour at most for one service.

A password that comes of it is shown once. wsctl does not keep it.

| Panel         | What                                                                                                                                                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Proxmox VE    | **Insert a disc** of those on the **Storage of the discs** of the product, from which a virtual machine starts after its next **Restart**, and **Eject the disc**, after which it starts from its own disk again    |
| SolusVM 2     | **Start the rescue system**, which has the password of `root` that the machine has, and **Start from its disk**, after which it runs as usual again                                                                 |
| Hetzner Cloud | **Start the rescue system**, which has the disks of the machine, and shows its password of `root`. **Insert a disc** of those that Hetzner has or that it has put into your project for you, and **Eject the disc** |

### Snapshots that customers make

A product for machines of Hetzner Cloud, OpenStack, Proxmox VE or SolusVM 2 says under **Snapshots** how many its customers may have, and an
[option](#options-that-change-a-setting) can let them buy more. They make them on the page **Backups** of their machine, go back to
them, and delete them, for both of which they confirm that it is them. There is no new one while there are as many as they may have. They stay until the customer deletes
them, and all go with the machine. You pay Hetzner for each by its size, so let the price of the option cover that. At Proxmox
VE they lie on the storage of the guest, and are deleted when it is reinstalled, which the form says. SolusVM 2 does not tell
whether they outlast that, so the form says the same there.

wsctl then makes none by itself before a machine at Hetzner or OpenStack is reinstalled: the customer makes one on that page if they want to.
Without a number, customers make none, and those before a reinstallation are made and deleted as
[the settings](#hetzner-cloud) say. Nothing is deleted if the number becomes smaller.

### Connections of a machine

A machine that somebody has broken into often attacks others. On the page of its service at Hetzner Cloud, OpenStack or Proxmox VE,
staff have switches under **Network** that stop some of its connections outside of the machine, where nobody on it can
change that:

- **Outgoing connections** are those that the machine makes to others.
- **Incoming connections, port 22** are those by SSH.
- **Incoming connections, other ports** are all others, such as those to its websites.

What answers to a connection that gets through gets through as well. So with only port 22 left, the customer can still
repair the machine by SSH, while it attacks nobody and shows nobody its websites. The page of the customer says what is
blocked. The switches stay as they are when the machine is restarted or reinstalled, and while the service is suspended.
Each change is in the log.

- At **Hetzner Cloud**, wsctl makes a firewall for each mix of what gets through, seven at most in a project, and gives it
  to the machines that need it. Leave the label `wsctl-lets-through` on it. If a machine has a firewall of your own too,
  wsctl does not stop anything, as what one of several firewalls lets through gets through. Hetzner does not end connections that
  are open already, and its firewalls do not count within your private networks.
- At **OpenStack**, wsctl makes a security group for each mix, eight at most in a project, and gives it to the machines that need
  it. Leave their names and their rules. A machine with a group of your own keeps it, and has no switches that work.
- At **Proxmox VE**, the firewall of the data center has to be on. Look at its rules before you switch it on, so that you do not
  lock yourself out. wsctl then switches the firewall of the guest on, with rules before all others that have `wsctl` as
  their comment. Your own rules stay. If the guest had no firewall, everything else gets through as before.
- The other panels do not say how to do this for one machine, so there are no switches.

### A machine made anew

If **Machine actions for customers** in **Settings → Orders and services** has **Reinstall**, customers make their
machines anew themselves. They choose:

- the operating system, if the product has an [option](#options-that-change-a-setting) for it that is chosen from a
  list. They can have each value that costs the same as theirs. For any other, they change the plan first
- the SSH key that gets in from then on: one that they have at another machine, or another one, or none. Only machines
  that [can be made with a key](#panels) take one.

They say that they mean it by typing the host name of the machine. All that is on its disks is lost, and nothing of it is
kept. The service then has the new system and the new key, also if a change of its plan was ordered before that. If the
panel does not do it, the service stays what it was. Staff reinstall a machine with what it has.

Such an option sets the **Container template** or the **Virtual machine to clone** at Proxmox VE, the **Image** at
Hetzner Cloud and OpenStack, and the template or the operating system at Virtualizor and SolusVM.

### Addresses from your ranges

Hetzner, OpenStack, Virtualizor, SolusVM, Pterodactyl and TCAdmin give each machine an address themselves. Proxmox VE has none to give, so a guest asks for
one in its network by DHCP, or wsctl gives it those that you have. Enter them in **Operations → IP ranges**:

- the **Network**, such as `203.0.113.0/24` or `2001:db8:64::/64`, and its **Gateway**. The gateway can lie outside the network
- the **First address** and the **Last address**, if services are not to get all of it. Two ranges can share a network, each with
  addresses of its own: one that is in another range already is refused
- the **Reserved addresses**, which no service gets by itself. The gateway is never given out, and neither are the first and the last address of an
  IPv4 network
- the servers whose machines are in this network.

A product for Proxmox VE then says under **IPv4 addresses** and **IPv6 addresses** how many each machine gets. An
[option](#options-that-change-a-setting) or an add-on sells more with **Additional IPv4 addresses** and **Additional IPv6 addresses**.
wsctl takes the lowest address that no service has had yet, and after those the one that came back first. So whoever gets an address
has as little as possible to do with what somebody else did with it. Without a free one in a range for the server, nothing is made or changed,
and the work is in **Operations → Status → Health**. Each address belongs to one service at most, which the database itself sees to.

An address comes back when the machine is deleted, or once its service has fewer after a change. The page of a range lists who has which
address, and also who had it until when: with **Find IP address** you answer whose it was on the day that a complaint is about. On the page of a service, **Assign IP
address** gives it one by hand, also a reserved one or the one that a machine had before, and **Release** takes it away. The machine hears of both with **Apply plan again** in the menu of the service. A range can be deleted once no service has an address of it.

What to know at Proxmox VE:

- The first address of each version is on the card `net0` of the guest, and each further one on a card of its own from `net16` on, which is otherwise like the
  first. A guest has up to 17 of each version.
- A container has its addresses at once. A virtual machine hears of them from cloud-init when it starts the next time, so it needs
  **Use cloud-init**.
- With a number under **IPv4 addresses**, a guest can send only from its own addresses. wsctl makes the lists `ipfilter-net0` and so on in the
  firewall of the guest for that and switches that firewall on. It also stops what comes from another MAC address than that of its card, and nothing else. This holds only while the firewall of the data
  center is on. Without a number under **IPv4 addresses**, nothing of that is set up, as an address from DHCP would be stopped too. A guest that had one from
  DHCP gets no further with it once the product has a number, so restart it after the change.
- Each service gets single addresses, and no network of its own, also of IPv6.
- To what name an address of yours leads back is up to your DNS server. wsctl does not change that.
- The token needs `VM.Config.Network`, and `SDN.Use` for the bridge.

This was never tried with a real server of Proxmox VE.

### The names of addresses

Mail servers ask for the name to which an address leads back. At Hetzner Cloud and SolusVM 2, customers who may change the
service enter it on its page. Without a name, an address at Hetzner has that of Hetzner again, and one in SolusVM none. wsctl does not look whether the name leads to the
address, which mail servers want as well. At the other panels, customers ask you for that.

### Somebody else in the control panel

Whoever works on a website for a customer needs no password of theirs. On the page **Access** of a website at cPanel & WHM, DirectAdmin,
Plesk or Virtualmin, the customer enters an address under **Temporary access** and says for how long, from one hour to seven days.
Whoever gets the mail signs in to the control panel with its link as often as they want until then, without an account.
The page lists who was let in, until when, and how often they have signed in. **End access** ends it at once.

- It is the whole control panel of that website, as no panel opens only a part of it. What somebody sets up there, such as
  an FTP user, an SSH key or an API token, stays when the time is over. Whoever is in the panel at that moment stays in until the
  panel signs them out.
- Where a customer is one user at the panel, as at Enhance and Virtualizor, nobody else can be let in: the link would open all that the
  customer has there.
- The same is so while [links back to wsctl](#links-back-to-wsctl) sign customers in: by one of them, whoever is in the panel
  would come into the account of the customer. A link that is out already does not work as long as that is so.
- Contacts need the permission **Services: control panel, passwords, mailboxes, backups**, and what they gave ends with it. It also
  ends [with a new password](security.md#how-long-and-where), and once the service goes to another customer. Staff who are in the
  account for a customer let nobody in.
- A customer can let somebody in 20 times a day, and an address gets ten such mails a day at most. With one link, somebody signs in
  up to 30 times an hour.

The log of the account says who let whom in, and has every sign-in with a link. Entries of the list go 30 days after their end.

### The mail of a website

With cPanel, DirectAdmin, HestiaCP, ISPConfig, KeyHelp, Plesk and Virtualmin, the page of a service lists its mailboxes, with the space that each
uses and whether the panel suspended it, and what is forwarded. Customers make, change and delete both there, and say what
becomes of mail to an address that nobody has: it goes back to whoever wrote it, a mailbox gets it, or, with cPanel and
DirectAdmin, it is discarded. Everything is changed in the panel at once, and the log of the account says who did it.

- Forwards to programs, which only the panel can make, are not listed and stay as they are.
- A new mailbox gets the space that the panel gives if none is entered. When one is changed, no number means no limit.
- With the servers and ports for mail programs there is a picture that a phone reads, and a profile with which Mail on
  iPhone, iPad and Mac sets itself up. Neither holds the password.
- Whoever makes a mailbox can have these settings sent to an address. The mail is the template **Settings of a mailbox**.
  A customer can have ten of them sent in an hour, once they have [confirmed their own address](security.md#whose-an-address-is).

wsctl changes only mailboxes and forwards that the panel lists for the account of the very service, although what lets wsctl
in could change others.

| Panel       | What to know                                                                                                                                                                                                                                                                     |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DirectAdmin | wsctl asks as the user of the account, which the login key has to allow. What a mailbox uses is told only where DirectAdmin counts it, with `count_pop_usage`                                                                                                                    |
| HestiaCP    | An address that only forwards is an account there as well, with a password that nobody knows. A mailbox that is deleted goes on to forward what it forwarded                                                                                                                     |
| ISPConfig   | Mailboxes have the space that the client template allows all of them together, and nobody gets more than is left of it. A mailbox that is deleted goes on to forward what it forwarded. Mail to an address that nobody has goes to one mailbox, if the client template allows it |
| KeyHelp     | An address that only forwards is an account there as well, with a password that nobody knows, and counts as one. A mailbox that is deleted goes on to forward what it forwarded. Mail to an address that nobody has goes to one mailbox, if the hosting plan allows it           |
| Plesk       | The mail is that of the website that the subscription has for the domain of the service. A mailbox that is deleted goes on to forward what it forwarded                                                                                                                          |
| Virtualmin  | A mailbox is a user of the virtual server, and its space is the quota of that user. An alias cannot be changed there, so wsctl makes it anew, with the old targets if Virtualmin does not take the new ones                                                                      |

CyberPanel documents no calls for mail and InterWorx none for the mail that nobody gets, and Enhance does not say in which unit it counts the space of a
mailbox, so customers look after their mail there in the panel itself.

### Addresses of a website that lead on

A path of a website, such as `example.com/catalogue`, can lead browsers on to another address, or the whole website can.
Customers set that up on the page **Forwarding** of the domain, if its website runs with them on cPanel, DirectAdmin or
Virtualmin. The panel does it, so nothing has to be changed in the files of the website, and what somebody made in the panel
stands in the same list. A test field on the page says where any address goes, and by which entry.

- An entry says that the new address is for good (301) or for now (302). Browsers remember the first kind.
- What is below the path goes along: `example.com/catalogue/winter` leads to the same page below the new address. With
  cPanel and Virtualmin, an entry can also be about this path alone.
- `www.example.com` leads on in the same way.
- A path has letters from a to z, digits and `.`, `_`, `~`, `-`. The panel can do more, such as patterns, one host name
  alone, or the status 303. The list leaves these entries out, and wsctl does not touch them.
- Two entries of one path and an entry that leads back to itself are refused.
- At Virtualmin, an entry of the whole website leaves out `/.well-known`, so that Let's Encrypt can go on to renew the
  certificate.

Contacts need the permission **Services: control panel, passwords, mailboxes, backups**. InterWorx
does not document what it tells of its redirects, and the other panels document no call for paths.
[Names that the registrar leads on](#dns-records-and-email-forwarding) are in the list as well.

### The backups of a website

The page **Backups** of a service lists the backups that its panel has, each with its time, what it holds, and its size, if the
panel tells it. Customers go back to one of them themselves where a website runs on cPanel & WHM, Enhance or HestiaCP. Whoever
restores one ticks what comes back: the files, the databases or the mail. What has changed there since is lost, so a new
backup is made first, unless they switch that off.

wsctl keeps no backups. How often they are made and how long they are kept is set up in the panel.

| Panel        | Has one made on demand | Comes back in any case | Passwords of that day come back                                             | Lists                                                        | Says how often                           | Hands out                                                 |
| ------------ | ---------------------- | ---------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------- | --------------------------------------------------------- |
| cPanel & WHM | no                     | files and mail         | those of the account and the mailboxes always, those of databases with them | daily backups on the disk of the server, not those elsewhere | yes, with how many of each kind it keeps | no                                                        |
| DirectAdmin  | no                     | nothing can            | –                                                                           | those that the user has made there                           | no                                       | each of these                                             |
| Enhance      | yes                    | –                      | not known: the panel does not say so                                        | every backup of the website that came to its end             | no                                       | the website with its databases, or its mail, as it is now |
| HestiaCP     | yes                    | –                      | those of the mailboxes, with the mail                                       | every backup of the user                                     | only how many it keeps                   | no                                                        |

**Download** gives a customer a backup as a file, where the panel hands it out. It goes through wsctl piece by piece, and
nothing of it stays there. The log of the account says who has got which file, and ten files a day are the most for each
service. Enhance tells also what the files, the databases and the mail of each backup take.

While a website is suspended, its customer still sees its mailboxes and its backups, and can download what the panel hands
out. Nothing can be changed or restored until the website runs again.

If somebody else knew a password on the day of the backup, it lets them in again once that is restored. The page says which
passwords these are before anything is restored. After a break-in, customers have to choose new ones when it has ended: for
the control panel on the page **Access** of the service, and for each mailbox on the page **Mailboxes**.

- Only one thing goes on at a time for each service. The page says what, and the log of the account who ordered it and what
  came of it. If nothing has come of it after a day, wsctl gives it up and the log says so.
- If a panel keeps only so many backups and is about to drop the very one that somebody restores, no new one is made before.
- A customer can order ten backups and restorations a day for each service.
- Contacts need the permission **Services: control panel, passwords, mailboxes, backups**, as whoever restores the mail or the files of a
  website changes everything in it.
- cPanel restores an account as a whole. The token has to be that of `root`: WHM lets
  no reseller restore the backups of the server, nor see how often they are made.
- HestiaCP leaves the DNS records and the cron jobs as they are. Its access key needs all permissions, or besides those that
  wsctl uses already `v-list-user-backups`, `v-schedule-user-backup`, `v-schedule-user-restore`, `v-list-user-log` and
  `v-get-sys-timezone`.

### What takes the space of a website

The page **Usage** of a website says what takes its space, as far as its panel tells. wsctl asks the panel when somebody looks,
and keeps nothing of it. Contacts need the permission **Services: control panel, passwords, mailboxes, backups**.

| Panel        | Files, databases and mail                                    | Each database | Folders                                                             |
| ------------ | ------------------------------------------------------------ | ------------- | ------------------------------------------------------------------- |
| cPanel & WHM | from cPanel 140 on, if the package has the disk usage viewer | yes           | those of `public_html`, from cPanel 140 on                          |
| DirectAdmin  | yes                                                          | yes           | the first 40 of `public_html`, with their files and the last change |
| Enhance      | only the databases                                           | yes           | no                                                                  |
| HestiaCP     | yes                                                          | yes           | no                                                                  |
| Plesk        | yes                                                          | no            | no                                                                  |
| Virtualmin   | yes, where the server has quotas                             | yes           | no                                                                  |

InterWorx does not document in which unit it counts, so there the page has only the space of the whole website.

### The SSH keys of a website

With DirectAdmin, Enhance and HestiaCP, the page **Access** of a website lists the public SSH keys that get into it beside its
password: their names, their kinds and their fingerprints. Customers add keys of the kinds `ssh-ed25519` and `ssh-rsa`, those of
RSA from 2048 bits, up to 20 a day for a website, and remove them. The panel keeps them, and wsctl asks it when somebody looks. The
log of the account says who added or removed which key.

- The name of a key has letters without accents, digits and `. _ @ + -`, as the panels write it into a file that OpenSSH reads.
- Contacts need the permission **Services: control panel, passwords, mailboxes, backups**.
- A key opens the website until somebody removes it, also when the password is changed. Whoever got in with a
  [link](#somebody-else-in-the-control-panel) may have left one.

| Panel       | What to know                                                                                                                                                                             |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DirectAdmin | The page has the keys only if the user has SSH. wsctl asks as the user of the account, which the login key has to allow                                                                  |
| Enhance     | Only the keys that were added through Enhance are listed, and not those that somebody wrote into the file of the website                                                                 |
| HestiaCP    | The user needs a shell for SSH, but gets in by SFTP without one. HestiaCP removes keys by their name: of two with the same name, or one without a name, wsctl leaves the removing to you |

cPanel & WHM has keys as well, but documents only how to import private ones, so customers manage them in the panel. InterWorx, Plesk
and Virtualmin document nothing of the kind.

### What a website is made of

With these panels a website has the page **Tools**, on which customers look after what it is made of, without going to the
panel:

| Panel        | WordPress                                  | Databases | Accounts for FTP | Version of PHP | Tasks of cron |
| ------------ | ------------------------------------------ | --------- | ---------------- | -------------- | ------------- |
| cPanel & WHM | no                                         | yes       | yes              | yes            | yes           |
| DirectAdmin  | install, sign in                           | yes       | no               | no             | no            |
| Enhance      | install, sign in, bring the newest version | no        | yes              | yes            | no            |
| HestiaCP     | no                                         | yes       | yes              | yes            | yes           |
| ISPConfig    | no                                         | yes       | yes              | yes            | yes           |
| KeyHelp      | no                                         | yes       | yes              | yes            | yes           |
| Plesk        | no                                         | yes       | yes              | yes            | no            |

- **WordPress** is installed in a folder of the website, or as the website itself, with the name, address and password that the
  customer chooses. Its title is the domain at first. **Sign in** opens it as its administrator, without a password.
- **A new database** has a user of the same name, who may do everything in it. Deleting one deletes all that is in it, and the users
  that get into no other one.
- **An account for FTP** gets to one folder of the website, or to all of it. Deleting one leaves the files where they are.
- **PHP** is one of the versions that the panel offers this website.
- **A task** is a command that the server runs at the times that cron writes with five fields, such as `0 3 * * *` for each day at
  three. The times are those of the server.

The panel keeps all of it, and wsctl asks it when somebody looks, and does only what the panel lists for this very website. Customers
change something up to 30 times an hour for each website, and say again who they are before they do. Contacts need the permission
**Services: control panel, passwords, mailboxes, backups**. The log of the account says who made, changed, removed or entered
what. It names a task by its times, as a command can have a password in it. While a service is suspended, the page is closed.

| Panel        | What to know                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| cPanel & WHM | The feature list of the package has to allow each of these. WHM documents the WP Toolkit only for people and its own commands. Only an older interface of cPanel, which cPanel calls deprecated, has the tasks                                                                                                                                                                                                                                                                                                                              |
| DirectAdmin  | wsctl asks as the user of the account, which the login key has to allow. WordPress comes with the Pro Pack of DirectAdmin. DirectAdmin tells no newer version of WordPress, and brings none when it is asked. It does not document what it answers about accounts for FTP, versions of PHP and tasks                                                                                                                                                                                                                                        |
| Enhance      | A WordPress that somebody uploaded is listed once Enhance has found it. Enhance does not say which user gets into which database, and lets nobody add a task                                                                                                                                                                                                                                                                                                                                                                                |
| HestiaCP     | The access key needs all permissions, or besides those that wsctl uses already `v-list-databases`, `v-add-database`, `v-delete-database`, `v-change-database-password`, `v-list-web-domain`, `v-add-web-domain-ftp`, `v-delete-web-domain-ftp`, `v-change-web-domain-ftp-password`, `v-list-web-templates-backend`, `v-change-web-domain-backend-tpl`, `v-list-cron-jobs`, `v-add-cron-job` and `v-delete-cron-job`. A version of PHP is a template such as `PHP-8_3`. A command with a backslash is refused, as HestiaCP could not list it |
| ISPConfig    | Nobody makes more of these than the client template allows, or has a task run more often. A template can allow only tasks that open an address. Where it limits the space of databases, customers make them in ISPConfig, as each needs its part. The PHP of the server itself is in the list without its version                                                                                                                                                                                                                           |
| KeyHelp      | Nobody makes more of these than the hosting plan allows. The first version of PHP in the list is that of the server, which changes with the server. An account for FTP can be made once KeyHelp has set up the user, some minutes after the order                                                                                                                                                                                                                                                                                           |
| Plesk        | Names of databases and of accounts for FTP are free once on the whole server. Plesk does not tell how large a database is, and does not document what its WP Toolkit and its scheduler answer to programs. One version of PHP can be there several times, for each way in which Plesk runs it. The one inside the web server is left out, where PHP runs as the user of all websites                                                                                                                                                        |

CyberPanel, InterWorx and Virtualmin have none of it here: their customers do this in the panel. None of this was ever tried with a real panel.

### Whose user it is

At Enhance, Pterodactyl, TCAdmin and Virtualizor a customer is a user who gets into everything that is theirs. So wsctl makes sure
whose user it takes for a new service:

- wsctl notes for which customer it made a user, or took one, and it is this user from then on, whatever address
  the user or the customer has later.
- A customer for whom none is noted, and who has [shown that their address is theirs](security.md#whose-an-address-is),
  gets the user with this address, also one that wsctl did not make, or else a new one.
- If the user with this address is noted as that of another customer, whose address it was before, nothing of this
  customer goes there: the service waits in **Operations → Status → Health** and says so. Give that user another address
  at the panel, and try again.
- A customer who has not shown that the address is theirs gets no user: the service waits
  in **Operations → Status → Health** and is tried again, until the customer has opened the link in the mail with which
  wsctl asked them to confirm the address. Nobody is made with an address that may be a stranger's: they would know the
  password of a user whom the one who really has the address is taken for later. This also holds for an account
  whose address is another one than that at which its owner signs in.
- A service there that [another customer takes over](billing.md#another-customer-takes-over) goes to the user of that one,
  by the same rules, and the old customer keeps their user with all else that they have there. At TCAdmin that is not possible. It takes a moment: until it
  is done, nobody gets from wsctl into the panel or sees a password, and both sides read why on the page of the service. If the panel
  does not answer, the service waits under **Operations → Status → Health** and is tried again.
- The services of a customer at one server have one password, that of their user. Whoever gets a user for the first time finds a new
  one on the page of the service. Whoever has one already keeps the password.
- Virtualizor cannot give a machine to another user without changing it, so a machine there stays with its customer. Sell
  the new customer one of their own, and move the content.
- A service of an account whose address changes stays with the user that it has, and so does all that the customer
  orders there later. Whoever shall not get in any more has to be removed there.

### Options that change a setting

A configurable option can change what the panel is told. Its **Name at the panel** is a setting of the product, a limit
or an add-on plan, and the form offers those that the modules of its products know. The **Value at the panel** of each
choice is the value. For a quantity, the panel is told the number, without the unit that customers see: the unit has to
be the one that the panel counts in.

- **cPanel & WHM**: the package, as limits disk space, traffic, domains, subdomains, parked domains, mailboxes, mailing
  lists, databases, FTP accounts, CGI and shell, and `feature.` with the name of a feature in WHM, such as
  `feature.backup`: `1` switches it on and `0` off.
- **CyberPanel**: the package and the version of PHP. Only the package can change later.
- **DirectAdmin**: the package, and as limits disk space, traffic, domains, subdomains, parked domains, mailboxes,
  forwarders, mailing lists, autoresponders, databases, FTP accounts, anonymous FTP, CGI, PHP, shell, cron jobs, SSL,
  spam filter, DNS records and system information. Of a reseller, only the package, disk space and traffic.
- **Enhance**: the plan.
- **HestiaCP**: the package.
- **KeyHelp**: the hosting plan.
- **ISPConfig**: the client template.
- **InterWorx**: the package, and as limits disk space, traffic, secondary domains, subdomains, pointer domains,
  mailboxes, aliases, autoresponders, databases, FTP accounts, CGI, cron jobs, SSL and DNS records.
- **Plesk**: the service plan and add-on plans. Of a reseller, only the reseller plan.
- **Virtualmin**: the plan, and as limits disk space, traffic, domains, parked domains, mailboxes, forwarders and
  databases.
- **Proxmox VE**: the cores, the memory, the disk, the snapshots, the template or the machine to clone, the kind of guest, the node, the
  storage, the bridge, cloud-init and whether it starts.
- **Virtualizor**: the plan, the operating system, the server, the number of IPv4 addresses, the cores and the memory, and
  as limits disk space and traffic, in whole gigabytes.
- **SolusVM 1**: the plan name and the operating system template. The plan alone can change later.
- **SolusVM 2**: the plan, the snapshots, the location and the operating system. The first two can change later.
- **Hetzner Cloud**: the server type, the image, the location and the snapshots. The server type and the snapshots can change later.
- **OpenStack**: the flavor, the image, the region, the snapshots, and the disk if the product has one. All but the image and the region can
  change later.
- **Pterodactyl**: all of its settings but the variables. Only the limits can change later.
- **TCAdmin**: the game, the slots, the data center and the server. Only the slots can change later.
- **A system of your own**: the plan, and every other name that you give an option.

Disk space and traffic are in gigabytes; a value of `unlimited` lifts the limit. Counts are whole numbers. What can be
switched on or off is `1` or `0`. A limit from an option counts instead of the one of the package, both when the account
is made and when it changes. DirectAdmin then calls the package `custom`. An **Add-on plan** is named by its value as in
Plesk; each option can give one, and Plesk takes away those that no option gives any more.

If the customer changes an option later, only the package or plan, the limits, the features of cPanel, the add-on plans,
the cores, the memory and, for containers, the disk can change with it. Proxmox refuses to make a disk smaller.

### Add-ons that change an account

An add-on with **Change to the account of the service** does what an option does, with the same names: a **Setting at
the panel**, chosen among those that your panels know or entered under **Other setting**, and the **Value** that it has as
long as the customer has the add-on. So what used to be in a plan can be
sold apart from it. Left empty, the panel is told the quantity, and the sum if the customer has several add-ons for one
name.

For backups at cPanel, for example, take them off the feature list of the package, and add an add-on with the
setting `feature.backup`, set to `1`.

### Quantities

Where a product has several in one service, Proxmox VE multiplies cores, memory and disk by their number. The other panels
have nothing to multiply. There the quantity is on the page of the service and on the invoice, or an add-on gives it to the
panel as above.

### Accounts that wsctl did not make

wsctl reads all accounts of a server whose panel lists them, as the table above says, compares them with its services,
and [takes them over](first-steps.md#customers-you-already-have). It finds the account of a service by what the panel told it when the
account was made or taken over, else by the username, and then by the domain. A service entered by hand is found by its
username at cPanel, DirectAdmin, HestiaCP, ISPConfig and KeyHelp, and by its domain at InterWorx, Plesk and Virtualmin, but by its username
if it is a reseller at Plesk. An account found by its domain has to have the username of the service too. If it has another one, it
is somebody else’s, and wsctl leaves it alone. At Enhance, wsctl acts only on a service whose IDs there it knows, which are those of an account that
it made, took over or linked.

- Accounts that a reseller made are left out. At DirectAdmin and Plesk these are the accounts of the resellers' customers;
  at cPanel, those that a reseller owns; at InterWorx, those of every NodeWorx user but the one that wsctl signs in as; at
  Virtualmin, the servers of a reseller; at Enhance, the subscriptions of the customers of a reseller.
  With the token of a reseller, cPanel and DirectAdmin show only that reseller's accounts.
- HestiaCP has no resellers. Its administrators and the servers of a DNS cluster are users too, and are left out.
- The resellers of ISPConfig and their clients are left out.
- KeyHelp takes the hosting plan of a user and does not tell it, so these accounts need a product that is there already.
- DirectAdmin calls the package of an account whose limits were changed `custom`. wsctl takes that as no plan, so these
  accounts need a product that is there already.
- Resellers of DirectAdmin and Plesk are listed without their package or plan, as a new product made from it would make
  accounts of users. They need a product that is there already. Plesk lists its resellers if wsctl signs in as its
  administrator.
- InterWorx tells the package of an account only if NodeWorx lists that package.
- Plesk names the plan of a subscription only if it is one of the administrator's. The username is the one of its files.
- Virtualmin lists its top-level servers; their sub-servers and aliases belong to them.
- Enhance lists each subscription of a customer, with the email address of the owner of the organisation as its username
  and its first website as its domain.
- Machines of Proxmox VE, Virtualizor, SolusVM 2, Hetzner Cloud and OpenStack and servers of Pterodactyl and TCAdmin [are compared as
  well](#machines-that-wsctl-did-not-make). SolusVM 1 tells its machines only node by node, so wsctl does not read them.

**Link** is a difference too: wsctl found the account by its name alone, and the service does not keep its ID there yet, or the account
does not have the mark of the service. **Update wsctl** links the two. Enhance and the panels of machines do nothing for the service
before that.

### Services whose accounts you took to another server

Panels have tools of their own that copy accounts from one server to another: the Migrator of Plesk, the backups of DirectAdmin,
HestiaCP, InterWorx and Virtualmin, a migration between nodes of Proxmox VE or a restored backup of a machine. wsctl does not
start them, but it follows: once the accounts are at the new server, open the old one in **Operations → Servers** and choose
**Move services** in its menu.

1. Choose the new server. It has to have the same panel, and [that panel has to list its accounts](#panels).
2. wsctl asks it for its accounts, and says of each service of the old server whether its account is there: with the same domain
   and the same username. At Enhance the domain is enough, as the user there can be another one. A machine is found only by
   [its mark](#machines-that-wsctl-did-not-make), which a copy keeps.
3. Tick some or all that are ready. wsctl asks the new server once more, and then the services have that server, its name servers
   and the address of their account there, with their add-ons. If you want, customers get a mail with the new server and its
   address. Those whose domain is known to lead elsewhere get none.

A service stays where it is if another service here has the account at the new server, if several services stand for its account at
the old one, if its domain is a temporary address of the old server, or while a backup of it or a move by WHM is under way. The page says
which of these it is.

wsctl copies nothing and deletes nothing at either server, and does not suspend the old accounts. Whether the copy is complete, and
whether the domains lead to the new server, is for you to see to. What differs afterwards, such as the plan or a suspension that was not
copied, is in the **Account check** of the new server. The old accounts are in that of the old one, as accounts that only the server has,
until you delete them at the panel.

At cPanel & WHM wsctl can [move an account itself](#another-server-for-a-service), one at a time.

### Machines that wsctl did not make

wsctl does nothing to a machine without the mark of its service, so that a number that was given anew never leads to the machine of
somebody else. The mark is a tag at Proxmox VE and OpenStack, a label at Hetzner Cloud, a word in the description at SolusVM 2, the external ID at
Pterodactyl and the billing ID at TCAdmin. Taking a machine over gives it the mark, before wsctl does anything else with it, and changes nothing else: what it is
called, what it may use and who gets in stay. Tags, labels and descriptions of your own stay beside it.

- A machine is found by its mark first, also after it was restored under another number, then by the number that the service
  keeps, and then by its host name. Virtualizor has no place for a mark, so there it is the number of the machine and of its user.
- Machines of one size stand together, so that you can take over several at once. Choose a product that sets up machines at this
  panel: they say more than a size, so wsctl makes none for you. The service gets what its product says only once its plan
  changes, or with **Apply plan again**.
- Virtualizor, Pterodactyl and TCAdmin know the email address of the owner, and wsctl proposes that customer. At the others you choose
  whose it is, as nobody reads the mail of a machine.
- A machine that is off may be suspended or shut down by its customer, which Proxmox VE, Virtualizor, Hetzner Cloud and OpenStack do not tell
  apart. So only one that runs although its service is suspended is a difference.
- Templates of Proxmox VE are left out, and so is what the token may not see.
- What has the mark of a service that is not here is listed, but not taken over: another wsctl may look after it. Once you are
  sure that none does, remove the mark at the panel. A machine whose service has ended here is free without that.
- Machines of your own, such as name servers, are listed as well. **Hide** them in [what nobody has
  entered](first-steps.md#customers-you-already-have), and count them in the **Maximum accounts** of the server.

None of this was tried with a real panel.

### Where domains lead

Once a day wsctl asks for the addresses and the name servers of the domain of every hosting service that runs, and of
every domain that is registered. It compares the addresses with the address of the service, of its server and of the host
name of its server. A domain that leads elsewhere or nowhere does not reach the account: its name servers or its records of
the kinds A and AAAA are wrong, or its websites are somewhere else on purpose. wsctl also reads the certificate that the
website shows at the first of the addresses, and tells whether browsers trust it and until when it is valid. It notes as well
which servers take the mail of the domain, and asks each of its name servers whether it answers for the domain.

The page of a service and that of a domain show this to staff and to the customer. If the domain of a service leads
astray, its customer reads there what the domain should have and what was found, and has it looked at again with
**Check** after a change, without waiting for the next day. On the page of a domain, staff have **Check again** for that, and
read there where the mail goes and which name server does not answer. Mail that is somewhere else is no fault, as many
keep theirs with another provider. If your registrar keeps the records of the domain and answers for it,
**Restore records** has the domain and `www` lead to the server again, and leaves all other records alone. The last changes of the
records are below, each with the way back. A domain whose website is not here only shows
what was seen, as nothing is wrong with that. **Sales → Domains** says of every name to which server it leads and until when its
certificate is valid. **Pointing elsewhere** there has those that lead to another server than that of their hosting service. A domain
without a service of its own name is there only if it leads to none of your servers, as its website may be in another service.
Under **Certificates with problems** are those whose certificates need care. In both,
**Check all again** has all names looked at within minutes, at most once an hour. The report **Hosted domains** in **Reports** has those of all
services as a file. Only public addresses are asked, on
port 443, and name servers on port 53, and nothing is changed anywhere: the certificates themselves come from the panels, or from [those that you sell](#certificates). **Check domains every day**
in **Settings → Automation** switches the daily looks off, and the pages of services and domains then say nothing of it.

If the website of a service here shows a certificate that expires within two weeks, its customer gets a mail, **Certificate of a
website expiring**, once for each certificate. Most certificates are renewed about a month before they expire, so something keeps this one
from that, such as a record that leads astray. Websites that are elsewhere are left out, and so are certificates that browsers do not
trust anyway. Like any other mail, it is switched off or worded anew in **Settings → Email templates**.

## Registrars

A registrar is entered with **Settings → All connections → New connection**, and chosen for each extension in **Products →
Domain extensions**.

| Registrar                                                                              | Settings of its account                                                         | Environment for tests |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------- |
| Namecheap                                                                              | user and key of the API, and the public IPv4 address of your server             | an account of its own |
| NameSilo                                                                               | key of the API                                                                  | a key of its own      |
| OpenSRS                                                                                | username and key of the API                                                     | an account of its own |
| Enom                                                                                   | login ID, and a token of the API                                                | an account of its own |
| CentralNic Reseller                                                                    | login and password                                                              | an account of its own |
| Openprovider                                                                           | username and password                                                           | an account of its own |
| ResellerClub, NetEarthOne, Resell.biz, ResellerCamp, Stargate and others on LogicBoxes | reseller ID, key of the API, and the customer under whom domains are registered | a demo account        |
| EPP, for [a registry at which you are a registrar](#registries-over-epp)               | what the registry has given you                                                 | that of the registry  |

**They let in only addresses that they know.** Allow the public IPv4 address of your server there: in Namecheap's whitelist under
API Access, at the key in NameSilo's API Manager, in OpenSRS's Account Settings under IP
Access Rules, in Enom's settings for resellers (for its test environment on the page of the test
account), and in the settings for the API of a company on LogicBoxes. Openprovider and CentralNic Reseller can be told to let in no
others, and registries mostly do so.

**Namecheap takes only so many calls** with one key: 50 a minute, 700 an hour and 8000 a day. wsctl makes no more than that, whatever it
has to do. The next one waits, and fails after a minute. Another program with the same key has its calls from the same share, and wsctl does not see those.

At all of them but a registry itself wsctl looks up, registers, transfers and renews domains, changes their name servers, their contacts and the transfer
lock, [hides the registrant](billing.md#extras-of-domains), keeps DNS records, makes name servers below a domain, [lists your
domains](first-steps.md#customers-you-already-have), and, at all but CentralNic Reseller, reads [what is left
there](#what-is-left-at-a-registrar). It gets domains back from redemption at all but Enom, and reads [what they charge
you](billing.md#prices-from-a-registrar) at all but OpenSRS and Enom. Where else they differ:

| Registrar           | Transfer code            | [Another registrant](#another-registrant) | Confirmation of the registrant’s address | [Names that cost more](billing.md#names-that-cost-more) | [Names in other scripts](billing.md#names-in-other-scripts) | Also                                                                                                  |
| ------------------- | ------------------------ | ----------------------------------------- | ---------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Namecheap           | only on its own website  | at once                                   | only on its own website                  | yes, for US dollars                                     | yes                                                         |                                                                                                       |
| NameSilo            | mailed to the registrant | at once                                   | yes                                      | no                                                      | no                                                          |                                                                                                       |
| LogicBoxes          | shown in wsctl           | once both sides agree                     | yes                                      | yes                                                     | yes                                                         | proposes names, stops a transfer under way, deletes domains, hands over domains of the United Kingdom |
| OpenSRS             | shown in wsctl           | once both sides agree                     | yes                                      | only on its own website                                 | yes                                                         | proposes names, stops a transfer under way, deletes domains, hands over domains of the United Kingdom |
| Enom                | mailed to the registrant | at once                                   | only on its own website                  | yes, for US dollars and one year                        | no                                                          | stops a transfer under way                                                                            |
| CentralNic Reseller | shown in wsctl           | once both sides agree                     | yes                                      | yes, for one year                                       | yes                                                         | stops a transfer under way, deletes domains, hands over domains of the United Kingdom                 |
| Openprovider        | shown in wsctl           | at once                                   | yes                                      | yes                                                     | yes                                                         | proposes names, deletes domains, hands over domains of the United Kingdom                             |

| Registrar           | [DNS records](#dns-records-and-email-forwarding)            | Forwarding of mail             | Name servers below a domain        | [DNSSEC](#dnssec)       |
| ------------------- | ----------------------------------------------------------- | ------------------------------ | ---------------------------------- | ----------------------- |
| Namecheap           | A, AAAA, CNAME, MX, TXT, CAA, NS, redirects and frames      | yes                            | one IPv4 address each              | only on its own website |
| NameSilo            | A, AAAA, CNAME, MX, TXT, CAA                                | up to 5 targets per address    | yes                                | yes                     |
| LogicBoxes          | A, AAAA, CNAME, MX, TXT, SRV, NS                            | yes, but not of a whole domain | yes                                | only on its own website |
| OpenSRS             | A, AAAA, CNAME, MX, TXT, SRV                                | no                             | one IPv4 and one IPv6 address each | only on its own website |
| Enom                | A, AAAA, CNAME, MX, TXT, redirects and frames               | yes, but not of a whole domain | one IPv4 address each              | yes                     |
| CentralNic Reseller | A, AAAA, CNAME, MX, TXT, SRV, CAA, NS, redirects and frames | yes, but not of a whole domain | yes                                | yes                     |
| Openprovider        | A, AAAA, CNAME, MX, TXT, SRV, CAA                           | no                             | one IPv4 and one IPv6 address each | only on its own website |

Pages and [the API](api.md) offer nothing at a domain that its registrar cannot do. Namecheap, NameSilo, OpenSRS, Enom and CentralNic Reseller do not tell which domains of a list are locked. NameSilo, OpenSRS and Enom tell what is left there in US dollars. Names that cost more are not brought back from
redemption at NameSilo and LogicBoxes.

Customers tick several domains in their list to lock or unlock them, to switch their automatic renewal on or off, to give them
other name servers or another registrant, or to renew them together. Each is changed as if it were alone, one
registrar question after the other, and the page says which were not changed and why. Up to a hundred are ticked at once, and
staff do the same over the API.

- A domain that your account at the registrar has already is not ordered: it may be one of your own, or that of a
  customer who left. The order of it is in **Operations → Status → Health**. If the domain does belong to this
  customer, set its **Status** to **Active** on its page.
- You pay the registrar from your balance there, which wsctl [compares with what is coming](#what-is-left-at-a-registrar) and never
  tops up. Switch off automatic renewal there for
  domains that wsctl renews, as wsctl orders each renewal itself when it is paid. At NameSilo, wsctl registers domains
  without it.
- Registrars ask for things that not everybody has. What is missing is filled with what comes nearest: `00000` for a missing
  postcode, the city for a missing province, the only name for a missing family name.

### ResellerClub and others on LogicBoxes

Several companies sell domains through the system of LogicBoxes, and each is a registrar of its own in wsctl: ResellerClub,
NetEarthOne, Resell.biz, ResellerCamp and Stargate. Choose **LogicBoxes** for any other. Your accounts at several of them stand side by
side, and one extension can go to each.

- The **Reseller ID** stands in your profile there. **Customer ID** names the customer of that account under whom all domains are
  registered, as customers of wsctl have no account there.
- Forwarding of mail uses the free service of LogicBoxes. wsctl switches it on with the first forward. A forward of all addresses of a domain is not
  possible there, and mail only arrives with the name servers of the registrar or with its records for mail.
- A demo account is another system with domains of its own. Nothing that is registered there exists.

wsctl follows the documentation that LogicBoxes publishes for all of them, and was never tried with a real account of any.

### OpenSRS

- OpenSRS does not want its prices of names that cost more kept anywhere, so wsctl only says that such a name is one, and orders none.
- If too little is paid in or a name is taken, OpenSRS keeps the order and would carry it out later. wsctl cancels it there, and the
  failure in **Operations → Status → Health** says why. Once you have paid in, try again from there.
- Each name that is looked up is one request there, and OpenSRS may charge for more than is usual. Proposals are made below `.com`, `.net`,
  `.org`, `.info`, `.biz`, `.us` and `.mobi` only, and its environment for tests makes none and brings no domain back from redemption.
- OpenSRS does not tell for how long a record is valid. wsctl shows an hour for each.
- At some registries, such as those of `.fr`, `.au` and `.se`, another registrant is a trade, for which OpenSRS may charge.

wsctl follows the documentation of OpenSRS, and was never tried with a real account.

### Enom

- Enom registers a name that costs more for one year only, and cannot be told the price at which one that has expired is renewed.
  Do that on its website.
- Hiding the registrant is a purchase of its own there, for as many years as the domain has left, which wsctl renews with the domain.
  If Enom refuses it at the registration, the domain is registered all the same, and its page offers to switch it on. Below some
  extensions a registration takes its time: then it has to be switched on once the domain is there.
- A domain has up to 50 records, and all of them are valid for an hour. Enom has one way to send visitors on and does not say whether it
  is for good, so wsctl shows every redirect there as a temporary one.
- It forwards mail only for domains that have no MX records.
- If a registration fails at a registry that takes its time, Enom can go on telling of its order. wsctl then orders nothing again, and the
  failure in **Operations → Status → Health** says what Enom says. Have a look at the order on its website.

wsctl follows Enom's documentation, and for the form of some answers programs that others have published, and was never tried with a real account.

### CentralNic Reseller

This is what was RRPproxy. Its environment for tests, OT&E, has a password of its own.

- **Set the renewal mode of your account there to AutoExpire.** wsctl registers domains so that they end with what is paid, and orders each
  renewal itself. A domain that comes from another registrar takes the mode of the account until wsctl renews it for the first time,
  and would be renewed at your cost if nobody pays.
- Registries of some countries, such as `.de`, `.nl`, `.at`, `.ch` and `.it`, know no renewal ahead of time. A domain there is told to go on
  for one more year when its year ends. Renewals have to be there before the last day: at `.de`, `.nl` and `.eu` one day, at `.es` seven.
- Names that cost more have to be switched on in your account.
- It wants one command a second at most, so a registration takes about ten seconds, and a list of many names longer.
- Domains of `.uk` and `.com.br` cannot be deleted from here, and a domain of `.com.br` gets no other registrant. For `.es` its registry has to agree.
- It tells what you have used and what you may use, but not what is left of it, so wsctl does not compare that with what is coming.

wsctl follows the documentation of CentralNic Reseller, and for how a command is sent the program that it publishes, and was never tried with a real
account.

### Openprovider

- The user needs **API access**, which is switched on at Openprovider for each user. Registries want a contract that you sign there first.
- wsctl registers domains without automatic renewal, and switches it off at a domain that has it. Openprovider may switch it on for a
  domain of `.uk` or `.nl` that comes shortly before its end.
- A domain that expires later at the registry is shown with the day on which Openprovider wants to be paid. Many registries of countries let it be
  renewed in its last four weeks only.
- Below some extensions another registrant is a trade that costs something. That is done on its website.
- A domain of `.de` needs name servers that know it already.
- Of a record wsctl can set six times of validity, and takes the next longer one.
- What it charges you is between you and Openprovider: do not publish it.

wsctl follows the documentation of Openprovider, and was never tried with a real account.

### Registries over EPP

If you are a registrar at a registry yourself, such as that of your country, wsctl orders domains there directly, in EPP, the protocol
that most registries speak. Choose **EPP** as the kind of the new connection, one for each registry, and choose it for the extensions of that registry. What
belongs into the settings is in the papers of the registry: the server and its port, the username and the password, and mostly a certificate
with its key. If the registry wants a registrar ID that is not the username, it has a field of its own.

wsctl looks up, registers, transfers, renews and deletes domains, brings them back from redemption, changes their contacts, their name servers, the transfer
lock and the [keys for DNSSEC](#dnssec), makes name servers below a domain, and sells [names that cost more](billing.md#names-that-cost-more) where
the registry tells the price in the usual way. What a registry asks beside that is one of [your own
questions](#questions-of-your-own): its parameter is the extension with the names of its elements, such as `idn-1.0[create][table]`, and with `contact.` in front
it goes with the contact of the registrant.

- A registry keeps no DNS records and forwards no mail, so a domain needs name servers of yours. It does not hide registrants, tells neither
  its prices nor what you have left there, and lists no domains.
- Most registries renew by themselves when a domain ends. Delete a domain that nobody pays for in time.
- Registries send messages, such as about a transfer that somebody else has asked for. wsctl does not fetch them. Look at them in the
  way that the registry has for that.
- A contact that changes is made anew there, which some registries take for another registrant.
- **Letters in contacts** is how the registry takes names and addresses: in the letters a to z only, or in any.
- Try it in the environment for tests of the registry first. Most registries want to see that before they let you in.

wsctl follows the standards (RFC 5730 to 5734, 3915, 5910 and 8748), was never tried at a real registry, and registries differ.

### What is left at a registrar

Registrations and renewals are paid from what you have paid in there. Its page below **Settings → All connections** says how
much of that is left, as the registrar tells it whenever the connection is tested, which happens every day. Beside it
stands what the renewals of the next 30 days cost: those of active domains that are renewed by themselves, for as many years
as each is renewed for. If that is more than what is left, **Operations → Status → Health** says so.

Below are the domains that expire in these days with what each costs, and the extensions that go to this registrar with its
price of a year. Domains are only named to staff who may see them, and prices of extensions to staff who may see the
catalogue. Both prices are those that the registrar [told last](billing.md#prices-from-a-registrar).

### The pages of a domain

Customers find each domain under its name, such as `/domains/example.com`. The first page says until when it is
registered, what is due for it next, where it leads, and what it is set to. Once it has expired, the page says until
when it can still be renewed and what that costs in each stage. Further pages have its records and name servers, its
forwarding, its contacts, what protects it, and its transfer to another provider. Each is only there if the registrar can do
what it is for, and changes need the [permission](security.md#people-and-accounts) for that.

While a registration or a transfer is under way, there is one page, with what is done and what comes next. A [transfer code
that is missing](billing.md#domains-from-other-providers) is entered there.

Once a transfer has begun, the page names the registrar that still has the domain, as the registry told before, and the day
on which it began. Namecheap and NameSilo also tell what it waits for: their own checks, the answer to a mail, or the release
by the present registrar. For a generic extension such as `.com`, the page then names the last day on which the domain comes, as
[ICANN's rules](https://www.icann.org/en/contracted-parties/accredited-registrars/resources/domain-name-transfers/policy) give a
registrar five days to object, and the new expiry date, a year after the present one. Customers can already choose its name
servers, its registrant and its transfer lock there, and wsctl tells your registrar once the domain is there. DNS records can
only be entered then. A transfer that has begun is [stopped by staff](billing.md#domains-from-other-providers), where [the
registrar can do that](#registrars). With the others it is a matter for their support.

### What registrars know

wsctl asks the registrar about each domain once in so many hours, as **Check domains every** says, and about those
that are on their way more often: **Check domains in progress every**. A transfer takes days, and some registries
take hours or days with a registration too; customers get their mail when the domain has come. A renewal that was paid
and did not happen is ordered again with each daily work.

The page of a domain sets what wsctl knows beside what the registrar says: its status, the day on which it expires and its name
servers. What is not the same on both sides is marked. **Auto-renewal**, **Transfer lock** and DNSSEC are switches that act at
once, and **Undo** in the message below takes them back. **DNS and email**, **Name servers**, **Contacts** and **Transfer** are
pages of their own beside it, as far as the registrar can do that. **Costs** has what a renewal comes to with everything that the
domain has besides its name.

**DNS and email** has the records, who takes the mail of the domain, and what is forwarded. **Incoming email** changes the records for
it: to the mailboxes on the server of its hosting service, to the registrar, which forwards the mail, or to other servers, which you
name. Like every change of the records it waits on the page until you publish it.

**Contacts** has a list of the roles that a registry knows, who has each, and where that comes from: the registrant has all of them,
unless **Settings → Domains → Contact for all domains** names somebody. **Edit** enters another contact for one role, and
**Remove** takes that back.

**Name servers** has those below the name of the domain itself with their addresses, and how many domains of the customer use each. **Edit** gives one
other addresses.

A domain is led to a name server below the domain of another customer only once the registry knows that name server, as far as the registrar
lists them. Otherwise it could be made there below a domain whose owner was never asked. **Name server unknown to the
registry** says so: the other customer, or you on the page of that domain, adds it under **Name servers** first. Your own name
servers from the settings, extensions, products and servers need no such step, and domains at your registrar that wsctl does not know
are not looked at.

The page of a domain says which name servers it has: those that the registrar tells, or else those that were entered in
wsctl, or else those that [the daily look](#where-domains-lead) found. Whoever changes them, a customer or staff, chooses
whose they are: yours, which are those that [a new domain would get](billing.md#name-servers); those of the registrar, if it keeps records for the domain; or those of another provider, which are
entered. If the registrar answers for the domain now, the form says how many records have no effect after that, and **Check**
[compares them](#dns-records-and-email-forwarding).

If a registrar knows another expiry date, status or other name servers than wsctl, because somebody renewed the domain
elsewhere or moved it away, the record follows. **Data applied from registrars automatically** in the settings says for
which of the three it does so. The others wait for staff in **Sales → Domains → Differences at registrars**. Choose in
each line what is right, and then **Apply**: what the registrar says goes into the record, or the record stays. Name
servers that stay are written to the registrar again. An expiry date or a status cannot be written there, so wsctl only
keeps its record, and does not ask again about the same difference. What nobody has chosen stays open.

The list keeps what was decided, and staff who want **Differences at registrars** in their profile get a summary once a
day. A year that was added elsewhere has not been paid for here: the domain is billed for it as usual, and the line says
how much its next invoice comes to. **Sync** asks the registrars about all domains at once, without waiting for the next time.

If a registration or a transfer comes to nothing, **Operations → Status → Health** has an entry with the reason
that the registrar gives, and the customer of a transfer gets a mail with it. Remove the cause, such as a lock at the
previous registrar, and choose **Try again** there.

### DNSSEC

Name servers can sign what they answer, so that nobody on the way can send visitors of a domain elsewhere. That is
checked only if the registry of the domain knows the keys, and then a wrong key makes the domain unreachable. So wsctl
asks the name servers of the domain for their keys, and has the registry know just those with which they sign at that
moment. Customers switch it on under **Security** of the domain, and staff on its page. The page shows the number and
the digest of each key, which the provider of the name servers shows as well: whoever compares them knows that
nobody has come between.

- If the name servers do not sign, there is nothing to switch on. Switch signing on there first, such as in the settings
  of the DNS provider, and look at the page again.
- If the name servers change their keys, the page has both and offers **Use keys of the name servers**. Do that while they
  still sign with the old one as well, which they do for some days.
- As long as it is on, a domain is only led to name servers that sign with the same key. Otherwise switch it off first,
  and change the name servers a day later: others remember the key for that long.

### Contacts

A registry keeps four contacts of a domain: the registrant, and those who look after its administration, its technology and its
bills. The registrant is whoever has the account, unless somebody else is entered at the checkout. Customers change all
four at the domain later. What they see there is what the registry has at that moment. Under **Also for** they tick other
domains of theirs that get the same contacts. The page then says for each whether it was changed.

If you would rather look after the domains yourself, enter **Settings → Domains → Contact for all domains**. Then you
are the other three contacts of every domain that is registered or transferred from then on, and customers only see and
change the registrant. Staff can still enter someone else for a single domain.

Registries of generic domains want registrants to confirm their email address, and take a domain out of service if they do
not within 15 days. The page of a domain says so as long as it is open, and can have the mail sent once more.

#### Another registrant

A generic domain has another registrant as soon as the name, the organization or the email address of the registrant is
another one, even if it is only spelled differently. The rules of ICANN then ask the former and the new registrant whether they
agree, and let a registrar keep the domain for 60 days afterwards. The form of the contacts says so before anything is
saved: which addresses get a mail, and for how many days the domain may stay.

- **LogicBoxes**, **OpenSRS** and **CentralNic Reseller** ask both sides. Until they have agreed, the registry keeps the former registrant. The page of the domain
  says whose answer is missing, at LogicBoxes and CentralNic Reseller also until when, and can have the mails sent once more. If somebody says no or does not answer in
  time, wsctl takes the former registrant back into its record. At LogicBoxes, whoever has the domain can opt out of the lock
  in the form.
- **Namecheap** and **NameSilo** agree for both sides, as their terms say, and opt out of the lock. The new registrant is
  there at once.
- **Enom** agrees for both sides as well. Whoever has the domain can opt out of the lock in the form.
- **Openprovider** tells both sides, agrees for them, and opts out of the lock where the registry lets it.

wsctl knows from which day on another registrar can get a domain: 60 days after it was registered, after it came to you,
and after another registrant came with a lock. Until then, that day stands beside the transfer lock and where
the customer gets the transfer code. The code is given all the same, as the rules of ICANN demand. Whether the other registrar
takes the domain sooner is up to the registry.

The registries of countries have their own rules. wsctl shows no lock for their domains.

### What registries ask

Some registries want to know more than the contacts, such as the legal form of whoever has a name of `.ca` or `.uk`. wsctl [asks it
like your own fields](fields.md#what-registries-ask), as far as the registrar of the extension describes it:

| Registrar           | Extensions                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Namecheap           | `.us`, `.eu`, `.ca`, `.co.uk`, `.me.uk`, `.org.uk`, `.com.au`, `.net.au`, `.org.au`, `.es`, `.com.es`, `.nom.es`, `.org.es`, `.de`, `.fr`, `.nu` |
| NameSilo            | `.us`, `.ca`, `.eu`                                                                                                                              |
| LogicBoxes          | `.us`, `.ca`, `.com.au`, `.net.au`, `.es`, `.fr`, `.com.br`, and the terms of `.app`, `.dev`, `.page` and others                                 |
| OpenSRS             | `.us`, `.ca`, `.eu`, `.uk`, `.co.uk`, `.me.uk`, `.org.uk`, `.es`, `.fr`, `.it`                                                                   |
| Enom                | `.us`, `.ca`, `.uk`, `.co.uk`, `.me.uk`, `.org.uk`                                                                                               |
| CentralNic Reseller | `.us`, `.ca`, `.eu`, `.uk`, `.co.uk`, `.me.uk`, `.org.uk`, `.es`, `.fr`, `.it`, `.com.br`                                                        |
| Openprovider        | `.us`, `.ca`, `.eu`, `.uk`, `.co.uk`, `.me.uk`, `.org.uk`, `.es`, `.com.br`                                                                      |

- **Namecheap** takes no answers with a transfer. wsctl asks for them all the same, and tells them with the next change of the
  contacts or of the answers.
- **LogicBoxes** wants a contact of a kind of its own for `.ca`, `.com.br`, `.es`, `.eu`, `.fr`, `.nl` and `.uk`, which wsctl makes. Whether a
  registrant of `.nl` is a person or a company follows from the contact. Of the contacts of `.es`, whoever looks after the domain
  has to be a person with a number of their own.
- At **OpenSRS** and **CentralNic Reseller**, whoever looks after the administration of a domain of `.es` also looks after its technology and its bills.
- **CentralNic Reseller** and **Openprovider** register domains of `.com.au`, `.net.au` and `.org.au` only with [questions of your
  own](#questions-of-your-own), and Openprovider those of `.it` as well.
- Whoever takes a name of `.ca` agrees to version 2.0 of the agreement of its registry at NameSilo and at LogicBoxes, and to version 2.3 at
  Enom.
- The language of [a name in another script](billing.md#names-in-other-scripts) is asked for every extension, not only for these.

#### Questions of your own

Registries change what they ask, and a registrar knows more extensions than wsctl does. **Registry questions** on the page of an
extension lists what its registrar asks, and **New question** adds one of yours. Customers and staff then answer it wherever they
answer the others.

- **Type** is a line of text, a choice, a checkbox or a country. A line can have a longest length and a
  [pattern](fields.md#patterns).
- **Required** is yes, no, or depends on another answer, such as the number of a company once the legal form is one. Name the other
  question and the answers after which yours has to be answered.
- **Parameter at the registrar** is what the registrar calls it in its API. Its documentation has the names, and the values that
  it takes: those are the values of a choice, and what stands for a checkbox that is ticked or not. Without a parameter,
  the answer stays in wsctl, where staff read it at the domain.
- At LogicBoxes, a parameter that begins with `contact.` goes with the contact of the registrant, such as `contact.form` for `form`,
  and every other one with the registration. At Openprovider those that begin with `customer.` go with the contact of the registrant, and
  with `admin.` with that of whoever looks after the domain.
- **Can be changed after registration** has the registrar told of a later change, together with the contacts. Without it, the change is
  only noted in wsctl.
- A question with the key of one that the registrar asks takes its place, such as `us_purpose` with fewer choices. It needs no
  parameter, as the registrar is told of the answer as before.
- wsctl cannot know whether the registrar takes a parameter. Register a name in its environment for tests first. What it refuses is in
  **Operations → Status → Health** with its reason.

If a question is deleted, nobody is asked any more, and the answers that were given stay with their domains.

### Leaving

**Transfer** on the page of a domain has all that lets it go. At the top it says how far a transfer to another provider is, as far as
the registry tells: not started, code sent, or in progress. Below that are the lock, the code, the last transfer, and until when
a domain with a generic extension stays where it is, which is for 60 days after its registration and after each transfer.

**Send transfer code** mails somebody of the account a link that is good for as many days as you say, with which they see the
code without signing in. The mail itself never has the code. The link shows it as often as it is asked for, up to 20 times a day,
and the log says from which address. It ends with **Revoke link**, with the next link, and as soon as another customer has the
domain. Sending it needs the permission **Passwords, transfer codes and license keys**.

A domain of the United Kingdom goes to another provider without a transfer code: whoever has it hands it over to the tag of
the new one. Customers can do that by themselves, unless you switch off **Transfer to another provider by customers**.

Any other domain goes with its transfer code, which customers read on its page **Transfer** as soon as the domain is unlocked.
Where no registrar can tell the code, such as for a domain that you register by hand, the page has a button that asks for it
in a ticket.

Some registrars delete a domain before it expires. Its website and its mail stop at once, and nothing is refunded for it. At first only staff can do that, as nobody gets it back for sure. **Deletion of
domains by customers** allows it to customers as well.

### Notices of expiry

Registrars, and whoever sells for them, have to tell people before a domain of theirs expires and after it has. For
generic domains ICANN demands a notice about a month before, one about a week before, and one within 5 days after the
expiry, also if the domain is renewed automatically. So wsctl sends one 30 and one 7 days before and one 3 days after.
**Settings → Domains** draws them along the days around the expiry, with the invoice for the renewal, and says whether
they are what ICANN demands. While a renewal is unpaid, the button in them leads to paying it. In the table below each has its day and its email: change the days there, add notices before
or after the expiry, or remove some. When nobody can renew a domain any more, wsctl says that as well.

The notices go to the customer, to the contacts who get copies about domains, and to the registrant, if that is somebody
else. Each is written down with who got it and when: at the domain, and for all domains in the report **Expiry notices** in **Reports**, which you can download as a file if a registry asks for proof. There is no exception for
domains that cost nothing, as the duty has none. If you switch off one of the messages in **Settings → Email templates**,
it is not sent and not written down.

### DNS records and email forwarding

A domain that is not hosted with you needs somewhere that says where it leads. With the extra **DNS records**, customers keep
the records of their domain at your registrar, and with **Email forwarding** they have the mail for `info@` and other names
sent on. Both are on pages of their own at the domain, for staff as well.

They only have an effect while the domain uses the name servers of the registrar. If it uses others, the pages say so and
offer to switch. At Namecheap nothing can be prepared before that.

wsctl shows every record that the registrar has, and changes those of the kinds in the table. Others stay as they are.
CAA records say which authorities may issue certificates for a name. An authority issues none where it cannot read them, so wsctl
takes only what fits their rule. NS records hand a subdomain over to other name servers; those of the domain itself are changed at
the domain.
It keeps no copy: what somebody changes at the registrar itself is on the page the next time.

Staff change several records before anything goes to the registrar. A new, changed or deleted one says so in its row, with what it said
before struck through, and **Undo** takes back that one alone. **Publish** then sends all of it at once, and only what is different: a
record that somebody else has added meanwhile stays, and if one that was changed or deleted here is not there any more, nothing is
changed.

Customers and staff can take the records elsewhere, or bring them from there:

- **Export** writes a zone file, as most providers read it. Redirects and frames are only noted in it, as no other name server
  knows them. **Import** reads such a file, shows what it would add, and lists what it skips: records that cannot stand beside
  those that are there, and kinds that wsctl does not know. It deletes nothing.
- Before a domain gets other name servers, **Check** asks these for each of its records and says which are missing there or
  different. Only name servers on the internet are asked, and up to 20 times an hour for one domain.
- If the domain goes to your hosting, those are asked at once. Where its website has an account at cPanel & WHM, HestiaCP, Plesk or
  Virtualmin, **Copy missing records** puts what is missing there before the domain follows, and the log names the records. If that
  does not succeed, the domain stays where it is. What the hosting answers differently is left to it, and so is an alias (CNAME)
  where it has an address, or the reverse. Texts with quotes cannot be copied to HestiaCP and Virtualmin, nor SRV and CAA records to
  Plesk. cPanel lets an account do so only if its package has the features of the zone editor.

For customers, the page of the records has more:

- **New** and **Edit** warn at once if a record cannot stand beside another: each is there once, and an alias (CNAME) alone at
  its name. A record that the website or the mail needs is changed or deleted only after a tick or a question that says what may stop.
- **Versions** has every change. **Restore** brings back the records of that time.

**Forwarding** has the redirects and the mail forwards together, and says of any address where it goes.

#### Mail to somebody else

What a customer forwards to somebody outside the account, at a domain or at a website, waits until whoever reads there has
agreed. They get a mail with a link, on whose page they see who wants it and the mail of which addresses would come, and agree or
decline. Until then nothing goes to them. Without an answer, it is over after seven days. The lists show what waits, and it can be
taken back there like any other forward.

- Nobody is asked for targets at a domain of the account, at a website of the account whose name leads to its server, or for
  the confirmed address of whoever enters it. The name of a website alone proves nothing: anybody can order one under a domain
  that is not theirs. So with **Check domains every day** switched off, targets at domains registered elsewhere are asked.
- Whoever has agreed is not asked again for the same account, and neither is whoever gets mail from the same domain or
  website already.
- One account writes to an address once a day at most, however many forwards lead to it. Whoever has declined is left alone for
  as long. All accounts together write to it up to ten times a day, and one account has up to 20 questions open. Customers
  have to have [confirmed their own address](security.md#whose-an-address-is). A change that goes beyond any of this is refused
  before the registrar or the panel is told of it.
- What staff enter goes on at once.
- The log of the account says who was asked, and what they said.

#### Another domain for a website

**New domain** in the menu of a website looks for a name and orders it there, without the cart. The domain is registered,
comes from another registrar, or is one of the account. Whoever visits it, or `www` below it, is sent on to the website, and
mail goes on to the same names there: to each mailbox and each forward that the website has on that day. Names that it gets
later are not among them.

- Both need their extra, which the order then has with its price. Visitors are only sent on at Namecheap, at Enom and at CentralNic Reseller, as
  wsctl knows no redirects of the others.
- wsctl sets it up once the domain is there. A domain that comes from elsewhere then uses the name servers of the registrar, so
  what the old ones said of it has no effect any more. The page says so, and proposes neither for such a domain.
- If the registrar cannot send visitors on, the page says before the price that the domain will not lead to the website, and
  leads to a new ticket. Staff can then add the domain to the account at the panel.
- Of a domain of the account, the page first says which records and forwards go for that.
- If the website has ended by the day on which the domain is there, the domain stays as its registrar made it.

The activity log has every change of records with what they were before and after. Through [the API](api.md), a call can put
single records or forwards in the place of others and leaves the rest alone. If one of those that shall go is not there any
more as it was, wsctl refuses the call and changes nothing.

- **Namecheap** forwards mail only for domains that have no MX records.
- **Enom** does so too, and only for single mailboxes.
- **LogicBoxes** makes every record valid for at least two hours, Namecheap for less than 17, and Enom for one.

### Domains without a registrar

If an extension has no registrar, or wsctl cannot do what it takes, staff do it. Whether a name is free is then asked of
the registry itself: at the RDAP server that IANA lists for the extension, or at the server that you enter for it as
**Lookup server**. That is an RDAP server, or a WHOIS server together with what its answers say about a free name, such
as `No match for`. If the registry does not answer, or answers neither that the name is free nor with a record of it,
the name is shown as one that staff check, and the order is taken all the same.

Other names are proposed for such an extension too, as long as its registry tells which ones are free.

wsctl reaches these servers only at addresses on the internet. A name that leads into your own network is not asked, nor
an address that a server redirects to there.

When such a domain is paid, wsctl writes what is to be done into the **To-do list** of **Workbench → To do**, and who chooses **Manual
domain work** in their profile gets a mail. Register the domain, then press **Registered** on the page of the to-do or of the
domain, and enter the day on which it expires, as the registrar states it. The domain is active then, its customer gets the usual
mail, and the to-do is done. For a transfer the button is **Transferred**, and for a renewal **Renewed**. Such a to-do can neither be
ticked nor deleted before, since the customer has paid for it. If the domain cannot be had, cancel it, and the to-do ends too.

If somebody outside does this for you, such as a registry or a partner whose system no program can ask, enter their address as **Orders
by email to** on the page of the extension. They get a mail for each domain that is to be registered, transferred or renewed, in
the language of your company, with everything that is needed: the name, the years, the contacts with their addresses, the name
servers, and the [answers to your questions](#questions-of-your-own). Only the mail says for whom the domain is. The page behind its
link has the name, the years and the day, and the code of a transfer for whoever asks for it there. The activity log says who has
read the code.

On that page they also say what came of the order. **Completed**, with the day on which the
domain expires, does the same as your own press of **Registered**. wsctl takes their word for a day that is about what you have
ordered: up to a month later, and for a transfer a year more, as the domain brings along what was paid for it elsewhere. If it
really expires later than that, enter the day yourself. **Not possible**, with the reason, puts the order among the
[failed jobs](operating.md#work-in-the-background), and the staff are told.

Until then the page of the domain says who has the order and since when, and the to-do is in the list without a mail about it. It is due after three days, so that an order that nobody has answered
stands out there. The link works for 14 days, and no longer than its recipient is the one who gets the orders of the extension. It is over as well once you have done the
work yourself, and **Send order again** makes a new one in its place. Changes of the registrant and the name servers stay with
the staff.

What a registrar has refused is in the same list, as somebody has to look after it in any case.

Customers can change the registrant and the name servers of such a domain as well. wsctl notes what they want, and the
entry that staff get is for them to have it done.

## Certificates

Most panels get certificates for their websites by themselves, at no cost. For whoever wants one of a certain authority, or one
that names a company, you can sell those of a supplier. wsctl orders it, has the customer prove that the names are theirs,
installs it at a panel, and sees to the next one before it ends, without a person.

### Selling them

1. Enter the supplier with **Settings → All connections → New connection**, and choose **Test**.
2. Make a product, and choose **Certificate, ordered from** the supplier under **Panel** and then the certificate. wsctl reads there
   what the supplier sells: what the authority looks into, for how many months it can be bought, and how many names it has.
3. Give the product its prices. If a certificate can have more names than come with it, the **quantity** of the product is the
   number of names. What they cost you is in the list of your supplier, and wsctl does not know it.

A service is one certificate. It is active once it is paid, and its customer gets the mail **Names needed for a certificate**.
On the page **Certificate** of the service they say:

- for which **names** it is. The domain of the service and the same with `www` are proposed.
- where the **private key** is. wsctl makes one, or they paste a certificate request (CSR) from the server on which it is. Then
  the key never leaves that server, and wsctl can install nothing. A request is refused if anything in it is no host name, such as an IP
  address or the name of a company where that of the domain belongs, as the authority reads all of it.
- how they **prove** that the names are theirs: with a DNS record, with a file on the website, or with a mail to one of `admin`,
  `administrator`, `hostmaster`, `postmaster` and `webmaster` at the domain. The page then shows what has to be where, each part with a
  button that copies it. If a name is in a zone that wsctl keeps at a registrar, it enters the records itself. A name that
  begins with `*.` cannot be proven with a file.
- who the **applicant** is, which is the account if its address and its phone number are there. An authority that looks into a
  company calls or writes to this one.
- at which website it is **installed**, if they have hosting with you at cPanel & WHM, DirectAdmin or Plesk.

wsctl looks whether the certificate is there, every few minutes at first and every three hours after a day, and **Check now** has the authority look at once. Then the customer
gets the mail **Certificate issued** and can download it. They see the key as well if wsctl made it, and the log says who has seen it. Only
customers order certificates and see their keys. Staff see on the page of the service how far it is, what the supplier calls the order
and what it has said.

### The next one

No certificate is valid for a year anymore, so one that is paid for a year is issued several times. wsctl begins 30 days before
the end, or after two thirds of its time if that is later. As long as the order at the supplier lasts, that costs nothing. After that wsctl buys another
one, but only for a service that is paid beyond it. It buys for as many months as the service is paid at once, or for the fewest
that the supplier sells. A product that is paid once gets what one order brings, and no other.

Each has a key of its own, unless the customer has pasted a request, which is used again. If the supplier wants another proof, the
customer gets a mail for what wsctl cannot enter itself. A certificate that is refused is tried again a week later.

If a call fails, or a panel refuses the certificate, that is in **Operations → Status → Health** like all that other systems
did not do, and wsctl tries again. When a service ends, its certificate stays valid until its last day. An order that has brought none yet
is cancelled at the supplier, and nothing is revoked.

### Where they are installed

| Panel       | How                                                                                                                                                                         | The automatic certificates of the panel                                                                                                                         |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| cPanel      | As `install_ssl` of the user, whose package needs the feature `sslinstall`. Certificates and keys are called `wsctl`, the domain and the time, and those before are deleted | AutoSSL leaves it alone until it has ended, unless it is told to replace certificates that are about to                                                         |
| DirectAdmin | As the certificate of the domain, as the user of the account, which the login key has to allow                                                                              | Switched off for the name, and on again once no bought one follows there. If they are on for the domain, DirectAdmin then deletes the last one and gets its own |
| Plesk       | As `wsctl` and the domain among the certificates of the subscription                                                                                                        | SSL It! replaces it only after it has ended, with **Keep websites secured**                                                                                     |

Only the website of the service itself shows the certificate. What else is at its account, such as a subdomain or a further domain, keeps what it has,
also if its name is in there. Enhance, HestiaCP, InterWorx and Virtualmin have no part in this. Customers install it there by hand.

### GoGetSSL

[GoGetSSL](https://www.gogetssl.com) sells certificates of Sectigo, DigiCert, GeoTrust, Thawte, RapidSSL and its own. Enter the
**Username** of its client area and the **API password**, which you make there under Reseller Modules › API settings. It is another
one than that of the account.

- Names beyond those that come with a certificate cost you more there, so give the product a price for each.
- One that is called a wildcard takes only names with `*.`. Where wildcards cost more than the other names of a certificate, wsctl sells it
  without them, as a service has one price for each name.
- If the balance does not cover an order, it waits at GoGetSSL until you pay it there. wsctl does not order it again.
- wsctl writes `wsctl` and an ID of its own as the title of the technical contact. If the answer to an order is lost, it finds the order by
  that and buys nothing twice, so leave the title as it is.
- An order that is cancelled is looked at by GoGetSSL within 48 hours.
- A CAA record can forbid an authority to issue certificates for a domain. Once it is changed, **Check now** has GoGetSSL look again.
- Your customers have to accept the terms of the authority whose certificate they buy. Link to them in your own terms.

wsctl follows the documentation of GoGetSSL, and was never tried with a real account. The same is true of installing at the three panels.

Another supplier can be [added with a plugin](plugins.md#a-supplier-of-certificates).

## Payment providers

They are in **Settings → Payment providers**, and how customers see them is in [Payment
methods](billing.md#how-customers-see-the-ways-to-pay). Switching one off ends new payments only. What was paid before
still arrives, and can be paid back.

| What it can do        | Stripe                                                        | PayPal               | Mollie                                              | Authorize.net                                | GoCardless                                | Bank transfer    |
| --------------------- | ------------------------------------------------------------- | -------------------- | --------------------------------------------------- | -------------------------------------------- | ----------------------------------------- | ---------------- |
| Pay an invoice        | in a form of Stripe, also at the checkout, or on a page of it | on a page of PayPal  | on a page of Mollie                                 | on a page of Authorize.net                   | by debit, after a mandate on a page of it | to your account  |
| Keep a payment method | cards and bank accounts, also without paying                  | the PayPal account   | what the first payment leaves, cards without paying | cards and bank accounts, also without paying | the mandate, also without paying          | no               |
| Pay back from wsctl   | yes                                                           | yes                  | yes                                                 | cards                                        | yes, once you allow refunds there         | no, only note it |
| Tell its balance      | yes                                                           | if the app may       | no                                                  | no                                           | no                                        | no               |
| Look up a payment     | yes                                                           | yes                  | yes                                                 | yes                                          | yes                                       | no               |
| Test environment      | keys of the test mode                                         | **Test environment** | an API key of the test mode                         | **Test environment**                         | **Test environment**                      |                  |

| What it can do        | Adyen                                         | Square                | Razorpay                                    | BTCPay Server                |
| --------------------- | --------------------------------------------- | --------------------- | ------------------------------------------- | ---------------------------- |
| Pay an invoice        | on a page of Adyen                            | on a page of Square   | on a page of Razorpay                       | on a page of your own server |
| Keep a payment method | cards and bank accounts, cards without paying | cards, with a payment | a mandate for a card or UPI, with a payment | no                           |
| Pay back from wsctl   | yes                                           | yes, for one year     | yes, for six months                         | no, only note it             |
| Tell its balance      | no                                            | no                    | no                                          | no                           |
| Look up a payment     | no                                            | yes                   | yes                                         | yes                          |
| Test environment      | without **Prefix of the live addresses**      | **Test environment**  | a key that begins with `rzp_test_`          | a server in a test network   |

wsctl never sees the number of a card. It books a payment only when the provider has confirmed it: by a signed
notification, or because wsctl asked. What cannot be booked although the money has moved, for example because it is in
another currency, is in **Operations → Status → Health**, and the staff get a mail. It stays there until somebody
has decided: **Try again** books it once the cause is gone, and **Dismiss** leaves it out of the books. The invoice that
was paid waits meanwhile. Nobody is reminded of it, or charged for it again.

A provider that takes only some currencies says which in its form once it is set up, and can be switched on only once one
of them is among yours. Customers see it for an invoice in another currency only if its way of payment converts to one that it takes.
When a provider tells later that a refund failed, the history of the account says so once, with the provider's reason, and
the staff get a mail. What was booked for the refund stays, and staff settle it.

### Stripe

1. In the Stripe Dashboard under Developers › API keys, create a key with custom permissions, as [listed below](#permissions-at-stripe).
   Stripe calls it a restricted key, or a secret key with permissions of its own. Enter it as **Restricted key**. It begins with
   `rk_`, and one of the test mode with `rk_test_`. wsctl takes none that begins with `sk_`, which can do everything in your account.
   Stripe does not allow programs such as wsctl to ask for one.
2. Enter the **Publishable key** of the same mode, which begins with `pk_`.
3. Leave the **Webhook signing secret** empty. When you save, wsctl creates a webhook endpoint in Stripe and keeps its secret.
   An endpoint that is there already for the same address is deleted, as Stripe tells its secret only once.
4. Decide whether to **Keep payment methods for renewals**, and switch on **Offer to customers**.

Stripe only takes an address that it can reach from outside, and the key has to be allowed to write webhook endpoints.
Otherwise create one there by hand, with the address `https://my.example.com/api/gateways/stripe/notifications` and your own
`WSCTL_URL` in front, and enter its secret, which begins with `whsec_`. The form shows the address and these events:

```text
checkout.session.completed
checkout.session.async_payment_succeeded
checkout.session.async_payment_failed
payment_intent.processing
payment_intent.succeeded
payment_intent.payment_failed
charge.refunded
refund.created
refund.updated
refund.failed
setup_intent.succeeded
payment_method.automatically_updated
mandate.updated
charge.dispute.created
charge.dispute.updated
charge.dispute.closed
charge.dispute.funds_withdrawn
charge.dispute.funds_reinstated
```

Customers can pay by whatever you have switched on in Stripe and Stripe offers for the amount and their country, not only by
card. With a publishable key, they pay in a form of Stripe on the page of the invoice, and keep a card or bank account there
as well. Whoever orders finds the same form at the checkout: Stripe looks at what they typed before anything is ordered, and
takes the money as soon as the order is placed. If that does not work out, the order stands all the same and is paid on its
page. Without a publishable key, they go to a page of Stripe. Staff who add a payment method for a customer always go to a
page of Stripe, since the pages for staff load nothing from other makers.

A kept payment method that wsctl or staff charge is charged as one whose holder is not there to confirm it (`off_session`).
One that the customer pays an invoice with on its page is charged as theirs. If their bank wants them to confirm it, the
payment is declined, as the pages of wsctl cannot ask them to, and they pay in the form or on the page of Stripe instead.

The form is Stripe's own: its fields are frames of Stripe, and what is typed in them goes to Stripe alone. The pages for
customers let in the addresses of Stripe for it only while a publishable key is entered. Stripe documents that its page
(Checkout) as well as its form (Elements) qualify for the shortest self-assessment of the card industry, SAQ A, in
its [guide to PCI compliance](https://stripe.com/guides/pci-compliance). Which questionnaire you fill in is still yours
and your bank's to decide.

At the checkout, Stripe can be told only for all ways to pay at once that they are to be kept. As soon as somebody chooses to
save theirs there, the form therefore offers only what can be charged again.

The clock of your server has to be right: a notification that is more than five minutes old is turned away.

#### Permissions at Stripe

No payment works without these:

| Permission          | Access | What wsctl does with it                                                    |
| ------------------- | ------ | -------------------------------------------------------------------------- |
| Checkout Sessions   | Write  | Sends customers to the page of Stripe                                      |
| Payment Intents     | Write  | Has customers pay in the form, charges what is kept, looks up each payment |
| Charges and Refunds | Write  | Reads what a payment cost, and refunds it                                  |
| Payment Methods     | Write  | Reads what was paid with, changes and removes what is kept                 |
| Balance             | Read   | Reads the fee of each payment, and what Stripe holds                       |

These are for what stands beside them, and only that is missing without them:

| Permission                    | Access | What wsctl does with it                                                                                 |
| ----------------------------- | ------ | ------------------------------------------------------------------------------------------------------- |
| Customers                     | Write  | Keeps payment methods, each for its customer. No payment works without it while you keep them           |
| Setup Intents                 | Write  | Keeps one without a payment                                                                             |
| Mandates                      | Read   | Removes a bank account whose mandate has ended                                                          |
| Payment Method Configurations | Read   | Lets staff choose [which kinds of payment method](billing.md#kept-payment-methods) a customer may leave |
| Payment Disputes              | Write  | Shows disputes, answers them and gives them up. Also needed to look up a payment by its reference       |
| Files                         | Write  | Sends files with an answer                                                                              |
| Payouts                       | Read   | Knows [what Stripe sends to your bank](billing.md#transfers-that-your-bank-tells-of)                    |
| Balance Transaction Sources   | Read   | Tells which payments are in a payout or [still on their way](#what-the-providers-hold)                  |
| Balance Settings              | Read   | Tells the day of the next payout                                                                        |
| Accounts                      | Read   | Tells whose account it is, so that nobody puts a key of another one in place of yours                   |
| Webhook Endpoints             | Write  | Creates the webhook endpoint. Take it away afterwards if you like                                       |

For [Stripe Tax](#tax-services), a key needs **Tax Settings, Registrations** to read, and **Tax Calculations, Transactions** to write. It
can be the same key, or better one of its own.

**Test** asks for what every payment needs and, if payment methods are kept, for customers and setup intents. It changes nothing, so it cannot
know whether the key may write. What a key may not do is in **Operations → Logs → Module calls** with the name of the
permission that is missing, as Stripe says it. You can change the permissions of a key at Stripe at any time.

> **Nobody has tried this list with a real key.** It is made from Stripe's [list of what each permission
> allows](https://docs.stripe.com/keys/permissions-reference). That does not say what the account itself is read with, which should be **Accounts**.

#### Bank debits

SEPA Direct Debit and ACH Direct Debit come with Stripe once you switch them on there; the form of Stripe shows the mandate
and keeps the consent. Such a payment takes some days, during which the invoice shows **Payment under way**. If the bank
refuses it, the invoice is unpaid again and the customer gets a mail. Stripe tells of a debit that fails after it was paid,
and of one that the customer takes back at their bank, as a dispute that is lost at once, which [takes the payment
back](billing.md#disputes-and-payments-taken-back). When a mandate ends, the bank account is removed from the kept
payment methods, here and at Stripe.

### PayPal

1. In PayPal's developer dashboard, create an app and enter its **Client ID** and **Secret**.
2. Leave the **Webhook ID** empty. When you save, wsctl creates a webhook in that app and keeps its ID. One that is there
   already for the same address is used, with the events that it lacks.
3. Decide whether to **Keep payment methods for renewals**, and switch on **Offer to customers**.

To create the webhook by hand, give it the address `https://my.example.com/api/gateways/paypal/notifications` and the events
`PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.PENDING`, `PAYMENT.CAPTURE.DENIED`, `PAYMENT.CAPTURE.DECLINED`,
`PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.REFUND.FAILED`, `CUSTOMER.DISPUTE.CREATED`, `CUSTOMER.DISPUTE.UPDATED` and
`CUSTOMER.DISPUTE.RESOLVED`, and enter its ID.

Where customers choose PayPal, wsctl writes "Powered by PayPal" and that they need an account there unless PayPal lets them
pay as a guest. The terms of PayPal want both from whoever does not use its own button, so they stay when you give PayPal
another name in wsctl.

PayPal takes the money only when the customer comes back to wsctl. Who closes the window before that has not paid.

To keep PayPal accounts, PayPal has to let you first. In your business account, under Account Settings and Payment
Preferences, apply to save PayPal and Venmo payment methods. In the developer dashboard, Vault has to be among the
options of the app, and for live payments PayPal has to set up your account for billing agreements. wsctl tries it when you
save, and says so if PayPal does not let the app keep payment methods yet.

A customer then approves their account on a page of PayPal, from their page of payment methods, and PayPal keeps it for
you. wsctl charges it as you, the operator, for renewals and when staff charge it. When the customer pays an invoice
with it on its page, PayPal is told that the customer started the payment. PayPal wants data about the device of a
customer who is there, which its scripts collect in the page; the pages of wsctl do not let them in, so PayPal may
decline such a payment, and the customer then pays on a page of PayPal. wsctl does not keep cards at PayPal: its form
for cards needs scripts in the page as well.

PayPal refuses an invoice number that it has seen before. Two installations on one account, or an installation that was set
up anew, need different formats for their invoice numbers. It takes Hungarian forints, Japanese yen and Taiwan dollars in whole
units only.

### Mollie

1. In the Mollie Dashboard under Developers › API keys, copy the key and enter it as **API key**. One of the test mode,
   which begins with `test_`, makes payments that are only tried. Mollie tests in euros only.
2. Decide whether to **Keep payment methods for renewals**, and switch on **Offer to customers**.

There is no webhook to create: with each payment, wsctl tells Mollie to report to
`https://my.example.com/api/gateways/mollie/notifications`, with your own `WSCTL_URL` in front. Mollie has to reach that
address from outside, so it cannot be `localhost`. Mollie signs nothing that it sends: a notification only names a payment,
and wsctl asks Mollie how it stands.

Customers pay on a page of Mollie, in any way that you have switched on there for the currency and the amount. They mostly
come back before Mollie has told wsctl, so the invoice says that the payment is on its way until it arrives, which takes
seconds. A bank transfer at Mollie takes days, in which the invoice shows **Payment under way**. Mollie tells an API key no
fee for each payment, so payments are booked without one. wsctl does not capture what Mollie only authorizes, as for ways to
pay later: switch those off at Mollie, or their payments stay under way.

With **Keep payment methods for renewals**, every payment is the first of a series. Mollie then offers only the ways to
pay that it can charge again: cards, PayPal, and bank payments such as iDEAL that leave a mandate for SEPA Direct Debit,
if that is switched on at Mollie as well. Renewals and invoices that staff wrote are charged from the mandate as
recurring payments, and staff can charge it as well. Mollie charges a mandate only without the customer, so a customer
who pays an invoice by hand does so on a page of Mollie. A card can also be added without paying: Mollie checks it with
a payment of nothing. Each kept payment method has a customer of its own at Mollie, and its mandate is revoked when it
is removed.

A refund is booked when Mollie has paid it, some hours after it was asked for. A chargeback cannot be answered through
Mollie: it takes the payment back as a lost [dispute](billing.md#disputes-and-payments-taken-back), which is **Won** if
Mollie reverses it, and then the payment is back. Mollie tells balances only to an access token of an organization, not
to an API key, so **Billing → Credit and corrections → Payment providers** does not show them.

The card numbers are typed into the page of Mollie alone. Mollie does not name a self-assessment of the card industry for its
page. One to which customers are sent, as here, is what the shortest one, SAQ A, is made for; which one you fill in is still
yours and your bank's to decide.

### Authorize.net

1. In the Merchant Interface under Account › Settings › API Credentials and Keys, copy the **API login ID**, create a new
   **Transaction key**, and enter both. A sandbox account has credentials of its own, and works with **Test environment**
   switched on.
2. Choose the **Currency** of the account. Authorize.net takes one currency for each account, so invoices in another one
   are paid this way only if it [converts them](billing.md#payments-in-another-currency).
3. On the same page, create a **Signature Key**: Authorize.net sends no notifications without one, though wsctl does not
   use it. Then, in the Webhooks section of the Merchant Interface, add a webhook with the address
   `https://my.example.com/api/gateways/authorizenet/notifications`, with your own `WSCTL_URL` in front, and these events,
   which the form shows as well:

   ```text
   net.authorize.payment.authcapture.created
   net.authorize.payment.refund.created
   net.authorize.payment.void.created
   net.authorize.payment.fraud.held
   net.authorize.payment.fraud.approved
   net.authorize.payment.fraud.declined
   net.authorize.customer.deleted
   net.authorize.customer.paymentProfile.created
   net.authorize.customer.paymentProfile.updated
   net.authorize.customer.paymentProfile.deleted
   ```

A notification only names what has changed, and wsctl asks Authorize.net how it stands, so one that somebody else sends
tells nothing.

Customers pay by card, or from a bank account if eCheck is on for your account, on a page of Authorize.net. A short page
of wsctl hands them on, as Authorize.net wants its page asked for with a form; it holds for a quarter of an hour, as long
as the form does. After paying they see a receipt there, and **Continue** brings them back. The payment arrives with its
notification, mostly within seconds. One that your fraud filters hold is under way until you approve or decline it in the
Merchant Interface. Authorize.net tells no fee for each payment, so payments are booked without one.

With **Keep payment methods for renewals**, each customer has a profile at Authorize.net, its page offers to save what
they pay with, and renewals are charged from it as recurring payments. Each charge says who started it, as its guide to
stored payment methods asks: a renewal is recurring, an invoice that staff wrote and a charge by staff are started by
you without a schedule, and an invoice that the customer pays with it on its page is started by the customer. Customers
can also add a card or a bank account on a page of their profile without paying. A kept payment method is deleted from
the profile when it is removed in wsctl, and removed from wsctl when it is deleted at Authorize.net.

A card payment is paid back from wsctl once Authorize.net has settled it, which it does once a day. Until then it can
only be paid back as a whole, which voids it. A payment from a bank account is paid back in the Merchant Interface, and
booked when Authorize.net tells. Its API tells nothing of chargebacks, nor of bank payments that come back: book those
out with **Reverse payment** on the page of the payment, as described under [refunds](billing.md#refunds). It
tells no balances either, so **Billing → Credit and corrections → Payment providers** does not show them.

The numbers of cards and bank accounts are typed into the pages of Authorize.net alone. Authorize.net documents both, the
one for paying (Accept Hosted) and the one for saving payment methods (Accept Customer), as keeping you at the shortest
self-assessment of the card industry, SAQ A.

### GoCardless

1. In GoCardless, create an access token with read and write access, and enter it as **Access token**. One of the sandbox
   works with **Test environment** switched on.
2. Create a webhook endpoint there with the address `https://my.example.com/api/gateways/gocardless/notifications`, with
   your own `WSCTL_URL` in front, and enter its secret as **Webhook signing secret**. GoCardless sends all of its events
   there, so there are none to choose.
3. To pay back from wsctl, allow refunds in the dashboard of GoCardless, where they are off until you do.

Customers give a mandate for direct debits on a page of GoCardless, where they also enter their bank details, and come
back. wsctl then collects the invoice from it, which takes some days, in which the invoice shows **Payment under way**.
The mandate is kept as a payment method, and renewals are collected from it as from a kept card. GoCardless does not ask
who started a debit. GoCardless collects Australian, Canadian and US dollars, Danish and Swedish kronor, euros, pounds
and New Zealand dollars; customers choose the way of debit where their bank and the currency allow more than one.

A debit that the bank refuses is unpaid again, and the customer gets a mail. One that fails after GoCardless said it had
arrived, and one that the customer takes back at their bank, take the payment back as a lost
[dispute](billing.md#disputes-and-payments-taken-back), which nobody can answer. If the bank cancels such a chargeback
later, the dispute is **Won**, and the payment is back. A mandate that the customer cancels at their bank is
removed from the kept payment methods. A refund is booked when GoCardless has paid it.

### SEPA debits through your own bank

A plugin that comes with wsctl collects euros from bank accounts without a payment provider in between: wsctl keeps the
mandates and writes the file, and your bank does the rest. You need an account at a bank within SEPA that takes files of
debits (SEPA Core, pain.008.001.08), and a creditor identifier, which the central bank of your country gives you.

1. In **Settings → Payment providers**, choose **New connection** and then **SEPA direct debit**. Enter your name as the bank
   has it, the creditor identifier and the IBAN on which the money is to arrive, and the BIC only if your bank wants it.
2. Choose under **Notice in days** how long before each debit customers hear of it, from 1 to 14. The words of the mandate say
   this number. Without an agreement it would be 14.

Who pays with it gives a mandate first, on a page of wsctl: the name of the account holder and the IBAN, and their address if
one of the two banks is outside the European Economic Area, as in Switzerland or the United Kingdom. They read the words
that the European Payments Council has for it, in their language. wsctl keeps these words with the moment and the IP address, in
case a bank asks for the mandate, and the account number encrypted. The mandate is a [kept payment
method](billing.md#kept-payment-methods) from then on, and renewals are taken with it. If you change the creditor
identifier, all mandates are over, and customers give new ones.

What becomes of the debits, and what you do about them, is in [Debits through your own
bank](billing.md#debits-through-your-own-bank).

wsctl takes a debit only in euros, and only with mandates that were given on its page, none on paper. It does not read the
report of your bank about a file that it refused (pain.002): the bank shows you what was wrong with it. Paying back is a
transfer that you make and [note](billing.md#refunds) in wsctl.

### Adyen

Customers pay on a page of Adyen, in any way that is switched on for your merchant account. wsctl has never been tried with the
real service, so try it with a test account first.

1. Enter the **Merchant account** by its code, and not that of the company, and an **API key**, which you make in the Customer Area
   under Developers › API credentials. Without the **Prefix of the live addresses** payments are only tried. You find it in the live
   Customer Area under Developers › API URLs, and the two environments have keys of their own.
2. Give the key the role for Checkout web services. To keep payment methods it also needs _Merchant Recurring_ and _API tokenise
   payment details_, to give up a dispute _API dispute management_, to look whether payments are captured _Management API—Account
   read_, and to make the webhook _Management API—Webhooks read and write_.
3. Leave the **HMAC key of the webhook** empty, and wsctl makes the webhook as you save. It deletes others that lead to the same address.
4. Make a theme at Adyen under **Payment link themes**, and set it as the default. Adyen shows its page only with one.

Payments have to be captured by themselves, at once or after some days: wsctl counts a payment as paid once it is authorized, and
does not take a merchant account that captures by hand. A capture that fails is a dispute that is lost at once.

To make the webhook yourself, add a _Standard webhook_ for the address `https://my.example.com/api/gateways/adyen/notifications` with
the method JSON, `AUTHORISATION`, `CANCELLATION`, `CANCEL_OR_REFUND`, `CAPTURE`, `CAPTURE_FAILED`, `REFUND`, `REFUND_FAILED`,
`REFUNDED_REVERSED` and all events of disputes, and enter its HMAC key. Have it include the original reference for reversed
chargebacks. Adyen tells of a new number or date of expiry of a kept card by a second webhook, _Recurring tokens life cycle events_,
which you can only add yourself, for the same address. Enter its key behind the first one with a space between them, unless it is the same.

Adyen tells its fees, its balance and its payouts only in reports, so payments are booked without their fees. Nor does it answer
what became of a payment: what no notification told, you look up in the Customer Area. Disputes are answered there as well, and wsctl
follows what comes of them.

### Square

Customers pay on a page of Square, by card or with Apple Pay, Google Pay, Cash App Pay or Afterpay if you switch those on there, in
Australian, Canadian or US dollars, euros, pounds or yen. wsctl has never been tried with the real service, so try it with the test
environment first. It is not made or endorsed by Square.

1. In the Developer Console of Square, create an application for wsctl, and enter its **Access token**. The sandbox for **Test
   environment** has one of its own.
2. Choose the **Currency** of your location, as Square takes only that of the country where your account is. Enter a **Location ID**
   only if you have several.
3. Leave the **Webhook signature key** empty, and wsctl has Square send its notifications. Otherwise create a webhook subscription for
   the address `https://my.example.com/api/gateways/square/notifications` with all events of payments, refunds, disputes and cards that
   the form names.

With **Keep payment methods for renewals**, customers who pay by card can agree that Square keeps it, and renewals are charged from it.
Square keeps a card only with a payment, and none of a wallet. It keeps its fee when a payment is paid back, which it does for one year and
in at most 20 parts. Bank transfers (ACH) are left out, as Square does not tell programs of one that the bank takes back.

Disputes are answered or given up in wsctl. Once it has sent evidence for one, you cannot act on that dispute in the Square Dashboard any
more.

### Razorpay

For an account of Razorpay in India. Customers pay on a page of Razorpay by card, UPI, net banking or whatever else is switched on there.
wsctl has never been tried with the real service, so try it with the keys of the test mode first. It is not certified by Razorpay.

1. Enter the **Key ID** and the **Key secret** from Account & Settings › API Keys in the Razorpay Dashboard, and the **Name on the
   payment page**.
2. Add a webhook under Account & Settings › Webhooks, for the address `https://my.example.com/api/gateways/razorpay/notifications` with
   the events that the form names, and a long random text as its secret. Enter the same as **Webhook secret**. The test mode and the
   live mode have webhooks of their own.
3. Say whether **International payments are activated** for your account. Without them, everything is paid in Indian rupees, and what is
   owed in another currency only if the way to pay converts it.

With **Keep payment methods for renewals**, customers give a mandate for a card or for UPI along with a payment. The rules of the Reserve
Bank of India are kept:

- A mandate is for debits of up to ₹15,000. Above that, the bank has the customer confirm each debit, so wsctl charges nothing by itself and
  the customer pays the invoice on the page.
- The bank tells the customer of each debit at least a day before. So a renewal is paid one to three days after it was charged, and waits
  until then. Have renewals charged some days before services end.
- A debit that failed is tried again 36 hours later at the earliest.
- Customers can pause or end a mandate at their bank. wsctl learns of it with the next debit.

Razorpay keeps its fee when a payment is paid back. It pays back out of the balance that you have there, for payments of the last six
months, and not while a dispute is open. Disputes are answered or given up in wsctl, with a text of up to 1,000 characters and one file
at least.

> Razorpay's terms forbid that somebody else passes payments on for you without its consent. wsctl runs on your own server and speaks with
> Razorpay under your own account, as any program of your own would. If you run wsctl for others, ask Razorpay first.

### BTCPay Server

Customers pay in Bitcoin, over Lightning, or in what else your own [BTCPay Server](https://btcpayserver.org) takes, and the money goes to
your own wallet. It needs BTCPay Server 2.4 or later. wsctl has never been tried with a server that runs, so try it with one in a test
network first.

1. Enter the **Address** where customers open it, and the **Store ID** from Settings › General of the store.
2. Make an **API key** under Account › API Keys for this store alone, with the permissions to create invoices, to view them and to
   view your stores. With
   the one to modify webhooks, wsctl makes the webhook as you save, and you can take it away after that. None that moves money is needed.
3. Without that permission, add a webhook in the store for the address `https://my.example.com/api/gateways/btcpay/notifications`, with
   automatic redelivery and the events about payments that were received and settled, and invoices that are settled, expired or
   invalid. Enter its secret as **Webhook signing secret**.

If BTCPay Server reaches wsctl at an address of a private network, allow that with its option `ssrfexceptions`.

The invoice of wsctl stays in its own currency. Each payment is booked once it is settled, with what it was worth at the rate that the
customer was shown, so what comes in part or too much is booked as it came. What lacks confirmations is under way. What is different from a card:

- The rate holds until the page of BTCPay Server expires. What comes after that is booked with what it is worth then, so nobody gains by
  waiting for another rate. Without the permission to view your stores, or while no exchange answers, wsctl does not know it. The
  payment is then under **Operations → Status → Health**: record it with what it was worth and with its reference, and choose **Try
  again**.
- You pay back at BTCPay Server, where the customer claims the money with a link, and note the refund in wsctl.
- An invoice that you mark as settled there brings no money into wsctl. Record such a payment yourself.
- A network fee that it adds to what a customer pays is not booked.
- It rounds some currencies, such as Argentine and Colombian pesos, to whole numbers. An invoice with cents in one of them cannot be paid
  this way.
- While it is off, it can miss what comes for an invoice that expired more than a day ago. The store says how long it watches.

### Providers in China

The plugins for China take payments where customers pay by scanning a code with their phone, or in the app of their
bank or wallet. While a code is shown, the page of the invoice asks every few seconds whether it was paid, and shows the
invoice as paid once it is.

| What it can do        | Alipay               | Alipay through Antom                        | WeChat Pay                                            | UnionPay                                   |
| --------------------- | -------------------- | ------------------------------------------- | ----------------------------------------------------- | ------------------------------------------ |
| For merchants         | in mainland China    | outside mainland China                      | in mainland China, and outside it                     | in mainland China                          |
| Pay an invoice        | on Alipay's page     | a code on computers, Antom's page on phones | a code on computers, WeChat on phones if allowed      | on UnionPay's page, or a code on computers |
| Currencies            | yuan                 | the settlement currency                     | yuan, and outside mainland China the pricing currency | yuan                                       |
| Keep a payment method | no                   | the Alipay account                          | no                                                    | no                                         |
| Pay back from wsctl   | yes                  | yes                                         | yes                                                   | yes                                        |
| Test environment      | **Test environment** | a client ID that begins with `SANDBOX_`     | none                                                  | **Test environment**                       |

Each checkout is a trade of its own. A new one for the same invoice closes the trades before it where the provider
allows, and a payment of any of them is still booked, once. None of them tells fees with a payment.

#### Alipay

For merchants in mainland China, with version 2 of the API of the Alipay Open Platform (支付宝开放平台).

1. Sign the products 电脑网站支付 and 手机网站支付, create a web app with both, and choose keys (密钥), not certificates,
   under 开发设置 › 接口加签方式.
2. Enter the **App ID**, the **App private key** that Alipay's key tool made, the **Alipay public key** that Alipay shows
   once the app public key is uploaded, and the **Partner ID**, which begins with 2088.

Each payment names its address for notifications, `https://my.example.com/api/gateways/alipay/notifications`, so there is
nothing to set up for them. Notifications for another account are refused.

#### Alipay through Antom

For merchants outside mainland China, through Antom of Ant Group. Customers in Hong Kong pay with AlipayHK.

1. In Antom Dashboard, generate the keys under Developer › Key configuration, and enter the **Client ID**, your **Private
   key** and the **Antom public key**, and the **Region** of the domain of the API that Antom gave you.
2. Choose the **Settlement currency** of your contract. It is the only one that the provider takes.
3. Under Developer › Notification URL, set `https://my.example.com/api/gateways/alipay-global/notifications` for
   **notifyRefund**, and for **notifyAuthorization** if you keep accounts.

With **Keep Alipay accounts**, which Antom must have activated, a customer authorises auto debit once in Alipay, and
renewals are charged to it. A code that is not paid ends after about 14 minutes, and the invoice offers a new one.

#### WeChat Pay

The plugin brings two providers: **WeChat Pay** for merchants in mainland China, and **WeChat Pay outside mainland China**
for merchants elsewhere, directly or as sub-merchants of an institution.

1. On the merchant platform at pay.weixin.qq.com, bind the AppID to the merchant ID, apply for the API certificate, and
   set the APIv3 key.
2. Enter the **AppID**, the **Merchant ID**, the serial number and the private key (`apiclient_key.pem`) of the API
   certificate, and the **APIv3 key**. In mainland China, also the WeChat Pay public key and its ID; outside it, the
   pricing currency of the merchant ID, which is the only one that the provider takes, and the merchant category code.
3. For phones, apply for H5 payment and add the domain of your site there, and switch on **H5 payment approved**.
   Without it, a customer at a phone sees the code, to be scanned with another device.

Each order names its address for notifications, so there is nothing to set up for them, but your site has to be reached
over HTTPS. Outside mainland China, a refund is booked when WeChat Pay tells how it ended.

#### UnionPay

For merchants in mainland China, with UnionPay's online payment (全渠道).

1. Take the key and the certificate out of the signing certificate (签名证书) that UnionPay's mail tells you to download,
   and paste each into **Signing key** and **Signing certificate**:

   ```sh
   openssl pkcs12 -in sign.pfx -nocerts -nodes | openssl pkey
   openssl pkcs12 -in sign.pfx -clcerts -nokeys | openssl x509
   ```

2. Enter the **Merchant number**, and switch on **Codes on computers** once UnionPay has opened 二维码支付 for you.

Every message of UnionPay is believed only if its certificate is UnionPay's, issued for the environment, and valid. The
certificates of UnionPay's authority come with the plugin and end in May 2031. A refund is booked when UnionPay tells
that the money went back.

### Bank transfer

Enter the account holder and the account number, which is an IBAN or whatever banks in your country ask for. The bank, the BIC
and **Further instructions**, in every language that your customers read, are for whoever needs them. An IBAN with a mistake
in it is not saved. The customer sees each of them with the amount and the number of the invoice as reference, and can copy each by
itself. For an amount in euros to an IBAN there is a QR code as well, which banking apps in Europe read. A phone, which cannot
scan its own screen, hands the code to the app as a picture.

The same account is on the invoice and in each mail that asks for the money, with the reference and the further instructions, unless
the customer has chosen another way to pay or is charged automatically. E-invoices name it, and commissions are paid from it, so you
enter it only here.

With **Announce the transfer** the customer says that the money is on its way, and the invoice [waits for
it](billing.md#payments-that-take-some-days). When it is there, staff open the invoice and choose **Record payment**, or
upload what the bank tells and [match it with the invoices](billing.md#transfers-that-your-bank-tells-of). If one transfer
is for several invoices, record it in **Billing → Payments**.

### What the providers hold

**Billing → Credit and corrections → Payment providers** shows what Stripe and PayPal hold for you in each currency, and when it
goes to your bank account. It needs the permission **Provider balances**. Each provider is asked at
most once a quarter of an hour, and the time beside its name says when it last answered; **Refresh** asks at once. If a
provider does not answer, what it told the last time stays, and what it says instead is shown above it in its words.

| Column          | What it is                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------- |
| **Available**   | What can be paid out now                                                                                |
| **In transit**  | What customers have paid and what can be paid out only later                                            |
| **Held**        | At Stripe what open disputes have taken out of the balance, below zero. At PayPal what it withholds     |
| **Total**       | All of it                                                                                               |
| **Next payout** | The day on which Stripe next pays out by its schedule, or **Manual** if you take the money out yourself |

A dash stands where the provider does not tell. Under **In transit and held** is each payment at Stripe that cannot be paid
out yet and each dispute that holds money, with the fee and a link to it in wsctl. Whoever may not see disputes sees
of those only the reference.

The key of Stripe needs [some permissions](#permissions-at-stripe) for that. Without the one for the balance there is none at
all, and without one of the others only what comes from it is missing. PayPal says that a balance can take up to three hours to appear, and tells it only to an app that may use its Transaction
Search API.

### If notifications do not arrive

Each notification that arrives is written into **Operations → Logs → Module calls** with the payment and what wsctl has done: `Booked.`,
`Known already.` for one that the provider repeats, `Noted.` for what moves no money, and `Not booked.`, which has an entry of
its own with the reason. One that is about nothing in wsctl is written at most once an hour.

A notification that wsctl turns away, mostly because a secret is wrong, is written into **Operations → Logs → Module calls** as
`notification`, at most once an hour. If nothing is there either, the provider does not reach you: look at its own list of
deliveries, and whether your web server lets the address through without a sign-in of its own.

### A payment that the books lack

A customer shows that they have paid, but the invoice is still open: the notification was lost, or could not be booked. **Billing →
Payments → Look up a payment** asks the provider. Choose it, and enter what it calls the payment: the transaction ID at PayPal and
Authorize.net, `pi_…` or `ch_…` at Stripe, `tr_…` at Mollie, `PM…` at GoCardless, `pay_…` or `order_…` at Razorpay, the payment ID at Square, the ID of the
invoice or of the transaction at BTCPay Server, the number of the trade or of the order at the
Chinese ones. The page shows how the payment stands there, what it is for, and each movement of its money: the payment, what was paid
back, and its disputes. Beside each stands whether it is in the books. **Record now** books what is missing as the notification would have,
so the invoice is paid and the service runs again.

Of a payment that was not begun in wsctl, such as one of a shop at the same account, only the amount is shown. If a customer
paid you with it, [record it](billing.md#paying) yourself. Alipay, WeChat Pay and Authorize.net do not say with a payment what was
paid back of it. At Authorize.net you find a refund by its own number. UnionPay can be asked only about payments of wsctl.

## Tax authorities

They say whether the VAT number of a customer is valid. [Billing](billing.md#reverse-charge) says what wsctl makes of
the answer. Switch them on with **New connection** in **Settings → Tax authorities**.

|                       | Knows the numbers of                                               | Needs                         | Proves a question to                                         |
| --------------------- | ------------------------------------------------------------------ | ----------------------------- | ------------------------------------------------------------ |
| VIES                  | the member states of the European Union, and Northern Ireland (XI) | nothing                       | operators with a VAT number of the European Union or with XI |
| HMRC                  | the United Kingdom (GB)                                            | an application, which is free | operators with a VAT number of the UK                        |
| Brønnøysundregistrene | Norway                                                             | nothing                       | nobody                                                       |
| UID register          | Switzerland                                                        | nothing                       | nobody                                                       |

VIES passes each question on to the member state. Some of them are away for hours now and then, and some do not tell the
name and the address that belong to a number.

The rates of the member states come from a third place, TEDB of the European Commission, which needs no account. wsctl
asks it only if a [tax rule follows them](billing.md#rates-of-the-european-union). What your own [sources of exchange
rates](billing.md#several-currencies) lack comes from the European Central Bank, which needs none either.

For HMRC, register at the [Developer Hub](https://developer.service.hmrc.gov.uk), add an application for production,
subscribe it to the API **Check a UK VAT number**, version 2, and enter its **Client ID** and **Client secret**. The **Test
environment** only knows invented numbers.

HMRC looks at each application before it opens production to it. Reckon with two weeks: for its API for VAT returns it names ten
working days. The application is yours, so you accept the [terms of
use](https://developer.service.hmrc.gov.uk/api-documentation/docs/terms-of-use), and HMRC asks you

- who in your company is **responsible** for it,
- for the address of a **privacy policy**, which has to say that you send VAT numbers of customers to HMRC,
- whether data of customers is **encrypted** on its way and where it is stored. wsctl asks HMRC over HTTPS only and seals the client
  secret. Everything else in the database is only encrypted if its disk is, which is for you to see to,
- whether the program was **tested for vulnerabilities**, also with penetration tests,
- and to report a **breach** of customer data within 72 hours.

The terms have those in mind who write a program. What holds for whoever runs one that others wrote, they do not say, so tell
HMRC that it is wsctl. wsctl is not "HMRC recognised", so never call it that, and do not use the logo of HMRC.

Brønnøysundregistrene are the public registers of Norway, whose data is there for everybody under the
[Norwegian licence for open data](https://data.norge.no/nlod/en/2.0). A company is valid there if it is registered for VAT, and one that
is not still shows its name. The UID register of Switzerland lets everybody ask as well, but only so many times in a minute. What it turns
away is asked again later. Both were written from what the registers publish, and never tried with them.

No other country can be asked. In Australia the agreement for its register could not be read, and it may want answers deleted again that wsctl keeps
as evidence. New Zealand does not publish numbers for GST, Brazil answers programs by contract only, and India shows its register to
people alone. wsctl still checks [the form of these numbers](languages.md#names-and-addresses).

## Tax services

They know the [sales tax of each address in the United States](billing.md#sales-tax-of-the-united-states), and are told what you
have sold there. Set one up with **Settings → All connections → New connection**. If several are on, the first of the table is asked.

|                   | Stripe Tax                                                                 | TaxJar                                       | Avalara AvaTax                                            |
| ----------------- | -------------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------------------------- |
| Needs             | a restricted key of an account at Stripe, also without payments through it | a plan with the API, Professional at present | an account for AvaTax, and the code of your company there |
| Has a code for    | web hosting                                                                | software as a service, not hosting           | web hosting, domain names and SSL certificates            |
| Takes invoices in | every currency                                                             | US dollars only                              | every currency                                            |
| Writes down       | the tax that it has computed for the invoice                               | the tax that you have charged                | the tax that you have charged, and beside it its own      |
| Test environment  | a key for tests                                                            | a sandbox with a key of its own              | a sandbox with an account of its own                      |

At each of them, enter the states in which you have to charge the tax. In the others it says that the tax is zero. What it says
is one amount for each kind of thing in a document, without the parts of which it consists. A fixed fee, such as the one
of Colorado for each delivery, is not in it.

The services compute each tax, and wsctl charges what they say. It keeps the amounts on the invoice, and no rate, as the terms of
some do not allow that.

- **Each document is a question**, and so is each look at a cart with an address, at a plan or at a quote before that is ordered.
  Look up what your contract counts. TaxJar is asked twice where your prices contain the tax, as it only knows taxes
  that come on top. A visitor can have 300 carts priced in an hour, and a customer as well.
- **None of the services has certified wsctl**, and none has looked at it. Ask them before you rely on a promise that they make
  for certified programs, such as Avalara.
- Stripe Tax knows for 90 days what it has computed. If an invoice is paid later, it computes the tax once more, for a day that
  is not longer ago than it allows. What it writes down can then differ from what you have charged. wsctl shows both.

They get the address of whoever pays, what was sold by its code, the sums and the ID of the customer in wsctl. They get no
name, no email address and no text of a line.

> **None of them was ever asked for real.** They are written from the public references of
> [Stripe](https://docs.stripe.com/api/tax/calculations), [TaxJar](https://developers.taxjar.com/api/reference/) and
> [Avalara](https://developer.avalara.com/api-reference/avatax/rest/v2/).

## National invoice systems

They are run by the tax authority of a country, which wants to know [each invoice, credit note and debit
note](billing.md#national-invoice-systems) of the companies there. Set yours up with **Settings → All connections → New
connection**, and with **Test environment** first if it has one. As soon as it is on, it is told of everything that you issue.

> **No authority has ever taken a document from wsctl.** Each is written from what its authority publishes, and what wsctl
> writes is checked against the schemas that are published there. Try the test environment before you rely on it, and ask your tax
> adviser whether what is told of your invoices is right.

### France: approved platforms

Companies in France send their invoices to each other through approved platforms (plateformes agréées, PA), which pass on to
the state what it wants to know. There is no interface of the state for that: you choose a platform and make a contract with it. wsctl is no such platform, has no approval, and comes with no access to one. It hands each
invoice to your platform, and gives the document to the customer once the platform has taken it.

Large and mid-size companies (ETI) have had to send their invoices in this way since 1 September 2026. Small and medium-sized companies
and micro-companies have to from 1 September 2027, and may begin earlier. All of them have to be able to receive such invoices since
1 September 2026, for which you need a platform too. wsctl does not receive them.

1. Choose a platform from the [list of the tax authority](https://www.impots.gouv.fr/liste-des-plateformes-de-dematerialisation-partenaires-pdp-immatriculees-sous-reserve).
   Ask it before you sign whether it offers the **Flow Service of the standard XP Z12-013** to your own programs. None has to. Ask too
   whether it makes the reports to the state (e-reporting) of your other sales and of your payments, and whether it has a test environment.
2. Get the address of its Flow Service, the address for tokens, a client ID and a client secret from the platform, and an organisation ID if it
   works with those.
3. In **Settings → Company details**, enter the VAT number of the company, `FR` with 11 characters, or its SIREN if it has no VAT number. The
   country is France, also for a company in Guadeloupe, Martinique or Réunion.
4. In **Settings → Document numbers**, see that a number has at most 35 characters: letters without accents, digits, and `-`, `_`, `+` and `/`.
5. Open **Settings → All connections → New connection → Plateforme agréée (XP Z12-013)** and enter what the platform has given you. The
   address of the Flow Service ends before `/v1`. Test the connection: this signs in and looks for a document, and sends nothing.
6. Choose under **VAT on services** when you owe the tax: when a payment arrives, which is the ordinary case, or when you invoice it, if you
   have opted for that (TVA sur les débits). Choose **Not charged** in the franchise en base.
7. Enter the three notes that every invoice has to have, in French: what late payment costs (PMD), the fixed sum for the costs of
   recovery (PMT), and what is deducted for early payment, or that nothing is (AAB). They are sent as you enter them.

A customer in France needs a SIREN. wsctl takes it from the tax number of the customer, or from the **Address at the national invoice
system** in their billing details. Enter that address if the customer receives at another one than the SIREN alone, such as
`123456789_COMPTA`. wsctl does not look into the directory of the platforms.

| Sold to                                                                        | Told                                                                  |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| anybody with a SIREN in mainland France, Guadeloupe, Martinique or Réunion     | always, as an invoice between companies                               |
| a company there whose SIREN is not known                                       | not yet: the document is **Rejected** until you enter the address     |
| private individuals, and anybody elsewhere, French Guiana and Mayotte included | only with **Send invoices to private individuals and abroad as well** |

For the sales of the last row the state wants reports instead of invoices. Switch the setting on only if your platform makes the reports
from the invoices. If it does not, you have to report these sales in another way, and wsctl does not remind you of it. An
association that is not subject to VAT is in no directory. Its invoice is a matter of the reports as well: enter it as a private
individual, without its SIREN.

Credit notes name the invoice that they correct. A debit note is sent as a further invoice that names the first one, as the
standard knows no debit notes. What is exempt from VAT needs its law as **Reason for no tax** in **Settings → E-invoices**, such as `Exonération de TVA, art. 261 C du CGI`.

**Payments.** If your VAT is due when a payment arrives, you also have to tell the platform of each payment for services (status 212, "Encaissée"), of what you
give back, and of payments for the sales of the last row. **wsctl does not do that.** Report them on the pages of the platform, or
ask it to do so for you. Whoever has opted for the VAT on invoicing owes no such report, and neither does whoever is owed for services under reverse charge.

**The PDF.** Between companies in France, the invoice is the electronic one that the platform delivers. The PDF that wsctl gives to the customer says that
it is a copy (duplicata). The tax authority advises against sending such copies as a rule when the electronic way works.

**If a document is rejected**, you read why in the words of the platform with their codes, and what to do depends on the reason:

- The platform could not read the file, or wsctl itself says what lacks: the number is still free. Correct what is
  wrong and press **Try again**. The document stays as it was issued, so this helps only if the address of the customer, the settings or the
  platform were at fault.
- The platform has read the invoice and rejected it (213): **its number is used up.** Take the invoice back with a credit note, which wsctl does
  not send, and issue a new one.
- The platform says that it had the document before (`AlreadyExistingFlow`, `DOUBLON`, `REJ_UNI`): look for the number there. If it is this document
  and it was taken, press **Mark as accepted**. If it was rejected, issue a new invoice as above.

If an answer gets lost, wsctl looks for the document at the platform before it sends it again.

If you sell to private customers as well, read [what France asks of software that records their
payments](index.md#where-you-must-not-use-it-as-it-is). A platform does not change that.

What it does not do:

- **What comes later.** **Accepted** means that the platform has checked the file and taken it. If the customer then refuses the invoice (210) or another platform
  rejects it (213), you see that only at your platform. Take the invoice back as above.
- **Reports** to the state, and **invoices from suppliers**.
- **Invoices to public bodies**, goods, deposits as documents of their own, self-billing, subcontracting and VAT groups. All
  that is sold is written as a service.
- **Rates of other countries** on invoices to companies. Only the VAT rates of France are taken, except for private individuals abroad.
- **Currencies with three decimals**, such as the Kuwaiti dinar.

> **No platform has ever taken a file from wsctl.** The files are valid by the schemas of UBL 2.1 and by the rules of EN 16931, and the
> French rules were gone through one by one from the published standard, version 1.5. Whether your platform follows the Flow Service in all that wsctl uses is
> not known. Begin with its test environment, and show your tax adviser one file of each kind.

### India: Invoice Registration Portals

Companies in India with a turnover of more than ₹5 crore in any financial year since 2017-18 register their invoices to
businesses, and their exports, at an Invoice Registration Portal (IRP). The portal gives each an Invoice Reference Number (IRN).
Without it, such an invoice is none in law, so wsctl gives it to the customer only after that. The PDF shows the IRN, the
number and date of the acknowledgement, and the QR code that the portal has signed.

There are several portals, and which one you use is up to you. NIC lets programs in directly only from a turnover of ₹100 crore on.
Below that, use one that does so for everybody, or a GST Suvidha Provider (GSP), which stands between you and the portal.
The portals talk only to addresses in India that you have named to them, so your server needs a fixed one. wsctl is neither a GSP nor among the
programs that GSTN has listed, and comes with no access to a portal: what you enter is your own.

1. On the portal, create a user for the API for your GSTIN, and choose there whether you come directly or through a GSP. You get a
   username and a password. NIC also wants a report of what you have tried in its test environment before it lets you in for real.
2. Get the **Client ID**, the **Client secret** and the public key of the portal, from the portal or from the GSP.
3. In **Settings → Company details**, enter your GSTIN as **Tax ID**, and your address with its PIN code.
4. In **Settings → Taxes**, choose **GST, divided by state** for India, and give everything that you sell a
   [tax class](billing.md#tax-classes) with its HSN or SAC as **Classification code**, such as 998315 for hosting. Six digits are what the
   portals want.
5. In **Settings → Document numbers**, see to it that numbers have at most 16 characters, with nothing but letters, digits, `-` and `/`,
   and begin with a letter or a digit other than 0. Each number may be used once in a financial year, which begins on 1 April.
6. Add **Invoice Registration Portal (IRP)** with **Settings → All connections → New connection**. The **Portal address** is what the
   portal or the GSP has told you. Leave the two paths empty unless they name others.
7. If your turnover is ₹10 crore or more, switch on **Annual turnover of ₹10 crore or more**. You then have 30 days to register a
   document, and **Due by** shows the last one.

Try it first with the test environment of a portal. It has users, a public key and an address of its own, and nothing that is
registered there counts.

|                                                   | Told                                                                         |
| ------------------------------------------------- | ---------------------------------------------------------------------------- |
| Customers in India with a GSTIN                   | always, if something on the invoice is taxed                                 |
| Customers abroad, also private individuals        | as an export, with IGST or without                                           |
| Customers in a special economic zone, without tax | if **Settings → E-invoices** says that what is not taxed is zero-rated       |
| Customers in India without a GSTIN                | never                                                                        |
| Invoices with nothing but exempt lines            | never                                                                        |
| Credit notes and debit notes                      | as `CRN` and `DBN`, with the number of the invoice, if that was one of these |

An invoice in another currency is told in rupees, with the rate of the day of issue. Customers abroad need a whole address, and
not only a country.

The first two digits of a GSTIN are its state. If the address of a customer is in another state than their GSTIN, the tax on the
invoice is not the one that the portal expects, and the document is rejected. The customer corrects one of the two, you take the
invoice back with a credit note, and issue another one.

If an answer of the portal is lost, wsctl sends the document again. No portal registers the same twice: it says that the
document is there, and wsctl fetches it with its QR code. If another program has used the number for another document, yours is
rejected. A portal shows a document for three days. If yours is there and no longer shown, look it up at
[einvoice.gst.gov.in](https://einvoice.gst.gov.in), and use **Mark as accepted** with its IRN. The PDF of wsctl then has no QR code,
so send the customer the document from there.

What it does not do:

- **Cancelling.** A portal cancels a document within 24 hours, and its number cannot be used again in that financial year. wsctl does not
  do this by itself. Correct an invoice with a credit note or a debit note, which are registered as well.
- **Special economic zones with IGST.** wsctl does not know which customers are in one. An invoice that charges them tax is written as
  one to any other business.
- **Invoices to yourself**, which some buyers register for what they buy under the reverse charge or import.
- **E-way bills**, and the declaration that companies print which are above the turnover but exempt from registering. Units in special economic zones,
  banks and insurers are exempt, for example: do not connect a portal then.
- **The signed invoice as a file.** wsctl keeps the signed QR code. The rest is at the portal.
- **Several GSTINs.** One connection is for the one in **Company details**.

> **No portal has ever taken a document from wsctl.** What it sends was written from what NIC and IRIS publish of the form. The file of the schema
> could not be had, so the documents were checked against one that we have written from the description of the fields. Only the test environment tells
> whether a portal agrees. Show your tax adviser one document of each kind before you register any for real.

### Italy: Sistema di Interscambio

Every invoice of a company in Italy goes through the Sistema di Interscambio (SdI), to companies, private persons and buyers
abroad. An invoice that has not gone through it is not issued by the law. wsctl sends each one as a file of FatturaPA by
certified mail (PEC), which needs no accreditation, and gives the document to the customer once SdI has taken it.

1. Get a certified mailbox, best one for SdI alone. It has to let programs send by SMTP on port 465 and read by IMAP on port
   993, both with TLS. Some providers want that switched on first, or give programs a password of their own.
2. Open **Settings → All connections → New connection → Sistema di Interscambio (SdI)**. Enter the **Codice fiscale** of the
   company, its **Tax scheme**, the number in the register of companies if it is there, and the mailbox with its two servers.
   They are named by your provider. **PEC address of SdI** is `sdi01@pec.fatturapa.it` at first.
3. In **Settings → Company details**, the VAT ID is `IT` with the 11 digits of the Partita IVA, and the address has a postcode of 5 digits.
4. Issue the first invoice. When SdI has answered it, open the mailbox: the answer names the address to which you send from then
   on. Enter that one as **PEC address of SdI**. SdI does not promise that anything arrives at another one.
5. Sign in to [Fatture e corrispettivi](https://ivaservizi.agenziaentrate.gov.it/portale/) now and then and compare. The stamp duty is
   paid there, too, every quarter.

Buyers have to be known to the tax office. A company in Italy needs its Partita IVA as tax ID, or its codice fiscale, and a private person in Italy the
codice fiscale of 16 letters and digits. Without that nothing is sent, and the document is **Rejected** with what lacks. A buyer abroad needs neither. As
**Address at the national invoice system**, buyers in Italy enter their Codice Destinatario of 7 letters and digits or their PEC address.
Without one SdI puts the invoice into their reserved area at the Agenzia delle Entrate, and the copy that they get from you says so.

| What a line is       | Buyer in Italy                                   | Buyer abroad                             |
| -------------------- | ------------------------------------------------ | ---------------------------------------- |
| Taxed                | 4, 5, 10 or 22 %                                 | the same, or `N7` with the one-stop shop |
| Reverse charge       | `N6.9`                                           | `N2.1`                                   |
| Exempt               | `N4`, or `N2.2` in the schemes `RF02` and `RF19` | the same                                 |
| Outside of the scope | `N2.2`                                           | `N2.1`                                   |

- Switch on **VAT of other EU countries through the one-stop shop (OSS)** if you charge private customers in the Union the VAT of their
  country. Without it, a line with a rate that Italy does not have is rejected.
- If more than 77.47 euros of a document are not taxed, the file says that a stamp duty of 2 euros is owed. wsctl does not charge it to the
  customer.
- A document in another currency is told in euros, with its [rate](billing.md#several-currencies). What rounding leaves over stands apart, so that the
  sum is that of the document.
- Notes name the invoice that they correct. The amounts of a credit note have no sign.
- SdI takes a number of at most 20 plain letters, digits and signs, with one digit among them.

SdI answers after some minutes, and after five days at the latest. **Number there** is the IdentificativoSdI, which stands on the document too.
If it rejects a file, **Try again** sends a new one with the same number and date, for which the law gives five days. If no answer comes
for five days, wsctl sends the same file again. If SdI then says that it has had it (00002) and still sends no receipt, the document is **Rejected** with that reason:
look for it in Fatture e corrispettivi, and either **Mark as accepted** with its number, or **Try again**. SdI never issues the same number twice.

What it does not do:

- It sends nothing to public administrations, whose invoices need a signature, and it receives no invoices of your suppliers.
- It does not send the PDF, the codes of goods, or the capital and the shareholders of the company.
- It does not check the signature in the receipts of SdI. It believes a receipt if the providers of certified mail vouch for the sender and
  if the receipt has the hash of the very file that was sent.

> **SdI has never taken a file from wsctl.** The files are valid by the schemas 1.2.3 and 1.2.4 of the Agenzia delle Entrate. That mailboxes behave as
> RFC 6109 describes them was not tried with any provider. There is no test environment for certified mail that we know of, so issue one small invoice first, wait for its receipt,
> and show the file to your tax adviser: above all the natures of the table, the stamp duty and the tax scheme.

### Poland: KSeF

Companies in Poland issue their invoices in KSeF, the system of the ministry of finance. An invoice counts as issued on the
day on which it is sent there, and wsctl gives it to the customer once KSeF has given it a number. The PDF shows that number and a code by
which anybody can look the invoice up.

1. Sign in to the **Aplikacja Podatnika KSeF** for your company, with a qualified signature, a qualified seal or the
   national node.
2. Make a token there with the permission to issue invoices, and with no other. KSeF shows it once.
3. In wsctl, add **KSeF** with **Settings → All connections → New connection**. Enter the **NIP** of your company, the same as in
   **Settings → Company details**, and the **KSeF token**.
4. Choose the **Environment**. Each has tokens of its own, and only production counts in law. What you send to the test
   environment can be seen by others: use an invented NIP and invented customers there.

Make a new token before the old one ends. One that was made before 1 January 2027 is valid until 30 November 2027 at the
longest, and one made after that for a year at most. If possible, the same person makes it, as KSeF shows what was sent only to them. If it is
somebody else, add the permission to read invoices.

|                                        | Told                                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Companies, in Poland and elsewhere     | always                                                                                             |
| Private individuals with a NIP         | always, as they do business                                                                        |
| Other private individuals              | only with **Invoices to private individuals**, as the law leaves it to you                         |
| Credit notes and debit notes           | as a corrective invoice (KOR) with the differences, and with the number that KSeF gave the invoice |
| Notes for an invoice that was not told | marked as notes for an invoice outside KSeF                                                        |

If you declare the VAT of private buyers in other member states in the one-stop shop, switch on **VAT of other member states
through the OSS**. Portugal has a rate of 23 % as Poland does, so the rate alone does not say whose tax it is.

What is exempt from the tax needs the law by which it is. Write it as **Reason for no tax** in **Settings → E-invoices**, such as
`art. 113 ust. 1 ustawy o VAT`. Without it, KSeF is not told, and the document is rejected here.

If an answer of KSeF is lost, wsctl sends the invoice again. KSeF never takes the same twice: it names the first one, and
the invoice is accepted under that number if it is the same file. If another program has used the number for another invoice, the document is
rejected.

What it does not do:

- **Certificates.** KSeF also lets programs in with a certificate, but wants a signature for it that wsctl does not write.
- **Offline modes.** While KSeF or the connection is down, invoices wait. **Due by** is the next working day after the date of the
  invoice, up to which the law lets you send it.
- **Invoices from suppliers** and official receipts (UPO) are not fetched. You find them in KSeF.
- **Margin schemes, cash accounting, self-billing and split payment** are not written, and all that is sold is written as a service.
- **Withdrawing.** An invoice in KSeF cannot be deleted, only corrected with a note.

> **KSeF has never taken a file from wsctl.** The files are valid by the published schema of FA(3), and wsctl was written from the published
> description of the API. Begin with the test environment, and show your tax adviser one file of each kind before you choose production.

### Romania: RO e-Factura

Companies in Romania hand their invoices to RO e-Factura, the system of the ministry of finance that ANAF runs. It checks each
one and seals it, and the sealed file is the original of the invoice. A company in Romania gets its invoice through the system. wsctl
therefore gives a document to the customer once ANAF has sealed it, and not before.

ANAF lets a program in only if it is registered there, and only after a person has signed in with a qualified certificate.

**wsctl is not registered at ANAF, and comes with no access.** You register your installation as an application of your own. ANAF means this
registration [for those who develop software](https://static.anaf.ro/static/10/Anaf/Informatii_R/API/Oauth_procedura_inregistrare_aplicatii_portal_ANAF.pdf),
and not for everybody who uses some. So you answer there for the program that you run, as if it were yours. Ask ANAF or your adviser if you
are not sure that you may.

The registration is done once, and the signing in takes some minutes once a year:

1. Register at [anaf.ro](https://www.anaf.ro) as a developer of applications: **Servicii online**, **Înregistrare utilizatori**,
   **Dezvoltatori aplicații**, **Înregistrare pentru API-uri**.
2. Open **Editare profil Oauth**, and add an application for the service **E-Factura** with the address
   `https://oauth.pstmn.io/v1/callback`. Press **Generare Client ID**. ANAF shows a **Client ID** and a **Client Secret**.
3. Install the desktop app of [Postman](https://www.postman.com/downloads/), which ANAF describes for this. Choose the
   authorization **OAuth 2.0** in a new request, and enter:

   | Field                    | Value                                                                                              |
   | ------------------------ | -------------------------------------------------------------------------------------------------- |
   | Grant type               | Authorization Code                                                                                 |
   | Callback URL             | `https://oauth.pstmn.io/v1/callback`                                                               |
   | Auth URL                 | `https://logincert.anaf.ro/anaf-oauth2/v1/authorize`                                               |
   | Access Token URL         | `https://logincert.anaf.ro/anaf-oauth2/v1/token`                                                   |
   | Client ID, Client Secret | those of step 2                                                                                    |
   | Client Authentication    | Send as Basic Auth header                                                                          |
   | Advanced                 | `token_content_type` with the value `jwt`, for the authorization request and for the token request |

4. Press **Get New Access Token**. Whoever has the certificate signs in with it in the browser that opens. The certificate must have
   the right to act for your company in the virtual private space (SPV), as its legal representative or with a power of attorney.
5. Copy the **refresh token**, which Postman shows under **Manage Tokens**.
6. In wsctl, add **RO e-Factura** with **Settings → All connections → New connection**. Enter the **CIF** of your company, the same
   as in **Settings → Company details**, the **Client ID**, the **Client secret** and the **Refresh token**.
7. On the page of the connection, press **Replace** at the refresh token. Enter it once more, and as **Valid until** the day one
   year after the sign-in. wsctl then reminds you two weeks before.

Treat these tokens as you treat the certificate: whoever has them can hand in invoices for your company. Delete them in
Postman once wsctl has them. If somebody else may have got them, ANAF wants to be sent them, so that it can block them.

wsctl renews its access by itself during the year. When the refresh token has ended, the connection says that somebody has to sign
in again. Repeat the steps 3 to 5 and 7. Documents wait meanwhile, and none is lost.

|                                                  | Told                                                                       |
| ------------------------------------------------ | -------------------------------------------------------------------------- |
| Companies in Romania                             | always, by their CUI                                                       |
| Private individuals in Romania                   | always, with their CNP if they have given it, and else with thirteen zeros |
| Companies elsewhere with a VAT number of Romania | always                                                                     |
| Everybody else outside Romania                   | not at all, and they get their invoices at once                            |
| Credit notes and debit notes                     | as their invoices, with the number of the invoice                          |

The invoice also goes to private individuals and to companies elsewhere only once ANAF has sealed it. Both get it from you, as
the law wants it, and not through the system.

ANAF is strict with addresses. Each needs a street, a town and a county, and in Bucharest the sector. wsctl finds the county and
the sector by their names or by the postcode. Ask customers in Romania for their postcode, and most questions answer themselves. If
something is missing, ANAF is not told, and the document is rejected here with the words for what is missing.

What is exempt from the tax needs the law by which it is. Write it as **Reason for no tax** in **Settings → E-invoices**. What is not
subject to VAT is only taken from companies that are not registered for it.

ANAF registers the same invoice twice if it is sent twice, and no invoice can be taken out again. So if an answer of ANAF is lost,
wsctl sends nothing, and looks for the invoice among those that ANAF has sealed. Only if it has not appeared there for two days,
the invoice is sent again. **Due by** is the fifth working day after the date of the invoice, which leaves time for that. If you see the
invoice in SPV before wsctl does, open it there and press **Mark as accepted** in wsctl with the number that ANAF has given it.

What it does not do:

- **Signing in for you.** Nobody can, without the certificate.
- **The sealed files** are not kept in wsctl. ANAF lists them for 60 days. Fetch them in SPV within that time if you have to keep
  them.
- **Invoices from suppliers** are not fetched. You find them in SPV.
- **Public authorities** may ask for the number of a contract and CPV codes. wsctl writes the code of a product as CPV if it is one,
  such as `72415000-2`, and asks for nothing else.
- **Self-billing** and attachments are not written.
- **Withdrawing.** An invoice in RO e-Factura cannot be deleted, only corrected with a note.

> **ANAF has never taken a file from wsctl.** The files are valid by the schemas of UBL 2.1 and the rules of EN 16931, and we went through the
> rules of CIUS-RO one by one from their published text. How ANAF answers is read from its documentation. Choose **Test** as the
> **Environment** first, and show your tax adviser one file of each kind before you choose production.

## Peppol access points

They deliver the [e-invoices](billing.md#delivery-through-peppol) of the accounts that receive through Peppol. Set one
up with **Settings → All connections → New connection**. There is one so far: [e-invoice.be](https://e-invoice.be), in Belgium, whose
API is documented in public.

At e-invoice.be, sign in to its app, open the company, and copy the key from **API settings**. Its Peppol IDs have to
include the **Peppol ID** in **Settings → E-invoices**, or it refuses each document. A sandbox company there has a key
of its own and sends each document by mail to its own address instead of through Peppol: try that first.

wsctl keeps the name that e-invoice.be gives a document before it sends it, so that it is never sent twice. If the
answer to handing it over gets lost, wsctl hands it over again, and an unsent copy stays at e-invoice.be. e-invoice.be
tells no reason when a delivery fails, so **Failed** says only that it did. Its app may know more.

It sends Peppol BIS Billing 3.0 alone. What follows a [variant of a country](billing.md#variants-of-peppol), such as those of
Australia, Japan and Singapore, is never handed to it.

It hands out what [suppliers send you](billing.md#invoices-of-suppliers), with the original in UBL and the files that came with it. It has to be the access point where they reach
you: a Peppol ID can receive at one only.

The page of the access point says how many documents arrived and how many failed among those that it was given this month,
for how many customers it is there, and names the last ten documents with how long each took. Only staff who may see invoices
see that.

## Programs for accounting

They get [each invoice, credit note and debit note](operating.md#straight-into-a-program-for-accounting) as soon as it is
issued, and [what it got of each payment](operating.md#straight-into-a-program-for-accounting), if they take that. Connect one with **Settings → All connections → New connection**.

|                       | Lexware Office            | sevdesk                 | Moneybird                 |
| --------------------- | ------------------------- | ----------------------- | ------------------------- |
| For companies in      | Germany                   | Germany                 | the Netherlands           |
| A document becomes    | A voucher                 | A receipt               | An external sales invoice |
| Payments              | No, as its API takes none | Yes, if you want        | Yes, if you want          |
| A customer is told by | Email address and name    | The customer number     | The customer number       |
| Where revenue goes    | By the taxes, see below   | To one account of yours | To one category of yours  |
| Other currencies      | No                        | No                      | No                        |

Each document has its PDF there. Have your tax adviser look at the first ones of each kind. What a program has no place for that wsctl could know is among the [failed
jobs](operating.md#work-in-the-background), and you enter it there by hand: documents with two different taxes, with a tax that a [service](#tax-services) has computed, or with a
payment in advance beside other things.

**Xero** and **QuickBooks** have no connection, but [files](#files-for-xero-and-quickbooks) that you load there.

> **None of the three was ever tried for real.** They are written from the public references of their APIs: [Lexware
> Office](https://developers.lexware.io/docs/), [sevdesk](https://api.sevdesk.de/) and [Moneybird](https://developer.moneybird.com/).

### Lexware Office

[Lexware Office](https://www.lexware.de) was called lexoffice before. Make an API key at [app.lexware.de/addons/public-api](https://app.lexware.de/addons/public-api), with access to contacts, vouchers, files
and the profile. wsctl asks for nothing else: whether you are a small business, and where you tax sales to private persons elsewhere in the European Union, it reads from
Lexware Office itself.

A voucher stays open until you assign its payment in Lexware Office. A contact that you have already is used if it has the same email
address and the same name, and it then gets the address, the phone number and the VAT number that wsctl has. One with several
addresses, email addresses, phone numbers or persons is left as it is, as Lexware Office lets nobody else change it.

| Sold to                                                                 | Category at Lexware Office                              |
| ----------------------------------------------------------------------- | ------------------------------------------------------- |
| anyone, by a small business                                             | Einnahmen als Kleinunternehmer                          |
| Germany, or with your taxes outside the European Union                  | Dienstleistungen                                        |
| companies elsewhere in the European Union, who owe the tax              | Fremdleistungen §13b                                    |
| others elsewhere in the European Union, if you tax them as in Germany   | Elektronische Dienstleistungen                          |
| others elsewhere in the European Union, if you tax them where they live | Elektronische Dienstleistung in EU-Land steuerpflichtig |
| outside the European Union, without taxes                               | Dienstleistungen an Drittländer                         |

Documents for which a company in Germany owes the tax have no category there.

### sevdesk

Take the **API token** from the settings of your user in [sevdesk](https://my.sevdesk.de/admin/userManagement), and name the **revenue account** by its number, such as 8400. The tax rule of a document follows from its taxes:

| Sold to                                   | Tax rule at sevdesk                 |
| ----------------------------------------- | ----------------------------------- |
| anyone, by a small business               | Steuer nicht erhoben nach §19 UStG  |
| anyone, with taxes of Germany             | Umsatzsteuerpflichtige Umsätze      |
| companies in Germany, who owe the tax     | Reverse Charge gem. §13b UStG       |
| outside the European Union, without taxes | Nicht im Inland steuerbare Leistung |

sevdesk takes no receipts through its API yet for **companies elsewhere in the European Union** who owe the tax, and for others there whom you tax where they live. wsctl asks it which
rules the account allows, and a document with another one is refused. So is one whose tax was rounded for each line and not for the whole, as sevdesk computes it anew.

For payments, make an account with file import in sevdesk, under "Zahlungen", and give its name as the **payment account**. Each payment becomes a transaction there, which is booked
on the receipt at once. Do not take one that your bank fills as well, or everything is there twice. Money that goes back from an invoice after it was booked, such as a returned debit, is among the
failed jobs: sevdesk undoes what was booked on a receipt only as a whole.

A customer is a contact with the customer number `wsctl-1001`, if theirs is 1001 here. It has the name and the VAT number. The address is on the PDF.

### Moneybird

Make an **API token** at [moneybird.com/user/applications/new](https://moneybird.com/user/applications/new) for yourself, with access to sales invoices and to settings. The **number of the administration**
stands in the address of every page once you have signed in. The **revenue category** is the name of one of yours. Without it Moneybird takes its default one.

What is taxed gets the active VAT rate for sales that charges as much, of the country whose tax it is. Make one in Moneybird for each country where you charge its tax. Moneybird can have several rates that
charge nothing and only differ in where they are declared, so you name them: one for **untaxed sales**, one for **reverse charge in the EU**, and one for **sales outside the EU**. Leave empty what you do not
sell. A document that needs a rate that you have not named is refused, and so is one whose tax was rounded for each line and not for the whole, as Moneybird computes it anew.

With **Enter payments** each payment is entered at its invoice with its reference, by which you find it at your bank. Do not switch it on if you assign the transactions of your bank to the invoices in
Moneybird, or everything is paid twice. A payment that is taken back as a whole is removed there. If only a part of it is, it is among the failed jobs.

## Files for Xero and QuickBooks

There is no connection to Xero and QuickBooks. wsctl runs on your own server, so every company that uses it would need a key of its own there. Xero lets such an app be
used by one company only, and not be offered to others, and Intuit wants whoever makes the program to register it, answer for it and have it examined.

Both import invoices from files, though, in formats that they publish for everybody, and wsctl writes these. Set up **Xero** or **QuickBooks Online** with **Settings → All connections →
New connection**. The files are then with [the books](operating.md#files-for-other-programs-for-accounting) for staff who may see customers, and nothing goes there by itself.

|                            | Xero                                   | QuickBooks Online                        |
| -------------------------- | -------------------------------------- | ---------------------------------------- |
| Documents                  | Invoices, credit notes and debit notes | Invoices and debit notes                 |
| Amounts                    | Without the tax, which stands beside   | With the tax, which QuickBooks takes out |
| In one file                | Up to 500 rows                         | Up to 100 documents and 1,000 rows       |
| What they are called there | By the settings here                   | Said at the import                       |
| After the import           | Drafts, which you approve              | Invoices                                 |

Each tax rate of a document is a row, and what is not taxed is another one. A customer is called by the name, or the company, and the customer number, such as
`Ada Lovelace (1001)`, as both programs tell customers by nothing but their name. Do not change the name there, or the next file makes a second one. Other currencies
have to be set up there first.

> **None of these files was ever loaded into Xero or QuickBooks.** They are written after the help of
> [Xero](https://central.xero.com/s/article/Import-customer-invoices) and
> [QuickBooks](https://quickbooks.intuit.com/learn-support/en-uk/help-article/import-export-files/import-multiple-invoices/L7E9Xrd8l_GB_en_GB).
> Load one with a few invoices first, and look at each.

**Xero** needs the **code of the revenue account** from your chart of accounts, such as 200, and the names of your tax rates as they stand in its tax settings:

- **Tax rates** has one in each line, after the rate: `20 20% (VAT on Income)`. One of another country has that before it, such as `FR 20 France 20%`. All others are
  for the country of your company.
- **Tax rate for sales without tax** is one such as `No VAT`, and **Tax rate where the buyer owes the tax** the one for reverse charge, if you have such sales.

A document with a rate that has no name here is not in the file. **Order of the date** is **Month first** for an organisation in the United States, and **Day first** for all others. In Xero, open "Invoices" in the
sales menu, press "Import", choose the file, and say that the amounts are tax exclusive. Xero skips invoices whose number it has already.

**QuickBooks Online** needs no settings here, as it asks at the import. Choose "Import data" in its settings, then "Invoices", and the file. Dates are written `DD/MM/YYYY`, and amounts are inclusive of tax. Then
it asks which of its tax codes each of these is: `20%` is a rate of the country of your company, `FR 20%` one of another country, `Reverse charge` what the buyer owes the tax for, and
`No tax` what has none. It takes no negative amounts, so enter credit notes by hand. A document whose tax was rounded for each line and not for the whole is not in the file either, as
QuickBooks computes it anew. A company in the United States that has sales tax set up in QuickBooks cannot import invoices there.

## Programs for newsletters

They get a list of whoever wants your news, and wsctl learns from them who has unsubscribed. [Newsletters from another
program](mail.md#newsletters-from-another-program) says who is on the list, what the program knows of them, and when wsctl tells it.

Connect one with **Settings → All connections → New connection**. You can use several at the same time. Each keeps one list. What wsctl writes
there has names of its own, so that your own fields, attributes and tags stay as they are. wsctl makes the fields that are missing.

|                                  | Brevo                                       | listmonk                                    | Mautic                                                                   |
| -------------------------------- | ------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------ |
| The list                         | A list                                      | A list                                      | A segment                                                                |
| What is known of somebody        | Attributes such as `WS_GROUP`               | The attribute `wsctl`, and the name         | Fields such as `wsctl_group`                                             |
| Their products                   | The attribute `WS_PRODUCTS`                 | In the attribute `wsctl`                    | Tags                                                                     |
| Who counts as unsubscribed there | Whoever is blocklisted or has left the list | Whoever has left the list or is blocklisted | Whoever is not to be contacted by email, or was taken out of the segment |
| Who agrees here again            | Is on the list at once                      | Is on the list, unless they are blocklisted | Is in the segment at once                                                |

**Brevo** needs an API key, from "Settings" and "SMTP & API", and the number of the list, which stands after `#` beside its name. Whoever
unsubscribes from one email of Brevo gets no more campaigns of any list.

**listmonk** needs its address, and a user of the type "API" with its token, whose role has `lists:get_all`, `lists:manage_all`,
`subscribers:get_all` and `subscribers:manage`. The list ID is the number at the end of the address when you open the list. It has to be
version 4 or later.

**Mautic** needs its address, and a user with a password whose role may use the API, has everything for contacts and custom fields, and may
view the segments of others. Switch on the API and its basic authentication under "Configuration" and "API Settings". Take a segment without
filters.

If listmonk or Mautic runs in your own network, name that in [`WSCTL_REACHABLE_NETWORKS`](configuration.md).

> **None of the three was ever tried for real.** They are written from the public references of their APIs, and from the source code of
> listmonk and Mautic.

### Mailchimp

There is no connection to Mailchimp. Its [API Use Policy](https://mailchimp.com/legal/api_use/) is meant to bind whoever develops a program that
connects to it, and not only whoever uses one: they would have to let Mailchimp examine their books and systems, and answer for damages.

You can load your customers there as a file, though. Make an export of **Customers** with [**Reports → Exports**](operating.md#exports),
with the columns **Email**, **Customer** and whatever else you want to know there. Filter **Wants news and offers** by **All**, and
**Status** by **Active** and **Inactive**. Mailchimp imports contacts from CSV files.

Neither side hears of what changes at the other. Whoever unsubscribes at Mailchimp still wants news here until somebody changes that, so do not
write to the same people with wsctl as well. Whoever unsubscribes here is missing in the next file but stays on the list there. So make a second
export of those who chose **None**, and import it there as unsubscribed.
