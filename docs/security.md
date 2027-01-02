---
title: Security
description: How wsctl protects accounts, secrets and money, what it leaves to you, and what it stores about people.
order: 12
---

## People and accounts

Somebody who signs in on the side of customers is a **person**, with an email address, a password and perhaps two-step
sign-in. An **account** has the services, the invoices and the credit, and belongs to one person, its **owner**. So one person
can own several accounts and work in the accounts of others, all with the same password. Whoever has more than one account
chooses after signing in, and can switch at any time in the menu with their name. **Accounts** lists all of them, with what
waits in each as far as they may see it there: services, unpaid invoices and quotes.

Two tabs can show two accounts. Each page has its account in its address, as `?account=`, and names it with everything that
it reads or changes, so choosing another account in one tab changes nothing in the next one. Links in mails have it too and open the
account that the mail is about. It lets nobody in: whoever follows such a link signs in as who they are, and an account that is
not theirs is not found. A page never goes on in another account than its own, not even when they are taken out of that.
An address without an account opens the one that was opened last. A page to which another website has sent the browser does
not count for that, so no other site chooses in which account somebody goes on.

**Members** are the other people who get into an account, and **contacts** those who only get copies of its mails. In
**Members**, **Add member** asks for an email address, for what the member may do, and how far. wsctl sends an invitation
that works once and for seven days. It says whose account it is, what the member may do there and until when. Whoever accepts it
is found in the list from then on, with when they were last there and whether they have two-step sign-in. They do so

- as who they are signed in already,
- as somebody new, with their name and a passkey or a password. The link has shown that the address is theirs, so no code is asked,
- as somebody new with another address, once a code has shown that this one is theirs.

Whoever signs in with the address to which an invitation went finds it in **Accounts** too, without the mail. They can also decline it,
with the link even without signing in. Whoever sent the invitation gets a mail then, or the owner if staff sent it.

An invitation of a member stands only as long as that member could send it: they are still in the account, may still manage its
members, and may themselves do what it gives. Once they leave, are removed or lose that, it is over like one whose seven days
have passed, so that nobody comes back through an address that they invited before. The link of such an invitation shows no more
than that it is over, and asks for a new one, which is told once, to whoever sent it or to the owner if they manage the members no
more. In **Members** it is shown as **Invitation expired**. A [domain that a member offers](billing.md#a-domain-that-a-customer-hands-over)
and [access to a control panel](integrations.md#somebody-else-in-the-control-panel) stand in the same way only while they could
give them.

**Staff access** below them has when somebody of the staff [was in the account](#staff-in-the-account-of-a-customer), and why.

The owner chooses **All permissions**, **Billing and payments**, **Technical**, **View only**, or one by one:

| Part of the account  | Looking and using                          | Going further                                                                                                                                                                                               |
| -------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Services             | See them, with their use and their price   | Upgrade, cancel, restart. By itself: sign in to the control panel and set its passwords                                                                                                                     |
| Domains              | See them and when they end                 | Name servers, lock and renewal. By itself: change who holds one, see its transfer code, give it away                                                                                                        |
| Billing and orders   | See and pay invoices, use the stored cards | By themselves: accept and decline quotes, and place orders. Who may not order can send a quote to the owner, who [reads all that it orders](billing.md#a-quote-that-a-customer-makes) before they accept it |
| Support and projects | Read and write tickets, work on projects   | By itself: the affiliate programme, and having its commission paid out                                                                                                                                      |
| Account              | Read the mails that were sent              | By themselves: the details of the account, and members and contacts                                                                                                                                         |

Whoever may change something of the services or domains sees them as well. What a service or a domain costs and when it is
due is told with it. The invoice on which that stands, and the card or account that it is charged to, are told only with the
permission for the invoices.

**Technical** is services with their control panels, domains with their name servers, tickets and projects. **View only** is
seeing services and domains, and nothing that costs or changes something.

### How far a member gets

- **Scope** is all of the account or one website, which means what the account has under a domain: the service with its
  add-ons, the domain of this name, and the tickets and projects about the service. Whoever is limited like that finds
  nothing else, neither in lists and sums nor in the search or by an address that they know, and gets no copies of mails about
  anything else. Only permissions about services, domains, tickets and projects go together with it, as invoices, mails and
  members are about the whole account. A ticket about nothing in particular is seen by the member who opened it. Some panels,
  such as Enhance and Pterodactyl, know a customer as one user, who gets into all that the customer has there. Whoever is
  limited is not signed in to such a panel, does not choose its password and is not shown it.
- **Access until** is the last day. On the day after, wsctl lets the member in no more, also where they are signed in, sends them no
  more copies, and takes their mails as those of a stranger. They stay in the list as **Access ended**, and get in again once the
  owner chooses a later day.
- **Two-step sign-in required** lets the member in only with [a second step](#two-steps). It counts at once. Whoever has none
  sees the account in their list, with the way to setting it up.

Each call of the API says how it keeps to one website. One that does not say so is closed to whoever is limited, and a test
fails, so that a new page cannot forget them.

Owners change all of that at any time, and it counts from the next page on. A member who may change members gives others nothing
that they do not have themselves, no longer than they have it, and no way without a second step if theirs demands one. They
have no say about a member or an invitation with more than that, so that they send no such invitation to another address either.
What a member was [allowed for a while](#asking-for-more) counts as theirs here as long as it lasts, but not as something to give.
Nobody changes what they may do themselves. On the page of a member is what they did in the account lately.

Members can leave an account by themselves, in the menu at the end of its row in **Accounts**. Before they do, it says which mails
nobody else gets, as these go to the address of the account from then on.

### Asking for more

A member finds the pages in the menu that they may not see. In place of such a page is what they may do in the account, whose it is,
and a form with which they **request permission**: which, whether for 24 hours, 7 days, 30 days or without an end, and why.
What nobody can let them has no place in the menu, such as the invoices for a member who gets to one website only.

The request is a mail to the owner. In **Members** the member is marked with **Requests permission** for the owner and for the
members who may change them, and nobody else reads what is asked for or why. On the page of the member they allow or decline it:

- To ask changes nothing. Whoever allows it [confirms first that it is them](#before-what-weighs-much). Nobody allows themselves
  anything, nor others what they do not have for good themselves: such a member can only decline it, and the page has no
  **Allow** for them.
- An answer is to the request that the page shows. If the member has asked for something else meanwhile, nothing is allowed or
  declined: the page says that the request exists no longer, and shows the new one.
- What is allowed for a while ends by itself, also where the member is signed in, at most a minute late. **End** on their page
  ends it before. With such a permission a member does what others with it do, but mails do not bring them passwords of services.
- A request that nobody answers is void after 7 days. Whoever asks for something else before that asks for both with it, and
  nobody sends more than 5 requests in a day.
- Once somebody changes on that page what the member may do, only this holds: what was allowed for a while has ended, and an open
  request is gone.

The answer goes to the member by mail, and all of it is in the log of the account.

### Copies of mails

**New contact** is for people who only get copies of mails, or whose address and tax number are needed as invoices are
written to them. Members can get copies too. Who gets what is [one table](mail.md#what-is-sent-and-to-whom). Copies say what the pages say, so nobody hands out more of them than they could
read themselves: with the permission for the invoices, the services or what else a mail is about, or with the one for the mails
of the account. The password of a service is only in the copies of those who may use its control panel; others read dots in its
place.

### Who owns an account

Only the owner can change the address to which everything about the account is sent, [close the account](billing.md#closing-an-account),
and **hand it over** to a member. For each of them the owner [confirms that it is them](#before-what-weighs-much), and whoever
is concerned is told.

The account is offered to a member who has accepted their invitation, for a week unless the owner chooses another day within the
next 30. Nothing changes until that member accepts, in **Accounts** or behind the mail about it, for which they
[confirm that it is them](#before-what-weighs-much) as well. Until then the owner takes the offer back at any time. An offer is void as well once it is made to somebody else, once the member does not get in any more,
once the owner [chooses a new password or signs out everywhere else](#how-long-and-where), and once the account is merged with another one or
split from it. Before they send it, owners see what follows from it:

- The mails about the account go to the new owner, if they went to the address of the owner until then.
- Payment methods are deleted, here and at the processor. Nobody pays with the card of somebody else.
- Unpaid invoices stay written to whom they are.
- The owner until then stays as a member, with the role that they have chosen. If their address stood among the contacts
  already, that place is theirs.
- What either has written stays theirs, in tickets as in quotes and projects.

Staff with the permission **Sign-in and contacts** give an account to a member at once, in the menu of the contact. The owner until
then stays with all permissions, and the rest is the same.

Mails about signing in, such as a link for a new password, go to the person and to nobody else. Mails about an account go to
the address of the account and its contacts.

In **Customers → People** staff see everyone who can sign in: which accounts they get into and as what, with what they sign in,
whether two-step sign-in is on, whether their address is confirmed, and when and from where they last signed in. The list has
[views](operating.md#saved-views) of those without two-step sign-in, those whose address is not confirmed, those who get into no
open account, those whose last try to sign in within 30 days was refused, and those who have never signed in. **Export** makes a
file for a spreadsheet of all that the list shows, or of those that are chosen in it. It needs **Export people**, as it has
addresses of people, and the [log keeps who took one](operating.md#exports). The page of each has what they may do in these accounts and when they were last in
them, the last times that they signed in or tried to, with the IP address, the [country of its network](#who-was-turned-away) and the device, and
all places where they are signed in now. Tries that failed one after the other from the same place are one line. There staff also sign them out, in one
place or everywhere, send links for a new password and take two-step sign-in away from whoever
[has lost what it asks for](#a-second-step-that-is-lost). Somebody who is in no account can be deleted there or delete
themselves, and is forgotten anyway after 90 days.

### Who can make an account

**Settings → Accounts** has three answers: **Everybody**, **With an order**, or **Staff only**. With the second one,
somebody needs something in the cart that they can order. Whoever is signed in already can open further accounts with
the first two.

Somebody new enters an email address and gets a [code](#signing-in) there, which shows that it is theirs. Then they say what they
are called and in which country they are, and choose a password, or have their device make a [passkey](#two-steps). With a passkey
come ten recovery codes for the day on which the device is gone. If somebody has an account with the address already, the code signs
them in there. The page does not say which of both it will be: only the mail does, and so it is known to nobody but whoever reads it.

Somebody new says who they are at the checkout, on the same page as everything else about the order, and the account is
made with it. If the order is refused, for example because a price has changed in the meantime, there is no account
either. Nobody chooses a password there. The browser with which they ordered is signed in, and from then on they come back with
a [code from a mail](#signing-in), and can choose a password in **Sign-in and security**, once the address is confirmed.
Only where you **require a confirmed email address** does the account come before the order. If the address has an account
already, the page asks them to sign in, and the order goes on with what they had filled in.

**Registration** on the page of a customer says how the account came to be: the IP address and the [country of its
network](#who-was-turned-away), with what they have signed in since, and which other website had led them to you, or who of the staff has
made it. A browser says that website only if the site lets it, and only its name is kept, not the page. The browser keeps nothing
for it, so it is known of whoever makes the account in the same visit. It is part of the entry in the activity log and goes with
it, at the age that you say under **Settings → Data retention**.

In the [block list](#block-list) you turn away addresses of providers that only give out throwaway mailboxes, with
everything below those domains. It holds for new accounts, for somebody new who follows an invitation, and for another address
to sign in with. Staff are not bound by it.

### Whose an address is

Whoever makes an account by themselves has shown with a code that the address is theirs. An order makes one without that, so that
nobody has to look for a mail before they can buy something, and staff may mistype an address. So anybody can have an account with the
address of somebody else. wsctl sends a link to such an address, and until somebody has confirmed the address with it, the
address says nothing about who they are. **Require a confirmed email address for orders** only decides whether they can
order before. Without the confirmation

- staff cannot make another account for this address, as it would belong to somebody whom nobody knows,
- a [ticket by mail](mail.md#tickets-by-mail) from this address is that of a visitor, and does not show up in the account,
  and neither does what a visitor [has asked with it](support.md#who-sees-a-ticket),
- a [panel](integrations.md#whose-user-it-is) where a customer is one user gives them none, neither one that somebody
  has already nor a new one, so that their first service there waits for the confirmation,
- the services that the address has at a server are not taken for theirs when you [compare](integrations.md#accounts-that-wsctl-did-not-make),
- they set up nothing that would let anybody in later or have mails go elsewhere: no passkey and no authenticator, no other service
  and no application, no PIN for the phone, no contact and no other owner, and no other address for the account. They
  follow no invitation that went to another address either. Codes from mails and the mails about their sign-in stay on,
- wsctl writes to nobody else for them: no [payment link](billing.md#when-somebody-else-pays), no [quote](billing.md#a-quote-that-a-customer-makes), no settings of a mailbox, no
  [way into a control panel](integrations.md#somebody-else-in-the-control-panel), no
  [question whether mail may be forwarded](integrations.md#mail-to-somebody-else) and no
  [domain](billing.md#a-domain-that-a-customer-hands-over) go to an address that they name, and they do not see which domains were offered to theirs. Otherwise anybody could have you ask strangers for money. They can copy a link and pass it on themselves,
- they cannot have a [name watched](billing.md#what-the-search-shows) that somebody else has, as the mail about it would go to an
  address that may be that of a stranger. For the same reason they cannot wait for a
  [product that is sold out](billing.md#products-that-are-sold-out).

The link works in every browser, as people order at a desk and read their mails on the phone. Where nobody is signed in, to
confirm the address with it does the same as to come with a [code from a mail](#signing-in) or a link for a new password: the
account belongs to whoever reads the mails there from that moment on. Everybody else is signed out, whether or not the holder
goes on, links and codes from before are void, and the password and what had been connected to sign in with count no more.
They choose a password of their own then. What the other person was just about to change comes too late.

The page names the account and what ends before anybody presses the button. It does not ask whether the other devices belong to
its reader: after one wrong answer, somebody who has ordered with the address of a stranger would be taken for them, and get what is
offered to them. So whoever has ordered at the desk signs in there once more, and the sign-in page says why. Whoever is
signed in where they open the link stays so there, with what they have set up, and is signed out everywhere else. If somebody opens
the link once more, it says that the address is confirmed.

There is a second step beside an address that nobody has confirmed only after **staff have changed the address** of somebody. No code and no
link from a mail takes it away. Whoever reads the mails there has to show it too, and with that the address is confirmed.
The link that confirms it asks them to sign in first. If they
cannot, as it was mistyped, correct it, or delete the person in **Customers → People**.

A code or a link from a mail counts for one person and one address. It goes to that address and nowhere else, also if the
person signs in with another by the time that it is sent, and is worth nothing for either of them then.

Somebody who wants to sign in **with another address** enters it in **Sign-in and security**. A link goes there, and until whoever
is signed in has followed it, the address from before counts. Whoever reads the mails at the new address cannot do anything
with the link alone, as somebody may have mistyped it. The address of the account stays, as it is the one for invoices.

Then the **old address** gets a mail with a link that takes the change back, for seven days. Until that link is gone,
nobody else signs in with the old address or makes an account with it, so that nothing stands in the way of the return. Somebody else may have made
the change, with a session or a password that they had got hold of. So everybody is signed out then, the password and the PIN for the
phone count no more, and passkeys, the authenticator, connected services and applications go if they were added since the
change. What was there before stays, and so a second step is asked for as ever. Codes from mails and all mails about the
sign-in are on again. If the address was changed several times in
that week, the link that went to the first one takes all of it back. There is no such link

- for an address that nobody had shown to be theirs, as a stranger may read the mails there,
- after staff have changed the address of somebody in **Customers → People**, as they do if somebody else reads the mails at the old
  one. That also voids the links from before.

When staff let a contact sign in under **Details** of a customer, that contact gets an invitation by email, which is valid for
7 days, and the owner of the account gets a mail with whom you have invited and what they may do there. The form says so before.

Staff correct the address of an account under **Details** too, for which they need **Sign-in and contacts**. An
owner who has never signed in gets the invitation at the new address.

In the same settings you decide what a customer **has to fill in** besides the name and the country, and what they **cannot change by
themselves** once it is there, such as the name. The country decides about the currency and the taxes. The rest of the address is
needed for a domain, as its registry asks for it, and wherever the law wants it on an invoice: then have everybody fill it in. They can still fill in what is empty. Everybody writes a phone number as
it is dialled in the country of their address, and wsctl keeps it with the country calling code. If the name, the company, the address
or the tax number is locked, only staff choose [another payer](billing.md#who-pays) too. Staff can change everything, and can have
a mail with the old and the new details whenever a customer changes them: each colleague chooses **Changed customer details** in **Profile**.

### News and offers

Only those customers get [news and offers](mail.md#write-to-customers) who want them. When somebody makes an account,
wsctl shows a box to tick, or does not ask. The words beside it are yours if you write some. The box is never ticked
already, as that is no consent. Customers change their mind in their account, or with the link at the end of every such
mail.

The **Details** of a customer list since when they want them: when they said so, who did it, from which address, and in which of
your words they were asked.

## Passwords

wsctl keeps only a hash of a password, made with argon2id. What makes one good is its length, so there are no rules
about which characters it has. It has **twelve** of them at least, or as many more as you say in **Settings → Sign-in
and security**. Below the field it says how hard a password is to guess while somebody types it.

Nobody can choose

- a password that **leaked** elsewhere. wsctl comes with the 46 000 most common ones that are long enough, and compares
  without a network. With **Check for leaked passwords with Have I Been Pwned** it also asks that service, which knows
  hundreds of millions. The service gets the first five characters of a hash, which hundreds of leaked passwords have in
  common, and never the password, a name or an address. If it does not answer within three seconds, the own list
  decides,
- the password that they have, nor one of the **four before it**. You can keep up to ten of them, or none. Only their hashes are
  kept.

This counts for customers, their contacts and staff. Passwords that were chosen before stay as they are.

A customer who [comes from another system](moving-in.md) goes on with the password from there, if that system hashed it with
bcrypt, as those written in PHP do, with argon2id or with PBKDF2. wsctl hashes it anew as soon as they sign in with it. With
any other hash they choose a new password.

Whoever has forgotten it chooses another with **Reset password**. Customers get a [code by mail](#signing-in) for that, and say
at the same time whether they are signed out on their other devices. The second step is asked for then as ever. Whoever has set
up none can have their device make a [passkey](#two-steps) instead: the password is gone then, and recovery codes come with the
passkey. Staff can have a link sent, with **Password reset by email for staff**. Switch that off if reading a mailbox must not be enough to get in: then a colleague sends the link from **Settings →
Administrators**, or you use the [command line](operating.md#locked-out).

## Signing in

Customers begin with whatever they have at hand:

- the **password**,
- a **passkey**, if their device makes sure who holds it,
- a **code** of six digits that wsctl sends to their address,
- an account at [another service](#with-other-services).

Staff begin with the password or a passkey. Whoever has set up two-step sign-in is asked for the second step after any of them
except for the passkey, which stands for both.

**Sign-in and security** shows all of them, with when each was used last, and **switches off** what somebody does without: the
password, the codes from mails, a service, a passkey. One of them always stays, and the last one that lets somebody in cannot
be switched off. A passkey counts there once its device has made sure who holds it, and once it is known to come up before
anybody has said who they are. Some keys to plug in cannot do that. If the browser does not say which kind it is, wsctl knows it
as soon as somebody has signed in with the passkey alone, and the list says **Not yet used without a password** until then. With the password go all other devices that
are signed in, as somebody may have used it there. Whoever has switched off the codes chooses no new password by mail either. If
somebody asks for one, the page looks the same as ever, and the mail says that there is none.

A **code from a mail** is good for ten minutes and for five tries, and only in the browser that asked for it. So nobody gets in
who only sees the mail. Somebody could ask for one with the address of another person and have it told to them on the phone,
which is why the mail says whether the code signs in, lets them choose a new password or approves a change, names the device and
the IP address that it was asked from, and says to give it to nobody. If somebody
wants to sign in with an address that nobody has here, the pages show the same, and no mail goes out.

wsctl keeps how far a browser has come, for fifteen minutes after the first step. The browser has only a random token in a
cookie that scripts cannot read, and the database only digests of it and of the code. Once somebody chooses a new
password or signs out everywhere else, all that was begun before is over, also a code that is on its way. Whoever signs out
of a browser ends what was begun in it as well.

### Wrong passwords

What is wrong is counted for each address, from three sides:

- **One stranger** has ten tries. All addresses of a network count as one stranger, /24 with IPv4 and /48 with IPv6.
- **All strangers together** have more than one of them, so that nobody alone can close a way in for the person whose address it is.
- **The browsers with which the person signs in** are counted by themselves. There everything still works, whatever
  strangers do. A browser that somebody used before the address was confirmed is not one of them, and neither is one
  that they used before they were signed out everywhere.

| Wrong ones, for an address                | A stranger | All strangers | Within, and closed for |
| ----------------------------------------- | ---------- | ------------- | ---------------------- |
| Passwords                                 | 10         | 30            | 15 minutes             |
| Codes from mails                          | 10         | 20            | a day                  |
| Codes of an authenticator, recovery codes | 10         | 20            | a day                  |

Then none is looked at from there, not even the right one. The other ways to sign in go on. The page says how many tries are
left and until when it is closed, and says the same of an address that nobody has. The log of the person has each wrong try, with
the device and the IP address. They get a mail when passwords are closed, and also when codes for the second step are, as
somebody then knows the password or reads their mails: one of each in a day at most.

Whoever comes in takes back their own wrong tries, and not those of others. So it does not help to sign in as oneself in between.

Staff are counted in the same way, wherever they show who they are, also while they act for a customer. Besides, wsctl [closes
the network](#block-list) from which the wrong ones come.

### Two steps

**Two-step sign-in** asks for something else besides the password. Staff and customers set it up for themselves in **Sign-in
and security**, where they can choose, and have more than one:

- An **authenticator** is an app that shows a new code every 30 seconds. Each code works once.
- A **passkey** is kept by a phone, a computer or a security key. It cannot be typed into a wrong page, as it works only at the
  address of your wsctl. A device that makes sure who holds it, by a fingerprint for example, also signs in **without a
  password**. A key that gets its PIN only later does so once it was used with the PIN as a second step, as whoever finds
  a key without one could set it. One that somebody chooses instead of a password has to ask who holds it
  from the start.
- **A service** that you have connected, such as Duo, or YubiCloud for the codes that a YubiKey types. Each comes with
  [a plugin](plugins.md#a-service-for-the-second-step).

You switch such a service on under **Connections**, and say there whether it is for staff, for customers or for everyone. While it
does not answer, nobody comes in with it, and a recovery code helps. If you switch it off, nobody new sets it up, but whoever
has it goes on with it: nobody comes in with less than they have chosen, only because a setting was changed.

Whoever has a new phone sets up the authenticator on it in one step: a code from the new one takes the place of the old one.

With the first of them come ten **recovery codes**. Each lets its owner in once when everything else is lost. wsctl
shows them only then, and keeps only digests. Who has used them up, or is not sure where they are, makes new ones. Those are
shown first and count only after **Done**, which has to come within an hour. Until then the old ones do, so that nobody is
left without any if the page closes in between.

You can **demand** a second step of all staff and of all customers, in **Settings → Sign-in and security**. Whoever has
none then sets one up before anything else, also if they were signed in already, and cannot remove the last one. Those who come from [the service of your
company](#staff-with-the-account-of-your-company) need one as well. API
keys go on as before, because programs have nothing to show. Without the demand, look in **Settings → Administrators**
who has one, and which.

A **mail** goes to the person whenever something about their sign-in was changed, when somebody signs in with a browser that
is new, and when there were too many wrong tries, so that they notice if it was somebody else. In **Sign-in and security** they
switch off each of these three. A last mail tells of that, as whoever has got in would do it first. Some mails go out in any
case: when a recovery code was used, when a browser was let in without the second step, and when staff took it away.

Below them is the **sign-in log**: the last ten times that somebody signed in or tried to, with the device, the IP address
and what they showed. Staff find the same in the log of the person, together with everything else.

### A second step that is lost

Whoever has shown the first step and cannot show the second finds **Recover sign-in** there. All that it offers is worth
nothing without the first step, and is over once the password is changed.

**Customers** are let in by another device of theirs that is signed in. The browser that asks shows a number. On the other
device the pages say from which browser and which IP address somebody wants to get in, and show three numbers. The right one
lets that browser in, once and within two minutes. A wrong one refuses it, and so does **Reject**, and then the password has to be
shown again. A browser waits for five minutes, and [nobody can ask without end](#limits), so that nobody presses something in
the end only to have quiet. Whoever was let in like that can use everything, but is still asked for the second step
[before what weighs much](#before-what-weighs-much), and cannot let in anybody else. Neither can who came in by a link, or
staff who act for a customer.

If no device is left, **staff** take the second step away, with **Remove two-step sign-in** on the page of the person in
**Customers → People** and a reason for the log. The form says when they chose their password: whoever has just done that may
have used somebody else's mailbox.

- With the right [PIN for the phone](#on-the-phone), it is gone at once.
- Otherwise it is gone **24 hours later**, if whoever of the staff has seen to that may still do so by then, and was not signed out
  everywhere since. If not, it stands under **Failed jobs**, and nothing is taken away. The person gets a mail about that with a link to keep it. It also stays if they
  sign in with it until then, or press **Keep two-step sign-in**, which stands above every page where they are signed in. Reading their mail is not enough to have
  it go at once: whoever has the mailbox can choose a new password already, and would have both.

In both cases the person is signed out everywhere.

**Staff** are let in by a colleague who may change administrators and may do all that they may. Their browser shows a number
in the same way, and who of these colleagues is there. [The bell](operating.md#what-you-are-told) tells all of them, and leads
to **Approve**: the time, the browser and the IP address of the request stand beside those of the last sign-in. Whoever
asks has shown the password, which may be stolen. So call your colleague at a number that you know, and choose the number that
they tell you. The right one lets the browser in, and a wrong one refuses it.

Whoever was let in like that begins anew: all of their second steps and their recovery codes are deleted, they are
signed out everywhere else, and a mail tells them so.

The same page has **Turn off two-step sign-in**, whether or not anybody waits: for a colleague who cannot get as far as a
number. It does the same: all of their second steps and their recovery codes are deleted, they are signed out
everywhere, and a mail tells them so. But no number is compared, and from then on the password alone is enough, until they have
set up a new second step. So call them here as well, and prefer **Approve**. It also takes the same: the right to change
administrators, and all that your colleague may do.

If there is no such colleague, use the [command line](operating.md#locked-out). The page has the command.

### Before what weighs much

Somebody may find a computer that is unlocked, or get hold of a session. So wsctl asks **once more who is there** before
somebody does what would let others in or could not be taken back: for a passkey, a code of the authenticator or a recovery
code from whoever has set up a second step, and for the password from everyone else. A customer who has none gets a code
by mail and enters it in the same place, or shows it at the service with which they sign in. It says again what was asked for, and for
whom or what, so that nobody confirms anything else. Then the same thing is done without being filled in again, and nobody is asked again for ten minutes. Signing in counts as well.

This is so for

- **everyone** who changes how they sign in: the password, the address, the second step, and other services, or who has their
  PIN for the phone shown,
- **customers** who change members and contacts, who make or replace an [API key](api.md#a-key-of-a-customer), who change the address of the account, who gets copies of mails, or the owner, who take an
  account that they are offered, who have money sent to a bank account, or who, at a service, change mailboxes and forwards or where its addresses lead on to,
  [let somebody else into the control panel](integrations.md#somebody-else-in-the-control-panel), restore a backup, reinstall a
  server or cancel,
- **customers and staff** who see or change the password of a service, who give a domain away, with an offer to another customer, its registrant, its
  transfer code, its release or its removal, who lead it or its mail elsewhere, with name servers, records and forwards, who
  lock or unlock it or switch DNSSEC on or off, or who change many domains at once,
- **staff** who have another kept password or their iCal address shown, who change administrators, roles, API keys,
  applications and web hooks, how a customer gets in, or whose a service or a domain is, who
  [merge](billing.md#two-accounts-of-one-customer), [close](billing.md#closing-an-account) or
  [erase](#erasing-a-customer) accounts or delete a person, who set
  up what wsctl gets into (servers, registrars, payment, mail and storage), who switch [plugins](plugins.md) on or off
  or have wsctl forget what they left, who publish changes of **Sign-in and security**, **Search, statistics,
  scripts** and **Data retention**, who take a copy of the database or of all that is kept about a customer, and who
  let work go on after a [restore](operating.md#restore).

Whoever leads the mail of a domain elsewhere reads the links in it, and gets with them into every account that has an address
there. That is why its records are among these. Going to the panel of a service is not, as customers do that all the time:
what somebody can do there without showing who they are is up to the panel.

The [reference of the API](api.md) says it at each call. A program with a key is not asked, as whoever made the key was. For
customers that means the keys with **Read and change**, which only they make. Who
came in by a [link from a portal](api.md#lead-someone-in-from-a-portal) has shown nothing but the link, and confirms first that it is them.

Passkeys belong to the host name in `WSCTL_URL`. If that is an IP address, browsers make none, and no page offers one. If you move wsctl to another, they do not work there, and people need
their password, an authenticator or a recovery code.

### How long, and where

**Sessions** end by themselves. **Settings → Sign-in and security** says when, and what you shorten there counts at once,
also for those who are signed in already. Before you change it, it is

|           | Without being used | In any case after | What you can choose                           |
| --------- | ------------------ | ----------------- | --------------------------------------------- |
| Staff     | 12 hours           | 7 days            | from 15 minutes on, up to 30 days in any case |
| Customers | 14 days            | 90 days           | from 1 hour on, up to a year in any case      |

**Without being used** means that nobody was there: no key, no pointer, no scrolling. An open page also asks for what is
new by itself, and tells wsctl how long ago somebody did something in its window. So a page that somebody has left open does
not keep them signed in, and whoever writes a long answer stays signed in without sending anything. Somebody who has got
hold of a session and asks with a program of their own can say what they like there. That is what **In any case after** is
for.

Once a session is over, its page makes way for the sign-in as soon as it asks for something, and comes back afterwards. If
something on it was entered and not sent, the page stays as it is, and leads to the sign-in when that is sent. What the page
shows can be read until then, so lock your screen when you leave.

The browser keeps a random token in a cookie that scripts cannot read and that is only sent over HTTPS. The database has only
a digest of it. Whoever changes their password is signed out everywhere else.

On a website of yours that [sells](own-store.md), its pages keep the token themselves, as browsers keep no cookie there. It is good on
that website alone and for nothing but ordering and paying, and the list of sessions names the website.

After a laptop is stolen, nobody has to wait for that. The [API](api.md) lists everywhere that somebody is signed in, with the
browser, the system, the IP address, when it began and when it was last used, and ends one of them or all others:

| Who                                       | Where                              |
| ----------------------------------------- | ---------------------------------- |
| Customers for themselves                  | `/api/sign-in/sessions`            |
| Staff for themselves                      | `/api/staff/self/sign-in/sessions` |
| Those who may change administrators       | `/api/staff/admins/{id}/sessions`  |
| Those who may change how customers get in | `/api/staff/users/{id}/sessions`   |

Whoever signs in with a browser that they have **not used before** gets a mail that names the time, the browser and the
IP address. The first time is no news, and neither is a link from a portal. A browser keeps in a cookie of its own
who has signed in with it, for 400 days. The cookie is sealed, and lets nobody in. Whoever deletes it gets one more mail.
Once somebody is signed out everywhere, by themselves, by you or with a new password, no browser counts as used before:
somebody else may have been in one of them. So the next time is told from each, also from the one where they stayed
signed in.

What somebody has given others and nobody has accepted yet ends then as well, and with every new password, as whoever had the
password could have given it to an address of their own:

- Customers lose the invitations that they sent, the [offer of an account](#who-owns-an-account) and the
  [domains that they offered](billing.md#a-domain-that-a-customer-hands-over). The log of the account has each offer that was taken
  back. The link of an invitation says that it is over, and asks for another one with one press.
- Whoever they have [let into a control panel](integrations.md#somebody-else-in-the-control-panel) for a while gets in no more.
- [Your other applications](#in-your-other-applications) learn nothing more of them with what they got at the last sign-in.
- Colleagues whom one of the staff has invited, or whose invitation they had sent to another address, cannot join any more. Invite
  them again in **Settings → Administrators**.
- What one of the staff has [planned to be published](operating.md#changing-the-settings), settings or changes of a product, waits in
  the draft without a time, until somebody publishes it. If only the role of whoever planned it does not include that any more when
  the time comes, it stands under **Failed jobs** and nothing is published.

What was accepted before stays. So look at who is among the **Members** of the account, or among the administrators.

**Networks from which staff can sign in** are for whoever wants the side of staff to answer only in the office or in a
VPN. From anywhere else nobody signs in as staff, no session of
staff and no API key works, and the pages of staff say only that they are not available there. Customers do not notice. Your own
address has to be in the list when you save it. If your networks change and nobody gets in any more, the
[command line](operating.md#locked-out) helps.

**Links** in mails work once: for an hour to choose a password, for a day to confirm an address, for seven days to accept an
invitation or an account that somebody has made, or to take the change of an address back. Once an invitation is sent again,
goes to another address or is taken back, its old link opens nothing. A link from a portal works for five minutes. Whoever
opens it once more sees
when and with what it was used, until the next night.

Neither the log of wsctl nor its traces have what lets somebody in with such an address, or what stands behind its question
mark: there it says `<redacted>`. The web server in front of wsctl may keep whole addresses in a log of its own, so look at who can
read that.

### Staff in the account of a customer

With **View as customer** on the page of a customer, staff whose role has **Act as customer** see the account as its owner does,
or as one of its members, with what that one may do and no more. They choose

- whether they only look, which is usual, or can also change something,
- for how long, from five minutes to eight hours,
- the reason, which is needed to change something. If it is the number of a ticket of the account, it becomes a link to that.

A black line above every page says as whom they are there and how much time is left, and has **End**. Then they are out, and
back on the page of the customer. They are out earlier when they sign out as staff in that browser or that session ends otherwise,
when their role changes or they [view as another role](#roles), when the member as whom they are there loses access, and when
they begin anew, as a browser is in one account at a time like that. Working for the customer counts as being there as staff.

Whoever only looks changes nothing. The buttons are off, and the server refuses each call that would change something, whatever
sends it.

Whoever can change something does so by the rules for customers. What the operator does not let customers do, such as to
cancel a service or to reinstall a server, staff cannot do there either; they do it on their own pages.

Some things are for the customer alone, and staff cannot do them there even if they can change something:

- let somebody in, change what a member may do or who gets copies, answer a request for permission, or take the account over,
- see or change how somebody signs in, or read the mails about that,
- whatever a customer is [asked for again](#before-what-weighs-much), such as seeing a transfer code, or changing the records
  of a domain or where money goes,
- go to the panel of a service, which on their own pages needs **Passwords, transfer codes and license keys**,
- add a way to pay that only its holder can give, such as a bank account into which they sign in.

A charge of a kept way to pay that staff start there is told to the provider as one that the customer did not start.

Staff do most of this on their own pages, with permissions of their own, where they are asked themselves.

**Customers see all of it.** Below **Members** is who was there, when and for how long, the reason, and what they changed. The log
names the administrator for all that is done that way.

### Texts that were not sent

The browser of a customer keeps the subject and the message of a ticket until they are sent, for up to 14 days, so that they
are not lost with the page. Of a new ticket it also keeps the department, the service and the priority. wsctl does not get them before. They are gone once the customer signs out, or somebody else signs in
to the same browser. What visitors write is not kept, and neither are files or what is entered in any other field.

The browser of your staff keeps [what they write in tickets](support.md#drafts), and [what they have done](operating.md#without-a-connection),
until wsctl has it. That is gone as well once they sign out.

### With other services

Customers can sign in with an account that they have at Google, Microsoft, GitHub, or any other service that speaks
[OpenID Connect](https://openid.net/developers/how-connect-works/). You set each one up in **Settings →
Sign-in services**:

1. In **Settings → All connections**, press **New connection** and choose the service. The form shows its **redirect URL**, which
   ends with what you enter under **Name in the redirect URL**.
2. Register wsctl at the service with that redirect URL:
   - At Google, in the Google Cloud console among the _Credentials_ of _APIs & Services_, as an OAuth client ID of the type _Web
     application_, with the redirect URL as an _authorised redirect URI_. Google shows the name and the logo of an app that is for
     everybody only once it has verified it, and wants its own logo on the button for that, by its [rules for
     brands](https://developers.google.com/identity/branding-guidelines). The button of wsctl says "Continue with Google" without the logo:
     nobody may change that logo, and everybody may change wsctl. So Google may refuse to verify your app. It verifies none that
     are internal to a Google Workspace or still in testing.
   - At Microsoft, in the Microsoft Entra admin center under **App registrations**, with the redirect URL as a
     redirect URI of the platform _Web_, and a client secret under **Certificates & secrets**. Without an issuer, wsctl
     lets in everybody with a Microsoft account; with `https://login.microsoftonline.com/<ID of your directory>/v2.0`,
     only the people of your directory.
   - At GitHub, among the _OAuth Apps_ of the _Developer settings_, with the redirect URL as the _Authorization callback
     URL_.
   - Any other service needs its issuer, the address under which it describes itself at
     `/.well-known/openid-configuration`. wsctl looks for it there when you save, and only over HTTPS. A service that
     describes one of its own addresses without HTTPS is refused.
3. Enter the client ID and the secret that the service gives you. wsctl keeps the secret sealed.

4. Press **Test**, and then **Offer**. Until then nobody sees it.

Buttons for the services that are offered stand on the pages to sign in and to make an account. Whoever comes back from one with
an account there that nobody has connected yet chooses:

- **Existing account** connects it with the account that they have with you. They show first that it is theirs, with a
  code from a mail or the password, and with the second step if there is one.
- **New account** makes one without a password. If the service has made sure that the address is theirs, wsctl takes it
  as confirmed, and otherwise sends a code there. Microsoft does not do that for every directory, so its addresses always
  get a code.

Untick **New accounts** for a service with which only customers sign in who are with you already, such as the directory of a
company. Its button is then not on the page to make an account or in the first order, and whoever comes back from it unknown
connects an account that they have, or makes one without it.

From the checkout they go on with their first order, which makes the account, and connect an existing one from there.
Customers also connect and disconnect services in **Sign-in and security**.

wsctl never connects two accounts because their addresses are the same: an address at a service that does not make sure
of it would let anybody in. The page does not say either whether there is an account with an address. An account whose
address nobody has confirmed connects no service, so that nobody can wait in it for the person to whom the address
belongs. Whoever changes their mind at the service is back where they went from.

A second step is asked for as after a password. The browser goes to the service with a random state, a nonce and a PKCE
challenge, and the note that binds them to it lives for 15 minutes in a cookie that no other site gets. wsctl keeps who
somebody is at the service, the issuer and the address it told, and nothing else. A mail goes to the person when a service is
connected or disconnected.

The page of a service says how often people signed in with it today, how often that failed because of the service, and who
has connected an account there, with their other ways to sign in. If it failed the last time, for example because the client secret
is over, the page and the list of connections say so in the words of the service. **Email code only** lists those who have set up nothing else. **Stop offering**
takes the button away. What people have connected stays, so that it works again once you press **Offer**. With **Notify them by email**, those who have nothing else get a mail that says how they sign in from then on. Its text is the
[template](mail.md#change-a-text) **Sign-in service no longer available**.

If you remove a service, everybody who signed in with it signs in otherwise from then on. Whoever has
nothing else gets in with a [code from a mail](#signing-in), also if they had switched those off. The same holds once you
make a connection one to another service or another issuer: the accounts that people connected were accounts there, so they
are forgotten, and people connect the ones that they have at the new place.

### Staff with the account of your company

If your company has one place that knows who works there, such as Google Workspace, Microsoft Entra ID, Okta or Keycloak, your
staff sign in with it: nobody needs another password, and whoever leaves is out once their account there is gone. You set
it up like a [service for customers](#with-other-services), and choose **Staff** under **Used by**. It takes the right to change
settings and the right to change administrators. A service is for customers or for staff, never for both, and its redirect
URL says which.

**Who gets a role** is up to you:

- Without an entry under **Roles by group**, colleagues give the roles in wsctl, as before. Everybody has to be there
  already, and connects their account at the service with the one that they have.
- With entries, the service says in which groups somebody is, and the first entry that fits gives the role. That
  happens **each time** they sign in with it, so that a role that was changed here lasts until then. Whoever is in none of the
  groups does not get in, and is signed out everywhere if they have an account. You can only give out roles that may do
  no more than you.

**Group claim** is the name under which the service tells the groups. A name with dots leads to what is inside of something
else. It has to be in the ID token, which the service signs. If there is nothing by that name, nobody gets in with it, nobody
loses anything, and the page of the service says so.

| Service            | Group claim                      | What stands under **Group**                                                                                      |
| ------------------ | -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Google Workspace   | `hd`                             | Your domain, such as `example.com`. Google tells no groups, so everybody gets the same role                      |
| Microsoft Entra ID | `roles`                          | The value of an _app role_ of the app registration, which you assign to people or groups under _Enterprise apps_ |
|                    | `groups`                         | The object ID of a group, once you have added the _groups claim_ under _Token configuration_                     |
| Okta               | `groups`                         | The name of a group, once the app has a _groups claim_ of that name                                              |
| Keycloak           | `realm_access.roles` or `groups` | The name of a role or a group, once a mapper of the client adds it to the ID token                               |

At Microsoft, enter the issuer of your own directory, as anybody can have an account in some other. Prefer app roles there:
Entra ID leaves out the groups of somebody who is in more than 200 of them. At Google, always enter your domain as a group.
Without it, any Google account could be connected that a colleague happens to have. GitHub cannot say who works for you,
and is not there for staff.

**New accounts** makes an account for whoever comes for the first time and gets a role by an entry. Somebody who has one
already with the same address is not taken for the same person, as an address proves nothing. They sign in as before, once, and
connect the two. Whoever was invited can accept the invitation with the service instead of a password.

The [second step](#two-steps) in wsctl stays what it is: whoever has set one up shows it after the service as well, and if you
demand one of all staff, those who come from the service need one, too. If the service asks for two things itself and that is
enough for you, do not demand it here, and require the service instead.

**Required for staff** lets nobody of the staff any further without the service. A password or a passkey then leads only to a page
from which they go to the service. Those who are signed in already go there as well before anything else.
[API keys](api.md) go on, as programs have no account there: look under **Settings → API keys** when somebody leaves.

One day the service is out of order, or its secret is over. That is what an **emergency account** is for. It gets in as before,
and the service never changes its role. Before you can require the service there has to be at least one, which the database
sees to for as long as you do. You make one with **Make emergency account** in the menu of an administrator. It has to have
full access and to show two things, or a passkey that makes sure who holds it. Whenever somebody signs in with one while the service is required, all who see to administrators [get a
mail](mail.md#what-is-sent-and-to-whom), unless they have turned off **Security alerts**. Make it an account of its own, keep its passkey in a safe, and try it once a year. If that is lost too, [`wsctl unlock`](operating.md#locked-out) on the server lets
everybody in without the service.

Whoever has only the service, and no password or passkey here, shows there again who they are [before what weighs
much](#before-what-weighs-much). That opens another window, and the page that asked goes on by itself. wsctl
has the service ask them anew. Google and Entra ID do not always say whether they did.

The page of the service lists your staff: who has connected which account, with what else they get in, and who has an
emergency account. If you stop offering it, tick **Notify them by email**, so that those who have nothing else get a link with which
they set something up.

wsctl learns that somebody has left when they come from the service the next time, and not before. Until then their [session
goes on](#how-long-and-where), at most as long as you choose. So lock the account of a [colleague who
leaves](#colleagues-who-leave) as well.

### In your other applications

Your forum, your status page or any other application of yours can let customers sign in with their sign-in here, if it
speaks [OpenID Connect](https://openid.net/developers/how-connect-works/). wsctl is then its provider:

1. In **Settings → All connections**, press **New connection**, choose **Application**, and enter its name, its address, and the redirect URLs
   that it names, one per line. They have to begin with `https://`, or with `http://localhost` while you try it on your own
   computer. An app can also have an address with a scheme of its own, which begins with a domain of its maker backwards:
   `com.example.app:/back`. Below you say [where it runs](#applications-without-a-secret), and [which groups](#groups-for-an-application) it learns of.
2. wsctl shows the **client secret** only once. Enter it in the application, together with the **client ID** and the
   **discovery URL**, which is your address followed by `/.well-known/openid-configuration`. Most applications find everything else
   there. If one asks for each address on its own: `/oauth/authorize`, `/oauth/token`, `/oauth/userinfo`, `/oauth/keys`,
   `/oauth/revoke` and `/oauth/logout`.
3. The application asks for the scope `openid`, and for more if it wants it:

| Scope            | What the application gets                                                             |
| ---------------- | ------------------------------------------------------------------------------------- |
| `openid`         | Who somebody is, by an ID that stays the same whatever else changes (`sub`)           |
| `profile`        | Their name and language (`name`, `locale`)                                            |
| `email`          | Their address, and whether they have confirmed it (`email`, `email_verified`)         |
| `groups`         | In which of [its groups](#groups-for-an-application) they are (`groups`)              |
| `offline_access` | A refresh token, with which it goes on [while they are away](#while-somebody-is-away) |

The first time that somebody comes from the application, wsctl asks them, after they have signed in, whether it may
learn what it asks for. The page shows what exactly is sent, and lets them sign in as somebody else. A mail
tells them that they allowed it, like any other change of their sign-in. They go back with a code, which the application changes once within two minutes, with
its secret, for an ID token signed with RS256 and a token with which it asks for more for an hour. Next time they go
back at once, unless the application asks for more than they have allowed. Under **Sign-in and security** they see the applications that they have allowed and withdraw them; the
tokens then stop working, and the application has to ask again. The tokens end as well when somebody signs out everywhere else or
chooses a new password. How long the application itself keeps them signed in is up to the application, unless it wants
[to be told](#telling-an-application) when they sign out.

wsctl sends nobody to an address that the application has not named, or names no more when they answer. They read on a page of
wsctl then that this address is not registered, or that the application is not set up here. PKCE with `S256` is used if the
application sends a challenge, and `prompt=none`, `prompt=login`, `prompt=consent` and `max_age` are understood. Whoever has not signed in since the
moment that the application asks for does so again on the way, and the ID token says when that was (`auth_time`). The subject is the same for every application, and the log
says who allowed or withdrew what.

An application stands among all [connections](integrations.md#whether-a-connection-works). Its page has how many people
have allowed it, how often somebody signed in there on each of the last 30 days, who did so last, and why others did not
get in:

| What it says             | What to do                                                                                      |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| Unknown redirect URL     | Enter the address with which the application sends people here among its redirect URLs          |
| Unsupported request      | The application asks for something that wsctl does not do as a provider, which is written below |
| Wrong client secret      | Enter the secret in the application once more, or replace it                                    |
| Invalid or expired code  | The application was too slow, or shows other details than it was sent the person with           |
| Code or token used twice | Somebody has opened an old address once more, or a token was [stolen](#while-somebody-is-away)  |

Who decides against it is not among them. **Test** looks whether the redirect URLs can be reached and have a valid
certificate.

To replace the secret, press **Replace** on that page, and choose for how long the former one works on: for 7 days,
unless you say otherwise. Enter the new one in the application within that time, and nobody notices. **Last used** says
with which secret the application still comes, and **End now** ends the former one before its time. If somebody else may
have the secret, choose **Ends immediately** when you replace it.

Whoever writes the application reads the same in what wsctl answers it: beside `error`, which has the word of the standard,
`error_description` says in English what is wrong, such as a code that is over or a `redirect_uri` that is another one.

That somebody has signed out at wsctl, an application hears if you [enter an address of it for that](#telling-an-application).

Some things wsctl does not do as a provider: applications do not register themselves, and staff do not sign in to these
applications as staff. Whoever has come to wsctl by [a link from your portal](api.md#lead-someone-in-from-a-portal), or was
[let in](#a-second-step-that-is-lost) without their second step, has not shown who they are, so they sign in once on their way to an application, and an application that asks with `prompt=none` gets `login_required`.

wsctl changes the key with which it signs every 90 days, by itself. The new key stands beside the old one in `/oauth/keys` for a
day before anything is signed with it, so applications notice nothing. If somebody else may have the key, such as with a stolen
backup and `WSCTL_SECRET_KEY`, replace it at once with `POST /api/staff/applications/signing-key`: what the old one has signed is
worth nothing any more, and whoever is signing in to an application at that moment may have to begin again.

Answers about [licenses](licenses.md) are signed with a key of their own, which never changes, as your software has its public half built in.

#### Applications without a secret

Under **Runs**, choose **In a browser or on a device** for what runs where everybody can look into it: a page that is only a script,
an app for the phone, a program on a computer. A secret in it would be none, so wsctl gives it only a client ID. It shows with PKCE
that it is itself: without a challenge with `S256` nobody gets any further. Scripts on any page may speak to `/oauth/token`,
`/oauth/userinfo` and `/oauth/revoke`, as nothing there depends on cookies. If you choose this for an application that had a
secret, all its secrets end at once.

#### Groups for an application

Many applications give rights by the groups that somebody is in, which they read in the claim `groups`. Under **Groups** you name
them as the application expects them, and choose who is in each: everybody **with one of these products**, as long as it is
active, or everybody whose account is in one of your customer groups. So a forum can open a part of itself to those who have a
server.

Somebody is in a group by any of their accounts, and by one into which they were let only if they may see its services there. They
read the names of their groups before they allow the application to know them, so name them accordingly. The names of your customer
groups and products are not sent. The application learns what has changed when somebody signs in there again, when it renews its
tokens, or when it asks `/oauth/userinfo`.

#### While somebody is away

An application that asks for `offline_access`, and is allowed to, gets a **refresh token** as well, with which it has new tokens at
`/oauth/token` for as long as it does so at least once in 30 days. Each works **once**, and the answer has the next. If one is shown
a second time, somebody else has it or had it, and nobody can tell who of the two is the application: all that it has from that
sign-in ends, and somebody signs in there again. The same goes for a code that is shown twice. An application therefore has to
store the new token before it does anything else, and may not renew twice at the same moment.

All of it ends as well when somebody withdraws what they allowed, signs out everywhere else or chooses a new password, and when you
delete the application. `auth_time` still says when they last showed who they are, however often the tokens are renewed. The
application ends a token itself at `/oauth/revoke`, with its secret if it has one: a refresh token takes the whole sign-in along. It
can only end its own.

#### Signing out from an application

To have people sign out at wsctl as well when they sign out there, the application sends them to `/oauth/logout`, as
[OpenID Connect RP-Initiated Logout](https://openid.net/specs/openid-connect-rpinitiated-1_0.html) describes. Enter the address to
which they go back under **URLs after signing out**. It has to be the same letter by letter (`post_logout_redirect_uri`).

If the application sends the ID token along that it has got for whoever is there (`id_token_hint`), they are signed out and go back at
once. Otherwise wsctl asks them first, because anybody can put a link to that address somewhere. To an address that is not
entered nobody is sent: they are at the sign-in of wsctl then.

#### Telling an application

An application keeps people signed in on its own, whatever happens here. To have it sign them out as well, enter an address
of it under **URL for sign-out notices**, if it speaks
[OpenID Connect Back-Channel Logout](https://openid.net/specs/openid-connect-backchannel-1_0.html). The address begins with `https://` and is
on the internet, or it is in one of your [own networks](configuration.md#where-notifications-and-plugins-may-go) that you have opened to wsctl, where it
can begin with `http://` as well. So you can try it with a program on your own machine.

wsctl tells the application within seconds when a sign-in ends here from which somebody had gone on to it: they sign out, end it
in the list of their devices, sign out everywhere else or choose a new password, your staff end it, their account goes, or they
withdraw what they allowed. It sends a `logout_token`, signed like the ID token and good for two minutes. That says who it is (`sub`)
and which sign-in has ended (`sid`), which is in the ID token from then on as well. So only the sessions are over that began in that browser, and another one stays.
Sign-ins from before you entered the address are not told.

A sign-in that only ran out is not told, as the application has rules of its own for how long somebody stays. Once they sign
out everywhere, or choose a new password, it learns of those of the last 90 days too.

If the application does not answer, wsctl tries again for about three hours, and then tells your staff once, like of any other [work in the
background](operating.md#work-in-the-background). If it refuses a notice with a status from 400 to 499, that one is not sent again. What it
was not told of by then it has to end on its own.

### On the phone

When a customer calls, staff choose **Check caller** in the menu on the page of the customer and say who it is: the owner or a
member. **Send code by email** brings that person a code at the address with which they sign in. Staff enter the code that they
hear, and learn only whether it is right, and when they asked. Below stands what this person may do in the account, so that nobody is told more on the phone than they
would see on the pages, and there is room for a note about the call. A caller can also be checked beside a ticket.

With **Phone PIN** in the settings, everybody who signs in as a customer can have a PIN of six digits as well, which they
see under **Sign-in and security** once they have shown again who they are. It takes the place of the code.

A code is good once and for ten minutes, and only for this: nobody signs in with it, and it is not enough to have
[the second step](#a-second-step-that-is-lost) go at once. The mail says that somebody is on the phone as them, so whoever has
not called knows of it.

The log has who asked and what came out. After five tries in an hour not even the right PIN is confirmed, and nobody gets
more than five of these codes in an hour. wsctl has no security questions: what can be found out about somebody does not show
who they are.

## Roles

A role is a list of permissions, and each administrator has one role. **Settings → Roles** has all roles side by side, with
those who have them above. The name of a role leads to its page, where a table has a row for each part of wsctl. For each there
is a permission to **View** it, and others go further and include that one, so ticking one of them ticks **View** as well. Under
**Changes** stands what is not saved yet, and **Undo** takes one of them back. Whoever may read the logs sees below who has
changed the role, and when:

- **Change** is for everything that has no permission of its own, and **Delete** for what is then gone.
- **Read-only** chooses **View** everywhere, with the reports, the disputes, the balances at payment providers and all projects.
- For customers: **Close accounts**, **Sign-in and contacts**, who can sign in and who gets mails, which covers owners, addresses and
  second steps, **Act as customer**, which is to [be in their account](#staff-in-the-account-of-a-customer) for a while, and
  **Export people**, which is to take those who sign in away as a file.
- For billing: **Refunds**, **View disputes**, **Respond to disputes**, **Give up disputes**, and **Provider balances**, what payment
  providers hold for you.
- For services and domains: **Passwords, transfer codes and license keys**, to see and set them and to get into panels, which is also needed to hand one to
  another customer or to have it stand for another account at a panel, and **Panel and registrar actions**, which is also
  needed to end one at once. The activity log keeps who has looked at a password.
- For settings: **Server panels**, to get into them as the user that wsctl has there.
- For programs: **Report events**, to have wsctl note and pass on [what happened elsewhere](api.md#report-an-event). It sees nothing and
  includes nothing else, so it stands alone.
- For projects: **All projects**, **Create projects**, **Edit projects**, with their links and the time of others,
  and **Bill projects**, which has time worked invoiced. Without the first, **View**, **Change** and **Delete** are about the projects that someone is
  responsible for, has a task of, or watches, as [projects](projects.md#who-sees-a-project) say.
- Each report has its own, as some have figures that not everyone should know, and so has each that a [plugin](plugins.md#a-report)
  brings. An export is downloaded by whoever may see the records that it holds, such as invoices with **View** of billing,
  and made, changed and removed by whoever may change them. The books belong to billing too, and those of their files that say
  who the customers are and how to reach them need **View** of customers as well.

**View** of customers shows who they are and how to reach them. What they owe and have paid ahead is there only with **View** of
billing as well, their products and domains with that of services, and how many tickets they have with that of support. So it is in the
list of customers and its file too: by what somebody may not see, it finds nobody and has no order. And so it is where a
form says beforehand what comes of it: without **View** of billing it counts the changes to invoices, and names none of them.

A role also decides [which kinds of work wait](operating.md#what-waits) for those who have it. That shows nobody what they may
not see, and hides nothing on its own page.

**Everything** is also what comes with later versions. Only a role with it changes what would open every other door: the settings
under **Sign-in and security**, **Search, statistics, scripts** and **Data retention**, the mail accounts and services through which links to sign in
are sent, the texts of the mails that have such a link or warn somebody, and where files are kept. What a role does not allow is not offered on the pages, and the API refuses
it. [The reference](api.md) says for each call which permission it needs.

A role with **Support** from the start can see and change customers, services and tickets and have panels do something, but it
neither sees passwords nor acts as a customer, and it deletes nothing.

Nobody can give away more than they have: not in a role, not with an account, not with an API key. There is always at least
one administrator who may do everything. The database refuses to let the last one go.

To see what a role shows, choose **View as this role** on its page, unless it may do more than you. You then get the pages with the
permissions of that role, and can change nothing. A bar above every page says so, and its **Exit** ends it. It is only about the
browser in which you do it.

**Customers** decide the same [for the members of their account](#people-and-accounts). What belongs to other customers does not exist for a
customer, and that is also what the API says.

### Asking for a permission

If your role does not include a page, for example one whose link a colleague has sent you, the page says which permission it needs,
which role you have and who can grant it, and nothing else. **Request permission** adds that to
[what waits](operating.md#what-waits) for everyone who may see administrators. The entry leads to your page in **Settings →
Administrators**, where **Permission request** says what you ask for and since when. It is gone once your role has the
permission. **Decline** leaves your role as it is, and you can ask again.

## Colleagues who leave

**Settings → Administrators** leads to a page for each colleague, with their work, where they are signed in, their API keys and what
they have done. **Lock account** is there for whoever leaves:

- Without a time it happens at once: they are signed out everywhere, and neither their password nor their API keys nor their iCal address let anybody in.
  With a time wsctl does it then. Until it comes, **Cancel locking** has them stay. It only happens if whoever said so may still
  do that by then. Once that one is signed out everywhere, such as with a new password or when they are locked themselves, it does not
  happen at all, as somebody else may have planned it with their account. Then it stands under **Failed jobs**, and you decide
  anew.
- Whoever they have invited and who has not joined yet cannot do so any more, as a colleague who leaves may have invited
  themselves. Invite them again if they are to come. Look as well at who has joined by their invitation.
- Under **Hand over** you choose who goes on with their open tickets, their to-dos, their projects with the tasks in them, and what
  else [waits](operating.md#what-waits) for them. Whoever gets the tickets also takes their place in the rules that assign
  tickets. What goes to **Nobody** is there for everyone who may see it. That takes a moment after the account is locked.
- What they have written and done stays under their name.

**Unlock account** lets them in again with the password and the second step that they had. What others have taken over by then
stays with them. The last administrator who may do everything can neither be locked nor be planned to be.

## Limits

| What                                        | How often                                                      |
| ------------------------------------------- | -------------------------------------------------------------- |
| Signing in                                  | 100 times in 15 minutes for a visitor, with whatever           |
| The way to another service, and back        | 30 times in 15 minutes for a visitor, both ways together       |
| Wrong passwords and codes                   | For each address, as [above](#wrong-passwords)                 |
| Tries for each code from a mail             | 5                                                              |
| Codes by mail, to sign in or for an account | 20 in a day for an address, 10 of them for one stranger        |
| Links for a new password, for staff         | The same                                                       |
| Links to confirm an address                 | 20 in a day for an address, 10 of them for one person          |
| Another address to sign in with             | 5 in an hour for a person                                      |
| Asking to be let in without the second step | 5 in an hour for a person, 3 of them for one stranger          |
| New accounts, and codes for them            | 10 in an hour for a visitor, and for a person who is signed in |
| Invitations                                 | 20 in an hour for an account                                   |
| Whatever is done with an invitation’s link  | 20 times in an hour for a visitor                              |
| Orders, and attempts to pay                 | 30 each in an hour for a customer                              |
| Carts that are priced with taxes            | 300 in an hour for an account, and for a visitor with address  |
| Questions about VAT numbers                 | 10 in an hour for an account, and for a visitor who orders     |
| Search for domains                          | 60 in a minute for a visitor                                   |
| Lists of up to 200 domains                  | 20 in an hour for a visitor                                    |
| Names of domains to renew                   | 300 in an hour for a visitor                                   |
| Tickets of people without an account        | 10 in an hour for a visitor                                    |
| New links to such tickets                   | 20 in a day for an address, 10 of them for one stranger        |
| Messages about a quote, with its link       | 20 in an hour for a quote                                      |
| Looks at what panels and registrars have    | 120 in a minute for an account. A page needs up to five        |
| Changes there                               | 60 in 10 minutes for an account                                |
| Changes of many domains at once             | 5 in 10 minutes for an account                                 |
| Messages and files                          | 60 in an hour for a visitor, and for a person who is signed in |
| Mails to the departments                    | 10 in 15 minutes for an address                                |
| Events that other programs report           | 120 in an hour for an administrator, with all of their keys    |
| Searches in the help that find nothing      | 20 in a day for a visitor. More are not noted                  |

A visitor is an IP address, or a network of the size /64 with IPv6. A stranger is a whole network, as [above](#wrong-passwords), and
browsers with which a person signs in are counted by themselves here too. Tries come back one by one as time passes, so each number
says how many there can be at once. The database has the counts, so
[several processes](installation.md#several-processes) count together, and a restart forgives nothing. It has a digest of who
tried what, and forgets it in the night after it has stopped to count. The address is right only if [`WSCTL_TRUSTED_PROXIES`](configuration.md#where-it-listens) is.

### Block list

After **three failed attempts** to sign in as staff within 15 minutes, nobody can sign in as staff with a password from there
for 15 minutes. A passkey still works. Wrong passwords count for whatever address, so that nobody learns whose is one of
staff, and so do wrong second steps. Whoever comes in takes back only their own wrong passwords. Who is told are
the administrators who may do everything and want mails about **Security alerts**, once in an hour at
most. All three numbers, and whether there is such a pause at all, are in **Settings → Sign-in and security**.

In **Settings → Block list** you add rules of your own, with a reason for your colleagues and an end if you like. A rule is about
an address, a network, or a mail domain. For a network you choose what is closed to it:

| Applies to                  | What nobody can do from there                                                     |
| --------------------------- | --------------------------------------------------------------------------------- |
| **Registration and orders** | Make an account, or order something as a customer. Staff can still order for them |
| **Customer sign-in**        | Sign in as a customer in any way. Whoever is signed in already stays so           |
| **Staff sign-in**           | Sign in as staff in any way, not even with a passkey                              |
| **All pages and API**       | Anything at all: there is neither a page nor an answer of the API                 |

You cannot block yourself. Before you save a rule, the form shows which customers have signed in from there in the last 30 days.
The list counts for every rule how often it has turned somebody away in the last 30 days, a few seconds after it happened.
To delete rules, tick them in the list, as many as you like.

**Test** says for an address, a network or a mail address what is closed to it, by which rule and until when. It also tells
when somebody is outside the networks from which staff get in.

Whatever is on the **allow list** is never blocked, by you or by wsctl. Put the network of your office there, so that a colleague
who has forgotten their password does not keep the others out.

If every visitor seems to come from the address of your web server, so does every failed attempt. Set
[`WSCTL_TRUSTED_PROXIES`](configuration.md#where-it-listens) first.

wsctl has no limit on how many pages somebody reads. If you need that, it is a task for the web server in front.

### Who was turned away

The report **Attempts turned away** in **Reports** counts for each day how often

- a password, a code from a mail or a second step was wrong, or was not looked at because there had been [too many](#wrong-passwords),
- a rule of the block list has held, or the pause after failed attempts to sign in as staff,
- somebody sent a form and never solved the [puzzle](#people-and-programs) for it.

Below are the countries, and the networks with the most attempts. A network leads to the block list, which says who has signed in
from there and what is closed to it, with the way to a new rule. A network is what one stranger can have without effort: the
256 addresses that begin alike in IPv4, and a `/48` in IPv6. So a rule for one can shut out neighbours who have nothing to do
with it.

The country is that in which the network is **registered**, as the registries of the internet [publish it](operating.md#new-releases).
Somebody who uses a VPN or a server elsewhere counts for the country of that. No country is known of private networks, and of any
network before you have that list [loaded](operating.md#new-releases), which is off at first.

wsctl keeps no single address for this. After 90 days it forgets the networks as well and only knows how many attempts came from
which country. It does the same with every network after the first 5,000 of a day. A dash in place of a network stands for these.

### People and programs

Programs make accounts, try passwords and order with stolen cards by the thousand. So before a visitor places an order,
makes an account, writes to you without an account, signs in or asks for a code, their browser solves a puzzle
of wsctl: it searches for a number that gives a hash with 16 leading zero bits, which takes it a moment and a program
that wants to send a thousand forms a thousand moments. Nobody has to read or click anything, and nothing goes to other
services. A puzzle is good once, and for ten minutes.

In **Settings → Bot protection** you choose:

- The forms: placing an order, searching for domains, making an account, writing without an account or asking for a link to that, opening a ticket,
  and signing in together with asking for a code. An order with which an account is made counts as both.
- **Applies to**: only visitors who are not signed in, or customers too. Staff, and programs with an API key, are never
  asked. The key of a customer counts for nothing where nobody needs an account, which is signing in, making an account and
  writing without one: there a program with it is asked like any visitor, so that one account frees nobody of the puzzle.

Nobody is asked as long as no form is chosen.

A service can take the place of the puzzle: [hCaptcha](https://www.hcaptcha.com), [Cloudflare
Turnstile](https://www.cloudflare.com/application-services/products/turnstile/), [Google
reCAPTCHA](https://developers.google.com/recaptcha), or one that [a plugin](plugins.md#a-service-that-tells-people-from-programs)
brings. Add it under **Connections** with the site key and the secret key that it gives you for your address. wsctl
tries the secret key before it turns the service on.

From then on the pages load the script of the service, and the [content security policy](#what-the-pages-allow) allows its
addresses, and only those of the service that is on. hCaptcha and Turnstile usually decide without a question; otherwise a window
shows theirs. reCAPTCHA always shows its box. wsctl asks the service whether the answer is good. While wsctl cannot reach the
service, or the service fails, visitors get the puzzle of wsctl in its place, and the page of the connection says that it
fails. The service learns the addresses and browsers of the people who are asked; say so in your privacy policy.

Two of them want more, as most people never see their widgets:

- **hCaptcha** wants every page on which it can run to say so, with links to its privacy policy and its terms. wsctl writes that
  at the foot of the pages as long as hCaptcha is on.
- **Turnstile** has a mode "Invisible" that you can choose at Cloudflare. If you do, your privacy policy has to refer to the
  [Turnstile Privacy Addendum](https://www.cloudflare.com/turnstile-privacy-policy/). Cloudflare makes that a condition.

The page also shows for each form how often somebody was asked in the last seven days, and how often they passed. Whoever did
not has failed, or has gone. From where they came is in the report about [who was turned away](#who-was-turned-away).

## Secrets

What wsctl has to read again, such as the token of a server, is [sealed with your key](configuration.md#the-secret-key).
It is never shown again, not to staff either. There are two exceptions. Passwords of services and those that customers filled into
[custom fields](fields.md#passwords) can be looked at by staff with the right permission, and that of a service by the customer whose
it is too; the log keeps who did. The other is the transfer code of a domain, which staff can also [send as a link](integrations.md#leaving). A new password that a
panel chooses itself is shown once to the customer who asked for it. wsctl sends the token of a server only to a server
whose certificate is valid, or is the one that staff [trust](integrations.md#panels) for it.

The token of a kept payment method is sealed too, and is opened only to speak to the payment provider. A digest beside it
finds the method. Jobs that wait, and those that failed, are sealed as a whole, as a mail among them may have a link that
lets someone in. Beside a job stand only the numbers of the records and the mail addresses that it names, by which it is
found when a customer [is erased](#erasing-a-customer), and beside a failed one also what staff read: the task, what it is
about, and why it failed. They are not sealed, so that erasing finds everything even if a key is gone by then.

Where a secret is sent is part of it. Whoever changes the host name or the port of a server, anything about a mail account, the
issuer of a service to sign in with, or the address that a plugin speaks to has to enter its secret again. Otherwise the secret could be sent to somebody who only claims to be
that system.

The [iCal address](operating.md#calendar) of an administrator lets in whoever has it, as calendar programs sign in nowhere. It reads
their calendar and nothing else, and only from where staff may sign in. In the address is a random ID, sealed, so that the database
alone gives nobody an address. wsctl [asks who is there](#before-what-weighs-much) before it shows the address, and the log keeps that it was made and
revoked. It ends when they revoke it, and when they [leave](#colleagues-who-leave).

Each ticket of a guest has a key of its own, which is in the links of its mails and is sealed in the database. It stops
working when the ticket gets a customer, and when the guest [asks for another link](support.md#who-sees-a-ticket). Where
tickets are merged, the key of the other one goes on only if both are of the same guest.

Whoever writes without an account can type any address. So the form gives them another key than the one in the mails, which
reads that ticket as they wrote it. It ends once another ticket is merged with it, either way round: what others wrote is
only for who reads the mail at the address.

If wsctl itself fails, staff read only that it did. The cause is in [the log](operating.md#watching-it), where
passwords, keys and one-time links are left out, as are the values in queries to the database. Some systems repeat what they
were sent, such as a password that they do not like. wsctl takes it out of their answers before anyone reads them.

Passwords and keys are left out of **Module calls**, of **Sent emails**, and of the [copies](mail.md#sender-copies-and-files) of
mails. A welcome mail does have the password of the service
in it. If you do not want that, take `{{password}}` out of its [text](mail.md#change-a-text).

## Where wsctl goes

wsctl connects to the systems that you set up: panels, registrars, payment providers, the mail server. Others are chosen
by someone else: [notifications](notifications.md#who-may-do-this), whose addresses staff type in freely, the servers of
registries that a [lookup](integrations.md#domains-without-a-registrar) is sent to, the websites of hosted domains whose
certificates wsctl reads, the servers of [files that lie elsewhere](content.md#files-to-download), the makers of the
browsers that [show notices about the network](content.md#mails-about-the-network), and whatever
[plugins](plugins.md#what-a-plugin-may-use) connect to. These go to the internet
only, and with encryption unless a registry speaks WHOIS or the address of a file has none. Notifications and plugins can also go to a network of your own
that you open with [`WSCTL_REACHABLE_NETWORKS`](configuration.md#where-notifications-and-plugins-may-go). A server that you
have set up is reached wherever it is, but only by its panel and only during the calls about it. The address that a connection is made to is
checked, whether it was written as a number, found for a name, or reached by a redirect.

A customer gets through wsctl to one thing behind it, the [console of their machine](integrations.md#the-console-of-a-machine)
at Proxmox VE and OpenStack. wsctl chooses the address, which the browser neither sees nor can change, and lets in only the session that
asked for it and only from its own pages.

## What people send

- **Files have limits.** Their size, their number and the types that you accept are in the settings, and hold on the server.
- **Files are only ever saved**, never shown by a browser as a page, whatever they are called. Pictures alone are shown.
- **A virus scanner can look at each of them** before anybody can load it. [Name one](operating.md#a-virus-scanner): wsctl has none
  of its own.

## What the pages allow

Pages are plain HTML from wsctl itself. The content security policy forbids scripts, styles, pictures, fonts and frames
from anywhere else, except from the service that tells people from programs if you [use one](#people-and-programs). No page can be shown
within another one. What people write is always text and never becomes markup.

A request that changes something has to come from a page of wsctl itself, or from a website that you [let
sell](own-store.md#let-your-website-sell) if it is one of the few that a store needs, and is refused otherwise. Programs use
[keys](api.md), which browsers do not send by themselves.

## What the database refuses

These rules are constraints and triggers in PostgreSQL. They hold whatever the program above them does, and also for somebody
who writes SQL by hand:

- Payments, refunds and entries of credit cannot be changed or deleted. A mistake is corrected with another entry.
- More than was paid cannot be refunded.
- The credit of a customer and what an invoice has received are sums of those entries, and cannot be set to anything else.
- An invoice that was issued keeps its number and everything that it says, and cannot be deleted. The same is true for credit
  notes and debit notes.
- No number of a document is given twice.
- The total of an invoice or a note is that of its lines and taxes. A credit note takes back no more than is left of a line.
- What is to pay for an invoice is its total with its credit and debit notes, and an invoice is paid exactly when that is there.
- The same payment of the same provider cannot be booked twice.
- An address belongs to one person only, also while they can still take a change of it back, and every account to one owner.
- A person is in an account only once, and not beside owning it.
- The currency of a customer is fixed once there is an order, an invoice or credit.
- The books of an account go to another only as a whole, when two accounts [become one](billing.md#two-accounts-of-one-customer),
  and only in the same currency.
- An account that was [erased](#erasing-a-customer) says nothing of its customer. The books, which keep it, stay as they were.
- Somebody who may do everything can always sign in. While the staff need the service of their company, one of them has an
  [emergency account](#staff-with-the-account-of-your-company) that gets in without it.

This is what PostgreSQL answers to somebody who tries, once the first invoice is paid:

```text
wsctl=# UPDATE invoices SET total = 1 WHERE number = 'INV-1';
ERROR:  what an invoice says cannot change once it is issued
wsctl=# DELETE FROM invoices WHERE number = 'INV-1';
ERROR:  an invoice that was issued stays in the books
wsctl=# DELETE FROM transactions;
ERROR:  transactions are only ever added
wsctl=# UPDATE customers SET credit = 1000000;
ERROR:  credit is the sum of the credit entries
```

## What you have to do

- Keep the operating system, Node.js, PostgreSQL and wsctl up to date. The first page of the staff says when a [newer
  release](operating.md#new-releases) is out, and with Docker wsctl can take fixes [by itself](operating.md#by-itself).
- Let nobody but the web server reach wsctl, and nobody but wsctl reach PostgreSQL.
- Protect `/etc/wsctl/wsctl.env`. With it and the database, one can read the credentials of your panels and mail
  accounts.
- Give wsctl no more than it needs at other systems: the token of a reseller instead of `root` if that is enough, a
  restricted key at Stripe.
- Install only [plugins](plugins.md) whose source you have read, or whose authors you trust as you trust wsctl. A plugin
  runs with all the rights of wsctl.
- Give each colleague an account and a role of their own.
- Make [backups](operating.md#backups), [encrypt](operating.md#encrypted) them, and try to restore one.
- If you take in [tickets by mail](mail.md#tickets-by-mail), let the mail server check who a message is from.
  Administrators can [answer by mail](mail.md#staff-answer-by-mail), which takes their address and what stands in the
  mail that wsctl sent to them. Ask your colleagues not to forward such mails to others.

If you find a hole in wsctl, please tell the maintainers before you tell everyone.

## Personal data

wsctl stores of a person who signs in: name, address, language, and when and from which IP address they last did. It
stores of a customer: name, company, addresses, phone number and tax number; what your [custom fields](fields.md) ask; what they
ordered, paid and wrote; which website had led them to you when they [signed up](#who-can-make-an-account); the
mails that they got; what they did, with the time and the IP address; and for domains the data of the registrant.

Some of it goes to others, because it has to: to the registrar (the registrant of a domain), to the payment provider (the
invoice with name and address), to the panel (the name and the email address), to your mail server or the provider of your
mail accounts or [the service that delivers your mails](mail.md#without-a-mail-server), to a tax authority that you have switched on (the VAT number, with your own), to a [tax service](billing.md#sales-tax-of-the-united-states) if you use one (the address of whoever pays, and what was
sold, without a name), to the [invoice system of your country](billing.md#national-invoice-systems) if you have connected it (each invoice
with the name, address and tax number of whoever pays, as far as the system asks for them), to a [service that looks for
fraud](billing.md#fraud-checks) if you use one, to a [program for accounting](operating.md#straight-into-a-program-for-accounting) if you use one
(whoever pays, with address, phone number and tax number, and each invoice), to a [program for
newsletters](mail.md#newsletters-from-another-program) if you use one (of whoever wants all news: the name, address, company, language, country, group and
products, and how much they have ordered and paid), to where your
[notifications](notifications.md#what-is-sent-and-what-never-is) lead, and to a collector of OpenTelemetry if you have one.

wsctl sends nothing to its makers.

If a customer asks for their data or for its deletion, you have to know this:

- They can do most of it [themselves](#what-customers-can-do-themselves), and you see what waits for you in the queue.
- **Data** among the pages of a customer gives all that is stored about them as one JSON file: profile, owner and
  contacts, orders, services, domains, invoices with their notes, quotes and payments, tickets, mails, the activity
  log, and what staff noted for themselves, each part as you choose. Passwords, the secrets of two-step sign-in, sealed secrets such as the PIN for the phone,
  and the tokens of payment providers are never in it, nor are the files of tickets and of the account, only their names. It needs the
  permission to close accounts, and each download is in the activity log of the customer, with the parts that it had.
- **Erase account** in the menu of a customer whose account has closed forgets them, and keeps the books. [Below](#erasing-a-customer) is what
  goes and what stays.
- The activity log, the sent mails, the tickets and their attachments are kept until you say otherwise: **Settings →
  Data retention** has an age for each, at which the daily work deletes it. Tickets and attachments go only when the
  ticket is closed. The calls to other systems and the log of the mails that came in go after 90 days, or after as many as you say
  there. The page counts the records of each kind, and says how many of them the next daily work deletes, and how many it
  would delete by your draft. A shorter time than before holds only 24 hours after it was published, so that a slip can be
  taken back before anything is gone.
- What somebody has [looked for in the help and not found](content.md#the-search) is kept for 30 days, without who it was. People
  type names and addresses there too, so only staff who may see the articles see it.
- What somebody who is signed in has in the [cart](customizing.md#the-cart-and-the-checkout) is kept with them until they order it or take it
  out, and for 90 days after its last change at most. The code for a transfer, and what they fill in at the checkout, are not
  part of that. Staff see no carts; **Data** has them.

- Photos tell more than they show: where they were taken, when, and with which device. JPEG, PNG, GIF, WebP, AVIF and HEIC,
  the format of many iPhones, lose that when they are attached to a ticket, a project or a mail, used in a text, or put into
  an account by its customer, and look as before to the last pixel. The short film that some phones keep in a photo goes as
  well. Other videos are stored as they come, and so is every file that staff put up for download or keep with an account.

Which law applies to you, and what your privacy notice has to say, wsctl does not know.

### What customers can do themselves

**Stored data** in the profile of an account is for its owner. It shows what they have asked for and what you answered, which
they get by mail as well. Before it gives away the copy, and before it sends a request or takes one back, it asks them who they are:

- **Copy of all data** is what staff can load as well, at once and without anybody of yours: a PDF for people to read, with the
  main facts of each order, invoice, ticket or mail and what was said in tickets and projects, and a JSON file with every
  detail for a program. It leaves out what
  staff noted for themselves: notes, to-dos, internal answers in tickets with their files, notes in projects with their
  files, the tags of tickets, fields that only staff see, mails to staff, and remarks on services, domains, quotes,
  payments and disputes. It leaves out as well what the pages of the customer do not show them: drafts of invoices and
  quotes, items to bill that nobody has decided on, what you do not show of projects, that an order was marked as fraud,
  for which they read that it was cancelled, what a [service that looks for fraud](billing.md#fraud-checks) has said of an
  order, and why staff had something end. The same goes for what can tell of somebody
  else: mails that wait in a ticket until you let them in, mails that went to others about the account, and
  what of the activity log customers are not told of. It says who of your staff did something, but not from which address.
  Each download is in the activity log, and the owner gets a mail about it, as that is what somebody who has taken over an
  account would want.
- **Request information** asks you for what the file does not say: whom you gave data to, what for, how long you keep it, or
  what was noted. You answer with a text and tick what the customer can load with it, for 14 days unless you say otherwise.
  **Internal notes** are only in a copy if you tick them. Read them before, as a note about one customer can tell of another
  person. **Fraud checks of orders** have a tick of their own, as MaxMind [allows that only](billing.md#fraud-checks) where the
  law gives the customer a right to them. What is added in those days is in the copy too, as it is made when the customer loads it.
- **Request erasure** asks you to erase everything. Whoever closes their account can ask for it with the same form, as they cannot
  get in afterwards.

Each request gets a mail that says by when it is answered, 28 days unless **Settings → Data retention** says otherwise, and
another one if it is taken back. The GDPR gives you a month (article 12 (3)). Staff who may close accounts find it in the queue with that day, and under
**Customers → Data requests**. If it takes longer, **Postpone** gives it another day, up to three times as long as
usual, and mails the reason to the customer.

An erasure has no button of its own: the request leads to closing the account, or if that is closed already, to the
day on which it is erased. As soon as there is a day the customer gets a mail with it, and wsctl erases nobody by hand who
asked for it and was not told. If you cannot do it yet, **Decline** names the reasons. wsctl ticks what it sees itself:
services, domains or orders that are active, and invoices, payouts or disputes that are open. The mail also says that they can turn
to an authority or a court, as the GDPR wants it (article 12 (4)).

Who asks for their data on the phone or in a letter gets the same. **Copy of data** in the profile of a customer says how
much there is of each part. **Send link** asks for the day on which they asked, and shows by when they have to be answered.
The link leads to **Stored data** in their account, so only its owner can load the copy, after signing in and saying once
more who they are. The mail goes to the address of the account and to no other. wsctl keeps this as a request of that
day that you have answered, so you can show later that you did. If a request waits already, the page leads to it.
**Download** is for whoever has no way in any more, such as after their account was closed: then you have to make sure yourself
that it gets to the right person. Both are in the activity log.

### Erasing a customer

Two duties meet when a customer wants to be forgotten. Article 17 of the GDPR gives them the right to it, and tax law wants
your invoices for years. The same article settles it: the right ends where a law obliges you to keep something (paragraph 3
(b)). So wsctl erases the person and keeps the books, as they were issued. It needs the permission to **Delete** customers,
wsctl [asks who is there](#before-what-weighs-much), and it cannot be undone.

The account has to be [closed](billing.md#closing-an-account) before, so that nobody is erased whose services still run. The
form then says how much there is of each kind and what becomes of it, until when copies of it are in
[backups](operating.md#backups-by-wsctl), and who could no longer sign in anywhere. The button works once you have written
the name of the account. If you chose a day for that when the account closed, the daily work does it by itself.

| What                                                                                                               | What becomes of it                                                  | Why                                                             |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | --------------------------------------------------------------- |
| Invoices with a number, credit and debit notes, with the name and address they were issued with                    | Stay. Those that are unpaid are cancelled first, with a credit note | They are the books, and the law says how long you keep them     |
| Payments, refunds and credit, and what they paid                                                                   | Stay                                                                | The same                                                        |
| What tax authorities answered about the tax number                                                                 | Stays if there is an invoice                                        | It proves that an invoice was right to charge no tax            |
| Deliveries of invoices through Peppol                                                                              | Stay                                                                | They prove that the invoice was delivered                       |
| Which invoices and notes a tax service was told of                                                                 | Stays                                                               | They are the same books                                         |
| What a national invoice system was told of invoices and notes                                                      | Stays                                                               | They are the same books                                         |
| Which invoices and notes a program for accounting has got, and by what it knows the customer                       | Stays                                                               | They are the same books                                         |
| What was paid to an affiliate and the invoices about it, without the code and whom they brought                    | Stays                                                               | It is an expense in the books                                   |
| Bank accounts to which credit or commission was sent                                                               | Go                                                                  |                                                                 |
| Name, company, addresses, phone and tax number of the account                                                      | Go. Lists show **Erased** instead                                   |                                                                 |
| Contacts, sessions, invitations and links to sign in                                                               | Go                                                                  |                                                                 |
| Tickets with all messages and files, also those written without an account from an address that is confirmed       | Go                                                                  |                                                                 |
| [Custom fields](fields.md) of the account, its services and its tickets, passwords among them                      | Go. What was printed on an invoice stays on it                      |                                                                 |
| Mails that were sent or came in, notes and to-dos about them, files, quotes, orders and projects                   | Go, also the mails to your staff about what stays                   |                                                                 |
| Services and domains with their passwords, transfer codes and registrants                                          | Go from wsctl only                                                  | [Nothing on servers is ended](#what-erasing-does-not-do)        |
| By which IDs [another system](moving-in.md) knew the account and what belonged to it                               | Stay for what stays, without what the file said of it               | So that an import does not bring back who was erased            |
| That they asked for information or for this, and when it was answered                                              | Stays, without a word of what was written                           | It proves that you did what the law asks of you                 |
| Drafts, pro forma invoices without a payment, and work that was not invoiced                                       | Go                                                                  | They were never in the books                                    |
| Payment methods                                                                                                    | Go, and a job has the payment provider forget them                  |                                                                 |
| Mandates for [debits through your own bank](billing.md#debits-through-your-own-bank), and what was taken with them | Stay for 14 months after the last debit, unless none was ever used  | The bank can ask for a mandate for as long as money can go back |
| Disputes that are decided, with their evidence                                                                     | Go                                                                  | What they took back is among the payments                       |
| What campaigns and follow-ups sent                                                                                 | Goes                                                                |                                                                 |
| What a [program for newsletters](mail.md#newsletters-from-another-program) was told of them                        | Goes, and that program deletes them within a quarter of an hour     | If its connection is off, delete them there yourself            |
| Entries in the activity log, the module log and the daily work, deliveries of notifications, jobs and failed work  | Go if they name the customer, or anything of theirs that went       | A copy is personal data too                                     |
| What [plugins](plugins.md#what-it-keeps-of-customers) keep of the customer                                         | Goes. A plugin can refuse, and then nothing is erased               |                                                                 |
| People who sign in                                                                                                 | Go if you choose so, and if they are in no other account            | They have a right of their own, and may be customers elsewhere  |

The activity log then has one entry: that the customer was erased, when and by whom. It has their number and no name, and
[notifications](notifications.md) can tell other programs of it, so that these forget the customer too.

Two things have to be settled first, and wsctl refuses to erase until then. Credit that the account holds is the money of the
customer, so pay it out. A dispute that is open needs what is known of the payment, as evidence (paragraph 3 (e)).

**Settings → Data retention** can do it by itself for every account: **Unused accounts** erases those in which no
invoice was paid and no payment was made for as many months as you choose. An account in which nobody ever paid goes in
the next night. One that holds credit, or in which something runs or is unpaid, stays. It is off until you choose a
number, and **Erase people without another account** is off as well. The latter also counts for accounts that you gave a
day of their own.

### What erasing does not do

- **It ends nothing on servers and at registrars.** That has happened when the account closed. What
  panels, registrars, payment providers, tax authorities, your mail server and other programs keep, you have to delete there.
- **It does not reach into backups.** A customer who was erased is back if you restore one from before. Choose how long
  [backups](operating.md#backups) are kept, and erase again after you had to restore one.
- **It does not read what staff wrote elsewhere**: a note or a to-do that is about nothing in wsctl, an event in the
  calendar, or a ticket of another customer. It finds what names the customer by number or by address, and not a name in a sentence. The list of blocked senders stays as
  well, as an address is there so that it stays blocked.
- **It does not know what a plugin hides.** What a plugin has in a table that refers to the customer goes by itself. Whatever it keeps in
  another way, or elsewhere, it has to forget itself, as [its makers](plugins.md#what-it-keeps-of-customers) are told.
- **It does not take back what it had to pass on.** The job that has the payment provider forget a payment method holds the
  provider’s own number for it, sealed, until it is done, and is deleted 30 days later.
- **It does not delete the invoices when the law no longer wants them.** They stay until you decide otherwise.
- **Files do not leave their store at once.** Those of the account and its tickets go in the next [daily
  work](operating.md#the-daily-work), and one that is not a day old in the one after that.
