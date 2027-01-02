---
title: Plugins
description: What the plugins of wsctl bring, which ones come with it, how others are installed, updated, switched off and removed, and whom to trust.
order: 6.5
---

A plugin brings something to wsctl: a panel, a registrar, a payment provider, a language, a report, a page, or a rule for prices, or it tells another system of
what happens. Everything that wsctl speaks to is a plugin. Those that come with wsctl load by themselves, and you install others beside them on the server.

To write one, go to [Your first plugin](first-plugin.md), and from there to [Writing a plugin](writing-plugins.md).

A plugin runs in the process of wsctl, with all of its rights. It can read the database and every secret that wsctl can,
whatever it says it does. Install only plugins whose source you have read, or whose authors you trust as you trust wsctl.

## The plugins that come with wsctl

| Package                             | Brings                                        |
| ----------------------------------- | --------------------------------------------- |
| `@nmnmcc/wsctl-bank-transfer`       | Bank transfer                                 |
| `@nmnmcc/wsctl-sepa-debit`          | SEPA direct debit through the own bank        |
| `@nmnmcc/wsctl-stripe`              | Stripe, and Stripe Tax for sales taxes        |
| `@nmnmcc/wsctl-paypal`              | PayPal                                        |
| `@nmnmcc/wsctl-gocardless`          | GoCardless                                    |
| `@nmnmcc/wsctl-mollie`              | Mollie                                        |
| `@nmnmcc/wsctl-authorize-net`       | Authorize.net                                 |
| `@nmnmcc/wsctl-adyen`               | Adyen                                         |
| `@nmnmcc/wsctl-square`              | Square                                        |
| `@nmnmcc/wsctl-razorpay`            | Razorpay, for merchants in India              |
| `@nmnmcc/wsctl-btcpay`              | Bitcoin through your own BTCPay Server        |
| `@nmnmcc/wsctl-alipay`              | Alipay, for merchants in mainland China       |
| `@nmnmcc/wsctl-alipay-global`       | Alipay through Antom, for merchants elsewhere |
| `@nmnmcc/wsctl-wechat-pay`          | WeChat Pay, in mainland China and outside it  |
| `@nmnmcc/wsctl-unionpay`            | UnionPay, for merchants in mainland China     |
| `@nmnmcc/wsctl-vies`                | VIES, for VAT numbers of the European Union   |
| `@nmnmcc/wsctl-hmrc`                | HMRC, for VAT numbers of the United Kingdom   |
| `@nmnmcc/wsctl-brreg`               | Brønnøysund, for VAT numbers of Norway        |
| `@nmnmcc/wsctl-uid`                 | UID register, for VAT numbers of Switzerland  |
| `@nmnmcc/wsctl-taxjar`              | TaxJar, for sales taxes of the United States  |
| `@nmnmcc/wsctl-avalara`             | Avalara AvaTax, for the same                  |
| `@nmnmcc/wsctl-ksef`                | KSeF, the invoice system of Poland            |
| `@nmnmcc/wsctl-sdi`                 | SdI, for invoices of companies in Italy       |
| `@nmnmcc/wsctl-facture`             | Approved platforms for invoices in France     |
| `@nmnmcc/wsctl-irp`                 | Registration portals, for invoices of India   |
| `@nmnmcc/wsctl-efactura`            | RO e-Factura, the invoice system of Romania   |
| `@nmnmcc/wsctl-open-exchange-rates` | Open Exchange Rates, for about 170 currencies |
| `@nmnmcc/wsctl-postmark`            | Postmark, which delivers emails               |
| `@nmnmcc/wsctl-minfraud`            | MaxMind minFraud, which looks for fraud       |
| `@nmnmcc/wsctl-fraudlabspro`        | FraudLabs Pro, which does the same            |
| `@nmnmcc/wsctl-hcaptcha`            | hCaptcha, which tells people from programs    |
| `@nmnmcc/wsctl-turnstile`           | Cloudflare Turnstile, which does the same     |
| `@nmnmcc/wsctl-recaptcha`           | Google reCAPTCHA, which does the same         |
| `@nmnmcc/wsctl-yubikey`             | The codes of YubiKeys, as a second step       |
| `@nmnmcc/wsctl-duo`                 | Duo, as a second step of signing in           |
| `@nmnmcc/wsctl-s3`                  | Amazon S3 and compatible, which keep files    |
| `@nmnmcc/wsctl-azure-blob`          | Azure Blob Storage, which does the same       |
| `@nmnmcc/wsctl-lexware`             | Lexware Office, for accounting in Germany     |
| `@nmnmcc/wsctl-sevdesk`             | sevdesk, for accounting in Germany            |
| `@nmnmcc/wsctl-moneybird`           | Moneybird, for accounting in the Netherlands  |
| `@nmnmcc/wsctl-xero`                | Files of invoices for an import into Xero     |
| `@nmnmcc/wsctl-quickbooks`          | The same for QuickBooks Online                |
| `@nmnmcc/wsctl-brevo`               | Brevo, which sends newsletters                |
| `@nmnmcc/wsctl-listmonk`            | listmonk, which does the same                 |
| `@nmnmcc/wsctl-mautic`              | Mautic, which does the same                   |
| `@nmnmcc/wsctl-whmcs`               | The records of a WHMCS, for an import         |
| `@nmnmcc/wsctl-hostbill`            | The records of a HostBill, for an import      |
| `@nmnmcc/wsctl-fossbilling`         | The records of a FOSSBilling, for an import   |
| `@nmnmcc/wsctl-blesta`              | The records of a Blesta, for an import        |
| `@nmnmcc/wsctl-clientexec`          | The records of a Clientexec, for an import    |
| `@nmnmcc/wsctl-wisecp`              | The records of a WISECP, for an import        |
| `@nmnmcc/wsctl-cpanel`              | cPanel & WHM                                  |
| `@nmnmcc/wsctl-cyberpanel`          | CyberPanel                                    |
| `@nmnmcc/wsctl-directadmin`         | DirectAdmin                                   |
| `@nmnmcc/wsctl-enhance`             | Enhance                                       |
| `@nmnmcc/wsctl-hestiacp`            | HestiaCP                                      |
| `@nmnmcc/wsctl-keyhelp`             | KeyHelp                                       |
| `@nmnmcc/wsctl-ispconfig`           | ISPConfig                                     |
| `@nmnmcc/wsctl-interworx`           | InterWorx                                     |
| `@nmnmcc/wsctl-plesk`               | Plesk                                         |
| `@nmnmcc/wsctl-virtualmin`          | Virtualmin                                    |
| `@nmnmcc/wsctl-own-system`          | A system of your own, by signed calls         |
| `@nmnmcc/wsctl-proxmox`             | Proxmox VE                                    |
| `@nmnmcc/wsctl-virtualizor`         | Virtualizor                                   |
| `@nmnmcc/wsctl-solusvm1`            | SolusVM 1                                     |
| `@nmnmcc/wsctl-solusvm2`            | SolusVM 2                                     |
| `@nmnmcc/wsctl-hetzner`             | Hetzner Cloud                                 |
| `@nmnmcc/wsctl-openstack`           | OpenStack                                     |
| `@nmnmcc/wsctl-pterodactyl`         | Pterodactyl                                   |
| `@nmnmcc/wsctl-tcadmin`             | TCAdmin 3                                     |
| `@nmnmcc/wsctl-namecheap`           | Namecheap                                     |
| `@nmnmcc/wsctl-namesilo`            | NameSilo                                      |
| `@nmnmcc/wsctl-logicboxes`          | ResellerClub and others on LogicBoxes         |
| `@nmnmcc/wsctl-opensrs`             | OpenSRS                                       |
| `@nmnmcc/wsctl-enom`                | Enom                                          |
| `@nmnmcc/wsctl-centralnic`          | CentralNic Reseller                           |
| `@nmnmcc/wsctl-openprovider`        | Openprovider                                  |
| `@nmnmcc/wsctl-epp`                 | Registries at which you are a registrar       |
| `@nmnmcc/wsctl-gogetssl`            | Certificates for websites from GoGetSSL       |
| `@nmnmcc/wsctl-einvoicebe`          | e-invoice.be, an access point of Peppol       |
| `@nmnmcc/wsctl-volume-discounts`    | Discounts by number, and for large orders     |
| `@nmnmcc/wsctl-patience`            | Late fees and suspensions that wait           |
| `@nmnmcc/wsctl-affiliate-steps`     | Commissions that rise with what was brought   |
| `@nmnmcc/wsctl-themes`              | Paper and Harbour, two looks for the pages    |
| `@nmnmcc/wsctl-spanish`             | Spanish for customers                         |

They are in the folder `plugins` of the source, each with its tests, and they load before any other. What each needs on
the other side is in [Panels, registrars and payments](integrations.md), and what those for discounts, patience and affiliates do in [Rules of your
own](billing.md#rules-of-your-own).

## Installing one

`WSCTL_PLUGINS` names the plugins to load besides those that come with wsctl, separated by commas: an npm package with
a version or a range, or the absolute path of a directory.

```sh
WSCTL_PLUGINS=@acme/wsctl-pay@1.4.0,/srv/wsctl/plugins/our-bank
```

`wsctl plugins install` installs the npm packages that it names into `plugins` in `WSCTL_DATA_DIR`, with a lockfile and
without running any script of theirs. Then it says of each of them whether it would load, and why not. Of those that come with
wsctl it only says how many load, and names one if it does not. `wsctl plugins` says the same without installing anything. Neither
asks the database, so that both work before there is one: whether a plugin is [on](#on-off-and-gone) stands under **Settings → Plugins**.
`wsctl migrate` brings the [tables](writing-plugins.md#tables) of the plugins up to date after those of wsctl, and has the database know what
the plugins bring. `wsctl serve` never downloads: it loads what is installed, once, when it starts. So adding, updating or
removing a plugin is what an [update](operating.md#updates) of wsctl is: install, migrate, restart.

**Settings → Plugins** says when npm has a newer version of a plugin that comes from there, and whether it takes your version of
wsctl. Each process that serves asks `registry.npmjs.org` for it when it starts and then once a day, by the name of each package.
Put the version into `WSCTL_PLUGINS`, unless a range there takes it already, and update as above. A package that is named by
where it lies, such as `@acme/wsctl-pay@file:/srv/pay.tgz`, is not asked for, as another one may have its name at npm. If your packages
come from a registry of your own and nobody else is to know their names, switch off **Check npm for new plugin versions** in
**Settings → Automation**.

With [Docker](installation.md#with-docker), `WSCTL_PLUGINS` stands in `.env`, and these are the three steps:

```bash
docker compose run --rm --no-deps wsctl plugins install
docker compose run --rm migrate
docker compose up --detach
```

A plugin is loaded whole, or wsctl does not start, as it would not with a part of its own missing. That is so when the
plugin is not installed, when its import fails, when its default export was not made by `Plugin.make`, when its
[migrations](writing-plugins.md#tables) are not in its folder, when it is made for another version of wsctl, when an English text is missing,
when a setting is of no shape that a form can show, or when a name that it uses was taken by a plugin that loaded before it.
Every command that needs the plugins then names each one that cannot be loaded, with the reasons, and so does
[`doctor`](installation.md#check-it).

## On, off, and gone

**Settings → Plugins** lists every plugin with what it is, where it came from, its version, and a switch. Those that have
failed in the last 30 days come first, and say how often. What fails is a call of something that it brings, and each time that it
heard of an event and did not come to an end with it, also while it will be told again. The name of one opens more below
the list: its own name, its package, what it **Provides**, which is its modules, reports, pages, sections and commands with links to where each is set up or seen, the events that it [hears
of](writing-plugins.md#hearing-of-what-happens), how often it failed, and the last time, with a link to **Operations → Logs → Module calls**, where it
stands with what it said.

- **Off**: a plugin that is switched off is loaded but asked for nothing new. Customers cannot pay through its
  providers, its authorities are not asked, its registrars are not reached, its panels take no new server, no file store is added at its services, and nobody sets up a second step there. What began
  with it goes on: a payment under way is booked when its notification arrives, a payment can be refunded, and an account
  that a panel has is suspended, changed and deleted as before. Files go to the stores that are there, and come from them. Whoever has a second step at a service signs in with it. It no longer hears of what happens, and its reports, its pages and its commands are not
  there. Its settings and tables stay.
- **Gone**: a plugin that is no longer installed leaves its settings and tables behind. They are listed under **Data of
  removed plugins**, where **Delete** drops them. What wsctl has booked stays as it is: a payment keeps the name of its
  provider for ever. Whoever may see a report of it still may once it is back, and what [goes out
  regularly](operating.md#regular-reports) with it says that it is not available.

A plugin cannot go while something needs it, as a server without its panel or a domain without its registrar could only
fail. `wsctl migrate` then changes nothing, names what is in the way, and `wsctl serve` does not start: servers and
products of a panel, extensions and domains of a registrar, file stores at a service, and invoices on their way through an access point. Install the
plugin again, move them elsewhere or let them end, and remove it after that.

The rest can do without the plugin, but something would end or be lost:

- what is switched on, such as a connector that tells another system of every payment, and a plugin that [hears of what
  happens](writing-plugins.md#hearing-of-what-happens) by itself,
- the payment methods that customers keep at a provider, and how customers see it, as you have set it up,
- that a provider was chosen for a customer, a service, a domain or an invoice,
- at which registrar a domain was that has ended,
- to which access point a document was handed,
- the second steps that people have set up at a service. They get in without them then, unless they have another.

A plugin can also be gone by mistake, as when its name got lost from `WSCTL_PLUGINS`. So `wsctl migrate` changes nothing
here either, and says what it is. As wsctl does not start until that is settled, nothing happens meanwhile that the plugin
would not hear of. To remove a plugin on purpose, switch it off first. If it is gone already and is not to come back, name it, and each of
its modules that the message names:

```bash
wsctl migrate --forget our-bank
```

With Docker, that is `docker compose run --rm migrate migrate --forget our-bank`. What was switched on is off then, the payment methods and
how customers see the provider are deleted, and the other records name no module any more. Only [going
back](operating.md#go-back) to the moment before undoes that. The provider does not hear of it, as nobody can speak to it any
more. If it is to forget the payment methods as well, remove them on the page of each customer while the plugin is still
installed.

Each module of a plugin is set up and switched on by itself, under **Settings**: payment providers, tax authorities, registrars, access points, sources of exchange rates, services that deliver emails, those that look for fraud, those that tell people from programs, programs for accounting, and programs for newsletters each have their page, a panel is chosen with a new server, and a service that keeps files with a new file store.
