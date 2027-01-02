---
title: Writing a plugin
description: How a plugin brings a panel, a registrar, a supplier of certificates, a payment provider, a tax authority, a tax service, a national invoice system, an access point, exchange rates, a way to send emails, a fraud check, a captcha, a second step of signing in, a place for files, a program for accounting, a program for newsletters, a theme, a language, a reader of another billing system, a report, a page, a section of a page, a command or rules for prices to wsctl, tells a CRM of what happens there or acts on it, with tables of its own, how it is installed, switched off and removed, and how it is written and tested.
order: 6.5
---

A plugin is a package that brings [panels](#a-panel), [registrars](#a-registrar), [suppliers of certificates](#a-supplier-of-certificates), [payment
providers](#a-payment-provider), [tax authorities](#a-tax-authority), [tax services](#a-tax-service), [national invoice systems](#a-national-invoice-system), [access points](#an-access-point), [exchange rates](#a-source-of-exchange-rates), [ways to send emails](#a-service-that-delivers-emails), [fraud checks](#a-service-that-assesses-orders), [captchas](#a-service-that-tells-people-from-programs), [second steps of signing in](#a-service-for-the-second-step), [places for files](#a-service-that-keeps-files), [programs for accounting](#a-program-for-accounting), [files for them](#a-format-of-files-for-accounting), [programs for newsletters](#a-program-for-newsletters), [themes](#a-theme), [languages](#a-language), [readers of other billing systems](#a-reader-of-another-system), [reports](#a-report), [pages](#a-page) and [sections of those of wsctl](#on-a-page-of-wsctl), [commands](#a-command) and [rules for prices and exceptions](#a-decider) to wsctl, tells
[another system](#a-connector) such as a CRM of what happens there, or [acts on it](#hearing-of-what-happens) by itself. Every one of them that wsctl has is a plugin, so that there is
one way for all: those that come with wsctl are plugins of its source, and others are installed beside them by whoever
runs the server. What one of them can do, all can. A plugin is a part of wsctl as much as they are: it keeps what it needs in tables of its own,
beside those of wsctl and through the same database, it takes part when a customer is
[forgotten](#what-it-keeps-of-customers), and what it does fails as what wsctl does.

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
wsctl it only says how many load, and names one if it does not. `wsctl plugins` says the same without installing anything.
`wsctl migrate` brings the [tables](#tables) of the plugins up to date after those of wsctl, and has the database know what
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
[migrations](#tables) are not in its folder, when it is made for another version of wsctl, when an English text is missing,
when a setting is of no shape that a form can show, or when a name that it uses was taken by a plugin that loaded before it.
Every command that needs the plugins then names each one that cannot be loaded, with the reasons, and so does
[`doctor`](installation.md#check-it).

## On, off, and gone

**Settings → Plugins** lists every plugin with what it is, where it came from, its version, and a switch, and finds them by
name and by type. One that is **On** is in use: an account there is switched on, a server has the panel, a file store is at the
service, or it needs none of these. **Not in use** says that it is loaded and waits, and **Set up** leads to where that is done. **Off**
says that it is switched off. Those that have failed in the last 30 days come first, and say how often. What fails is a call of something that it brings, and each time that it
heard of an event and did not come to an end with it, also while it will be told again. The name of one opens more below
the list: its own name, its package, what it **Provides** with links to where each is set up, the events that it [hears
of](#hearing-of-what-happens), how often it failed, and the last time, with a link to **Operations → Logs → Module calls**, where it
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
  happens](#hearing-of-what-happens) by itself,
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

## Beginning a plugin

`wsctl plugins new` writes a plugin to go on from into a new folder of its name:

```sh
node /srv/wsctl/src/main.ts plugins new our-bank --gateway
cd our-bank
pnpm test
```

`--gateway` gives one that brings a payment provider, `--authority` a tax authority, `--panel` a panel or a hypervisor,
`--registrar` a registrar, and `--connector` one that tells another system of what happens. Each speaks to an API that is made
up, and its test plays that API. Change both to those of the other system. `pnpm check` checks the types. Then name the
folder in `WSCTL_PLUGINS` with its whole path, and `wsctl plugins` says whether it loads. It ends with 78 if one does not, so that a
deployment stops there and not when wsctl is to start.

The folder takes wsctl from the checkout that wrote it, and all packages from there, so nothing is downloaded. The
checkout needs what wsctl is [developed](contributing.md) with. Where it is stands in `pnpm-workspace.yaml`, which is of this machine
and never part of the package, and `package.json` names the versions that the plugin was written with. Drizzle is there as well, for
a plugin that has [tables](#tables).

### Trying it against a system on your own machine

wsctl goes to addresses on the internet alone, and only with `https://`. For a system that runs beside it, such as a simulated one,
open your own machine, and nothing else, where you try the plugin:

```sh
WSCTL_REACHABLE_NETWORKS=127.0.0.1/32
```

Then `http://127.0.0.1:8080` is taken where an address belongs, such as in a setting made with `Setting.Address`, and the plugin may call
it. The page to which a payment provider sends the customer has `https://`, or is on `localhost` as well. If the system of your
own has `https://` with a certificate that nobody else knows, name the file of the authority that made it in `NODE_EXTRA_CA_CERTS`
when you start wsctl, as for every program that runs on Node.

## The package

A plugin is an ES module whose default export is made by `Plugin.make`. Its `package.json` names wsctl, Effect and, if it
has tables, Drizzle as peers, which wsctl gives it: every plugin imports the same Effect, Drizzle and plugin API as
wsctl, wherever it lies.

```json
{
  "name": "@acme/wsctl-pay",
  "version": "1.0.0",
  "type": "module",
  "keywords": ["wsctl-plugin"],
  "exports": { ".": "./dist/index.js" },
  "files": ["dist", "drizzle"],
  "peerDependencies": { "@nmnmcc/wsctl": "~0.1.0", "drizzle-orm": "1.0.0-rc.6", "effect": "^4.2.1" }
}
```

A plugin without the peer `@nmnmcc/wsctl`, or whose range does not take the version of wsctl, is not loaded. The plugin
API promises nothing before wsctl 1.0.0, so a range takes no more than the minor version that the plugin was written for.

A package from npm ships JavaScript, as Node strips the types of no file below `node_modules`. A directory may hold
TypeScript, as wsctl does. So a plugin that `wsctl plugins new` has written needs only two changes before it can go to npm:

1. In its `package.json`, take out `private`, and choose the name, the version and the license.
2. If it has tables, add `drizzle-orm` to the peers.

```sh
pnpm pack
WSCTL_PLUGINS=@acme/wsctl-pay@file:$PWD/acme-wsctl-pay-1.0.0.tgz node /srv/wsctl/src/main.ts plugins install
pnpm publish
```

`pnpm pack` compiles `src` to `dist` with `pnpm build` and packs that, with `exports` as `publishConfig` has them. The second
line tries the package as wsctl would get it.

## The definition

```ts
import { Gateway, Plugin, Setting } from "@nmnmcc/wsctl/plugin";
import { Effect, Schema } from "effect";

import { texts } from "./texts.ts";

export const counter = Gateway.make({
  settings: Schema.Struct({ instructions: Setting.Translated }),
  means: "transfer",
  open: ({ instructions }) => Effect.succeed({ instructions: { payee: null, text: instructions } }),
});

export default Plugin.make({ name: "counter", texts, provides: { gateways: { counter } } });
```

The name of a plugin, and the name of each module that it brings, are of lower-case letters, digits and hyphens, begin
with a letter, and are taken by nothing that loaded before, of whatever kind. The name of a payment provider is part of
its addresses, and names are what payments, servers and domains keep, so they never change.

With `manual: "https://example.com/docs"`, the form for the settings of each of its modules has a link **Manual** to that page.

## Texts

A plugin says everything in English, and in any other language as much as it has, also in one that is a [plugin](#a-language)
itself. Whoever reads a language that it lacks reads that of the company, or English, so a new language stops no plugin. English gives the shape: `Plugin.texts` does not compile
when another language has a text that English does not, or one of another kind. Each module has a `label`, one line
`about` it, and the words of each setting. Pages name things and advise nobody, so keep these texts short, without a
full stop. A report has the words of its columns in place of settings. A payment provider has besides the button `pay` with which customers pay through it, and a panel the words of
its `access`, with which staff let wsctl in.
A payment provider or a captcha whose terms want something to be said on your pages, such as that customers need an account there, says it in its
`notice`: wsctl shows that beside the payment provider, or at the foot of every page on which the widget can run. Only the one of a
captcha can have links, which are written as in Markdown.
Translate what is meant, as a native technical writer would, with the [words that wsctl
uses](https://github.com/nmnmcc/wsctl/blob/main/GLOSSARY.md).

```ts
import { Plugin } from "@nmnmcc/wsctl/plugin";

const counter = {
  label: "Pay at the counter",
  about: "Cash and cards, entered by staff",
  pay: "Pay at the counter",
  settings: { instructions: { label: "Where and when", hint: "Address and opening hours" } },
};

export const texts = Plugin.texts({
  en: { about: "Payment in the shop", gateways: { counter } },
  de: {
    about: "Zahlung im Geschäft",
    gateways: { counter: { label: "Zahlung an der Kasse", pay: "An der Kasse zahlen" } },
  },
});
```

## Settings

Settings are a struct of shapes from `Setting`, which the forms of **Settings** know how to show: `Line`,
`OptionalLine`, `Text`, `Address`, `Host`, `Secret`, `SecretText`, `Flag`, `Number`, `Percentages`, `Choice` and `Translated`.
Each choice of a `Choice` has its words in `choices` beside the `label`, unless it is a code in capitals and digits, such as `EUR`.
A shape may be narrowed with a check of its own, such as a pattern, whose example from `Setting.like` stands at the field if
what staff entered does not fit. wsctl writes the words around it in every language, and loads no plugin that has a check
without an example:

```ts
import { Setting } from "@nmnmcc/wsctl/plugin";
import { Schema } from "effect";

export const office = Setting.Line.check(Schema.isPattern(/^[A-Z]{2}-\d{1,20}$/u, Setting.like("MI-1234567")));
```

Some settings are of use only with a certain value of another one, such as the bridge of a container, which a virtual
machine has from its template. `Setting.when` names that occasion, a value of a `Choice` or a `Flag`, and the form shows the
setting only then. If it has to be filled in then, the occasion says so with `isDemanded`, and `Setting.Struct` sees to it:

```ts
import { Setting } from "@nmnmcc/wsctl/plugin";

export const settings = Setting.Struct({
  guest: Setting.Choice(["qemu", "lxc"]),
  bridge: Setting.when({ setting: "guest", is: "lxc", isDemanded: true }, Setting.OptionalLine),
  backup: Setting.Flag,
  storage: Setting.when({ setting: "backup", is: true, isDemanded: true }, Setting.OptionalLine),
});
```

Secrets are sealed before they are stored and are never shown again; a form that leaves one empty keeps it. Whatever a
module says of a failure, wsctl takes them out of it before anyone reads it. If staff can choose the server that a module
speaks to, that setting is an `Address`: the secrets were entered for the server that stands there, so with another
address they have to be entered again, and nobody can have them sent elsewhere.

A module that is switched on is opened with its settings once before they are saved, and its `trial`, if it has one, is
run: settings that do not work are not saved. wsctl keeps a module open for as long as its settings stay the same, so
what it keeps, such as a token that serves for hours, lasts as long. A new version of a plugin has to read what its
older versions stored, as its tables do: stored settings that do not fit the schema are a defect. What the settings of a product
lack is blank for its panel, so a panel may get new settings that can be left empty. Whoever saves settings through the API may leave
those out as well.

## Tables

A plugin that has to remember something, such as the payments that it has begun, keeps it in tables of its own. They
are in a schema of PostgreSQL that has the name of the plugin, with underscores for hyphens, and are made as those of
wsctl are: Drizzle describes them, with the column types of wsctl such as `Tables.instant` for a moment, and drizzle-kit
makes their migrations. It makes the schema only if the module exports it.

```ts
import { Tables } from "@nmnmcc/wsctl/plugin";
import { text } from "drizzle-orm/pg-core";

export const schema = Tables.schema("counter");

/** The codes that were shown, by the payment that they are for. */
export const codes = schema.table("codes", {
  payable: text().primaryKey(),
  shownAt: Tables.instant("shown_at").notNull(),
});
```

```sh
pnpm migration
```

That is `drizzle-kit generate --dialect postgresql --schema src/tables.ts --out drizzle` in a plugin that `wsctl plugins new` has
written.

`Plugin.make` names the folder of the migrations, beside the `package.json`, with `migrations: "drizzle"`. `wsctl migrate`
runs them after those of wsctl, in the order in which the plugins load, and keeps the record of each plugin's in
`drizzle.plugin_<schema>`, so that the plugin's schema holds its tables alone.

A module reads and writes them through `Tables.Database`, the database of wsctl: it reads with `read`, and changes in a
`transaction`, which must do nothing else, as it runs again when it loses a race. Their changes are noted as those of
wsctl's tables are, so that an answer that was made from them is made again once they change, and they are in every
backup. A plugin that is switched off keeps its tables; only **Delete** under **Data of removed plugins** drops them.

## What it keeps of customers

An account can be [erased](security.md#erasing-a-customer), and two can become one. A plugin takes part in both, or it
would remember people whom wsctl has forgotten. For most of what it keeps, a column that refers to `Tables.customers` is
enough: the rows are deleted with the account, or given to the account that takes it in, without a line of code.

What an account can have only once, or what is kept without such a column, is for `holds`:

```ts
import { type Customers, Plugin, Tables } from "@nmnmcc/wsctl/plugin";
import { eq, sql } from "drizzle-orm";
import { integer, uuid } from "drizzle-orm/pg-core";
import { Effect } from "effect";

export const schema = Tables.schema("loyalty");

/** The points of an account, in one sum. */
export const points = schema.table("points", {
  customer: uuid()
    .$type<Customers.CustomerId>()
    .primaryKey()
    .references(() => Tables.customers.id),
  sum: integer().notNull(),
});

export default Plugin.make({
  name: "loyalty",
  texts,
  provides: {},
  migrations: "drizzle",
  holds: {
    // The points go with the account by themselves.
    erase: () => Effect.void,
    // Both may have a sum, and only one can stay.
    merge: (merged, remaining) =>
      Effect.gen(function* () {
        const writer = yield* Tables.Writer;
        const gone = yield* writer.delete(points).where(eq(points.customer, merged)).returning();
        yield* Effect.forEach(gone, ({ sum }) =>
          writer
            .insert(points)
            .values({ customer: remaining, sum })
            .onConflictDoUpdate({ target: points.customer, set: { sum: sql`${points.sum} + ${sum}` } }),
        );
      }),
  },
});
```

Both run in the transaction in which the account is erased or joined, while everything is still there, and also if the
plugin is switched off. A plugin that must not let an account go fails with `Failure.refused`: then nothing has happened,
and staff read which plugin it was and what it says. What it keeps in another system has to wait, as a transaction must
not wait for others: the plugin hears of `CustomerErased` [afterwards](#hearing-of-what-happens).

Two accounts that have become one [can be split again](billing.md#two-accounts-of-one-customer) for seven days, so `merge` runs
only after that, and finds both accounts as they were. If it refuses, they stay as they are, and the daily work tries it
again the next day. In the meantime, rows with a column that refers to `Tables.customers` belong to the account that
remains, and one that has no room there is kept aside. What the plugin finds only by the number of the account that went is
still there under that number, which `CustomersMerged` tells it at once. If they are split, `CustomersSplit` comes for each of the two.

## A panel

`Panel.make` says what can be known of a panel before it is asked anything: the `settings` that a product has for it, with
which `access` it lets wsctl in (the name and secret of a `user`, a `key`, or either), on which `port` it answers unless
staff name another, how long the name of an account may be, which of the settings names the `plan`, which `languages` an
account can have there, and what `options` of a product may set besides. Staff who accept an order choose among these
languages, and `create` finds the choice in `account.owner.language`. Nobody has to choose, and then it is the language of
the customer, which can also be one that the panel does not have. If a customer is one user at the panel, who gets into all that is theirs, it says
`oneUser: true`. Then `create` says with `isUserKnown` whether that user may have been there before and keeps their password, and
wsctl gives a service there to another customer only if the driver has `handOver`. `Panel.personFor` finds that user for both: the one that
wsctl has noted as the customer's, whom the driver finds by the names in `account.users`, or else whoever has the address of the customer, if that is
known to be theirs and the user is not noted as somebody else's. Only then it makes one. The driver says by what `name` the panel knows a user for good, which is what wsctl notes. If it makes machines that take an SSH key, `takesKey` says
with which settings: only then customers are asked for one, and `create` finds it in `account.sshKey`. `systems` names the
settings that say which operating system a machine gets: customers who [make one anew](integrations.md#a-machine-made-anew)
choose among the values that an option has for it, and `act.reinstall` finds the choice in `account.options`. `deeds` names what
only this panel can do with an account, such as `rescue`, and `kept` which of the values that `create` gives back staff see and can
correct at the service. What the buttons and these values are called stands in the [texts](#texts) of the panel, under the same names.
Machines have an address of
their own. If other accounts get one too, `hasOwnAddress` says with which settings, and nobody is told the address of the server
before they order. The `driver` does the rest:

| Function                        | What it does                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `test`                          | says whether the server is there and lets wsctl in                                                                                                                                                                                                                                                                                                                                                             |
| `accounts`                      | lists the accounts of a server, if the panel can: staff then compare them with the services, and take over those that nobody has. A panel that touches nothing without the mark of its service says in `mark` whose each is                                                                                                                                                                                    |
| `nameservers`                   | tells the name servers that domains of its accounts are led to, if the panel can: they stand in the form for a new server                                                                                                                                                                                                                                                                                      |
| `packages`                      | lists the packages or plans that the operator has set up there, with their limits, if the panel can: staff then make products of them. What it does not tell of a limit is left out, and `null` says that there is none                                                                                                                                                                                        |
| `signIn`                        | signs staff in to the panel itself, if it can                                                                                                                                                                                                                                                                                                                                                                  |
| `open`                          | gives, for a server and the settings of a product, what the rest of this table does with an account                                                                                                                                                                                                                                                                                                            |
| `create`, `earlier`             | makes an account, or finds the one that an attempt made whose answer got lost                                                                                                                                                                                                                                                                                                                                  |
| `suspend`, `unsuspend`          | stops it, and lets it run again                                                                                                                                                                                                                                                                                                                                                                                |
| `terminate`                     | deletes it. One that is gone already is deleted                                                                                                                                                                                                                                                                                                                                                                |
| `change`                        | gives it what the product and the options say now                                                                                                                                                                                                                                                                                                                                                              |
| `setPassword` or `newPassword`  | gives it a password, or has the panel choose one                                                                                                                                                                                                                                                                                                                                                               |
| `handOver`                      | has an account go to the user of another customer, where a customer is one user, if the panel can. The account names the new owner, and its data still say where it is. Nobody whom the old customer has let in there stays, and nothing else of theirs goes along. It answers as `create` does, also if the account is there already                                                                          |
| `adopt`                         | gives an account that wsctl did not make the mark of its service, where `accounts` tells `mark`. wsctl asks for it before anything else, once staff have taken the account over or linked it. One that is gone needs none                                                                                                                                                                                      |
| `usage`                         | tells how much it uses of its disk space, traffic, websites, mailboxes and databases, and how much it may, as far as the panel can. What it does not tell is left out. Products [can have a price for each](billing.md#paying-by-use), so traffic is what a counter shows, and never what came since the last call                                                                                             |
| `machine`                       | tells what a machine does at the moment, if the panel can: whether it is on, its addresses, and what it uses of its processors, its memory and its disk. What it does not tell is `null`                                                                                                                                                                                                                       |
| `course`                        | tells what a machine did in the last hour, day, week or month, in as small parts as the panel has. wsctl makes averages of them and keeps none                                                                                                                                                                                                                                                                 |
| `backups`                       | lists the backups of an account, and has one made, if the panel can. That only begins there. `schedule` says when the panel makes some by itself, and how many of them it keeps                                                                                                                                                                                                                                |
| `backups.restoring`             | brings back parts of a backup, if the panel can. It says what always comes along and with what old passwords come back, as the customer is told both before. `restored` says later what has become of it                                                                                                                                                                                                       |
| `backups.download`              | hands out a backup as an archive, piece by piece, if the panel can. A panel that only packs what the account has now does so with `pack`. `Http.opened` reads an answer that is too large for the memory                                                                                                                                                                                                       |
| `space`                         | tells what takes the space of an account: files, databases and mail, each database, and the largest folders. What the panel does not tell is `null`                                                                                                                                                                                                                                                            |
| `keys`                          | lists the public SSH keys that get into an account, adds one and removes one, if the panel can. It answers `null` where nobody gets in by SSH, and gives no `id` to a key that it cannot remove without others                                                                                                                                                                                                 |
| `addressCount`                  | says how many addresses of each version the account is to have of [those that the operator gives out](integrations.md#addresses-from-your-ranges), by its product and its options, and `null` where it leaves them alone. They are in `account.addresses` when `create` and `change` are called, each with its network and gateway. What is not in there any more goes back to the range once `change` is done |
| `nameAddress`                   | has an address of a machine lead back to a name, or without one to that which it had at first, if the panel can. It refuses an address that is not one of the machine                                                                                                                                                                                                                                          |
| `letThrough`                    | lets some connections of a machine through and stops the others outside of it, if the panel can: those that it makes, those to its port 22, and those to its other ports. What answers to a connection that was let through has to get through. `machine` then tells which ones get through                                                                                                                    |
| `relocation`                    | takes an account to another server of the panel, if the panel can. The new server gets it by itself, and `fetched` says later what has become of it. An account is only `Done` if the panel says so of this very one                                                                                                                                                                                           |
| `deeds`                         | does what `deeds` of the panel names, each with `run`. With `choices`, one of several things is chosen before, and `run` hears which. What `run` gives back is a secret that is shown once. What makes no sense for the product is `undefined`. Staff do it on the page of the service, and customers if the operator [allows it](integrations.md#what-only-one-panel-can-do)                                  |
| `backups.snapshots`             | makes a copy of a machine that the operator pays for as long as it is kept, and deletes it, if the provider can. wsctl has one made before a machine is made anew, if its customer wants it. With `most`, which says how many the product gives them, customers make and delete some themselves. `terminate` deletes all of them with the machine                                                              |
| `console`                       | gives an address that begins with `wss://` and a password, with which a browser gets to the screen and the keyboard of a machine once, if the provider itself has such a thing. The host has to be among `consoleHosts`, as the pages connect to no other, unless the panel has `relay`                                                                                                                        |
| `relay`                         | connects to the address that `console` gave, where a server lets in only whoever shows the secret that wsctl has for it. The browser then connects to wsctl, which passes on what comes from both sides. `Http.Sockets` opens such a connection                                                                                                                                                                |
| `redirects`                     | has addresses of the website of an account lead on to others, if the panel can. It lists those that can be told by a path, an address and a status alone, and leaves out all others                                                                                                                                                                                                                            |
| `tools`                         | has what a website is made of: `wordpress`, `databases`, `ftp`, `php` and `schedule`, each of them only if the panel can. What is changed was listed for the same account before, so it need not ask again whose it is. The command of a task comes as a secret, as it can have a password in it: no failure repeats it                                                                                        |
| `zone`                          | puts records of the domain name system beside the domain of an account, if the panel can. `takes` says which ones it keeps just as they are. wsctl hands out those that are missing there before a domain is led to it                                                                                                                                                                                         |
| `certificates`                  | has the website of the domain of an account show a certificate that was bought in place of the one that it has, if the panel can, leaves none of those that were bought before it, and keeps the panel from putting one of its own there. `release` has the panel see to that again, if it does not do so by itself                                                                                            |
| `paidUntil`                     | hears until when the account is paid for, for a licence or anything else that you buy elsewhere for as long: once the account is made, with each payment for its next term, and when that is moved or taken back. The day can be earlier than the last one, and is `null` for what is not paid for by the term                                                                                                 |
| `login`, `mail`, `links`, `act` | what only some panels can: wsctl offers it where the panel has it                                                                                                                                                                                                                                                                                                                                              |

The [reference](#reference) says more of each. wsctl calls them again when an answer did not come, so what is done
already is no failure. Creating needs the most care: an account of the same name may be that of an earlier attempt, or somebody else's.
`create` returns what the panel calls the account, and wsctl keeps it and gives it back with every later call. If the account has
an address of its own and the panel knows it by then, `create` returns that as well, so that the customer reads it in the first mail. `Panel.once`,
`Panel.limitsOf` and `Panel.personFor` do what most panels need for that.

An address that the panel gives for a person to follow, such as the one of `login` or of a WordPress, is read with `Http.Link`. It
takes only an address on the web: what a WordPress says of itself is what somebody wrote into its database.

## A registrar

`Registrar.make` takes the settings, the `abilities` that the registrar has beyond what all have, what its registries ask
(`fields`), and `open`. Every registrar can `check`, `register`, `transfer`, `renew` and `find` a domain, and change its
name servers and its lock. If it makes name servers at the registry by itself, give it the ability `hosts` with a list of them: wsctl then
leads no domain to one below the domain of another customer that is not there yet. An ability is a function of the same name besides these: the types ask for just those that
`abilities` names, and wsctl offers customers and staff nothing else.

An operator asks [questions of their own](integrations.md#questions-of-your-own) for an extension, and says what your registrar
calls the answers. A registrar with the ability `parameters` gets them by these names, as `parameters` beside the `fields` of a
registration, a transfer or new contacts, and passes them on as they are. `Registrar.Attributes.answersOf` puts both into one. If they go to the registrar
among parameters of your own, put these after them with `Registrar.Attributes.together`: yours count then, also where a question has
the name of one in other capitals, which many registrars do not tell apart.

What the registry of an extension wants to know besides the contacts is data, not code:

```ts
import { Registrar } from "@nmnmcc/wsctl/plugin";

export const membership = {
  key: Registrar.FieldKey.make("membership"),
  name: { en: "Membership number" },
  description: { en: "Only members of the cooperative can have a domain that ends in .coop." },
  shape: { _tag: "Line", most: 20, pattern: String.raw`\d+` },
  required: "always",
  isChangeable: false,
} as const satisfies Registrar.RegistryField;
```

With `fields: { ".coop": [membership] }`, wsctl asks for it in every form in which such a domain is ordered, checks what
is answered, keeps it with the domain, and gives it to `register` and `transfer`. A field can be a line of text, a choice,
a box to tick or a country, can be required only if another has a certain value, and says whether the registry takes a
change of it later. `Registrar.Fields` has the fields of the registries that wsctl knows, in all of its languages.

With `onNewRegistrant`, a registrar says what follows if a generic domain gets another registrant: whom it asks (`asks`), and
for how many days the domain stays (`lock`), and whether whoever has it can refuse that. Without it, wsctl expects
what the rules of ICANN ask for: both sides agree, and then the domain stays for 60 days. `contacts.set` gets as its last
argument whether the lock is refused. While somebody still has to agree, `verification.get` answers with a `change`, which says
who that is and until when, and `contacts.get` with the former registrant. wsctl asks for both until nobody has to agree any
more, and learns from the contacts how it ended.

A second order costs its price again, so `Registrar.orderOnce` looks first whether the account has the domain already,
and `Registrar.isRenewed` whether it has its years.

## A supplier of certificates

`CertificateSupplier.make` takes the settings and `open`, which gives a company of which the operator buys the
[certificates that customers want](integrations.md#certificates):

| Function  | What it does                                                                                                                                                                                                                                                          |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `offers`  | what it sells: the `code` by which it is ordered, what the authority looks into (`validation`), for how many `months`, how many `names` come with it and can be in it, whether those can or must begin with `*.` (`wildcards`), and how they can be proven (`proofs`) |
| `order`   | buys a certificate for a request, and answers with the reference of the order                                                                                                                                                                                         |
| `reissue` | has another one issued within an order that is paid, for the same names. It answers with a reference too, which can be the same                                                                                                                                       |
| `renew`   | buys the next one before the order ends, if the supplier has a call of its own for that. Without it, wsctl uses `order`                                                                                                                                               |
| `find`    | tells what has become of an order: `Proving` with what has to be where, `Issued` with the certificate, those above it and the day on which the order ends, or `Refused` with the reason                                                                               |
| `check`   | has the authority look at once whether the names are proven                                                                                                                                                                                                           |
| `cancel`  | gives up an order of which no certificate has come                                                                                                                                                                                                                    |

wsctl makes the key and the request, enters the records that prove a name where it can, installs the certificate at the
[panel](#a-panel) and sees to the next one. So nothing of that is up to you. An order costs money, and its answer can be lost. wsctl
then orders again with the same `key`, and says in `askedAt` when it did so before. Look first whether the order is there, by something
that the supplier gives back with it, and order again only if it is not.

## An access point

`AccessPoint.make` takes the settings, the `variants` of Peppol that it sends besides Peppol BIS Billing 3.0 (`aunz` of Australia
and New Zealand, `jp` of Japan, `sg` of Singapore, often none), and `open`, which gives what takes e-invoices to their recipients over Peppol:
`trial` tries the settings, `upload` hands in a document, `send` has it sent from one participant to another, and
`progress` tells later what became of it.

`inbox` hands out what [suppliers have sent to the operator](billing.md#invoices-of-suppliers), or is `null` if there is no such thing. `arrived` names all documents that have come since a time, and
`fetched` gives one of them by its name: who has sent it, its number, days and total, and its files as streams, the original first. wsctl knows which it has, asks for
some days more than it would have to, and marks nothing as read. So answer the same each time, by names that never change. A file is taken as it is, so convert none.

## A payment provider

`Gateway.make` takes the settings, how customers pay through it (`means`: `transfer`, `online`, `card` or `debit`,
which an invoice names, and an e-invoice as a transfer to the operator or as a payment through a service), with `charges`
whether an account there can charge what customers keep, what staff switch on at the provider for its notifications, and
`open`, which gives the provider for settings. It has either `checkout` or,
if customers pay by themselves and staff enter what arrives, `instructions`. If the operator collects the money by SEPA debits
through their own bank, it is nothing but `debits`: who takes the money, and how many days before customers hear of it. wsctl does
[all the rest](billing.md#debits-through-your-own-bank) itself. What it can do besides, it says by having it:

| Function or value                            | What it does                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkout`                                   | begins a payment: sends the customer to a page (`Redirect`), posts a form there (`Posted`), shows a form on the page (`Embedded`), shows a code that a phone scans (`Scan`), or says that it cannot be paid in this browser (`Elsewhere`)                                                                                       |
| `element`, `fields`                          | says that the form of `Embedded` is there, whose addresses the pages for customers then let in, and what it needs to know to stand beside an order before that is placed. `fields` is asked with every price of an order, so it asks the provider nothing. A payment that is finished there comes to `checkout` with `inFields` |
| `instructions`                               | how to pay without the provider taking part: the account that a transfer goes to (`payee`), if it is one, and a text in several languages                                                                                                                                                                                       |
| `subscribe`                                  | has the provider send its notifications to an address, and answers what belongs into the setting that `notifications` names, such as the secret with which they are signed. wsctl asks for it where the operator leaves that setting empty, which has to allow it, such as `Setting.OptionalSecret`                             |
| `notified`                                   | reads a notification, checks that it came from the provider, and answers what it tells                                                                                                                                                                                                                                          |
| `returned`                                   | finds out, when the customer comes back, what became of the payment, with what the provider has put into the address                                                                                                                                                                                                            |
| `refund`                                     | pays back a part or the whole of a payment                                                                                                                                                                                                                                                                                      |
| `lookUp`                                     | finds a payment by what staff know it by at the provider, for when a notification was lost: its name as the events have it, its amount, whether wsctl began it, and the same events that a notification would tell of it now, with its refunds and disputes as far as the provider knows them from the payment                  |
| `currencies`                                 | the currencies that the account takes, if not every one                                                                                                                                                                                                                                                                         |
| `merchant`                                   | tells whose account it is, so that a new key of another one is not taken in the place of the old one                                                                                                                                                                                                                            |
| `trial`                                      | tries the settings before they are saved                                                                                                                                                                                                                                                                                        |
| `keep`, `kept`, `charge`, `change`, `forget` | keeps payment methods, and charges them later                                                                                                                                                                                                                                                                                   |
| `adopt`                                      | takes over a payment method that another system has kept at the same account, for a customer of [an import](moving-in.md#kept-payment-methods): finds out how its holder knows it, and has the provider know whose it is now. It gets what the other system has written down, such as a customer and a card                     |
| `paysFromKept`                               | says that it takes money only from what is kept for the customer. Somebody who pays with a link is then not offered it                                                                                                                                                                                                          |
| `answer`, `accept`, `balance`                | answers disputes, and tells what the provider holds                                                                                                                                                                                                                                                                             |
| `settlements`                                | tells what the provider has sent to the bank of the operator since a day: its name, the day, the amount, what the bank writes beside it, and which payments are in it. wsctl asks once a day, and shows it to staff alone                                                                                                       |

Whoever pays is the `payer` of the payment. That can be somebody to whom the customer has sent a link, and then `holder`
is `null`: nothing of theirs is kept, neither here nor at the provider.

wsctl repeats a `charge` if it did not hear what came of it, and the money must be taken once all the same. The key by which
the provider knows a repeated request is made of three things: `payableId`, `amount` and `turn`, which says how often money
has come for the payment or gone back. Without the turn, the second half of an invoice would be taken for the first one, and
an invoice whose money a bank has taken back could never be charged again.

What the provider tells is a list of events. `notified`, `returned`, `charge` and `refund` all answer with one:

| Event          | Fields                                                                                                       | When                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `Paid`         | `payableId`, `reference`, `amount`, `fee` and `kept` or `null`; `method` and `cardCountry` if they are known | The money is there                                                   |
| `Pending`      | `payableId`, `reference`                                                                                     | The customer has paid, and the money takes some days                 |
| `Failed`       | `payableId`, `reference`, `reason`, and `cause` if it is known                                               | The payment came to nothing                                          |
| `Refunded`     | `payment`, `reference`, `amount`                                                                             | Money went back. `payment` is the `reference` of the payment         |
| `RefundFailed` | `payment`, `reference`, `reason`                                                                             | A refund that the provider took did not arrive                       |
| `Disputed`     | `payment`, `reference`, `amount`, `reason`, `state`, `dueBy`, `fee`, `takesBack`, and `cause` if it is known | The customer questions a payment at the bank, or how that stands now |
| `Kept`         | `customerId`, `kept`                                                                                         | A payment method is kept without a payment                           |
| `Renewed`      | `kept`                                                                                                       | A kept one has changed, such as a card that the bank sent anew       |
| `Lapsed`       | `token`                                                                                                      | A kept one can be charged no more                                    |

`reference` is what the provider calls the payment, the refund or the dispute. wsctl books each once by it, however often the
provider tells of it. If money has come and nobody can say what it is worth, such as a coin that came after its rate was over, the
`amount` of `Paid` is what came, in words such as `0.0015 BTC`. wsctl books nothing then, and the staff find out and enter it. Of a payment by card, `Gateway.cardFrom` tells which country the card is from, as staff see at an order if it is
not that of the customer.

If a provider has no `returned`, or it answers with nothing, the customer reads that the payment is under way until a notification
tells more. They can pay again at once, as not every provider tells of somebody who gave up. If several attempts were
asked about, `Gateway.amongAttempts` has the one count that was paid.

If a payment fails, customers read why, but not in the words of the provider: these are for staff. `Failed` and
`Failure.refused` therefore take a `cause` beside the reason, one of `funds`, `expired`, `details`, `unconfirmed`,
`disallowed`, `closed`, `abandoned` and `declined`. Leave it out if the provider does not say. If it reports a card as lost or
stolen, say `declined`: whoever has the card in hand need not know.

The provider sends its notifications to `/api/gateways/<name>/notifications` and customers back to
`/api/payables/<id>/return/<name>`, or to `/api/orders/<id>/return/<name>` if they pay for what they have just ordered. All
are below `WSCTL_URL`, and wsctl gives the provider the right one with each payment. A return may be a form that the
provider posts. A provider that wants an answer to its notification other than an empty one says which, with `taken`.

Whoever pays cash finds the address of the shop where others find an account: `means` is `transfer` for everything that is paid
without wsctl taking part, and only with a `payee` it speaks of a transfer.

## A tax authority

`Authority.make` takes the settings, the prefixes of the VAT numbers that it knows, such as `GB`, and `open`, which gives
`check`. Numbers of Europe begin with their prefix. Of others wsctl knows those of Australia, Brazil, India, New Zealand, Norway and
Switzerland, by the code of the country. `check` answers what the authority says of a number, and of the number of whoever asks, if it keeps a record of who asked.

## A tax service

`TaxService.make` takes the settings, the `countries` whose taxes it knows, and `open`, which gives three functions beside
`trial`. `assess` says what the taxes on a document are [at an address](billing.md#sales-tax-of-the-united-states): wsctl
gives the address of the operator and that of whoever pays, the day, the currency, and what is sold of each kind, with the code that the
operator has entered and the sum. Answer with an amount for each kind in the same order, which is charged as it is. If `isIncluded` says so,
the sums contain the tax, and the answer is how much of them it is. An empty code is that of the usual product, and `null`
that of what nobody taxes. Answer with zero where the operator does not have to charge the tax.

wsctl asks while somebody waits. Fail with `Failure.refused` if the service does not know the address, or does not take the
currency: the rate of the tax rule counts then. After any other failure nobody is asked for a minute. The same question can come twice, so `assess` must
write nothing down. If the service can write down later what it has computed, answer with its `reference`. `sold` gets that as `assessed`,
or an empty text if there was none, or `null` if the taxes of the document come from elsewhere.

`sold` writes down a document that was paid, and `returned` a credit note, with what `sold` had answered for the document that it is for. Both get the
sums by kind, with the tax that was charged, and the `countsOn` to whose return they belong. Their answer is the
`reference` by which the service knows the document, and the tax by its own account. An answer can be lost on its way, and
then the same number comes again, so it must not count twice.

Of several that are on, the first one that knows the country is asked, in the order in which the plugins are loaded.

## A national invoice system

`InvoiceSystem.make` takes the settings, what the system is, and `open`. What it is decides [what wsctl
does](billing.md#national-invoice-systems):

- `country` and `currency`: whose sellers tell it, and in which currency it wants to know the taxes.
- `isAwaited`: whether a document is good only once the system has taken it. The customer does not get it before then.
- `isChained`: whether it is told of everything in one row, whatever became of what was before. Otherwise a note waits for its invoice.
- `isAddressed`: whether buyers have an address in it, for which wsctl then asks them.
- `most`: how many documents go at once.

`open` gives four functions. `write` makes the file of a document and asks nobody. It gets what the system has taken of the same
invoice, what was refused of the same document, and what it had noted itself as `memory` for whichever document was written
last, so that it can make a chain. It is called once, in a transaction that nobody else writes a file in, and wsctl keeps the file and
sends the same each time. Answer with `null` for a document that the system does not want to know of, and fail with `Failure.refused`
in words for the staff if something is missing. `mark` is what the document has to show: a code for a phone to scan, words above and below
it, and facts such as a number.

`submit` sends files and says of each what became of it: `accepted`, `refused` with the reason, `sent` if the system works on
it, or `waiting` if it has not come there. The answer can be lost on its way, and then the same file comes again, so find out
whether the system has it already. `rest` is how long the system wants to be left alone. `progress` asks for what is `sent`. `trial`
finds out whether the system lets wsctl in, and tells it of nothing.

A file is a record of the books. Put no more about a person into it than the system asks for.

If suppliers send their documents through the system as well, `inbox` hands them out, as [that of an access point](#an-access-point) does. Otherwise it is `null`.

## A source of exchange rates

`RateSource.make` takes the settings and `open`, which gives `latest`: the day of the rates that it has published last, and what one
and the same amount is in each currency, such as one dollar. wsctl asks for them [when staff look them up, and once a
day](billing.md#several-currencies) if they want that. A currency gets the rate of the first source that is on and knows it, in the
order in which the plugins are loaded, and the European Central Bank comes last. Sources go together by a currency that both know, so tell
the euro or the dollar with yours.

## A service that delivers emails

`Relay.make` takes the settings and `open`, which gives `from`, the address from which emails come, and `send`, which hands
over a letter for one reader: its parts and headers for a service that asks for them, and `whole` for one that takes it as
mail servers do. While it is on, [every email of wsctl](mail.md#without-a-mail-server) goes through it. `trial` finds out
whether the service lets wsctl in, and sends nothing.

Fail with `Failure.refused` only if the service will never take this letter, for example as nobody has the address. wsctl gives
it up then. A key that has ended is `Failure.unreachable`, so that the letter goes once there is another.

## A service that assesses orders

`Assessor.make` takes the settings and `open`, which gives `assess`: how likely an order is a fraud, from 0 to 100, why, and
whether staff have to look at it before anything of it is set up. wsctl asks it [about orders of
customers](billing.md#fraud-checks) as soon as they are placed, and once more when staff want that. Of several that are on, the
first is asked, in the order in which the plugins are loaded.

An order that is `isSuspicious` waits for staff, and any other goes on. A failure lets nothing pass: the order waits, and
wsctl asks again later. So never answer with a score of your own where the service gave none. `trial` finds out whether the
service lets wsctl in, and tells it of nobody.

`assess` gets more than most services need, such as the name of the customer. Tell yours only what it cannot do without, and
write in the README what that is.

## A service that tells people from programs

`Captcha.make` takes the settings, the `widget` that a browser draws, and `open`, which gives the `siteKey` for the pages and
`verify`. That gets a token of the widget and the address of whoever sends it, and says whether the token is good. While it is
on, it takes the place of [wsctl's own puzzle](security.md#people-and-programs) wherever the operator has people asked. Of
several that are on, the first is used, in the order in which the plugins are loaded.

The widget is only described, as no code of a plugin runs in a browser: the address of its script, what that puts on the
window, what `render` is told beside the site key, and how it comes to be seen. It is drawn as those of reCAPTCHA, hCaptcha
and Turnstile are: its script calls what the parameter `onload` of its address names once it is ready, and it gives its token to
the `callback`. Pages let in what comes from its `hosts`, and nothing else. So a
plugin does not load if its script comes from anywhere else, or if one of the hosts is none.

Most services check a token in the same way. `Captcha.siteverify` does that with the address where yours does. Fail with
`Failure.unreachable` if the service cannot be asked: wsctl then asks for its own puzzle, and the page of the connection says
what is wrong. Never answer that a token is good if you do not know.

## A service for the second step

`SecondStep.byCode` and `SecondStep.byVisit` bring a service at which people show the [second step](security.md#two-steps) of signing
in. Authenticators and passkeys need no service, so wsctl knows them by itself. Any number of services can be on at once, and
people choose among them. Their settings begin with `audience`, which is `SecondStep.audience`: with it the operator
says whether the service is for staff, for customers or for everyone, and `open` gives it back. wsctl has the words for it.

**`byCode`** is for codes that somebody types, or that a key types for them. `whose` gets the code and the address with which
they sign in, and answers as whom the service knows them, such as the number of the key, or `null` if the code is not good. When
somebody sets it up, wsctl keeps that answer, and afterwards takes only codes with the same one. So it must not change,
and must not be secret. wsctl counts wrong codes and closes after too many. Whether a code was used before is for the service to
know, so do not take one for which nobody does.

**`byVisit`** is for a service that asks on pages of its own. `depart` gets the address of whoever goes there, a `state` and the address
`back`, and answers with where the browser goes, and with what `arrive` needs again, such as a nonce. The browser keeps that sealed.
The service has to send them back to `back` with the same `state` in its query. `arrive` gets that query, in which anybody can
write what they like: ask the service itself, or look at its signature, and make sure that it speaks of `holder` and of this
visit. wsctl takes each visit once, for 15 minutes, and only from the browser that left.

Answer `null` or `false` only if the service has said no. Fail with `Failure.unreachable` if it says nothing: nobody comes in then either,
but it does not count as a wrong try, and the page of the connection says what is wrong.

## A service that keeps files

`FileStore.make` takes the settings, `where`, and `open`. The operator adds [file stores](operating.md#where-files-are-kept) at the
service, as many as they like, each with settings of its own. In `where` you name the settings that say where at the service the
files lie, such as a bucket and a prefix: they stay as they are once there is a store, as its files would not be found any more.

`open` gives the place itself, and `folder`, which gives another one inside it that shares nothing with it: the backups lie there. A place has five things
to do. `write` takes the name and the content and answers with how many bytes it wrote, `read` gives the content,
`remove` deletes a file and succeeds as well if it is gone already, `list` gives what lies there, and `look` finds out whether the service answers. wsctl gives
each file a name of its own and never writes one twice, so that nothing has to be locked.

Files pass as streams, as a backup is as large as the whole database. `FileStore.inParts` cuts one for a service that takes it in parts,
so that no more than one part is in the memory. A file that breaks off must not be there in the end: finish it only
once the stream has ended. `list` gives what lies in the place itself, and nothing of its folders. For each file it says when it was
written, as wsctl removes what nobody refers to after a day.

## A program for accounting

`Bookkeeper.make` takes the settings, the `currencies` in which the program keeps books if it does not take any, and `open`,
which gives two functions, and a third if the program takes payments. `customer` has the program know whoever pays, and answers with by what it knows them: wsctl gives that back
with the next document. `enter` enters an invoice, a credit note or a debit note, with what it charges and its PDF, and answers with
by what the program knows it and the address at which people find it there. wsctl calls both [for each document](operating.md#straight-into-a-program-for-accounting) that is
issued, one document after the other.

An answer can be lost on its way, and then the same document comes again. So look whether the program has one of this kind and number
before you enter it. Fail with `Failure.refused` and a reason that says what to do if the program has no place for a
document: staff read it, and enter the document by hand. Never enter it in a way that is only nearly right.

`pay` tells what a document got of a payment, by what `enter` has answered for it: its day, the amount, the way on which the money came and
its reference. A document can get several. The amount is negative if money went back: for a credit note that is its refund, and for an
invoice a payment that is taken back, whose `strikes` is the `id` of that payment if it was noted by mistake. The `id` is the same when
the payment comes again, so leave it where you find it: a payment must not be there twice. Give no `pay` if the program takes no
payments, or if the settings say that it should not: then wsctl tells it of none.

The amounts of a credit note have no sign, as on the document. `advance` is what becomes credit of the customer, which is no
revenue yet. `where`, `email` and `phone` are `null` for a customer who was erased.

## A format of files for accounting

Some programs publish how they import documents from a file, and let no other program in. `Exporter.make` takes the settings and `open`,
which gives three things. wsctl writes [the files](operating.md#files-for-other-programs-for-accounting) from them, and shows what they lack:

- **`columns`**: the titles, as the program wants them.
- **`rows`**: the rows of one document, each with a field for every column, or the reason why the program cannot have it. Never write a
  document that is only nearly right: staff read the reason beside the document, and enter that by hand.
- **`most`**: how many documents and rows the program takes in one file. wsctl makes further files of what is more, and keeps the rows of a
  document together.

wsctl does not ask about documents with a payment in advance, with two taxes on the same, or with a tax that has no rate: these are for a
person in any program. `Setting.TaxNames` is a setting for what the program calls each rate of tax, and `Setting.taxNameIn` finds the one of a
document. `Bookkeeper.isComputable` tells whether a program that computes the tax itself comes to the same.

## A program for newsletters

`MailingList.make` takes the settings and `open`, which gives what wsctl needs to [keep a list up to
date](mail.md#newsletters-from-another-program). wsctl decides who belongs on the list, compares it with the customers and keeps what the program knows, so
the plugin keeps nothing:

- **`list`** answers with what no other list has, also none of another account, and shows whether wsctl is let in. Where a list has only a
  number that each account counts from one on, put the account before it. If the answer changes, wsctl begins anew.
- **`prepare`** makes the fields that the program lacks. wsctl calls it before it tells of somebody.
- **`put`** has somebody be on the list as they are now, and answers with the `reference` by which the program knows them, which never
  changes with their address. If they have unsubscribed there, leave that as it is, and answer since when: wsctl decides whether they
  have agreed again since, and then calls **`rejoin`**.
- **`leave`** takes somebody off the list, and **`forget`** deletes them. Both succeed as well if they are gone there already.
- **`left`** names everybody who has unsubscribed since a moment. It may name more than these, as wsctl knows whom it has taken off itself.

Write only to fields with names of your own, as the operator has others there. Fail with `Failure.refused` if the program says something
against a person, which staff read beside the address, and with `Failure.unreachable` if it asks for patience: then wsctl goes on a quarter of an hour
later. `subscriber` of the [tests](#testing) is somebody to try it with.

## A theme

`Theme.make` brings a look for the pages for customers, which the [operator chooses](customizing.md#themes) under **Settings → Branding**. The emails
follow it. The pages for staff always look like wsctl, and documents are black on white.

```ts
import { Theme } from "@nmnmcc/wsctl/plugin";

export const paper = Theme.make({
  color: "#7a3e1d",
  corners: "soft",
  grounds: {
    light: { base: "#f3eee3", surface: "#fffdf8", ink: "#221d16" },
    dark: { base: "#14110c", surface: "#211d17", ink: "#f5efe3" },
  },
  typeface: "fonts/paper.woff2",
  styles: "h1 { font-weight: 600; }",
});
```

- **`grounds`** are the ground of a page (`base`), what stands on it (`surface`), and the text (`ink`), for light pages and for dark ones.
  wsctl makes every grey between them, and colours for whoever wants more contrast, so that every text can be read. For that the text needs a
  contrast of at least 10 to 1 to both grounds. With less, the plugin does not load, and says which one it is.
- **`color`**, **`palette`** and **`corners`** are what the form is filled in with when somebody chooses the theme. They belong to the company, so it
  can change them, and a new version of the theme leaves them alone.
- **`typeface`** is a file in the format WOFF2 of at most a megabyte in the package, best a variable one from regular to bold. A typeface that the operator has sent
  comes before it, and letters that it lacks come from the system. Name the file in `files` of `package.json`, and put its licence beside it.
- **`styles`** is a style sheet for the rest. It comes after everything of wsctl and before the [style sheet of the
  operator](customizing.md#a-style-sheet-of-your-own), so neither needs `!important`. Take colours from the custom properties, such as `--main`,
  `--surface` and `--edge`: then dark pages and those with more contrast need nothing more. Pictures and fonts from other addresses do not load.

The names of the classes are no promise. A theme that uses them says in its `peerDependencies` for which versions of wsctl it was made, as in
[the package](#the-package). `problemsOf` in a [test](#testing) says whether everything can be read, and a [preview](customizing.md#colour-shades-and-corners) shows
the rest before anybody else sees it.

A theme that is switched off with its plugin gives the pages the look of wsctl at once, and gets them back when it is switched on. As long as the
settings or the draft name a theme, its plugin cannot be removed.

## A language

`Language.make` brings all that wsctl says to customers in a language that it does not have: the pages, the emails, the documents and the
answers of the [API](api.md). Where the plugin has the texts of the pages for staff too, administrators can choose the language for
themselves. Once it is installed, the operator [offers it to customers](languages.md#more-languages).

```ts
import { Language, Plugin } from "@nmnmcc/wsctl/plugin";

import * as customer from "./catalog/customer/index.ts";
import { messages } from "./catalog/index.ts";
import { registryFields } from "./catalog/registryFields.ts";

export default Plugin.make({
  name: "spanish",
  texts: {
    en: {
      about: "Spanish for customers",
      languages: { es: { label: "Spanish", about: "Spanish as it is understood in every country" } },
    },
  },
  provides: {
    languages: { es: Language.make({ messages, registryFields, customer, folder: "src/catalog" }) },
  },
});
```

The name of the language is its tag in small letters, such as `es`, `pt-pt` or `sr-latn`. It is one that wsctl lacks and that Node.js knows:
from the tag come how numbers, days, amounts and lists are written, the names of countries, and the direction of the pages.

Begin with a copy of the English texts, from
[`src/localization/catalogs/en`](https://github.com/nmnmcc/wsctl/tree/main/src/localization/catalogs/en), or of Spanish, from
[`plugins/spanish`](https://github.com/nmnmcc/wsctl/tree/main/plugins/spanish), which has the forms that a plugin needs. The types are
those of the English texts, so the compiler names each text that is missing.

- **`messages`** are what emails, documents and the API say. `Language.draftsOf` makes the drafts of all emails from the words in
  `letters.ts`.
- **`registryFields`** are the questions that some registries ask, such as the one of `.es` for the number of an identity card.
- **`customer`** are the pages for customers, and **`staff`** those for staff. Each is a module that exports `shared` and `texts`.
- **`folder`** is where all of it lies, by its path in the package. Browsers load the texts of the pages from there, file by file:
  those of customers from `customer/index.ts`, or `.js`, and those of staff from `staff/index.ts`. wsctl takes away the types, so nothing has
  to be built for it.

What browsers load can import the other files of the folder and `@nmnmcc/wsctl/plugin/catalog`, and nothing else. That module has what texts are
made with, such as `pluralsOf`, which chooses the form of a word with a number:

```ts
import { pluralsOf } from "@nmnmcc/wsctl/plugin/catalog";

const plural = pluralsOf<"one" | "many" | "other">("es");
```

Name the forms that [CLDR has for the language](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html).
A word that lacks one of them does not compile.

A new version of wsctl says more than the plugin knows of. Until the plugin has it too, those texts are in English, and when wsctl starts, its
log counts and names them. An author finds them at once, as the plugin no longer compiles with the new version.

When the plugin is turned off, whoever reads its language reads that of the company instead, or English if that is the one that is gone.
Customers keep the language that they have chosen, and texts that the operator has written in it stay, so that everything is as before once it is
turned on again. As long as the language is offered to customers, the plugin cannot be removed.

What other plugins say, such as the name of a payment provider, is theirs to translate: each can have texts in this language as in any
[other](#texts). Documents are set from left to right only, so a language that is written from right to left has pages and emails that run
that way, and PDF files that do not.

## A reader of another system

`Importer.make` brings a reader for whoever [moves to wsctl](moving-in.md) from another billing system. `wsctl import systems` names it, with what it asks for, and
`wsctl import from` reads with it, on any machine and before wsctl is set up. So a reader gets no database, and nothing of its settings
is stored.

`read` gets the settings and answers with `lines`, `plan` and `told`:

- **`lines`** are the [files of the import](moving-in.md#the-files), each with its lines by the names of its columns. Leave empty what the other system
  does not say, and write the rest as it stands there. wsctl writes the files and says in the trial what is wrong with them, so there is
  no need to check anything. Texts that were written as HTML, such as `R&amp;D`, become plain ones by themselves.
- **`plan`** is the [plan of the import](moving-in.md#the-plan). Its `source` names the system, and must never change, as wsctl knows by it what has come before.
  `values` says what the words of the other system mean here, where they are always the same.
- **`told`** counts what does not come, or comes in another way, such as cards that are kept there. Whoever reads is told each of them.

`Answers` has what most readers need for answers that promise little: `text`, `isYes`, `dayIn`, `idIn`, `sumOf` and others. If a list
says how many there are, count what came, and fail with `Failure.unreachable` if something is missing: nobody would notice a customer who
is not in the files. Ask with `Answers.politely`, as people work there meanwhile, and with
`Http.patiently`, which waits when the other system says that it was asked too often.

## A report

`Report.make` takes the columns of a report with what each holds, the time that it is about, and `rows`, which reads them. It stands
under **From plugins** among the reports, and has what those of wsctl have: periods, a table with sums and links, a CSV file in the language
of whoever takes it, [mails and files that go out by themselves](operating.md#regular-reports), and the
[API](api.md), where it is called `our-bank:charges` after its plugin and itself.

```ts
import { Money, Report, Tables } from "@nmnmcc/wsctl/plugin";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import { Stream } from "effect";

const { currencies, customers, invoices } = Tables.records;

/** What the bank takes of each paid invoice, which is a hundredth. */
export const charges = Report.make({
  span: "this_month",
  columns: { day: "Day", customer: "Record", charge: "Money", currency: "Text" },
  totals: ["charge"],
  picture: { by: "customer", values: ["charge"] },
  rows: ({ from, until }) =>
    Stream.fromIterableEffect(
      Tables.Database.use(({ read }) =>
        read
          .select({
            day: invoices.paidOn,
            id: customers.id,
            name: customers.name,
            total: invoices.total,
            code: currencies.code,
            decimals: currencies.decimals,
          })
          .from(invoices)
          .innerJoin(customers, eq(customers.id, invoices.customerId))
          .innerJoin(currencies, eq(currencies.code, customers.currency))
          .where(and(gte(invoices.paidOn, from), lte(invoices.paidOn, until)))
          .orderBy(asc(invoices.paidOn)),
      ),
    ).pipe(
      Stream.map(({ code, day, decimals, id, name, total }) => ({
        day,
        customer: { name, about: { _tag: "Customer", id } },
        charge: { amount: Money.Amount.scale(total, 1, 100), currency: { code, decimals } },
        currency: code,
      })),
    ),
});
```

- `columns` have a kind each, which says how a value is written: a `Day` as the reader writes days, `Money` with its currency, a
  `Record` as a link to a customer, an invoice or anything else that has a page, a `ServiceStatus` in the words of wsctl. `Report.Cell`
  in the [reference](#reference) has them all. Where nothing is known, the value is null.
- `span` is the time that it is about unless somebody asks for another, such as `this_month`, and null if it is about the
  present. `rows` is told the first and the last day, today, and your time zone.
- `totals` are the columns that are added up, `Count`, `Decimal` and `Money` alone, and money for each currency by itself. `picture`
  draws some of them by another column: months in their order, and of anything else the ten that have the most.
- Amounts say their currency on a page and in a mail. In a file each is a number, so give a report with money a column of the name
  `currency`: only the file shows it.

`Tables.records` has all tables of wsctl, to read them. They may be others with the next version, as no other part of the plugin API
is, so test a report with the version that you run. The rows are a stream, so a
report that reads its rows in parts is never in memory as a whole.

Each report has a permission of its own, which [roles](security.md#roles) grant one by one or with all reports. So it says no more than whoever
sees it is meant to know: what it reads is not narrowed down to what they may see elsewhere.

## A page

`Page.forStaff` and `Page.forCustomers` bring a page, and `Section` [something on a page of wsctl](#on-a-page-of-wsctl). A plugin says what is there
and what somebody can do with it, and wsctl draws that as it draws its own: on a phone as on a wide screen, in light and dark, and for
somebody who has it read out. So no page of a plugin has markup, styles or scripts of its own.

The points that [a plugin above](#what-it-keeps-of-customers) keeps could be shown like this:

```ts
import { type Customers, Deed, Ids, Page, Part, Plugin, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { desc, eq, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { points } from "./tables.ts";

const { customers } = Tables.records;

const give = (customer: Customers.CustomerId, sum: number) =>
  Tables.Database.use(({ transaction }) =>
    transaction(
      Tables.Writer.use((writer) =>
        writer
          .insert(points)
          .values({ customer, sum })
          .onConflictDoUpdate({ target: points.customer, set: { sum: sql`${points.sum} + ${sum}` } }),
      ),
    ),
  ).pipe(Effect.asVoid);

/** Whoever has points, those with the most of them first. */
export const ranking = Page.forStaff({
  needs: "customers",
  parts: {
    sum: Part.facts({ customers: "Count" }),
    ranking: Part.table({ customer: "Record", points: "Count" }),
  },
  deeds: {
    give: Deed.ofRow("ranking", {
      needs: "customers.change",
      asks: Schema.Struct({ points: Setting.Number }),
      does: ({ row, values }) => give(Ids.CustomerId.make(row), values.points),
    }),
  },
  read: () =>
    Effect.gen(function* () {
      const { read } = yield* Tables.Database;
      const all = yield* read
        .select({ id: customers.id, name: customers.name, sum: points.sum })
        .from(points)
        .innerJoin(customers, eq(customers.id, points.customer))
        .orderBy(desc(points.sum))
        .limit(200);
      return {
        sum: { customers: all.length },
        ranking: all.map(({ id, name, sum }) => ({
          id,
          customer: { name, about: { _tag: "Customer", id } },
          points: sum,
        })),
      };
    }),
});

/** What a customer has of them. */
export const own = Page.forCustomers({
  area: "account",
  needs: "billing",
  parts: { sum: Part.facts({ points: "Count" }), none: Part.notice },
  read: ({ customerId }) =>
    Effect.gen(function* () {
      const { read } = yield* Tables.Database;
      const [found] = yield* read.select().from(points).where(eq(points.customer, customerId));
      return found === undefined
        ? { sum: null, none: { look: "info", text: "No points yet" } }
        : { sum: { points: found.sum }, none: null };
    }),
});

export const texts = Plugin.texts({
  en: {
    about: "Points for paid invoices",
    pages: {
      ranking: {
        label: "Points",
        about: "Customers with points",
        parts: {
          sum: { columns: { customers: "Customers" } },
          ranking: { label: "Most points", columns: { customer: "Customer", points: "Points" } },
        },
        deeds: { give: { label: "Give points", settings: { points: { label: "Points" } } } },
      },
      own: { label: "Points", about: "One for each paid invoice", parts: { sum: { columns: { points: "Points" } } } },
    },
  },
});
```

`provides: { pages: { ranking, own } }` brings both. Staff find theirs under **Operations → Plugin pages**, and customers in the part of their menu that `area`
names: `products`, `billing`, `support` or `account`. The [API](api.md) has them too, where the first is called `loyalty:ranking` after its plugin and itself.

- **`needs`** is what somebody has to be allowed to do to see it: for staff a permission of wsctl, which [roles](security.md#roles) grant, and for
  customers one of those that an owner gives a member. Nobody else finds it. A member who gets to one website only sees no page of a plugin, as that is about the whole account.
- **`parts`** are what it shows, from top to bottom: `Part.facts` with a name for each value, `Part.table`, `Part.notice` for a sentence or two
  that stand out, and `Part.text`. What is in a fact or in a column has a kind, as in a [report](#a-report), and `Link` besides, for an address. The text of a part keeps its
  lines, and nothing in it is markup.
- **`read`** gives what is in each part, or `null` for one that is not there now. A text is in the language that it is told, or in each that the plugin has, as `Plugin.translated` gives it. `read` is told who looks, their language, the day and the time zone,
  and on a page for customers the `customerId`. **Read only what is of that account**: wsctl cannot know whose a row is that you have read. It
  has ten seconds, and is asked each time, as nothing of its answer is kept.
- Each row of a table says its `id`, and a page shows the first 200.

A page that speaks to another system names the [connector](#a-connector) of the plugin with `by`. Then `yield* crm.opened` in `read` is what
its `open` gave, and the page is there only while the connector is in use. Without `by` a page is there as long as the plugin is on.

### What somebody does there

`deeds` are what somebody can do on the page. `Deed.make` is for the whole and stands beside the title, and `Deed.ofRow` for a row of a table, whose `id` it is told as `row`.

- **`needs`** is what somebody has to be allowed to do for it, besides to see the page.
- **`asks`** is what is filled in, of the shapes of `Setting`. With `Schema.Struct({})` there is nothing to fill in, and a button does it at once. A `hint`
  among its words is what comes of it: whoever presses the button reads that first.
- **`isGrave`** is for what cannot be taken back. wsctl asks first, and has whoever does it show that it is them.
- **`answers`** is `"secret"` for something that is shown once, such as a code, and `"link"` for a page to go to: one of wsctl, as `/services`, or one on
  the web with `https://`. Nothing else is taken for a link, and wsctl goes there at once. A secret is given as `Redacted`, and is called what `answer` among the words
  of the deed says. wsctl shows it to nobody who has not shown just now that it is them, until they close it, whatever has become of the page meanwhile, and keeps it in no log.
- **`Deed.decline`** does not do it, and says why to whoever wanted it. What fails with `Failure.refused` or `Failure.unreachable` is for the staff: customers
  read only that it did not work.

wsctl reads the page once more before anything is done. So nobody does anything with a row that they are not shown, whatever they send. If some things can
be done with some rows only, a row says which with `deeds`, and the page with `deeds` beside its parts what can be done with the whole. A deed has two minutes, and
two of the same page are never done at once: whoever comes second reads "Already in progress". Customers do not keep each other waiting that way, and one
record does not hold up another. The log of activities says who did what, and **Operations → Logs → Module calls** how it went.

### On a page of wsctl

`Section.forStaff` and `Section.forCustomers` bring a section at the end of the page of a `Customer`, a `Service`, a `Domain`, an `Invoice` or a `Ticket`. It is
written as a page is, and is told the `id` of the record:

```ts
import { Part, Section, Tables } from "@nmnmcc/wsctl/plugin";
import { eq } from "drizzle-orm";
import { Effect } from "effect";

import { points } from "./tables.ts";

/** The points of a customer, on their page. */
export const held = Section.forStaff("Customer", {
  needs: "customers",
  parts: { sum: Part.facts({ points: "Count" }) },
  read: ({ id }) =>
    Effect.gen(function* () {
      const { read } = yield* Tables.Database;
      const [found] = yield* read.select().from(points).where(eq(points.customer, id));
      return found === undefined ? null : { sum: { points: found.sum } };
    }),
});
```

`provides: { sections: { held } }` brings it, and its words are under `sections`. If `read` gives `null`, there is nothing to say, and the section is not there. Each
section loads by itself, so no page of wsctl waits for a plugin or breaks with it. wsctl has checked that whoever looks gets to the record: a member
with one website sees sections on what belongs to that.

## A command

`Command.make` adds a command for whoever runs wsctl, such as one that fetches something anew:

```ts
import { Command, Plugin, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { lt } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { points } from "./tables.ts";

/** Forgets those who have too few points to do anything with. */
export const tidy = Command.make({
  asks: Schema.Struct({ below: Setting.Number }),
  does: ({ below }) =>
    Tables.Database.use(({ transaction }) =>
      transaction(Tables.Writer.use((writer) => writer.delete(points).where(lt(points.sum, below)).returning())),
    ).pipe(Effect.map((gone) => [`Accounts that had less than ${below} points: ${gone.length}`])),
});

export const texts = Plugin.texts({
  en: {
    about: "Points for paid invoices",
    commands: {
      tidy: { about: "Forgets accounts with few points", settings: { below: { label: "Points at least" } } },
    },
  },
});
```

`provides: { commands: { tidy } }` brings it. `wsctl plugins commands` says which commands there are and what each asks for, and `wsctl plugins run` runs one:

```bash
wsctl plugins run loyalty tidy --with below=10
```

What it `asks` for is never a secret, as others on the machine can read a command line. Its answer is the lines that it prints, and the log of calls says that it ran. It
runs for as long as it needs, and as a page it can name a connector with `by`. wsctl does not run it by itself: a timer of your machine can.

## A decider

A decider has the answers that no setting of wsctl has: what a product, a domain or a change of plan costs somebody, what is added to a cart or taken
off it, what an affiliate earns, and whether a late fee or a suspension waits. `Decider.make` takes the settings, `open`, which gives what the rules
need, and `decides`, with a function for each thing that it decides about:

```ts
import { Decider, Money, Setting } from "@nmnmcc/wsctl/plugin";
import { Effect, Schema } from "effect";

export const products = Decider.make({
  settings: Schema.Struct({ steps: Setting.Percentages }),
  open: ({ steps }) => Effect.succeed({ steps }),
  decides: {
    Product: ({ price, together }, { steps }) => {
      const step = Setting.percentageAt(steps, together);
      return Effect.succeed(
        step && {
          price: Money.Amount.subtract(price, Money.Rate.of(price, step.rate)),
          reason: { en: `Less from ${step.from} on` },
        },
      );
    },
  },
});
```

| `decides`    | Is asked                                                                | Answers                                                     |
| ------------ | ----------------------------------------------------------------------- | ----------------------------------------------------------- |
| `Product`    | for each product in a cart, and for a plan that a service changes to    | another `price` or `setup`                                  |
| `Domain`     | for each domain in a cart                                               | another `first` price or `renewal`                          |
| `Change`     | what a change of plan costs for the time that is paid for already       | another `charge`                                            |
| `Cart`       | once for everything that is ordered, after all prices and promotions    | an `amount`: what is added, or below zero what is taken off |
| `Commission` | for each payment of a service or domain that an affiliate has brought   | another `earned`                                            |
| `LateFee`    | on the day on which a late fee would be added                           | `until`: the day on which wsctl asks again                  |
| `Suspension` | on the day on which a service would be suspended, as it is not paid for | the same                                                    |

Every question says the day, the customer with their group and country as far as they are known, and the currency, in which the answer has to be. `null` leaves
everything as it would be without the plugin, and each answer has a `reason`, which the customer reads.

- **wsctl does the rest.** It checks the answer, divides what is taken off a cart, works out the taxes, and writes the reason on the invoice. No answer can
  make anything cost less than nothing.
- **What was decided is on record**, with the plugin, the reason, and what it would have been without. [Staff see it](billing.md#rules-of-your-own) with
  the order and the invoice, and in a list of all.
- **A failure is no answer.** Nothing is sold at the usual price instead. Whoever orders is told that it does not work just now, and a fee or a suspension
  waits for the next day. So answer `null` only if you mean it.
- **A decider reads, and changes nothing.** It has the database, such as for the [tables](#tables) of its plugin, and two seconds. It cannot ask another
  system: keep what you need of it in a table, and bring that up to date when [something happens](#hearing-of-what-happens).
- **The same question has the same answer on the same day.** A cart is priced each time that somebody looks at it, and once more when it is ordered. If
  the price is another one by then, wsctl says so before it takes the order.

If several plugins decide about the same, the first that has an answer counts, in the order in which they are loaded. What they add to a cart
or take off it adds up: each sees the sum that those before it have left.

A cart may be of nobody yet, as visitors have no account until they order. The price of a renewal is never asked for, as it was agreed. What staff
change by hand is theirs.

`asked` of the module for [tests](#testing) has a question of each kind to begin with, and `open` a decider with its settings.

## A connector

A connector tells a system of your own, such as a CRM or the books of an accountant, of what happens in wsctl.
`Connector.make` takes its settings, `open`, which gives what its listeners need to speak to that system, and
[what it listens for](#hearing-of-what-happens):

```ts
import { Connector, Failure, Http, Plugin, Setting } from "@nmnmcc/wsctl/plugin";
import { Effect, Schema } from "effect";
import { HttpClientRequest } from "effect/http";

export const crm = Connector.make({
  settings: Schema.Struct({ address: Setting.Address, key: Setting.Secret }),
  open: ({ address, key }) =>
    Effect.map(Http.Http, ({ verifying }) => {
      const ask = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
        const answer = yield* Http.exchange(verifying, HttpClientRequest.bearerToken(request, key));
        if (!Http.isSuccess(answer)) yield* Failure.unreachable(`The CRM answers with the status ${answer.status}.`);
      });
      return {
        trial: ask(HttpClientRequest.get(`${address}/self`)),
        paid: (invoice: string) => ask(HttpClientRequest.post(`${address}/paid/${invoice}`)),
      };
    }),
  listens: {
    InvoicePaid: ({ activity }, { paid }) => paid(activity.invoiceId),
  },
});

export default Plugin.make({
  name: "crm-sync",
  texts: Plugin.texts({
    en: {
      about: "Paid invoices for the CRM",
      connectors: {
        crm: {
          label: "CRM",
          about: "Learns of each paid invoice",
          settings: { address: { label: "Address" }, key: { label: "API key" } },
        },
      },
    },
  }),
  provides: { connectors: { crm } },
});
```

Staff set it up with **Settings → All connections → New connection**. `trial` runs before the settings are saved
and when they press **Test**, and is `null` if there is nothing to ask. The list says when it has worked the last time, and how often it failed on each day. It hears of nothing
before it is switched on. What `open` gives is kept until the settings change, so a token that serves for hours can be kept there.

## Hearing of what happens

A plugin hears of what happens in wsctl: of the entries of the log of activities, under the names that
[web hooks](notifications.md) use. [Which there are](https://nmnmcc.github.io/wsctl/docs/api/reference/staff/events/), what each
tells, and an example of each stand in the reference. `listens` names the activities that the plugin hears of, and what it does with each.
That of a plugin needs no settings, and works with its own tables. That of a [connector](#a-connector) gets in its second place what
the connector was opened as. A plugin can have both, also if its connector has its name:

```ts
import { Plugin, Tables } from "@nmnmcc/wsctl/plugin";
import { eq } from "drizzle-orm";
import { Effect } from "effect";

import { codes } from "./tables.ts";

export default Plugin.make({
  name: "counter",
  texts,
  provides: { gateways: { counter } },
  migrations: "drizzle",
  listens: {
    // A code is of no use once its invoice is paid.
    InvoicePaid: ({ activity }) =>
      Effect.gen(function* () {
        const { transaction } = yield* Tables.Database;
        yield* transaction(
          Tables.Writer.use((writer) => writer.delete(codes).where(eq(codes.payable, activity.invoiceId))),
        );
      }),
  },
});
```

It gets the entry as the log keeps it (`Activity.Heard`):

| Field              | What it is                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `id`, `at`         | the ID of the entry, which is the same each time that the plugin is told of it, and its time                                   |
| `activity`         | what happened: its name as `_tag`, such as `InvoicePaid`, and its data, such as `invoiceId`                                    |
| `customerId`       | the account that it concerns, or `null`                                                                                        |
| `userId`           | the person whom it concerns, if it is about somebody who signs in and not about an account                                     |
| `actor`, `actorId` | who acted: `admin`, `customer`, `visitor` without an account, `gateway`, `mail` or `system`, and which administrator or person |

`Activity.Activity` is the schema of all activities. What is to be done once a day can wait for `DailyWorkDone`, which comes when the
daily work of wsctl has come to its end.

wsctl tells a plugin after the operation is done, in a job that was ordered in its transaction. So:

- A plugin cannot stop or change what happened. If it fails, the invoice is paid all the same.
- It hears of nothing that was undone, and of everything else at least once. After a failure or a restart it can hear of
  the same entry again, so it has to cope with that. The ID of the entry stays the same.
- It can ask other systems, as nothing waits for it. It has two minutes for each entry.
- Entries can arrive in another order than they were written, as one that failed comes later. Read what matters as it is
  now, and do not conclude it from the order.

A plugin that throws, fails with `Failure.unreachable` or takes longer than its two minutes is told again, up to eight
times within about three hours. After that, or at once if it fails with `Failure.refused`, the job stands in
**Operations → Status** with what the plugin said, where staff have it done again or do without. Mails,
panels and payments do not wait for plugins, which have workers of their own. A plugin that is switched off hears
nothing, and is not told later either.

## What a plugin cannot do

- **Change what happens in ways of its own**, such as refuse an order or write a line on an invoice. It [decides](#a-decider) what wsctl asks it about, and
  hears of the rest afterwards. Rules for orders and texts are [settings](customizing.md), and what an order still has to pass can be
  [accepted by a program](api.md).
- **Draw pages of its own.** It says what is on a [page](#a-page), and wsctl draws that. There is no markup, no style and no script of a plugin, no form that
  begins with values, no address of a page with more in it than its name, and nothing of a plugin on the overview, in the [panel](#a-panel) of a service or for somebody who has not
  signed in.
- **Answer calls of its own** below the address of wsctl, apart from the notifications of a payment provider. A program beside
  wsctl can, with the API for what it needs of wsctl.
- **Work at a time that it chooses.** It hears of the end of the daily work, once a day.

## What a plugin may use

A module is given what its `open` asks for, and a plugin that hears of something what that asks for, and nothing else:

- `Http`, with the clients through which wsctl speaks to others: `verifying` demands a valid certificate, and
  `pinned` takes only the one whose fingerprint staff trust, for a server whose certificate is not valid, such as one
  that it signed itself. Each goes only where wsctl lets addresses go that someone typed in: to the internet, with
  encryption, and to the networks that whoever runs wsctl opens with
  [`WSCTL_REACHABLE_NETWORKS`](configuration.md#where-notifications-and-plugins-may-go). A panel is besides let go to the very server that
  staff have set up, wherever it is, during the calls about it. A plugin runs with the rights of wsctl, and what it may
  reach is for wsctl to decide.
- `Mailbox`, for a system that is told of something by mail, and answers by mail. It sends a letter with one file through a
  mailbox that the operator has at a mail server, and reads what has arrived there since a day, with the files of
  each mail and the mails that lie in it as a whole. The servers speak TLS from the first byte, and wsctl goes only where it goes with
  `Http`. The name of a server is a setting made with `Setting.Host`. Whoever knows the address of a mailbox can write to it, so find out who has sent a mail before you
  believe it.
- `Wires`, for a system that has a protocol of its own over TLS, such as the one of a registry. `open` connects to a
  server for as long as a scope lasts, shows it a certificate of the operator if it wants to see one, and trusts the
  authority that signs for it in place of all others, if the settings name one. A wire sends bytes, and receives as many as you
  ask for, each within a minute. The certificate of the server always
  has to be valid, and wsctl goes only where it goes with `Http`.
- `Database`, with the [tables](#tables) of its plugin.
- The services of `effect/crypto`: digests, MACs, ciphers, signatures and random numbers.
- `RateLimiter` of `effect/persistence`, for a system that takes only so many calls. It counts in the database, for all
  processes of wsctl together. Its algorithm is `token-bucket`, as wsctl has no other, and a key begins with the name of your
  plugin. The driver of Namecheap waits with it until it may ask again.

The plugin API has what the plugins of wsctl need besides: money in the units of a provider (`Money`), XML (`Xml`),
certificates (`Certificates`), tokens of OAuth (`Http.authorized`), whether a signature or another secret is the right one
(`Sameness`, as a comparison with `===` tells by its time how much of a guess was right), and the failures of a module
(`Failure`): `refused` for what the provider refuses, which is not tried again, and `unreachable` for what may work later.
Whoever reads a failure needs to know where to look. For an answer that is not as documented, `Failure.undocumented` names the
version of the system. `Http.unreadable` does so too if the answer is JSON or XML at all, and names the address otherwise, as
`Http.json` does by itself.

A defect of a module, or a function of it that throws, is a defect of wsctl, as one in its own code is: what was asked
fails, and the cause is in the log of wsctl.

## Testing

`@nmnmcc/wsctl/plugin/testing` opens a module with settings and plays the provider with a function from a request to an
answer, without any network. `database` gives a test a database in memory with the tables of wsctl and those that the
migrations of the plugin make, and `customer` adds a customer to it, whose ID it answers. The plugins of wsctl are tested this way. Each of the providers of China comes with a fake of its channel,
which its tests use, and with which the demo plays Alipay through Antom and WeChat Pay outside mainland China.

```ts
import { assert, layer } from "@effect/vitest";
import { database, play, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Effect } from "effect";

import plugin, { counter } from "../src/index.ts";

layer(database(new URL("../drizzle", import.meta.url)))("Counter", (it) => {
  it("loads", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("shows where to pay", () =>
    Effect.gen(function* () {
      const instructions = { en: "Main street 1, from 9 to 5" };
      const { offered } = yield* play(counter, { instructions }, {});
      assert.deepStrictEqual(offered, { instructions: { payee: null, text: instructions } });
    }),
  );
});
```

`Panels` and `Registrars` play those: each has a server with an account, or a domain with its owner, and `play`, which
opens a driver whose system answers as the test says, and tells what it was asked. A test of a panel makes an account
twice, as an answer can get lost, and one of a registrar orders and renews twice.

`correspond` plays a mailbox: it keeps what the module sends, and has arrive there what the test says that each letter
brings. `open` takes it after the answers, and without one no mail server answers.

`converse` plays the servers at the other end of `Wires`: what each says to whoever has connected, and what it answers to
what the module sends. A server that has said all it had to say has closed the connection. `open` takes it as its last argument, and without
it nobody answers there either.

The `RateLimiter` counts from nothing in every `open`, and its calls come back with the clock of the test.

`visit` opens a [page](#a-page) or a section: `shown` is what wsctl makes of what the plugin reads, and `does` does something there. `run` runs a
[command](#a-command), and answers with the lines that it prints. Both take what the system answers, and the settings of the connector that is used:

```ts
import { assert, layer } from "@effect/vitest";
import { customer, database, run, visit } from "@nmnmcc/wsctl/plugin/testing";
import { Effect } from "effect";

import plugin from "../src/index.ts";

layer(database(new URL("../drizzle", import.meta.url)))("The points", (it) => {
  it.effect("are given to somebody in the list, and are forgotten again if they are few", () =>
    Effect.gen(function* () {
      const kim = yield* customer("Kim Lee");
      const page = yield* visit(plugin, "ranking");
      yield* page.does("give", { points: 3 }, kim);
      assert.deepStrictEqual(
        (yield* visit(plugin, "own", { customer: kim }).pipe(Effect.flatMap(({ shown }) => shown)))?.parts,
        [
          {
            _tag: "Facts",
            name: "sum",
            title: null,
            facts: [{ label: { en: "Points" }, value: { _tag: "Count", value: 3 } }],
          },
        ],
      );
      assert.deepStrictEqual(yield* run(plugin, "tidy", { below: 10 }), ["Accounts that had less than 10 points: 1"]);
    }),
  );
});
```

`problemsOf` says what would keep the plugin from loading, as `wsctl plugins` does. `hear` tells a plugin of an activity as wsctl does,
and `heard` makes the entry with which a connector is told. Both take the customer whom it concerns: a plugin that keeps a row for
them, with a column that refers to `Tables.customers`, finds nobody otherwise. IDs of invoices and other records are made with
`Ids`:

```ts
import { assert, layer } from "@effect/vitest";
import { Ids, Tables } from "@nmnmcc/wsctl/plugin";
import { customer, database, hear } from "@nmnmcc/wsctl/plugin/testing";
import { Effect } from "effect";

import plugin, { points } from "../src/index.ts";

const invoiceId = Ids.InvoiceId.make("019b3a5e-0000-7000-8000-00000000002a");

layer(database(new URL("../drizzle", import.meta.url)))("Loyalty", (it) => {
  it.effect("gives a point for each paid invoice", () =>
    Effect.gen(function* () {
      const kim = yield* customer("Kim Lee");
      yield* hear(plugin, { _tag: "InvoicePaid", invoiceId, invoice: "2027-0042" }, { customer: kim });
      const { read } = yield* Tables.Database;
      assert.deepStrictEqual(yield* read.select().from(points), [{ customer: kim, sum: 1 }]);
    }),
  );
});
```

## The license

wsctl is under the GNU AGPL, version 3, and grants no exception for plugins. A plugin runs in wsctl's process, calls it
and shares its data, so the two form one program, as the Free Software Foundation [reads
it](https://www.gnu.org/licenses/gpl-faq.html#GPLPlugins). A plugin is therefore under the AGPL, version 3, or under a
license that is compatible with it, such as the GPL, version 3, Apache 2.0 or MIT. One under a permissive license keeps
it, and the whole that it forms with wsctl is under the AGPL. The plugins that come with wsctl are under the AGPL, as
their `package.json` says.

Software under another license works with wsctl as a separate program, through the [API](api.md) and [web
hooks](notifications.md).

## Reference

The modules of the plugin API, with what each exports and examples that are checked with each build, are under `plugin`
in the [pages about the source](https://nmnmcc.github.io/wsctl/docs/modules/).
