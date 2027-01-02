---
title: Writing a plugin
description: What a plugin can bring and what it cannot do, how one is begun, what every plugin has (its package, definition, texts, settings and tables), what it hears of and what it may use, and how it is tested.
order: 13.2
---

This is what holds for every plugin. If you have not written one yet, begin with [Your first plugin](first-plugin.md), which makes one from the first command to the
package.

A plugin is a part of wsctl as much as what wsctl has itself: all that comes with it is made in the same way. It keeps what it needs in tables of its own, beside those of wsctl and
through the same database, it takes part when a customer is [forgotten](#what-it-keeps-of-customers), and what it does fails as what wsctl does.

## What a plugin can bring

| What you want                                                 | What to bring                                                                                                                                                                                                                                                |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Something for staff or customers to see and do                | [A page](plugin-pages.md#a-page), or [a section](plugin-pages.md#on-a-page-of-wsctl) on a page of wsctl                                                                                                                                                      |
| Something that happens when something else has happened       | [`listens`](#hearing-of-what-happens)                                                                                                                                                                                                                        |
| Another system, such as a CRM, that learns of what happens    | [A connector](plugin-systems.md#a-connector)                                                                                                                                                                                                                 |
| Another price, a fee that waits, or something added to a cart | [A decider](plugin-pages.md#a-decider)                                                                                                                                                                                                                       |
| A list with sums, as a table, a file and a mail               | [A report](plugin-pages.md#a-report)                                                                                                                                                                                                                         |
| Something to run on the command line                          | [A command](plugin-pages.md#a-command)                                                                                                                                                                                                                       |
| Accounts or machines that are set up                          | [A panel](plugin-systems.md#a-panel)                                                                                                                                                                                                                         |
| Domains or certificates                                       | [A registrar](plugin-systems.md#a-registrar), [a supplier of certificates](plugin-systems.md#a-supplier-of-certificates)                                                                                                                                     |
| A way to pay                                                  | [A payment provider](plugin-systems.md#a-payment-provider)                                                                                                                                                                                                   |
| Taxes and e-invoices                                          | [A tax authority](plugin-systems.md#a-tax-authority), [a tax service](plugin-systems.md#a-tax-service), [a national invoice system](plugin-systems.md#a-national-invoice-system), [an access point](plugin-systems.md#an-access-point)                       |
| Exchange rates                                                | [A source of exchange rates](plugin-systems.md#a-source-of-exchange-rates)                                                                                                                                                                                   |
| Emails and newsletters                                        | [A service that delivers emails](plugin-systems.md#a-service-that-delivers-emails), [a program for newsletters](plugin-systems.md#a-program-for-newsletters)                                                                                                 |
| Fraud checks, captchas and the second step of signing in      | [One that assesses orders](plugin-systems.md#a-service-that-assesses-orders), [one that tells people from programs](plugin-systems.md#a-service-that-tells-people-from-programs), [one for the second step](plugin-systems.md#a-service-for-the-second-step) |
| A place for files                                             | [A service that keeps files](plugin-systems.md#a-service-that-keeps-files)                                                                                                                                                                                   |
| Accounting                                                    | [A program](plugin-systems.md#a-program-for-accounting), or [a format of files](plugin-systems.md#a-format-of-files-for-accounting)                                                                                                                          |
| Customers and invoices from another billing system            | [A reader of another system](plugin-systems.md#a-reader-of-another-system)                                                                                                                                                                                   |
| Another look, or another language                             | [A theme](plugin-looks.md#a-theme), [a language](plugin-looks.md#a-language)                                                                                                                                                                                 |

If you only want to call wsctl from a program of yours, you need no plugin: that is what the [API](api.md) and [web hooks](notifications.md) are for. They also work with programs in
any other language, and on another machine. A [system of your own](integrations.md#a-system-of-your-own) that sets up what you sell needs none either.

If you have written modules and hooks for a WHMCS, [a table](moving-in.md#what-you-have-built-yourself) says what is in their place here.

## What a plugin cannot do

- **Change what happens in ways of its own**, such as refuse an order or write a line on an invoice. It [decides](plugin-pages.md#a-decider) what wsctl asks it about, and
  hears of the rest afterwards. Rules for orders and texts are [settings](customizing.md), and what an order still has to pass can be
  [accepted by a program](api.md).
- **Draw pages of its own.** It says what is on a [page](plugin-pages.md#a-page), and wsctl draws that. There is no markup, no style and no script of a plugin, no form that
  begins with values, no address of a page with more in it than its name, and nothing of a plugin on the overview, in the [panel](plugin-systems.md#a-panel) of a service or for somebody who has not
  signed in.
- **Answer calls of its own** below the address of wsctl, apart from the notifications of a payment provider. A program beside
  wsctl can, with the API for what it needs of wsctl.
- **Work at a time that it chooses.** It hears of the end of the daily work, once a day, and whoever runs wsctl can have a timer run its
  [command](plugin-pages.md#a-command).
- **Be a single file that works at once.** It is a package, whose types and words are checked before a customer meets it, and a new one takes effect with a
  [restart](plugins.md#installing-one).

## Beginning a plugin

`wsctl plugins new` writes a plugin to go on from into a new folder of its name:

```sh
node /srv/wsctl/src/main.ts plugins new our-bank --gateway
cd our-bank
pnpm test
```

| With          | It brings                                                                                                                                      |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| nothing       | Nothing yet. Begin with it for every kind that has no flag of its own, and put what it brings under `provides`                                 |
| `--page`      | Pages for staff and for customers, a section on the page of a customer, a command and a table: what [Your first plugin](first-plugin.md) makes |
| `--connector` | A system, such as a CRM, that is told of what happens                                                                                          |
| `--gateway`   | A payment provider                                                                                                                             |
| `--panel`     | A panel or a hypervisor                                                                                                                        |
| `--registrar` | A registrar                                                                                                                                    |
| `--authority` | A tax authority                                                                                                                                |

The last five speak to an API that is made up, and their tests play that API. Change both to those of the other system. `pnpm check` checks the types. Then name the
folder in `WSCTL_PLUGINS` with its whole path, and `wsctl plugins` says whether it loads. It ends with 78 if one does not, so that a
deployment stops there and not when wsctl is to start.

The folder takes wsctl from the checkout that wrote it, and all packages from there, so nothing is downloaded. The
checkout needs what wsctl is [developed](contributing.md) with. Where it is stands in `pnpm-workspace.yaml`, which is of this machine
and never part of the package, and `package.json` names the versions that the plugin was written with. Drizzle is there as well, for
a plugin that has [tables](#tables).

### Seeing each change

wsctl reads its plugins when it starts. While you write one, have Node start it again whenever a file of the plugin is saved:

```sh
node --watch /srv/wsctl/src/main.ts serve
```

This is for your own machine alone, as whoever is on a page meanwhile waits. What `src/tables.ts` has gained is there after
`pnpm migration` and `wsctl migrate`, and until then wsctl does not start.

`pnpm check` and your editor say what does not fit. One mistake in a page can be reported twice: where it is, and in `src/index.ts`, as the
`texts` do not fit a page that is not right. Mend the one in the file of the page first, and read a long message from its last line, which names
the part that is meant.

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
TypeScript, as wsctl does. So before a plugin that `wsctl plugins new` has written can go to npm, take out `private` in its
`package.json`, and choose the name, the version and the license:

```sh
pnpm pack
WSCTL_PLUGINS=@acme/wsctl-pay@file:$PWD/acme-wsctl-pay-1.0.0.tgz node /srv/wsctl/src/main.ts plugins install
pnpm publish
```

`pnpm pack` compiles `src` to `dist` with `pnpm build` and packs that, with `exports` as `publishConfig` has them. The second
line tries the package as wsctl would get it.

## The definition

A module of a plugin is made by the function of its kind, here a payment provider in `src/counter.ts`:

```ts
import { Gateway, Setting } from "@nmnmcc/wsctl/plugin";
import { Effect, Schema } from "effect";

export const counter = Gateway.make({
  settings: Schema.Struct({ instructions: Setting.Translated }),
  means: "transfer",
  open: ({ instructions }) => Effect.succeed({ instructions: { payee: null, text: instructions } }),
});
```

`src/index.ts` says what the whole brings, with each module under its name:

```ts
import { Plugin } from "@nmnmcc/wsctl/plugin";

import { counter } from "./counter.ts";
import { texts } from "./texts.ts";

export default Plugin.make({ name: "counter", texts, provides: { gateways: { counter } } });
```

The name of a plugin, and the name of each module that it brings, are of lower-case letters, digits and hyphens, begin
with a letter, and are taken by nothing that loaded before, of whatever kind. The name of a payment provider is part of
its addresses, and names are what payments, servers and domains keep, so they never change.

## Texts

A plugin says everything in English, and in any other language as much as it has, also in one that is a [plugin](plugin-looks.md#a-language)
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

All texts of a plugin are in one call of `Plugin.texts`, here in `src/texts.ts`, under the kind and the name of each module, as `provides` has them:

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
`OptionalLine`, `Text`, `Address`, `Host`, `Secret`, `SecretText`, `Flag`, `Number`, `Choice` and `Translated`. A shape may be
narrowed with a check of its own, such as a pattern. When what staff entered does not fit, the settings are not saved,
and wsctl names the settings that are wrong.

Some settings are of use only with a certain value of another one, such as the bridge of a container, which a virtual
machine has from its template. `Setting.when` names that occasion, a value of a `Choice` or a `Flag`, and the form shows the
setting only then. If it has to be filled in then, the occasion says so with `isDemanded`, and `Setting.Struct` sees to it, as in this `src/settings.ts`:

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
makes their migrations. It makes the schema only if the module exports it. This is `src/tables.ts`:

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

That writes what has changed in `src/tables.ts` into a new folder below `drizzle`, which belongs to the package. It is `drizzle-kit generate
--dialect postgresql --schema src/tables.ts --out drizzle` in a plugin that `wsctl plugins new` has written.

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

What an account can have only once, or what is kept without such a column, is for `holds`. A plugin that keeps a limit for each account, with the account
as the primary key of its table, says in `src/holds.ts` what becomes of two of them:

```ts
import { type Customers, Tables } from "@nmnmcc/wsctl/plugin";
import { eq, sql } from "drizzle-orm";
import { integer, uuid } from "drizzle-orm/pg-core";
import { Effect } from "effect";

const schema = Tables.schema("limits");

/** How much an account may owe at the counter. */
const limits = schema.table("limits", {
  customer: uuid()
    .$type<Customers.CustomerId>()
    .primaryKey()
    .references(() => Tables.customers.id),
  most: integer().notNull(),
});

export const holds: Customers.Holds = {
  // The limit goes with the account by itself.
  erase: () => Effect.void,
  // Both may have one, and only one can stay: the higher one.
  merge: (merged, remaining) =>
    Effect.gen(function* () {
      const writer = yield* Tables.Writer;
      const gone = yield* writer.delete(limits).where(eq(limits.customer, merged)).returning();
      yield* Effect.forEach(gone, ({ most }) =>
        writer
          .insert(limits)
          .values({ customer: remaining, most })
          .onConflictDoUpdate({ target: limits.customer, set: { most: sql`greatest(${limits.most}, ${most})` } }),
      );
    }),
};
```

`Plugin.make` takes it as `holds`, beside `provides`.

Both run in the transaction in which the account is erased or joined, while everything is still there, and also if the
plugin is switched off. A plugin that must not let an account go fails with `Failure.refused`: then nothing has happened,
and staff read which plugin it was and what it says. What it keeps in another system has to wait, as a transaction must
not wait for others: the plugin hears of `CustomerErased` [afterwards](#hearing-of-what-happens).

Two accounts that have become one [can be split again](billing.md#two-accounts-of-one-customer) for seven days, so `merge` runs
only after that, and finds both accounts as they were. If it refuses, they stay as they are, and the daily work tries it
again the next day. In the meantime, rows with a column that refers to `Tables.customers` belong to the account that
remains, and one that has no room there is kept aside. What the plugin finds only by the number of the account that went is
still there under that number, which `CustomersMerged` tells it at once. If they are split, `CustomersSplit` comes for each of the two.

## Hearing of what happens

A plugin hears of what happens in wsctl: of the entries of the log of activities, under the names that
[web hooks](notifications.md) use. [Which there are](https://nmnmcc.github.io/wsctl/docs/api/reference/staff/events/), what each
tells, and an example of each stand in the reference. `listens` names the activities that the plugin hears of, and what it does with each.
That of a plugin needs no settings, and works with its own tables. That of a [connector](plugin-systems.md#a-connector) gets in its second place what
the connector was opened as. A plugin can have both, also if its connector has its name. Here the `src/index.ts` from above hears of something:

```ts
import { Plugin, Tables } from "@nmnmcc/wsctl/plugin";
import { eq } from "drizzle-orm";
import { Effect } from "effect";

import { counter } from "./counter.ts";
import { codes } from "./tables.ts";
import { texts } from "./texts.ts";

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
which its tests use, and with which the demo plays Alipay through Antom and WeChat Pay outside mainland China. This is the
`test/index.test.ts` of the plugin above:

```ts
import { assert, layer } from "@effect/vitest";
import { database, play, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Effect } from "effect";

import { counter } from "../src/counter.ts";
import plugin from "../src/index.ts";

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

`visit` opens a [page](plugin-pages.md#a-page) or a section: `shown` is what wsctl makes of what the plugin reads, and `does` does something there. `run` runs a
[command](plugin-pages.md#a-command), and answers with the lines that it prints. Both take what the system answers, and the settings of the connector that is used.

`problemsOf` says what would keep the plugin from loading, as `wsctl plugins` does. `hear` tells a plugin of an activity as wsctl does,
and `heard` makes the entry with which a connector is told. Both take the customer whom it concerns: a plugin that keeps a row for
them, with a column that refers to `Tables.customers`, finds nobody otherwise. IDs of invoices and other records are made with
`Ids`. The test of [Your first plugin](first-plugin.md#what-has-to-hold) has all of this.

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
