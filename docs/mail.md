---
title: Mail
description: Which mails wsctl sends and to whom, how to change their texts, and how mails to your support address become tickets.
order: 7
---

wsctl sends its mails through a [mail account](#mail-accounts) that you choose on the pages, or else through the mail
server in `WSCTL_SMTP_HOST`. Where no mail server can be reached, [a service](#without-a-mail-server) takes them. Without
any of these it writes them to the log and sends nothing. What was sent, and what was not and why, is in **Operations → Logs → Sent emails**. A mail that the server did not take is tried again for about three
hours, and then is in **Operations → Status → Health**.

**Settings → Emails** begins with the way that they take: from which address and through which server, when the last one
was sent, how many left today, and how many of the last seven days did not get away or came back. **Send test email** sends you one on that way, and shows
what the mail server says if it does not take it.

Switch off **Send emails** there to stop all of them, for example while you move your customers to wsctl. It acts at
once. Until you switch it on again, mails are only written down in **Operations → Logs → Sent emails**, as **Held
back**. They are not sent later. The codes to sign in and the links to choose a password are held back as well. Only the
test still arrives.

## Whether mails count as genuine

So that your mails arrive, the domain of the address they come from needs the records for SPF, DKIM and DMARC that your
mail server asks for. wsctl does not sign mails itself. **Settings → Sender domains** has each domain from which mails come,
which are that of the usual address and those that a [mail has as its sender](#sender-copies-and-files). It shows for each of the
three what the DNS has, and where it has nothing, what could stand there as far as wsctl can know it.

That says how it is meant. Whether it works, only a mail server can tell that gets one of your mails, and it notes in the mail what it
has found out. So **Send test email** there sends one from that domain, and shows what was noted in it:

- If it goes to a mailbox that [wsctl reads](#from-a-mailbox), the result is there by itself, mostly within a minute. The mail
  does not become a ticket. Prefer a mailbox at another domain and another provider, as some mail servers do not look closely
  at mails that come from themselves.
- If it goes to any other address, such as your own at a large provider, open the mail there, copy its headers and paste them under
  **Enter headers**. Mail programs call them the original, the source or the message headers.

**Not in the inbox** says that a mailbox has not had the mail after two hours. wsctl reads only the inbox, so look for it among
the spam there. **Not checked** says that the mail server has noted nothing about that proof.

While wsctl reads a mailbox, it tests each domain once a week by itself, with the [daily work](operating.md#the-daily-work).
**Operations → Status → Health** says when a domain has no record for one of the three, when one did not hold in the last test
email, and when that did not arrive.

The key of DKIM can stand under any name in the DNS, its **selector**. A mail names the key with which it was signed, so once a test
email has arrived, wsctl knows where to look. Until then it looks for Google, Microsoft and SendGrid under those that these
services give. For all others, and if you have chosen another there, you can also enter it as **DKIM selector** at the mail account.

## What is sent, and to whom

| Mail                                                                     | When                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Welcome email for a new customer                                         | Somebody has registered                                                                                                                                                                                                           |
| Invitation to an account                                                 | Staff made an account, or added a colleague                                                                                                                                                                                       |
| Invitation to somebody else’s account                                    | Somebody is to be a member of an account                                                                                                                                                                                          |
| Invitation declined, New invitation requested                            | [Whoever was invited](security.md#people-and-accounts) does not want to, or came too late. It goes to whoever sent the invitation                                                                                                 |
| Email address confirmation, Password reset                               | As the names say                                                                                                                                                                                                                  |
| Sign-in address changed                                                  | Staff have changed it, or somebody took a change back. It goes to the address that counts no more                                                                                                                                 |
| Sign-in address changed by its owner                                     | As the name says. It goes to the old address, with a link that [takes it back](security.md#whose-an-address-is)                                                                                                                   |
| Sign-in changed                                                          | A way to sign in was changed, a [key for a program](api.md#a-key) made, a recovery code used, or a browser let in without the second step                                                                                         |
| Two-step sign-in about to end                                            | Staff [take it away](security.md#a-second-step-that-is-lost) in a day                                                                                                                                                             |
| Sign-in code                                                             | Somebody wants to [sign in without the password](security.md#signing-in)                                                                                                                                                          |
| Code for a new password                                                  | Somebody has forgotten theirs, and wants to choose another                                                                                                                                                                        |
| Code to confirm a change                                                 | Somebody who is signed in does something for which wsctl [asks once more who is there](security.md#before-what-weighs-much). The mail says that the code approves that, so that nobody gives it away as if it only signed them in |
| Email codes turned off                                                   | Somebody asked for one who has [switched them off](security.md#signing-in)                                                                                                                                                        |
| Code for a new account                                                   | Somebody wants to [make an account](security.md#who-can-make-an-account) with an address that nobody has here                                                                                                                     |
| Code for a phone call                                                    | Staff [check who is on the phone](security.md#on-the-phone) and send them a code to say                                                                                                                                           |
| Too many wrong passwords                                                 | [As the name says](security.md#wrong-passwords), once in a day at most                                                                                                                                                            |
| Too many wrong codes for the second step                                 | [The same](security.md#wrong-passwords). Somebody knows the password then, or reads the mails                                                                                                                                     |
| Sign-in from a new browser                                               | Somebody signed in with a browser that they had not used before, or not since they were signed out everywhere                                                                                                                     |
| API key about to expire                                                  | A [key for a program](api.md#a-key-of-a-customer) of the account ends within a week, and nothing has replaced it. It goes to whoever made it                                                                                      |
| Permissions requested by a member                                        | A member [asks to do more](security.md#asking-for-more) in the account. It goes to the owner                                                                                                                                      |
| Permissions granted, Permissions declined                                | The answer to that. It goes to the member                                                                                                                                                                                         |
| Accounts merged                                                          | Staff have [made one account of two](billing.md#two-accounts-of-one-customer)                                                                                                                                                     |
| Accounts split again                                                     | Staff have [split two accounts](billing.md#two-accounts-of-one-customer) that had been one for some days                                                                                                                          |
| Account offered to a member, Offer of an account declined                | [An owner wants to hand the account over](security.md#who-owns-an-account). The first goes to the member, the second to the owner                                                                                                 |
| Account about to close                                                   | Staff have [chosen a day](billing.md#closing-an-account) on which the account closes, and want the customer to know                                                                                                               |
| Account stays open                                                       | It was to close, and staff [keep it open](billing.md#closing-an-account) after all                                                                                                                                                |
| Account closed                                                           | The day has come, or [the owner closed the account](security.md#who-owns-an-account)                                                                                                                                              |
| File to sign                                                             | Staff want the customer [to sign a file](support.md#files-of-an-account)                                                                                                                                                          |
| Address of the account changed, New owner of the account                 | As the names say                                                                                                                                                                                                                  |
| Order confirmation                                                       | An order was placed                                                                                                                                                                                                               |
| New invoice                                                              | An invoice was issued on which something is left to pay                                                                                                                                                                           |
| Payment reminder, Overdue notice                                         | [By your rules](billing.md#a-renewal-from-invoice-to-suspension)                                                                                                                                                                  |
| Suspension date changed                                                  | You have [changed](operating.md#changing-the-settings) when unpaid services are suspended, and an overdue notice had named another day                                                                                            |
| Payment under way                                                        | [One was begun that takes some days](billing.md#payments-that-take-some-days), such as a bank debit                                                                                                                               |
| Payment received, Automatic payment failed                               | An invoice was paid, with what it was for, or a kept card was declined, with what depends on it and what comes next                                                                                                               |
| No payment method to charge                                              | [An invoice to be charged has nothing kept for its provider](billing.md#the-payment-provider-of-a-service-and-of-an-invoice)                                                                                                      |
| Card about to expire                                                     | [A kept card is in its last month](billing.md#kept-payment-methods)                                                                                                                                                               |
| Payment request for several invoices                                     | Staff ask for one payment of several invoices                                                                                                                                                                                     |
| Credit note, Debit note                                                  | [Something corrects an invoice](billing.md#correcting-an-invoice)                                                                                                                                                                 |
| Payment refunded, Payment converted to credit                            | Money went back, and staff chose to tell the customer                                                                                                                                                                             |
| Payment recorded, Payout recorded                                        | Staff have [entered money](billing.md#paying) that came or was paid out, and chose to tell the customer. What is still open of an invoice stands with it                                                                          |
| Service ready, Service suspended, Service resumed, Service ended         | The panel has done it                                                                                                                                                                                                             |
| Unpaid service suspended                                                 | A service is suspended for a debt. It names what is unpaid and leads to paying it, and says that the service resumes then if [you have that so](billing.md#suspension-and-deletion)                                               |
| Unpaid service will be terminated soon                                   | A suspended service is [deleted](billing.md#suspension-and-deletion) in some days if nobody pays. It names the day and what is unpaid                                                                                             |
| Password of a service                                                    | [A service is ready](billing.md#one-service), or staff have changed its password. It has a link that shows it once                                                                                                                |
| Temporary access to a website                                            | A customer [lets somebody else into the control panel](integrations.md#somebody-else-in-the-control-panel). It goes to the address that they entered                                                                              |
| Consent to forwarded emails                                              | A customer [forwards mail to somebody outside the account](integrations.md#mail-to-somebody-else). It goes to them                                                                                                                |
| Included amount nearly or completely used                                | A service has used 80 percent, or all, of what [a month includes](billing.md#paying-by-use)                                                                                                                                       |
| Usage limit reached                                                      | What a service has used [costs as much](billing.md#paying-by-use) as the customer has set, if it does not stop for that                                                                                                           |
| New prices                                                               | [A price change](billing.md#new-prices-for-what-runs) was planned with a mail, on the day that was set for it                                                                                                                     |
| Service changed                                                          | A change of plan, term or options was made                                                                                                                                                                                        |
| Service change not made                                                  | Nobody had paid for a [change](billing.md#changing-a-plan) when the next period was billed, so the service stays as it is                                                                                                         |
| Service on a new server                                                  | Its account is at [another server](integrations.md#another-server-for-a-service) now, and staff chose to tell the customer                                                                                                        |
| Cancellation received                                                    | Somebody has cancelled a service, or staff have done it because the customer wants that                                                                                                                                           |
| Withdrawal from contract received                                        | A private customer has [withdrawn from a contract](billing.md#withdrawal-from-a-contract). It says from what, when, and what goes back by when                                                                                    |
| Service about to end                                                     | Staff have [a service end](billing.md#the-end-of-a-service) for another reason, on a day that is still to come                                                                                                                    |
| Service continues                                                        | It was to end, and that was [taken back](billing.md#the-end-of-a-service)                                                                                                                                                         |
| Last day of a service approaching                                        | It [ends by itself](billing.md#a-last-day) in so many days as **Remind about the last day of a service** says. Once for each last day                                                                                             |
| Moved to another customer: for the previous one, and for the new one     | Staff have [given something to another customer](billing.md#another-customer-takes-over) and chosen to tell both                                                                                                                  |
| Domain offered to another customer, Offer of a domain declined           | A customer [hands a domain over](billing.md#a-domain-that-a-customer-hands-over). The first goes to the address that they entered, the second to them                                                                             |
| Domain registered, Domain transferred, Domain renewed                    | The registrar has done it                                                                                                                                                                                                         |
| Domain order to an external recipient                                    | A domain is to be registered, transferred or renewed by [somebody outside](integrations.md#domains-without-a-registrar). Goes to them alone                                                                                       |
| Certificate of a website expiring                                        | The certificate of a [website here](integrations.md#where-domains-lead) is valid for less than two weeks. Once for each certificate                                                                                               |
| Names needed for a certificate                                           | A [certificate that you sell](integrations.md#certificates) is paid, and nobody has said yet for which names it is                                                                                                                |
| Proof needed for a certificate                                           | The authority wants to see something for it that wsctl cannot enter itself                                                                                                                                                        |
| Certificate issued                                                       | The first certificate of a service is there, or another one that the customer has to install                                                                                                                                      |
| Certificate not issued                                                   | The authority has refused it, or nothing came of it                                                                                                                                                                               |
| Ticket received, Reply to a ticket                                       | A ticket was opened, staff answered                                                                                                                                                                                               |
| Ticket closed without a reply                                            | [Nobody has answered staff](support.md#silent-tickets)                                                                                                                                                                            |
| Request to rate the support                                              | A ticket was closed, if [its department asks](support.md#opinions)                                                                                                                                                                |
| Message not accepted                                                     | A mail [from a mailbox](#from-a-mailbox) was refused                                                                                                                                                                              |
| New version of a file                                                    | A file for customers with a product has got a [new version](content.md#versions-of-a-file), and staff chose to mail it                                                                                                            |
| Network issue updated                                                    | Staff told how an issue goes on, and [chose to mail it](content.md#mails-about-the-network)                                                                                                                                       |
| Upcoming maintenance                                                     | Work on the network begins in seven days, and again when it begins tomorrow                                                                                                                                                       |
| Summary of a network issue                                               | It was published first. Goes only to those who want summaries                                                                                                                                                                     |
| Address confirmation for the waiting list                                | A visitor wants to wait for a [product that is sold out](billing.md#products-that-are-sold-out). It has a link that confirms the address                                                                                          |
| Product from the waiting list available                                  | Something is kept for whoever has waited longest. It says until when                                                                                                                                                              |
| Address confirmation for network notifications                           | A visitor wants mails about the network. It has a link that confirms the address                                                                                                                                                  |
| Quote                                                                    | Staff sent it                                                                                                                                                                                                                     |
| Quote created by a customer                                              | A customer had [a quote made of a cart](billing.md#a-quote-that-a-customer-makes). Goes to the address that they named, or to the owner of the account                                                                            |
| Quote about to expire                                                    | It can be accepted for so many more days as its **Reminder** says                                                                                                                                                                 |
| Quote accepted                                                           | The customer accepted it, or staff did so and chose to tell them. It says what is due when                                                                                                                                        |
| Message about a quote                                                    | Staff have written about a [quote](billing.md#quotes)                                                                                                                                                                             |
| Message about a project                                                  | Staff have written to the customer about a [project](projects.md) whose messages they see                                                                                                                                         |
| Task waiting for the customer                                            | A [task was given to the customer](projects.md#tasks-for-the-customer), or opened again                                                                                                                                           |
| Response to a task                                                       | The customer has confirmed such a task or given it back. It says what they ticked and wrote                                                                                                                                       |
| Commission paid out                                                      | A commission became credit                                                                                                                                                                                                        |
| Payout sent                                                              | Staff have [sent credit or commission to a bank account](billing.md#payouts-to-a-bank-account), or have paid an affiliate who [gets invoices](billing.md#invoices-for-affiliates) in any way                                      |
| Commission terms                                                         | Staff have [agreed on another commission](billing.md#affiliates) with an affiliate. It says from when on it is paid                                                                                                               |
| Monthly affiliate report                                                 | [Something came through their link](billing.md#affiliates) in the last month                                                                                                                                                      |
| To staff: new order, To staff: message in a ticket, To staff: failed job | Somebody should look                                                                                                                                                                                                              |
| To staff: cancellation requested, To staff: account details changed      | A customer did that. Staff who do it themselves cause no mail                                                                                                                                                                     |
| To staff: withdrawal from contract                                       | A customer has withdrawn from a contract, or a colleague has recorded that                                                                                                                                                        |
| To staff: file from a customer                                           | A customer [has uploaded a file](support.md#files-of-an-account). Staff who do it for them cause no mail                                                                                                                          |
| To staff: files blocked by the virus check                               | The [virus scanner](operating.md#a-virus-scanner) has found something in files that somebody has sent, or takes none so large. Nobody can load them                                                                               |
| To staff: quote answered                                                 | The customer has accepted a quote or does not want it. Staff who note that themselves cause no mail                                                                                                                               |
| To staff: message about a quote                                          | A customer has written about a quote, or wants to have it changed or offered again                                                                                                                                                |
| To staff: to-do                                                          | A domain or a service needs work by hand, as no registrar or panel does it                                                                                                                                                        |
| To staff: service to set up                                              | The time has come to set up a service that no panel sets up, and no department is chosen for manual work                                                                                                                          |
| To staff: summary of the daily work                                      | The daily work that began at its hour has ended                                                                                                                                                                                   |
| To staff: regular reports                                                | It is the hour of a [mail with reports](operating.md#regular-reports). It also goes to the other addresses that it has                                                                                                            |
| To staff: daily digest                                                   | It is 07:00 or 18:00 for somebody who wants some mails [as a digest](#what-is-sent-and-to-whom)                                                                                                                                   |
| To staff: ticket assigned                                                | A colleague or a rule has given them a ticket. It has [the note](support.md#changing-what-is-there) for them first                                                                                                                |
| To staff: work assigned                                                  | A colleague has given them something else that [waits](operating.md#what-you-are-told), such as an order                                                                                                                          |
| To staff: reply due                                                      | An answer is due soon, or was, and you want [reminders](support.md#when-an-answer-is-due)                                                                                                                                         |
| To staff: reply not sent                                                 | Your answer waited to be sent, and [something came in between](support.md#taking-an-answer-back)                                                                                                                                  |
| To staff: ticket left waiting                                            | [A rule](support.md#tickets-left-waiting) says so                                                                                                                                                                                 |
| To staff: activity in a watched ticket                                   | Something has happened to a [ticket that they watch](support.md#watching-a-ticket)                                                                                                                                                |
| To staff: mentioned in a note                                            | A colleague has named them with an `@`                                                                                                                                                                                            |
| To staff: email to a ticket from a non-participant                       | It [waits for the staff](#mails-from-others)                                                                                                                                                                                      |
| To staff: server unavailable, or available again                         | wsctl [looks at the server every minute](content.md#how-the-servers-are)                                                                                                                                                          |
| To staff: event reported by a program                                    | A program of yours has [reported](api.md#report-an-event) something that happened elsewhere                                                                                                                                       |
| To staff: email bounced                                                  | A mail to somebody outside of the staff [could not be delivered](#mails-that-come-back)                                                                                                                                           |
| To staff: campaign stopped                                               | wsctl has [paused a campaign](#campaigns), or could not begin it                                                                                                                                                                  |
| To staff: payment disputed                                               | A customer [disputes a payment](billing.md#disputes-and-payments-taken-back)                                                                                                                                                      |
| To staff: dispute decided                                                | A dispute is won or lost. The mail says what that means for the payment                                                                                                                                                           |
| To staff: refund failed                                                  | A provider tells that a refund it took has failed, such as one to a closed account                                                                                                                                                |
| To staff: e-invoice delivered or failed                                  | An e-invoice, credit note or debit note [went through Peppol](billing.md#delivery-through-peppol), or could not                                                                                                                   |
| To staff: document rejected by a national invoice system                 | A [national invoice system](billing.md#national-invoice-systems) does not want an invoice, credit note or debit note as it is. The mail says why                                                                                  |
| To staff: invoice of a supplier                                          | A supplier has sent an [e-invoice](billing.md#invoices-of-suppliers), a credit note or a debit note. It goes with all files to the address in **Settings → E-invoices**, and to whomever staff forward one                        |
| To staff: emergency account used                                         | Somebody has signed in with an [emergency account](security.md#staff-with-the-account-of-your-company) while staff need the service of the company                                                                                |

**Customers** get mails in their language. In **Contacts** they see in one table who gets what: the address of the account,
its members and its contacts below each other, and invoices, services, domains, support, affiliate programme and general
beside each other. A tick counts at once. Who hears of the [network](content.md#network-status) is chosen on its page. Mails about signing
in go to the person alone, and so are not in the table.

In **Emails and files** of their account they read again what was sent to it and to its contacts. Each mail stands there once,
with everybody who got it, what it is about and how that stands now. It is found by its subject, by an address, by its kind or
by its year. **Send again** [makes it anew](#send-a-mail-again), with its invoice or quote, for those who get mails of its kind now, up
to 20 times a day. It is not there for a mail that would not be true any more, such as a reminder of an invoice that is paid.
The mail about what [moved to another customer](billing.md#another-customer-takes-over) names it as it was then, whatever
the other one has made of it since.
Mails about signing in are there too, for the person who got them and for nobody else, and cannot be sent again. What was
secret in a mail is not kept.

**Staff** open a mail from the records of its customer or from the log of all of them. They see it as its reader has it, as
plain text and as its source, with the files that went with it, what it is about and what became of it: when it was written
and sent, through which account, and whether a mail server gave it back. That somebody has read it is not known, because
wsctl does not watch readers. **Download** saves it as an EML file, which every mail program opens. What was secret in it is
not there. The files are made anew from what they are about, so one that was deleted since is not there either.

With **Let customers choose their emails** in the settings, the owner of an account can take a tick from its address too, as soon
as somebody else gets that kind. If nobody else gets it any more, it goes to the address of the account again, so that no mail
is lost. What staff write to somebody by hand goes there in any case. Without the setting the address gets everything.

**Staff** choose in their profile what they get mails about: messages in tickets, new orders, cancellations and changed
details of customers, failed tasks, servers that no longer answer, [events that other programs report](api.md#report-an-event), mails to customers that come back, work on domains that is left to them, a summary of the daily work, differences
at registrars, [too many failed sign-ins](security.md#block-list), and the use of an [emergency
account](security.md#staff-with-the-account-of-your-company). Everybody reads
them in their own language, and only hears of what their [role](first-steps.md#9-colleagues) lets them see. **Settings → Event
notifications** shows [who gets which](notifications.md#who-is-told-of-what), beside what programs and chats are told.

For each of these they choose **Immediately**, **Digest** or **Off**. The digest is one mail a day, at 07:00 or 18:00 of their own time,
with the subject and the address of everything that was gathered since the last one. A day on which nothing happened has none. What names
somebody, happens to a ticket that they watch, or reminds of an [answer that is due](support.md#when-an-answer-is-due) always comes
at once.

- A message in a ticket goes to all who work for its department, and to whoever works for all departments. Once someone has the
  ticket, it goes to them alone.
- The address of the department is told of each message too, for teams that share a mailbox.
- What nobody among the staff would get goes to the **Company email address**, so that nothing is missed.

The mails about invoices, credit notes, debit notes and quotes have the document with them, as PDF, and its
[e-invoice](billing.md#e-invoices) for an account that receives XRechnung, unless you [switch that
off](customizing.md#invoices-and-quotes-as-pdf). Every mail ends with the name and the address of your company and
the links of your pages. Your [logo](customizing.md#mails) is the only picture in them, and wsctl does not track who
opens them.

A mail is written at the moment when it goes out. What is no longer true by then is not sent, such as the reminder of an
invoice that was paid a minute ago.

## Change a text

**Settings → Email templates** shows the mails in the order in which a customer gets them, on the days that your settings
say, and how many of each were sent in the last 30 days. **Edit days** leads to those settings. An empty square is a mail
that is switched off or that the settings leave out. **All** is a list of every mail, in which you can look for words: it
finds them in the name and in the text of each language. Tick some there to switch them off or on, or to restore their
default text.

Each mail has a text for each language, and beside it stands how it arrives: with **HTML**, as **Plain text**, and in the
**Inbox**, where the subject and the first words are all that there is. The plain text says before a link what its button says. Names and numbers are made up until you choose
one of the last ten mails of its kind in the list above. Then they are those of that customer, as they are now. The list has only
mails that your role may read, and none with a link or a code that let somebody in. Passwords are dots. Until you change a text, it is the one that comes with wsctl. **Send test email** sends what is in the form to your own
address. The menu at the top has **Restore default text**, and **Turn off**, which stops a mail for everyone, so think
twice about those with a code to sign in or a link to choose a password. The mails with a link that lets somebody in, and
those that warn of a changed sign-in, address or owner, are changed only by a role with **Everything**.

wsctl keeps what a text was: **Earlier versions** says who changed it when. Open one, and it stands beside the text of
today, passage by passage. Tick what you want back and save. **Compare with default text** does the same with the words
that come with wsctl. When an update of wsctl brings other words for a text that you have changed, the list says **New
default text**. Look at them there and take over what you like. **Keep custom text** says that you have seen them.

If you change a text in one language only, those who read another one still get the text that comes with wsctl. The list and
the page of the mail say for which languages that is so: of those that customers can
[choose](languages.md), or for mails to staff of those that your administrators read. **Missing languages** in the list has
all such mails. With a [template of your own](#custom-templates) they get the text in
the default language.

The mails of wsctl are records. The subject says what has happened, and stands above the mail as its title. Customers are
greeted with their name, as it is usual in their language. Then come the values, each with its name, and at the end a button
to the page where the reader goes on. A sentence is only there where a value is not enough, such as when the reader may have to
act because somebody else has signed in. Mails to staff have no greeting, as they get many of them. Neither has what one of
you has written, such as an answer in a ticket: whoever writes it greets the customer, as [canned
replies](support.md#writing) do with `{{name}}`.

That is also how you change them:

- **Subject** is what a list of mails shows. **Title** stands above the mail. Leave it empty, and that is the subject.
- **Values** has a row for each value, with its name and what it says. Drag a row by its grip to put it elsewhere, or press the
  grip, choose a place with the arrow keys and press it again. **Shown** says whether the row is always there, or only if there is a
  value: a service without a domain needs no row for one.
- **Text at the top** is for sentences above all others, such as a greeting, and **Text** for those below. **Button** leads to the
  page of the mail. Each can be added and taken out, and dragged by its grip to another place.

To have wsctl fill something in, type `{` in a field or press the plus at its end, and choose. Beside each name stands what
it is in the mail that you see.

A [template of your own](#custom-templates) is one text, which can be a letter all the same, and so is what stands under **Text**.
Texts are plain, without HTML. Words in double braces are replaced. This is the whole of it:

```text
Service: {{product}}{{#domain}}, {{domain}}{{/domain}}
Due date: {{dueOn}}

{{link}}
```

- `{{product}}` becomes the name of the product.
- What stands between `{{#domain}}` and `{{/domain}}` is only sent if there is a domain, and between `{{^domain}}` and
  `{{/domain}}` only if there is none.
- Every mail knows `{{greeting}}`, `{{name}}`, `{{company}}` and `{{signature}}`.
- Some words are lists, such as `{{#lines}}` in the mails about orders, invoices and quotes. What stands between it and
  `{{/lines}}` is said once for each entry, and there you can insert what an entry has, but no other list:

```text
{{#lines}}
- {{description}}: {{amount}}
{{/lines}}
```

- Some words can name several things at once: `{{invoice}}`, `{{holdings}}`, `{{nameservers}}` and `{{permissions}}`. In front of
  them you can write one word for one and another for several, as `{{one.invoice}}` is only there if the mail is about one
  invoice, and `{{several.invoice}}` if it is about more:

```text
{{#one.invoice}}
Invoice: {{one.invoice}}
{{/one.invoice}}
{{#several.invoice}}
Invoices: {{several.invoice}}
{{/several.invoice}}
```

- [Custom fields](fields.md) are named by their key: `{{fields.tax_office}}` is what the customer filled in, and in mails about a
  service `{{serviceFields.project}}` is what was filled in for that. One that is empty or not there says nothing, and passwords
  and what is only for staff never do. `{{#fields.tax_office}}` and `{{/fields.tax_office}}` keep a sentence for those who filled it in.

A text with a word that the mail does not know is refused, so a typing error never reaches a customer.

### How a text becomes a mail

The lines of a text decide how the mail looks. None of this needs a mark of its own:

| A line that only has                                                             | becomes                                                                                                                                                      |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `# ` and some words, as the first line of all                                    | the title of the mail, where that is not to be its subject. In a mail about a ticket the subject is that of the ticket, and the title says what has happened |
| a name, a colon and a value, such as `Due date: {{dueOn}}`                       | a row in which the name stands in front of the value                                                                                                         |
| a name, a colon and what somebody gets in with, such as `Password: {{password}}` | the same in letters that nobody mixes up. One press on it marks all of it, to be copied                                                                      |
| `{{items}}`                                                                      | a table with what each line costs at its end. `Total: {{total}}` in the line below is its last row                                                           |
| `{{code}}`                                                                       | the code in large letters                                                                                                                                    |
| `{{message}}`, in mails about tickets, quotes and projects                       | the message as its page shows it, with its links, lists and code. A line above it says who has written it                                                    |
| `{{link}}`                                                                       | a button that says what it leads to, such as **View invoice**                                                                                                |
| `[Progress](https://status.example.com)`, with a name and an address of yours    | a button with that name, which leads there. **Button to another page** in the editor writes it                                                               |

Within a sentence, each of them is a word like any other. Whoever reads mails without HTML gets the text just as it is written
here, with the address in full.

Lists of mails show the beginning of a mail beside its subject. wsctl makes that of your text as well: of what it says up to the
button, without the greeting. It is above the mail beside your text. A password or a link that lets somebody in is never in it, as
it also stands on the screen of a locked phone.

### Sender, copies and files

Each mail can have its own sender, people who get a copy, and up to ten files that go along. They are below its text, under
**Sender, copies and files**.

An answer to a ticket comes in the name of whoever wrote it and of your company, such as “Ada, Aoi Hosting”, unless the mail has a
sender of its own. Below its button stand the five messages before it, which `{{#earlier}}` has. Of a long one there is the beginning.
Those who only [get copies](support.md#what-customers-do-in-a-ticket) do not learn what was said before, as they cannot open the ticket either.

- Your mail server has to accept another **Address of the sender**. Answers go to that address as well, except for mails about
  tickets. While you enter it, you see whether its domain has SPF, DKIM and DMARC: without them, mails from there easily count as
  forged and end up as spam.
- The readers see who is under **Copies to**, but not who is under **Blind copies to**. When a mail goes to a customer and to their contacts,
  each address gets one copy, in the language of the customer.
- Copies come without passwords and without links with which someone gets into an account.
- An address whose [mailbox wsctl reads](#from-a-mailbox) gets no copies, because they would become tickets.

### Around every mail

In **Settings → Emails** are the texts that stand above and below every mail to customers, and the **Signature**. A mail beside
them shows how they look as soon as you save. The signature ends every
mail that wsctl sends to customers, or stands where a text says `{{signature}}`. Each can be in any language. Without a
signature of yours the mails of wsctl have none, and `{{signature}}` becomes a greeting with the name of your company.

Below every mail to customers are the name and the address of your company, the links of your pages, and a link to
[the state of the network](content.md#mails-about-the-network) for whoever may see that. If [customers choose which mails they
get](#what-is-sent-and-to-whom), a link leads the owner of an account there.

**Copy of every email** is an address that gets all that wsctl sends, for an archive. Your tests are not among it.

## Write to customers

- **Write email** on the page of a customer is [for that one](#to-one-customer). The same on the page of a service, a
  domain, an invoice or a project is for its customer, and the text can insert what there is to say about it. A mail about an
  invoice has its files with it, as the mails of wsctl do.
- [Campaigns](#campaigns) in **Customers → Mailings** are for many: for all, or for those who meet conditions, such as
  everybody on one server. They go out in portions that you can stop.
- [Follow-ups](#follow-ups) are there too. They go out by themselves, some days before or after something.
- Tick some in **Customers → Customers**, and **Write email** goes to those.
- **Write to customers** in the list of orders is for those who placed the orders that you chose there.

The text can insert the same words as a template. If the conditions ask for services, such as those on one server, the list of services in
a mailing has only those, each with its server. In a mail to a customer these are lists of their services, their domains and
the invoices that they still have to pay.

A mail to many is written in any number of languages, and each of them gets it in theirs. **Category** says what it is: news
and offers go only to those who agreed to get them, with a link to unsubscribe.

### To one customer

- **Recipients** are the owner of the account and the contacts who get copies of such mails. You can tick others or
  fewer. It says there who does not see in the account what the mail is about, such as an invoice: they get it all the same if
  you tick them.
- **Language** is the one that the first of them reads. The mail is written in that one only, and a template is taken in it.
- **Preview** shows the mail as the first of them gets it, with their name and what the text says about the service, the
  domain or the invoice. **Send test email** sends it to yourself like that.
- **Sender** is the company as usual, you by name with the usual address, or a sender that an email template has.
- **Files of the account** are those that you keep under **Files** of the customer. **Attachments** come from your
  computer: they go along, and are kept there too, where only staff see them.
- **Latest emails** are those that the customer got before.

For half a minute after **Send** you can press **Undo**: nothing has gone out then, and you go on with what you have written.
If you leave the page, the mail goes out.

### Send a mail again

Every mail that a customer got is under **Emails** of the customer, and among **Operations → Logs → Sent emails**. **Send
again** makes it anew from what it was about: choose who of the account gets it and in which language, and see it before it
goes out. A contact can have it if they get copies of such mails or may see in the account what it is about: a mail about an
invoice does not go to somebody who is there for support only. It has the files that it had, as they are now. Mails with a link that lets somebody in, such as those for a new
password, cannot go again, as nobody else may have that link: those who need one ask for a new one.

Here and in **Operations → Logs → Sent emails** everybody finds the mails that tell of what they may see: those about
invoices, payments and quotes need **Billing**, those about services and domains **Services**, those about orders **Orders**, and
those about the account and signing in **Customers**. Mails about a ticket or a project are for whoever sees that one.

### Mails that come back

A mail server that takes a mail and cannot deliver it after all writes a report to the sender. wsctl understands these reports
if it [reads the mailbox](#from-a-mailbox) of the address from which it sends, or is [handed](#from-the-mail-server) what
arrives there. Otherwise a mail that came back counts as sent, as wsctl cannot know better.

- The mail is then **Bounced** in **Operations → Logs → Sent emails**, with what the server said, and so it is with
  the notices of a domain and in a [campaign](#campaigns).
- Whoever chose **Bounced emails** in their profile gets a mail about it, unless another mail to the same
  address came back within the last 30 days. It names the address and leads to the mail, which opens for whoever may
  read it. Mails of campaigns are only counted there.
- **Operations → Status → Health** says how many came back in the last seven days.
- The event **Email bounced** can [tell a program](notifications.md).

wsctl still sends to such an address, as only you can find out whether it is wrong or the mailbox was full. Ask the customer
for another one: nobody reads the invoices that go there.

A report is known by its form, which RFC 3464 describes, and by the ID of the mail that it is about. What servers write in
other forms, and reports of mails that wsctl did not send, are **Ignored** among the received mails. That a mail is only late
is not noted.

### Custom templates

What you write again and again, write once: **New template** in **Settings → Email templates** makes one, which then
stands under **Custom**. Say first what it is about, as that decides what you can insert: a customer, a service, a domain,
an invoice or a project. It can begin with the texts of another template, such as those of **Service ready** for a product
with a welcome of its own. Then choose it under **Template** when you
write a mail, and change what is different this time. Its sender, its copies and its files go with the mail. Whoever may
change the setup can also keep what they just wrote with **Save as template**, named by its subject.

**Template** also offers the texts of the messages of wsctl that fit, such as **Payment reminder** for a mail about an
invoice, in the words that you gave them. Only their text is taken.

A template about a service can also welcome customers or take leave of them. Choose it at the product: as its welcome it takes
the place of **Service ready**, as its farewell the one of **Service ended**. The page of the template says under **Use**
which products have it.

### News and offers

**Category** says what a mail is: a **Notice** of something that concerns its readers, such as works on their server, **News**, or
an **Offer**. A notice goes to everybody whom you mean. News and offers go only to those who have said that they want such
mails, and each has a link to unsubscribe. Customers choose once, for both together. Closed accounts never get any of these mails.

Customers choose how many they want: **All**, **One per quarter** or **None**. The link in each mail leads to that choice without
signing in, and it is in their profile and in yours of them. The button with which a mail program unsubscribes ends all of them
at once. The choice is about news and offers alone, as invoices and what concerns a service have to arrive.

Whoever wants one per quarter gets the first that is sent in it, and is passed over by all others until the next quarter begins, in
the time zone of your company. A follow-up that they miss that way does not reach them later. Once an account has another
address, a link that went to the one before can still end the news, and nothing else.

Each customer gets the text in their language, and where that is missing, the first one. **Send test email** sends you the text
of one language with your own name in it.

### Conditions

Campaigns and follow-ups say whom they mean in the same way. What you leave empty makes no difference, and of several ticks in
one list one has to apply:

- the status of the account, its group, the country of its address, its language, and the days between which it was
  registered,
- services: of which products, with which running add-ons, on which servers, in which billing cycles and statuses, and how
  many of them, at least and at most; zero for both means those who have none,
- domains: with which extensions, in which statuses, and how many,
- [custom fields](fields.md) of customers: that one is filled in or ticked, or has one of some values.

Every condition must apply. **Take conditions from a mailing** begins with those of one that you have written before. To mean those who have Starter and no Business, add two conditions on services. Below the
conditions stands how many customers they mean at the moment, and with several of them how many each leaves of those before it,
so you see which one leaves out too many.

A group, a product, an add-on, a server or a custom field that a condition names cannot be deleted while a follow-up or a campaign that has not
begun names it.

### Campaigns

**Customers → Mailings** has all mails to many in one list: first what is on its way or planned, then the follow-ups, then the
drafts and what was sent, with whom each is for, who has written it, how many are done and how many failed. You can narrow it
down to a category or to those that one of you has written.

A campaign is a draft until you send it, and until then you can change everything on its page. It saves itself once you stop
typing for two seconds. **Begin with a template** puts the
words of one of your templates, or of a message of wsctl, in the place of the text.

Each customer gets it in their language, if it has a text in that. Whoever has none gets the **Substitute language**, if you choose
one, and otherwise yours, or whichever there is.

It comes from your usual **Sender**, or from another one that you choose: from you by name with the usual address, or from a sender of
your [mail templates](#sender-copies-and-files). Your mail server has to accept those, so only who may change the settings can add one.

The conditions say whom it is for. **Customers without them** means those who have no such service or domain. **Save conditions** keeps
them under a name, and **Saved conditions** puts them into the next campaign or follow-up. Under a name that is there already
they take the place of those before; mailings that began with them keep their own.

The figures of a campaign say how many customers the conditions match, and how many of them get no mail:

- **Skipped** are those who want no news, or have had their one of this quarter, if the mail is one, and those whose last mail [came back](#mails-that-come-back).
  They are in again as soon as a later mail arrives at their address.
- **Excluded** are those whom you have taken out by hand. Press the number of **Recipients** to see everybody by name, look for
  somebody, and leave them out or take them in again. The conditions stay as they are.

The button with the number of mails asks once more before anything goes out: it says in how many portions and how long that takes,
and in which language each customer reads the mail. Enter a **Start time**, or leave it empty to begin in two minutes. Until
it begins, **Back to draft** takes it back, and nobody has got anything. What is not saved yet has to be saved before.

When it begins, wsctl settles who gets it: those whom the conditions mean at that moment. Who becomes a customer
afterwards does not get it, and who closes the account, does not want news any more or gets other news for the quarter before it
is their turn is skipped.

It then goes out in portions: **Customers per batch**, and after **Minutes between batches** the next. The page of
the campaign shows a square for each customer and when each portion went out, how many are waiting, on their way, sent, came back,
failed and skipped, and for each customer the language, the portion, what became of the mail and why it failed. **Export** has the same of all of them in a CSV file. You can **Pause**, or
**End early**, after which nobody else gets it. While it is paused, you can change the portions before you press **Resume**, and
have the mails that failed sent once more. **Send failed emails again** does that also when a campaign is over. Nobody gets a mail
twice. **Duplicate** starts a new draft with the same conditions, text and files, so a campaign can be sent again to whoever is meant
then.

**Attachments** go along with every mail: up to ten files, of the types and the size that you accept in
tickets. You add and remove them as long as the campaign is a draft. A campaign does not begin while one of its files still
waits for the [virus scanner](operating.md#a-virus-scanner) or is blocked by it.

**Save as template** in the menu of any campaign keeps a copy of it for others, with its conditions, its text in every language, its
sender, its portions and its files. Templates stand under **Templates** in **Customers → Mailings**, and nothing ever goes out from one.
**New campaign** on the page of a template begins a draft with all that it has, and so does its name at the top of the page for a new
campaign. What you change in a template afterwards does not change the campaigns that began with it.

What the campaign has brought about stands there too. Whoever answers the mail writes to a department, and the ticket that
comes of it stands beside their name, for staff who may see it. If the mail was one with news, those are counted who have ended the
news within 14 days. wsctl does not find out who has opened a mail or followed a link in it. How many have followed one, and what
they ordered, tells a [tracking link](billing.md#tracking-links) in the text.

If the campaign is about a [promotion](billing.md#promotions), choose it under **Promotion**. Its page then says how many of the
recipients have ordered with that code since their mail went out, and what was paid for that, and names the order of each. Orders
of the same code before the mail, or by somebody who got none, do not count. Who may not see orders or the reports about promotions
sees the number alone.

A campaign pauses by itself if too many of its mails do not arrive, as mail servers think less of a sender whose mails often
reach nobody. That is its **Failure limit** in percent, which counts once ten mails or more are through; without one it goes on
whatever happens. The page then says what the mail server answered, and after **Resume** it counts anew.
It also pauses if the next mails cannot be prepared, and one that cannot begin at its time is a draft again. The staff who want to
know of failed tasks get a mail with the reason each time.

### Follow-ups

A follow-up goes out with the [daily work](operating.md#the-daily-work), a number of days

- after somebody has registered,
- after an order with services that you name was accepted,
- after an order with services that you name was placed that is still unpaid,
- after somebody has left something in the cart,
- before a service that you name is renewed, or
- after a service that you name has ended, whether it was deleted or cancelled.

A mail about an unpaid order can name its invoice, and `{{link}}` in it leads there, so that the customer can pay at once. It is
for a word of your own, such as whether something stood in the way: the
[reminders](billing.md#a-renewal-from-invoice-to-suspension) of invoices go out besides. Whoever has paid by that day, has said
that the money is on its way, or has promised a day does not get it.

A mail about a cart counts from the last change of it, from 1 to 60 days. `{{holdings}}` names what is in it that you still sell, and
`{{link}}` leads there; whoever is not signed in does that first. It is always news or an offer, never a notice, because many countries allow
such mail only with consent. wsctl knows the cart of whoever [is signed in](customizing.md#the-cart-and-the-checkout), so visitors
without an account get none. In an account with several people it is about the cart of the owner. Who orders or empties the cart before
that day gets no mail.

Each customer gets it once for each such event: once per order, once per cart, once per renewal, once per service that ended. It applies
from the day on which you turn it on; what happened before is not made up for, also when you turn it off and on again. If
the daily work did not run for some days, the next one sends what was due on them.

The page of a follow-up says who gets it in the next 60 days, on which day and for which service, as far as that is known today: of
a service only the next renewal counts. **Skip** leaves out one of these mails, and until its day has passed you can take it
in again. Below them stand the mails that went out, with what became of each and the ticket in which somebody has answered.
**Turn off** and **Turn on** need no form. While you fill in the form, the same list shows whom your conditions mean.

A follow-up has a **Sender** and a **Substitute language** as a campaign has.

A follow-up that names services can still have conditions on the customer: to win back those whose service has ended and who
have no other, add a condition on active services with **Customers without them**.

### Newsletters from another program

If you write your newsletters with [Brevo, listmonk or Mautic](integrations.md#programs-for-newsletters), wsctl keeps your list there
up to date, and somebody who unsubscribes there has unsubscribed here too. A [plugin](plugins.md#a-program-for-newsletters) can bring another
program. There is [none for Mailchimp](integrations.md#mailchimp), into which you can load a file.

**Who is on the list**: whoever wants **All** news and offers and has an account that is not closed. Customers who want one per quarter
are not on it, as the program would not know which one that is. Write to them with a campaign of wsctl. Several accounts with one
address are one entry, and count together.

**What the program knows** of each: name, company, language, country and customer group, the products of which something runs, how many
orders were accepted and when the last one was placed, since when they are a customer, and how much they have paid in all, in your currency.
So you can write there to those who have one product and not another, or who have not ordered for a year.

**Who unsubscribes there** withdraws the consent here, for every account with that address. The log of each account names the program. They are
back on the list once they choose **All** here again, and not before. Whoever was known to the program already, and had unsubscribed
there before they agreed here, is on the list again. Whoever unsubscribed there after that is not, and their consent here ends.

wsctl compares the list with your customers every quarter of an hour, and tells the program of up to 200 addresses at once. If there are
more, it goes on a minute later. Somebody with a new address stays the same person there. An address that no account has any more is deleted
there, also when a customer is [erased](security.md#erasing-a-customer).

The page of the connection says how many are subscribed, how many have unsubscribed, and which addresses the program rejected, with what it
said. A rejected address is tried again once something about the customer changes, or when you choose **Compare now**. Only staff
who may see customers see that.

If you turn the connection off, the list stays as it is, and unsubscribing there has no effect here until you turn it on again. An address that
no account has any more by then stays there, so delete it there yourself. If you enter another list, wsctl begins anew with that one and
leaves the former one alone.

## Mail accounts

**Settings → Email accounts** has the accounts at mail servers that wsctl uses, for two things:

- **Tickets for department**: wsctl reads the mailbox and makes [tickets](#from-a-mailbox) of what arrives.
- **Send all emails from this account**: everything that wsctl sends goes out through it, from its address. Only one
  account does this. It takes precedence over `WSCTL_SMTP_HOST`, and [a service](#without-a-mail-server) over it.

An account can do both. The form begins with the address: from the DNS of its domain wsctl sees whether Google or Microsoft
keeps the mailbox, or which servers the domain names for it, and fills in what it can. You can change all of it.

Before an account is saved, wsctl signs in at its servers, so that one which does not work is not there.
**Test** does it again at any time, sends you a mail if wsctl sends from the account, and reads its mailbox. The page lists each of
these steps with how long it took, so that you see at which of them it ended.
As links to sign in go out through these accounts, only a role with **Everything** changes them.

| Provider                      | What you enter                                                                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A mail server with a password | Its servers under **Reading (IMAP)** and **Sending (SMTP)**, or one of them, and the password                                                            |
| Google                        | The client ID and the client secret of an OAuth client. Its type is web application                                                                      |
| Microsoft 365                 | The tenant, the client ID and the client secret of an app registration, into which either the owner of the mailbox lets wsctl or an administrator        |
| Another provider with OAuth 2 | Its servers, its addresses for the consent and for tokens, the scopes, the client ID and the client secret                                               |
| Mailgun, SendGrid, SparkPost  | The password of an SMTP user, or an API key that may send, and the region where the provider has one. The domain of the address has to be verified there |

wsctl seals passwords, keys and tokens with the [secret key](configuration.md#the-secret-key). Nobody sees them again on
the pages. POP3 is not supported.

The page of an account has when something last went well, how each of the last 30 days went, and the last test. Of a mailbox
that wsctl reads it says how many mails came today, how many of them were not accepted, and when it is read next. Its last
mails are listed with the ticket that each has become, or with the reason why it did not. Of the account that sends it says
how many mails left today and how many came back in 30 days. Below are the mails that nobody got, and the
records of its domain for SPF, DKIM and DMARC, with [what the last test email has shown](#whether-mails-count-as-genuine).

If the password or the client secret ends some day, enter that day as **Valid until**. wsctl tells the staff [two weeks
before](integrations.md#a-key-that-ends).

### Google and Microsoft

These let a program into a mailbox only if its owner consents. The form shows the address to which people come back from there,
such as `https://my.example.com/api/mail-accounts/consent`. Enter it at the provider exactly like that.

- **Google:** in the Google Cloud console, enable the Gmail API, and make an OAuth client for a web application with that
  address as redirect URI. The scope is `https://mail.google.com/`, one of those that Google
  [restricts](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification). So it
  depends on the mailbox what you choose for the app:
  - For a mailbox of your Google Workspace, make the app **Internal**. Google reviews none of these, and the consent does not end by itself.
  - For an address at gmail.com the app can only be **External**. As long as it is in testing, its consent ends after seven days. Once it
    is published, Google wants to review it, and wants a security assessment by somebody whom it approves at least every 12 months. It
    makes an exception for personal use: an app that only you use, or a few people whom you know personally. So do not publish it for
    anything else. A mailbox of a Google Workspace is the better one for a company.
- **Microsoft 365:** in Microsoft Entra, register an app with that address as redirect URI of the platform web. Give it the
  delegated permissions `IMAP.AccessAsUser.All` of Office 365 Exchange Online, and `Mail.Send` and `offline_access` of
  Microsoft Graph, and make a client secret. A client secret ends after two years at the latest: enter that day as **Valid
  until**, and **Replace** the secret before it.

Save the account, then press **Sign in at the provider** and sign in there **as the mailbox**, not as yourself. wsctl
renews the consent by itself from then on. If the owner takes it back, the account shows what the provider said, and you
sign in once more. The same is necessary after a change of the address or the client ID.

wsctl sends through Microsoft Graph, so the organization can leave authenticated SMTP turned off. Graph delivers a mail to
everybody whom it names. So who gets a copy of a mail sees only their own address in it. Every mail is also among the sent
items of the mailbox.

### Microsoft without signing in

Nobody signs in to a shared mailbox, and a consent ends with the account of whoever gave it. With **Microsoft 365 (app-only)**, an administrator of the organization lets in the app itself:

1. In Microsoft Entra, register an app and make a client secret. It needs no redirect URI.
2. Give it the application permission `Mail.Send` of Microsoft Graph if wsctl sends from the account, and `IMAP.AccessAsApp`
   of Office 365 Exchange Online if it reads it. Press **Grant admin consent** there.
3. To read, let the app into this mailbox with Exchange Online PowerShell. `<object ID>` is that of the app under **Enterprise
   applications**, which is another one than under **App registrations**:

   ```powershell
   New-ServicePrincipal -AppId <client ID> -ObjectId <object ID>
   Add-MailboxPermission -Identity support@example.com -User <object ID> -AccessRights FullAccess
   ```

The application permission `Mail.Send` holds for every mailbox of the organization. To let wsctl send from this one alone,
leave it out, and give the app the role `Application Mail.Send` [for this mailbox in Exchange
Online](https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac) instead. The address of the account has to be the
username of the mailbox at Microsoft.

### Without a mail server

Many networks let no connection to a mail server out. A service that takes mails over HTTPS helps there. **Postmark** comes with
wsctl, and [a plugin](plugins.md#a-service-that-delivers-emails) can bring others. The mail accounts of Mailgun, SendGrid and SparkPost
above use SMTP.

Choose the service under **Settings → All connections → New connection**, and enter from which address it sends and its key. While **Send
all emails through it** is on, it goes before every mail account and before `WSCTL_SMTP_HOST`. Switch it off, and the mail
account that sends goes on by itself. Only a role with **Everything** changes it, as with mail accounts.

For Postmark:

1. Verify the domain of the address under **Sender Signatures** there.
2. Make a server of the type **Live**. One of the type **Sandbox** takes mails and delivers none. Enter its **Server API token**.
3. If you write [news and offers](#news-and-offers), make a message stream of the type **Broadcast** there, as Postmark wants them apart
   from invoices and other mails to one person. Enter its ID as **Message stream for newsletters**.

wsctl hands over one mail for each reader. So who gets a copy of a mail sees only their own address in it. What comes back is
kept by the service: wsctl does not hear of it, and [Mails that come back](#mails-that-come-back) stays empty. Postmark takes no
more mails for an address from which one has come back, and says so in **Sent emails**.

Postmark signs the mails with a key of its own. **Settings → Sender domains** says [whether they count as
genuine](#whether-mails-count-as-genuine), once a test email from there has arrived.

> **This was never tried with a real Postmark.** It is written from the public reference of its API. Send yourself a test email
> before you rely on it.

## Tickets by mail

Customers can write to your support address, and can answer mails about tickets. wsctl makes a ticket of each message,
or adds it to the one that it answers.

There are two ways for that. They can be used at the same time, for different departments:

- wsctl takes the messages out of [a mailbox](#from-a-mailbox). This needs nothing but the mailbox.
- Your mail server [hands them over](#from-the-mail-server). Then they are in wsctl at once, and the mail server tells a
  sender why a message was refused.

### From a mailbox

Make a mailbox for the department that nothing else reads, and add it as a [mail account](#mail-accounts) with **Tickets
for department**. wsctl looks into it every two minutes, or as
often as you say under **Check every**, and takes out up to 50 messages in one go.

**Every message is deleted from the mailbox** once wsctl has it in its database. Whatever arrives there is for the
department, even if it was written to another address. If the department has no address yet, it gets that of the
mailbox.

- If wsctl was interrupted, a message is neither lost nor in wsctl twice.
- A message that wsctl does not accept is in **Operations → Logs → Received emails** all the same. If it is too large
  or empty, if the department is for **Customers only** or takes no **New tickets by email**, or if the ticket is closed,
  its sender gets a mail that says so, at most three within a day.
- If the mailbox cannot be read, wsctl asks again less and less often, at least once an hour. After five times the staff
  get a mail, and the account shows what the server said.
- If a single message cannot be read or filed, or wsctl ended while it read it, it stays in the mailbox, and the others do
  not wait for it. wsctl tries it again by itself for about three hours. After that it is in **Operations → Status → Health** as **Process a received email**, and the staff get a mail about it. Press **Try again** there once the cause is gone, or answer the message in
  the mailbox and delete it.
- If the mail server does not delete a message that wsctl has, the staff get a mail as well. wsctl goes on reading the
  mailbox, and takes in no message twice.
- wsctl does not write to the mailbox when there is something new in a ticket, as it would only read that itself. The
  staff are told at their own addresses.

### From the mail server

1. Give the department its address in **Settings → Departments**, and further ones if it has several.
2. Let your mail server pass the messages for these addresses to `wsctl receive` on standard input. It should run as the user
   of `wsctl serve`, as it needs the same variables and stores attachments.

With Postfix, a transport of its own runs [the program](installation.md#the-program) as the user `wsctl`:

```ini
# /etc/postfix/master.cf
wsctl unix - n n - 4 pipe
  flags=DRhu user=wsctl argv=/opt/wsctl/bin/wsctl receive

# /etc/postfix/main.cf
transport_maps = hash:/etc/postfix/transport
wsctl_destination_recipient_limit = 1

# /etc/postfix/transport
support@example.com wsctl:
```

Run `postmap /etc/postfix/transport` after that and reload Postfix. The address has to be one that Postfix takes mail for. If
a line in `/etc/aliases` starts the command instead, Postfix runs it as `nobody`, who can read neither the file with the
variables nor store anything.

wsctl also tells the address of the department about a new message. If everything for it goes into wsctl, that mail
comes back, and wsctl ignores it. The staff are told at their own addresses in any case.

The exit code tells the mail server what became of the message. The command says nothing of what is broken, as the mail server sends on
to the sender what it says. Look with [`doctor`](installation.md#check-it), or add `--log-level debug` for as long as you need it.

To see what would become of a message, hand it over with `--dry-run`. Nothing is taken in, no mail goes out, and the log does not have it:

```console
$ wsctl receive --dry-run < message.eml
Reply. Nothing was taken in.

Ticket    TK2NJGA4
Customer  Ada Lovelace
From      ada@example.com
To        support@example.com
Subject   Re: My website is slow [#TK2NJGA4]
```

If nobody would get to read it, the reason stands there, with the [filter](#what-became-of-a-mail) that has kept it out. The command ends
with the same code as in earnest. Only that the files of the message can be stored is not tried. Save a message that gave you trouble in your mail program to try it.

| Code | Meaning                                                                                                                  |
| ---- | ------------------------------------------------------------------------------------------------------------------------ |
| 0    | It is in a ticket, or was [ignored](#what-became-of-a-mail)                                                              |
| 65   | It cannot be read, is larger than 32 MiB, is empty, or does not say who sent it                                          |
| 67   | No department has this address                                                                                           |
| 75   | Try again later, for example because the database is not there                                                           |
| 77   | The department is for **Customers only**, and the sender is none, or the ticket is closed and mails do not open it again |
| 77   | The department takes no **New tickets by email**, and the message answers no ticket                                      |

### How wsctl reads a message

- An answer is known by the number of the ticket in its subject, such as `[#TK2NJGA4]`, or else by what its headers say that it
  answers. It is added at once if its sender has a part in that ticket. From anyone else it
  [waits for the staff](#mails-from-others).
- It opens a closed ticket again. Switch off **Reopen closed tickets by email** in **Settings → Support** to have it
  refused instead. Its sender is told to write a new message.
- A message that answers no ticket opens a new one, unless the department takes no **New tickets by email**. Then its
  sender is told to write on your website.
- A message from the address of a customer, or of a member who may use support, belongs to their account, once they have
  shown that [the address is theirs](security.md#whose-an-address-is). If the member is limited to [one
  website](security.md#how-far-a-member-gets), an answer to a ticket about something else waits for a decision, like that of a stranger.
- Mails about tickets begin with the line "Please type your reply above this line", in the language of the reader. What
  stands below it is left out, with the words by which a mail program introduces what it quotes. If somebody answers below
  the quotation, or passes a mail on, nothing is lost: the text is taken as it is.
- Automatic answers, mailing lists and reports about mails that did not arrive are ignored, so that two programs do not write
  to each other without end.
- Attachments of a type or size that you do not allow are left out. The text is taken all the same.
- A confirmation goes to the sender, for at most five tickets within an hour.
- With **Copies to Cc addresses of emails** in the settings, these people get the answers as well and can write to the
  ticket, up to 20 of them. They hear nothing before someone of the staff has answered. This works only for mails of which your
  mail server notes in `Authentication-Results` that DMARC has passed: anybody could write under the address of a customer
  otherwise, and have your answers sent to themselves. Customers can also name such people
  [on the page of the ticket](support.md#what-customers-do-in-a-ticket).

### What became of a mail

**Operations → Logs → Received emails** has every mail that came in, with its whole text, and what became of it:

- **New ticket** and **Reply** lead to the ticket. There, **Whole email** leads back, for example to what was left out below
  an answer.
- **Held**: its sender [has no part there](#mails-from-others).
- **Ignored**: a program wrote it, it says that a mail of yours [came back](#mails-that-come-back), it came from an address of your own, it is [unwanted](#unwanted-mail), or its sender has
  written ten mails within 15 minutes already.
- **Rejected**: the mail server has told its sender why, or a mail has.

The files of a mail that was ignored or rejected are not kept, nor are those that you do not accept in tickets. **Attachments not
kept** names them, so that you can ask for one that you need.

A mail that was ignored or refused can still become a ticket. On its page, choose the customer whom it is from, or take its
sender for a guest, and then the department and who takes care of it. The department is the one that the mail was sent to.
If the sender is not known in the account, **Save the sender as a contact** has wsctl recognise them from then on, with no
rights in the account. Otherwise they get only copies of this ticket. **Block sender** ignores what the address sends from
then on.

Whoever works for some departments finds only the mails to those, and the ones in tickets that they see. A mail that was
written to no department is for those who work for all of them.

Mails leave the log after the time that **Settings → Data retention** has for them, except those that still wait. What is in a ticket stays there.

### Mails from others

Someone answers from another address, or a colleague to whom they have passed the mail on. wsctl cannot know whether
they may write there. So it puts the mail into the ticket where only the staff see it, and tells them. On the page of
the ticket you can

- **Accept** the mail, so that everyone in the ticket sees it,
- **Accept and send copies**, so that its sender gets the answers from now on and can write to the ticket,
- **Decline** it, or **Block** its sender.

What is known of its **Sender** stands beside it: whether SPF, DKIM and DMARC have passed, how many mails the log has from the
same address, and whether somebody in the ticket or an account has it. The first three are from the topmost
`Authentication-Results` header, where your mail server has to write what it found. An address of a participant whose DMARC
has failed is probably forged.

The same happens to a mail of a customer if your mail server notes in `Authentication-Results` that DMARC has failed, as its
sender is probably forged.

### Unwanted mail

**Settings → Email filters** has filters. Each looks at the **Sender**, the **Subject** or the **Text** of a mail: whether
the sender is an address or its domain is one such as `example.com`, whether a subject begins with the mark of a spam
filter, or whether words are in it. A mail that matches one is ignored, and
stands in the log with the filter that applied. **Block** beside a mail that waits in a ticket adds a filter for an address. Capital and
small letters are the same to a filter, and the answers of your staff to mails of wsctl are always taken. Filters are
for mails only: whoever is blocked can still use the pages.

A filter can let in what comes from the address of a customer or of a contact, unless your mail server says that their DMARC
has failed. Below a new filter stands what it would have kept out in the last 30 days. The list of the filters says who has
added each, when it last kept a mail out and how many in the last 30 days, and below it are the mails that they have kept out.
Open one of them to read it and to make a ticket of it.

### Staff answer by mail

Whoever gets a mail about a message in a ticket can simply answer it. The answer goes to the customer under the name of the
administrator, as if it was written on the page, and the ticket is **Answered**. It stands there as it was written, without
the signature, as the mail has one of its own.

Mails about a note in which you are named, about what colleagues did in a ticket that you watch, and about a mail that waits
cannot be answered in this way: the customer knows nothing of them. An answer to one of these waits in the ticket like a mail
from a stranger.

Such a mail has a mark in its headers that only wsctl can make, and that the answer repeats. It is good for one
administrator and one ticket, for 30 days. So an answer only counts as one of the staff if

- it answers the mail that wsctl sent to this administrator, from the same address,
- the administrator can still sign in, and may see the ticket,
- it goes to the department that the ticket is in, and is not a mail that was passed on.

Anything else from that address is treated like a message from a stranger, so that it waits in the ticket. The department needs
an **Email address** for this, as answers go there.

**wsctl believes that a message is from whom it says.** Your mail server has to check that, with SPF, DKIM and DMARC,
and to turn away what fails. Otherwise anyone could write into the tickets of a customer whose number they know.
