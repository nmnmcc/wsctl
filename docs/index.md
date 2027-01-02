---
title: What wsctl is
description: What wsctl does for a web hosting provider, what it does not do, how far along it is, and where to go from here.
order: 1
---

WebSystem Control, in short wsctl, is billing, provisioning and support for web hosting providers. Customers order
hosting, servers and domains in a store, pay for them, and look after them in their account. Staff work at `/admin`. In
between, wsctl writes the invoices, takes the payments, sets up accounts at your panels, registers domains, sends the
mails, and suspends what is not paid.

It is one program and one PostgreSQL database. It is free software under the
[GNU AGPL, version 3](https://github.com/nmnmcc/wsctl/blob/main/LICENSE), and [names what others have
made](https://github.com/nmnmcc/wsctl/blob/main/NOTICES.md). There is no license key, and no limit on how many
customers you have. It comes
without any warranty: whoever runs it is responsible for what it issues, charges and sends, and for meeting the law.

You can look at it without installing anything. The [demo](https://nmnmcc.github.io/wsctl/demo/) is a whole wsctl that
runs in your browser, with its database. You are a customer and one of the staff in it, read every mail that it sends, and
can let a day or a month pass to see what wsctl does by itself. What you do there reaches nobody.

## What it does

| Area                              | What there is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Store                             | Products compared side by side, with options, add-ons and quantities, domains to register and transfer, promotions, [bundles](billing.md#bundles), links that count who follows them, prices in several currencies, orders [checked for fraud](billing.md#fraud-checks), and [a store of your own](own-store.md) on your website                                                                                                                                                                                                                                       |
| Billing                           | Invoices and pro forma invoices, credit and debit notes, numbers without gaps, renewals, proration, taxes, credit, late fees, refunds, work by the hour, traffic, disk space, websites, mailboxes and databases by use, quotes, changes of plan, [withdrawal from contracts](billing.md#withdrawal-from-a-contract), PDF documents, [e-invoices](billing.md#e-invoices) in XRechnung, Factur-X and Peppol                                                                                                                                                              |
| Payments                          | Stripe, PayPal, Mollie, Authorize.net, Adyen, Square, GoCardless, Razorpay, BTCPay Server, Alipay, WeChat Pay, UnionPay, SEPA debits through your own bank and bank transfer as plugins, paid on your own pages or by scanning a code, with cards, bank accounts and mandates kept, direct debits, and disputes answered from wsctl                                                                                                                                                                                                                                    |
| Panels                            | Hosting with cPanel & WHM, CyberPanel, DirectAdmin, Enhance, HestiaCP, InterWorx, ISPConfig, KeyHelp, Plesk and Virtualmin; machines with Proxmox VE, Virtualizor, SolusVM 1 and 2, Hetzner Cloud and OpenStack, at Proxmox VE with [addresses from your ranges](integrations.md#addresses-from-your-ranges); game servers with Pterodactyl and TCAdmin; [a system of your own](integrations.md#a-system-of-your-own) by signed calls. At seven panels customers look after [databases, FTP, PHP, tasks and WordPress](integrations.md#what-a-website-is-made-of) here |
| Registrars                        | Namecheap, NameSilo, OpenSRS, Enom, CentralNic Reseller, Openprovider, ResellerClub and others on LogicBoxes, and registries over EPP                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Certificates                      | Certificates for websites from GoGetSSL as products, with a key that wsctl makes or a request from elsewhere, proven by DNS, a file or a mail, installed at a panel, and [followed by the next one](integrations.md#certificates) without a person                                                                                                                                                                                                                                                                                                                     |
| Support                           | Tickets on the web and by mail, departments that ask custom fields, canned replies, help articles, files to download, news, network status, watching servers                                                                                                                                                                                                                                                                                                                                                                                                           |
| Taxes                             | Rules for each country, area and kind of product, codes such as HSN and SAC, the published rates of the European Union, VAT numbers checked with VIES, HMRC and the registers of Norway and Switzerland, reverse charge, sales tax by exact address with Stripe Tax, TaxJar or Avalara                                                                                                                                                                                                                                                                                 |
| [Custom fields](fields.md)        | What you ask of customers, with products and in tickets, checked, and used in mails, campaigns, invoices and at panels                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| [Mail](mail.md)                   | Mails by hand, campaigns to customers chosen by conditions, mails some days before or after something, and [lists at Brevo, listmonk and Mautic](mail.md#newsletters-from-another-program) kept up to date                                                                                                                                                                                                                                                                                                                                                             |
| People                            | One sign-in for several accounts, members with permissions of their own, for one website or for some time, groups with terms, affiliates, staff with roles, a log of who did what                                                                                                                                                                                                                                                                                                                                                                                      |
| [Moving in](moving-in.md)         | Products with their prices, promotions, customers, kept payment methods, services, domains, invoices of the past, payments, quotes, affiliates, tickets with their files, help articles, downloads, tax rules, canned replies, news and passwords of another system, whose old links lead on, from CSV files or from the API of a WHMCS, a HostBill, a FOSSBilling, a Blesta, a Clientexec or a WISECP, and a comparison of what both systems invoice                                                                                                                  |
| Languages                         | English, German, French, Brazilian Portuguese, Japanese, Chinese in simplified and in traditional characters, and [Spanish](languages.md#more-languages) for customers                                                                                                                                                                                                                                                                                                                                                                                                 |
| [API](api.md)                     | What staff can do on the pages, a program can do over HTTP                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| [Notifications](notifications.md) | Signed web hooks, Slack, Discord, Microsoft Teams, Telegram and mail, for what you choose under your conditions                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

## What it does not do

If you come from another billing system, look here first.

- **It brings what you have from CSV files or from the API of a WHMCS, a HostBill, a FOSSBilling, a Blesta, a Clientexec or a WISECP, and not all of it.** Products with their prices, promotions, customers, services, domains, invoices of
  the past, payments, quotes, affiliates, tickets, canned replies, news and passwords [come along](moving-in.md), of a HostBill and a
  FOSSBilling without the products, promotions, replies and news, of a Blesta without the passwords and the news, of a
  Clientexec without the passwords, the credit, the quotes and the kept payment methods, and of a WISECP without the passwords, the
  prices of products, the quotes, the replies and the kept payment methods. Files of tickets and downloads come from CSV files, and those of
  tickets from a WHMCS or a WISECP. Help articles come from CSV files or any of them but a WHMCS, and tax rules from CSV files, a HostBill, a FOSSBilling, a Blesta or a WISECP.
  Cards and mandates that a payment provider keeps [come along](moving-in.md#kept-payment-methods) as well, if you stay with
  that provider. Reading the other systems was never tried with a real one, and no other system is read by itself.
- **Plugins bring what wsctl speaks to and rules of your own, and no pages.** A panel, a registrar, a payment provider, a tax authority or an
  access point that is missing can be [added](plugins.md) without a change of wsctl. A plugin can decide what something costs or whether a suspension waits,
  act on what happens, or tell your CRM of it.
  A [theme](customizing.md#themes) changes how the pages for customers look, and a [language](languages.md#more-languages) says them in one more. No plugin can add a page, a command or a part of a page, and there are no templates. The [look, the words, the menu and the
  start page](customizing.md) are set up on the pages. The order of what is on any other page cannot be changed.
- **It reads mailboxes by IMAP, not by POP3**, and sends through SMTP, also at Google, Mailgun, SendGrid and SparkPost. Only at
  Microsoft 365 it sends through Microsoft Graph, and through Postmark or [another service](mail.md#without-a-mail-server) over
  HTTPS.
- **It looks at hosted domains from where it runs, once a day.** It sees what its own resolver sees, and the certificate
  at the first address of a name only. It changes no records for that, and renews only the
  [certificates that you sell](integrations.md#certificates), not those that a panel gets by itself.
- **It speaks to panels over the network, and only as they document it.** CloudPanel has nothing but commands on the server itself, and
  TCAdmin 2 does not say what it answers, so there is no plugin for either. What a panel can do here and what it cannot is in
  [its guide](integrations.md#panels). WordPress is installed from here at DirectAdmin and Enhance alone, for example.
- **It sells certificates for websites and installs them at cPanel & WHM, DirectAdmin and Plesk only.** They come from GoGetSSL. It
  revokes none, and sells none that sign programs, documents or mails.
- **It knows what registries ask only for some extensions.** [The guide](integrations.md#what-registries-ask) has them for each
  registrar. What others want to know is asked with [questions of your own](integrations.md#questions-of-your-own).
- **It comes with these ways to pay:** Bank transfer, SEPA direct debit, Stripe, PayPal, GoCardless, Mollie, Authorize.net, Adyen, Square, Razorpay, BTCPay Server, Alipay, Alipay through
  Antom, WeChat Pay, WeChat Pay outside mainland China and UnionPay. Others need a [plugin](plugins.md). PayPal keeps accounts to charge later, but not cards. A customer cannot confirm the charge of a kept payment method to their bank
  on the pages of wsctl, and pays on a page of the provider instead, as they always do at Mollie. Chargebacks at Mollie
  cannot be answered from wsctl, Authorize.net tells none, and the fees of both are not booked. Authorize.net takes one
  currency, and pays back bank payments only in its Merchant Interface. A way that takes another currency is booked in
  the currency of the invoice, and the gain or loss of exchange until the payout is not booked.
- **It bills five things by their use:** traffic, disk space, websites, mailboxes and databases, as far as [the panel tells
  them](integrations.md#what-services-use) or a program of yours reports them, by the month and [afterwards](billing.md#paying-by-use).
- **Its [projects](projects.md) are lists of tasks with time.** There are no dependencies between tasks, no Gantt charts and no
  estimates.
- **Its [bundles](billing.md#bundles) are for the store.** Customers order them there. Staff cannot put one into an order that they
  place for a customer, and send its link instead.
- **Its [invoices for affiliates](billing.md#invoices-for-affiliates) are written once.** An affiliate cannot object to one on their page, and
  staff cannot correct one. They do not go out through Peppol or as XRechnung, or into a program for accounting that
  gets the other documents by itself, and there are none while a national invoice system is in use.
- **It keeps one list at each [program for newsletters](mail.md#newsletters-from-another-program), of customers who want all news.** Who wants
  one per quarter, and who follows the network status without an account, is not on it. What somebody has opened or clicked
  there does not come here. None of the four programs was ever tried for real.
- **It is not released yet.** Until version 0.1.0 is out, you run it [from the source](installation.md#from-the-source).
- **Its backups are no restore by button.** wsctl makes them every day and keeps them on a server, in a file store or in a directory, but
  [restoring one](operating.md#restore) is done by hand, and files that lie in file stores are not in them.
- **It speaks OpenID Connect, and neither SAML nor LDAP.** With that customers sign in with Google, Microsoft, GitHub or [another
  service](security.md#with-other-services), and staff with [the account of your
  company](security.md#staff-with-the-account-of-your-company). It learns of a colleague who has left when they sign in the
  next time, as it does not speak SCIM.
- **It does not tell applications that somebody has signed out.** Your [other applications](security.md#in-your-other-applications)
  can let customers sign in with OpenID Connect and have them sign out here, but whoever signs out here stays signed in there.
- **It installs WordPress at DirectAdmin and Enhance only.** cPanel and Plesk do not document what their WP Toolkit answers to other
  programs. [What else a website is made of](integrations.md#what-a-website-is-made-of) differs from panel to panel, and
  there is no installer for other programs.
- **Only cPanel links back to it.** DirectAdmin, Plesk and Proxmox VE show no [links to pages of
  wsctl](integrations.md#links-back-to-wsctl).
- **It is no accounting software.** It exports reports as CSV files and PDFs, and its postings as a journal and as a batch for
  DATEV, for the program of your accountant, or enters each document [straight into Lexware
  Office, sevdesk or Moneybird](integrations.md#programs-for-accounting), and into the latter two its payments as well. For Xero and QuickBooks Online, which it does not speak to, it writes [files with the
  invoices](integrations.md#files-for-xero-and-quickbooks) that you load there. None of these was tried for real. It does not keep a general ledger. It tells you [when a
  tax return is due and with which figures](operating.md#tax-returns), but files none. In the United States a [tax
  service](billing.md#sales-tax-of-the-united-states) can do that with what wsctl tells it. Only there does it ask one, and
  none of them has certified it.
- **Its e-invoices follow the European standard.** It writes them after EN 16931, as XRechnung, Factur-X and ZUGFeRD,
  and delivers them through Peppol with e-invoice.be as its access point. It writes the [variants of
  Peppol](billing.md#variants-of-peppol) of Australia, New Zealand, Japan and Singapore as well, but e-invoice.be sends none of them, so
  another access point needs a plugin. It writes no e-invoice in a currency with more than two decimals. Those of your
  [suppliers](billing.md#invoices-of-suppliers) it keeps and forwards, and you can enter them as [expenses](billing.md#expenses), but it pays none of them.
- **It knows the invoice systems of five countries.** wsctl tells those of [France, India, Italy, Poland and Romania](integrations.md#national-invoice-systems) of your
  invoices. None of them has taken a document from it so far. Where another country has such a system, invoices have to be entered there in
  another way.

## Where you must not use it as it is

Some countries ask something of the software that writes invoices, not only of whoever sends them. wsctl has no
certification and makes no declaration of compliance under any such rules. So it refuses companies in five countries. It
takes no address there as that of your company, neither when you set it up nor in the settings or over the API:

- **Spain:** Real Decreto 1007/2023 allows only software whose producer has declared that it complies, and there is no such
  declaration for wsctl. It refuses every company there, also one that need not keep to that.
- **Portugal:** invoices that software writes have to come from a program that the tax authority has certified.
- **Croatia and Slovenia:** invoices have to be registered with the tax authority as they are issued or paid
  (fiscalisation), which wsctl does not do.
- **Hungary:** software that writes invoices has to report the data of every one to the tax authority by itself, which
  wsctl does not do.

Your customers can be in these countries as in any other.

Everywhere else wsctl leaves it to you. Do not issue invoices with it where your law asks that of the software, for example:

- **France:** software that records payments of private customers needs a certificate or an attestation of its publisher,
  unless you are exempt. wsctl has neither.

wsctl is no cash register. Where recording cash sales takes a certified cash register or a security module, as in
Germany, do not record them with it.

This list is not complete and is no legal advice. Whoever runs wsctl has to find out what their own law asks.

## How far along it is

wsctl is complete in scope and young in use. What these pages describe is implemented and tested, the connections to
panels, registrars, payment providers and mailboxes against simulated systems and not against live accounts. No provider
runs it in production yet.

So try it with your own test accounts first: Stripe, PayPal, Mollie, Authorize.net, Adyen, Square, Razorpay, BTCPay Server, GoCardless, Namecheap, NameSilo,
OpenSRS, Enom, CentralNic Reseller, Openprovider and LogicBoxes each have an environment for tests, and a panel can have a package that nobody buys.

## Where to go next

To run it:

1. [Installation](installation.md): from the source to a running service behind a web server.
2. [Configuration](configuration.md): every environment variable, and the key that seals your credentials.
3. [First steps](first-steps.md): from an empty installation to the first paid order.

To understand it:

- [Billing](billing.md): the rules by which customers are charged, and the settings that change them.
- [Panels, registrars and payments](integrations.md): what each can do and what it needs.
- [Mail](mail.md), [support](support.md), [projects](projects.md), [help, news and network status](content.md),
  [your look](customizing.md), and [languages and places](languages.md).
- [Operating wsctl](operating.md) and [Security](security.md).
- [Performance](performance.md): how fast it is, and how that was measured.

To build on it: the [API](api.md), [plugins](plugins.md), the [architecture](architecture.md), and how to
[contribute](contributing.md).
