---
title: Pages, commands, reports and rules
description: How a plugin brings a page for staff or customers, a section on a page of wsctl, something to do there, a command, a report, and rules for prices, fees and suspensions.
order: 13.3
---

This is what a plugin can add to wsctl itself, without another system. [Your first plugin](first-plugin.md) makes some of it step by step, and [Writing a plugin](writing-plugins.md) has what
every plugin needs. The samples go on with the plugin from there, which keeps points for customers.

## A page

`Page.forStaff` and `Page.forCustomers` bring a page, and `Section` [something on a page of wsctl](#on-a-page-of-wsctl). A plugin says what is there
and what somebody can do with it, and wsctl draws that as it draws its own: on a phone as on a wide screen, in light and dark, and for
somebody who has it read out. So no page of a plugin has markup, styles or scripts of its own.

[Your first plugin](first-plugin.md#what-people-see) makes two of them from the first line to the last, and `wsctl plugins new --page` writes them. A third one
for its customers could be `src/rewards.ts`, where they turn points into a code:

```ts
import { Deed, Page, Part } from "@nmnmcc/wsctl/plugin";
import { Effect, Redacted, Schema } from "effect";
import { SecureRandom } from "effect/crypto";

import { give, heldBy } from "./points.ts";

const price = 5;

export const rewards = Page.forCustomers({
  area: "products",
  needs: "billing",
  parts: { sum: Part.facts({ points: "Count" }), terms: Part.text },
  deeds: {
    redeem: Deed.make({
      needs: "billing",
      asks: Schema.Struct({}),
      isGrave: true,
      answers: "secret",
      does: ({ customerId }) =>
        Effect.gen(function* () {
          if ((yield* heldBy(customerId)) < price) return yield* Deed.decline("Not enough points");
          yield* give({ customer: customerId, sum: -price });
          return Redacted.make(yield* SecureRandom.SecureRandom.use(({ uuidV4 }) => uuidV4()));
        }),
    }),
  },
  read: ({ customerId }) =>
    Effect.map(heldBy(customerId), (points) => ({
      sum: { points },
      terms: { en: `A code costs ${price} points.` },
      deeds: points < price ? [] : ["redeem"],
    })),
});
```

Its words stand under `pages` in `src/texts.ts`, beside those of the other pages:

```ts
import { Plugin } from "@nmnmcc/wsctl/plugin";

const rewards = {
  label: "Rewards",
  about: "Codes for points",
  parts: { sum: { columns: { points: "Points" } }, terms: { label: "Terms" } },
  deeds: { redeem: { label: "Redeem", hint: "The code is shown once", answer: "Code" } },
};

export const texts = Plugin.texts({ en: { about: "Points for paid invoices", pages: { rewards } } });
```

`provides: { pages: { rewards } }` brings it. Staff find theirs under **Operations → Plugin pages**, and customers in the part of their menu that `area`
names: `products`, `billing`, `support` or `account`. The [API](api.md) has them too, where one is called `loyalty:rewards` after its plugin and itself.

- **`needs`** is what somebody has to be allowed to do to see it: for staff a permission of wsctl, which [roles](security.md#roles) grant, and for
  customers one of those that an owner gives a member. Nobody else finds it. A member who gets to one website only sees no page of a plugin, as that is about the whole account.
- **`parts`** are what it shows, from top to bottom: `Part.facts` with a name for each value, `Part.table`, `Part.notice` for a sentence or two
  that stand out, and `Part.text`. What is in a fact or in a column has one of the [kinds of values](#the-kinds-of-values). A notice is `{ look, text }`, whose `look` is
  `info`, `good`, `warn` or `bad`. The text of a part keeps its lines, and nothing in it is markup.
- **`read`** gives what is in each part, or `null` for one that is not there now. A text is in the language that it is told, or in each that the plugin has, as `Plugin.translated` gives it. `read` is told who looks, their language, the day and the time zone,
  and on a page for customers the `customerId`. **Read only what is of that account**: wsctl cannot know whose a row is that you have read. It
  has ten seconds, and is asked each time, as nothing of its answer is kept.
- Each row of a table says its `id`, and a page shows the first 200.

A page that speaks to another system names the [connector](plugin-systems.md#a-connector) of the plugin with `by`. Then `yield* crm.opened` in `read` is what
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
written as a page is, with the same parts and deeds, and is told the `id` of the record. This one, in `src/sections.ts`, is on the page of a customer who has points:

```ts
import { Part, Section } from "@nmnmcc/wsctl/plugin";
import { Effect } from "effect";

import { heldBy } from "./points.ts";

export const held = Section.forStaff("Customer", {
  needs: "customers",
  parts: { sum: Part.facts({ points: "Count" }) },
  read: ({ id }) => Effect.map(heldBy(id), (points) => (points === 0 ? null : { sum: { points } })),
});
```

`provides: { sections: { held } }` brings it. Its words stand under `sections` as those of a page stand under `pages`, with `label`, `about` and `parts`, and `deeds` if it has any. If `read` gives `null`, there is nothing to say, and the section is not there. Each
section loads by itself, so no page of wsctl waits for a plugin or breaks with it. wsctl has checked that whoever looks gets to the record: a member
with one website sees sections on what belongs to that.

## A command

`Command.make` adds a command for whoever runs wsctl, such as one that fetches something anew. This is `src/tidy.ts` of a plugin with the table `points`:

```ts
import { Command, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { lt } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { points } from "./tables.ts";

/** Forgets what was given in too small a number to do anything with. */
export const tidy = Command.make({
  asks: Schema.Struct({ below: Setting.Number }),
  does: ({ below }) =>
    Tables.Database.use(({ transaction }) =>
      transaction(Tables.Writer.use((writer) => writer.delete(points).where(lt(points.sum, below)).returning())),
    ).pipe(Effect.map((gone) => [`Gifts of less than ${below} points: ${gone.length}`])),
});
```

`provides: { commands: { tidy } }` brings it, and its words stand under `commands` in `src/texts.ts`:

```ts
import { Plugin } from "@nmnmcc/wsctl/plugin";

const tidy = { about: "Forgets small gifts", settings: { below: { label: "Points at least" } } };

export const texts = Plugin.texts({ en: { about: "Points for paid invoices", commands: { tidy } } });
```

`wsctl plugins commands` says which commands there are and what each asks for, and `wsctl plugins run` runs one:

```bash
wsctl plugins run loyalty tidy --with below=10
```

What it `asks` for is never a secret, as others on the machine can read a command line. Its answer is the lines that it prints, and the log of calls says that it ran. It
runs for as long as it needs, and as a page it can name a connector with `by`. wsctl does not run it by itself: a timer of your machine can.

## A report

`Report.make` takes the columns of a report with what each holds, the time that it is about, and `rows`, which reads them. It stands
under **From plugins** among the reports, and has what those of wsctl have: periods, a table with sums and links, a CSV file in the language
of whoever takes it, [mails and files that go out by themselves](operating.md#regular-reports), and the
[API](api.md), where it is called `our-bank:charges` after its plugin and itself. This is `src/charges.ts`:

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

- `columns` have one of the [kinds of values](#the-kinds-of-values) each. Where nothing is known, the value is null.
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

## The kinds of values

What is in a column of a report, or in a fact or a column of a page, has a kind. It says what the plugin gives, and wsctl writes
that as the reader does: a day in their order, an amount with its currency, a status in their language. Any of them can be null.

| Kind                                                                                                                                                                                                        | What the plugin gives                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Text`                                                                                                                                                                                                      | A text, or one in several languages, as `Plugin.translated` gives it                                                                                                    |
| `Count`                                                                                                                                                                                                     | A whole number                                                                                                                                                          |
| `Decimal`                                                                                                                                                                                                   | Any number                                                                                                                                                              |
| `Money`                                                                                                                                                                                                     | `{ amount, currency: { code, decimals } }`. `amount` counts the smallest unit, such as cents, and is made with the module `Money`                                       |
| `Rate`                                                                                                                                                                                                      | A share in thousandths of a percent: 19000 is 19 %                                                                                                                      |
| `Day`, `Month`                                                                                                                                                                                              | A day such as `"2027-01-31"`. A month is given by its first day                                                                                                         |
| `Weekday`                                                                                                                                                                                                   | From 1, which is Monday, to 7                                                                                                                                           |
| `Moment`                                                                                                                                                                                                    | A `DateTime.Utc`, as Effect has it and as the tables give it                                                                                                            |
| `Answer`                                                                                                                                                                                                    | `true` or `false`, written as yes or no                                                                                                                                 |
| `Record`                                                                                                                                                                                                    | `{ name, about }`. `about` is what the name leads to, such as `{ _tag: "Customer", id }` with the same for `Service`, `Domain`, `Invoice`, `Ticket` and others, or null |
| `Link`                                                                                                                                                                                                      | `{ name, address }`. `address` is a page of wsctl, such as `/services`, or begins with `https://`                                                                       |
| `Domain`                                                                                                                                                                                                    | The name of a domain                                                                                                                                                    |
| `Country`, `Language`                                                                                                                                                                                       | A code such as `JP`, and one such as `ja`                                                                                                                               |
| `Network`                                                                                                                                                                                                   | An IP address, or a network such as `192.0.2.0/24`, as the tables give it                                                                                               |
| `Module`, `Gateway`, `Registrar`                                                                                                                                                                            | The name of a panel, a payment provider or a registrar, such as `stripe`. wsctl writes what it is called                                                                |
| `CustomerStatus`, `ServiceStatus`, `DomainStatus`, `InvoiceStatus`, `OrderStatus`, `QuoteStage`, `Document`, `Cycle`, `NewsChoice`, `DisputeState`, `DisputeCause`, `PursuitStep`, `Leading`, `Certificate` | One of the words that the tables and the [API](api.md) have for it, such as `active`                                                                                    |
| `Suspension`, `CreditReason`, `Cause`                                                                                                                                                                       | Why something is suspended, was credited or ended, as the tables have it                                                                                                |
| `Age`, `Source`, `Expiring`, `Movement`, `Awaited`, `Term`, `Origin`                                                                                                                                        | The same for what the reports of wsctl say. They are for reports alone                                                                                                  |

`Report.Cell` in the [reference](writing-plugins.md#reference) has the schema of each.

## A decider

A decider has the answers that no setting of wsctl has: what a product, a domain or a change of plan costs somebody, what is added to a cart or taken
off it, what an affiliate earns, and whether a late fee or a suspension waits. `Decider.make` takes the settings, `open`, which gives what the rules
need, and `decides`, with a function for each thing that it decides about, as in this `src/products.ts`:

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
- **A decider reads, and changes nothing.** It has the database, such as for the [tables](writing-plugins.md#tables) of its plugin, and two seconds. It cannot ask another
  system: keep what you need of it in a table, and bring that up to date when [something happens](writing-plugins.md#hearing-of-what-happens).
- **The same question has the same answer on the same day.** A cart is priced each time that somebody looks at it, and once more when it is ordered. If
  the price is another one by then, wsctl says so before it takes the order.

If several plugins decide about the same, the first that has an answer counts, in the order in which they are loaded. What they add to a cart
or take off it adds up: each sees the sum that those before it have left.

A cart may be of nobody yet, as visitors have no account until they order. The price of a renewal is never asked for, as it was agreed. What staff
change by hand is theirs.

`asked` of the module for [tests](writing-plugins.md#testing) has a question of each kind to begin with, and `open` a decider with its settings.
