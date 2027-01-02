---
title: Your first plugin
description: A whole plugin from the first command to the package, which gives customers a point for each paid invoice, with a table of its own, pages for staff and for customers, a command and a test.
order: 13.1
---

This guide makes a plugin that gives customers a point for each invoice that they have paid. Staff see who has how many and can give more, customers see
theirs, and a command gives points for the invoices of the past. It uses most of what a plugin can do without another system. What
there is besides is in [Writing a plugin](writing-plugins.md), which also says [what a plugin cannot do](writing-plugins.md#what-a-plugin-cannot-do).

## What you need

- A checkout of wsctl that you can [start from its source](contributing.md), here in `/srv/wsctl`. It has everything else that a plugin needs to be written.
- A little TypeScript. wsctl and its plugins are written with [Effect](https://effect.website): an `Effect` is a description of something to do, and
  `yield*` in `Effect.gen` does it and waits for what comes of it, much like `await`.

Every file below is shown as a whole. To look at the end first, `plugins new loyalty --page` writes all of them at once.

## Begin

```sh
node /srv/wsctl/src/main.ts plugins new loyalty
cd loyalty
pnpm test
```

That makes a plugin that brings nothing yet, with a test that passes. `src/index.ts` says what it brings, and `src/texts.ts` has all that it says. `pnpm check`
looks at the types, and may find something missing until you have come to the end of this page.

## What it keeps

The plugin needs a table for the points. Plugins have their tables in the database of wsctl, in a schema of their own.

`src/tables.ts`:

```ts
/** What the plugin keeps. After a change, `pnpm migration` writes the migration that brings a database to it. */
import { type Customers, Tables } from "@nmnmcc/wsctl/plugin";
import { sql } from "drizzle-orm";
import { index, integer, uuid } from "drizzle-orm/pg-core";

export const schema = Tables.schema("loyalty");

/** The points of the accounts. Each row is what an account got at once. */
export const points = schema.table(
  "points",
  {
    /** The ID of the invoice that they are for, or one of their own if staff gave them. */
    id: uuid()
      .primaryKey()
      .default(sql`uuidv7()`),
    customer: uuid()
      .$type<Customers.CustomerId>()
      .notNull()
      .references(() => Tables.customers.id),
    sum: integer().notNull(),
  },
  ({ customer }) => [index().on(customer)],
);
```

`customer` refers to the customers of wsctl. So nothing more is to do when an account is erased, as its rows go with it, or when two accounts become one,
as they then belong to the one that stays.

Tables come into a database by migrations. This writes one into `drizzle`:

```sh
pnpm migration
```

The folder that it makes goes along with the package. Whoever installs the plugin need not do anything for its tables, as `wsctl migrate` makes them.

## What it does

`src/points.ts`:

```ts
/** What is done with points, wherever somebody wants it done. */
import { type Customers, Tables } from "@nmnmcc/wsctl/plugin";
import { eq, sql } from "drizzle-orm";
import { Effect } from "effect";

import { points } from "./tables.ts";

/** Gives an account points. Those for an invoice have its ID, so an account gets them once, however often this is done. */
export const give = (given: typeof points.$inferInsert) =>
  Tables.Database.use(({ transaction }) =>
    transaction(Tables.Writer.use((writer) => writer.insert(points).values(given).onConflictDoNothing())),
  ).pipe(Effect.asVoid);

/** All points of a group of rows. */
export const total = sql<number>`coalesce(sum(${points.sum}), 0)::integer`;

/** How many points an account has. */
export const heldBy = (customer: Customers.CustomerId) =>
  Tables.Database.use(({ read }) => read.select({ total }).from(points).where(eq(points.customer, customer))).pipe(
    Effect.map(([held]) => held?.total ?? 0),
  );
```

What changes the database does so in a `transaction`, which only `Tables.Writer` can write in. It may run a second time if somebody else changes the same at the same moment, so do nothing else
in it, such as calling another system.

wsctl will tell the plugin of each paid invoice. It tells it at least once, and again if it was stopped in the middle. A point with the ID of its invoice cannot be given twice: that is what
`onConflictDoNothing` is for.

## What people see

A page says what is there and what somebody can do with it, and wsctl draws it: on a phone, in the dark, and for somebody who has it read out. There is no markup to write.

`src/pages.ts`:

```ts
/** Two pages, and a section on the page of a customer. */
import { Deed, Ids, Page, Part, Section, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { desc, eq } from "drizzle-orm";
import { Array, Effect, Schema } from "effect";

import { give, heldBy, total } from "./points.ts";
import { points } from "./tables.ts";

const { customers } = Tables.records;

const asks = Schema.Struct({ points: Setting.Number });

/** For staff: who has points, beginning with whoever has the most. */
export const ranking = Page.forStaff({
  needs: "customers",
  parts: {
    sum: Part.facts({ customers: "Count" }),
    ranking: Part.table({ customer: "Record", points: "Count" }),
  },
  deeds: {
    give: Deed.ofRow("ranking", {
      needs: "customers.change",
      asks,
      does: ({ row, values }) => give({ customer: Ids.CustomerId.make(row), sum: values.points }),
    }),
  },
  read: () =>
    Effect.gen(function* () {
      const { read } = yield* Tables.Database;
      const all = yield* read
        .select({ id: customers.id, name: customers.name, total })
        .from(points)
        .innerJoin(customers, eq(customers.id, points.customer))
        .groupBy(customers.id)
        .orderBy(desc(total))
        .limit(200);
      return {
        sum: { customers: yield* read.$count(read.selectDistinct({ customer: points.customer }).from(points)) },
        ranking: Array.map(all, ({ id, name, total: held }) => ({
          id,
          customer: { name, about: { _tag: "Customer", id } },
          points: held,
        })),
      };
    }),
});

/** For customers: how many they have. */
export const own = Page.forCustomers({
  area: "account",
  needs: "billing",
  parts: { sum: Part.facts({ points: "Count" }) },
  read: ({ customerId }) => Effect.map(heldBy(customerId), (sum) => ({ sum: { points: sum } })),
});

/** For staff, on the page of a customer: how many they have, and where to give them more. */
export const held = Section.forStaff("Customer", {
  needs: "customers",
  parts: { sum: Part.facts({ points: "Count" }) },
  deeds: {
    give: Deed.make({
      needs: "customers.change",
      asks,
      does: ({ id, values }) => give({ customer: id, sum: values.points }),
    }),
  },
  read: ({ id }) => Effect.map(heldBy(id), (sum) => ({ sum: { points: sum } })),
});
```

- `needs` is the permission that it takes to see a page or to do something there. Nobody else finds either.
- `parts` are what there is from top to bottom, with a kind for each value: `"Count"` is written as the reader writes numbers, and `"Record"` is a link to the customer.
- `read` gives what is in the parts. On a page for customers it is told whose it is as `customerId`. Read only what is of that account, as wsctl cannot know whose a row of
  your table is.
- `deeds` are what somebody can do, and `asks` is what the form asks for. wsctl reads the page once more before it does anything, so nobody gives points to somebody who is not on
  the list that they see.

[A page](plugin-pages.md#a-page) has the rest, such as how to ask before something that cannot be taken back, or to show a code once.

## A command

`src/commands.ts`:

```ts
/** What whoever runs wsctl can do on the command line. */
import { Command, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { isNotNull, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";

import { points } from "./tables.ts";

const { invoices } = Tables.records;

/** Gives points for the invoices that were paid before the plugin was there. */
export const catchUp = Command.make({
  asks: Schema.Struct({ points: Setting.Number }),
  does: (values) =>
    Effect.gen(function* () {
      const { transaction } = yield* Tables.Database;
      const given = yield* transaction(
        Tables.Writer.use((writer) =>
          writer
            .insert(points)
            .select(
              writer
                .select({
                  id: invoices.id,
                  customer: invoices.customerId,
                  sum: sql<number>`${values.points}::integer`.as("sum"),
                })
                .from(invoices)
                .where(isNotNull(invoices.paidOn)),
            )
            .onConflictDoNothing()
            .returning({ id: points.id }),
        ),
      );
      return [`Invoices that gave points: ${given.length}`];
    }),
});
```

`Tables.records` has the tables of wsctl, to read them. What is not in the plugin API otherwise can change with the next version, so try the plugin again before you update.

## What it says

All words are in one place, under the names that the pages, their parts and the values have. `pnpm check` names each one that is missing.

`src/texts.ts`:

```ts
/** What the plugin says. English is enough, and every other language of wsctl may be added beside it. */
import { Plugin } from "@nmnmcc/wsctl/plugin";

const give = { label: "Give points", settings: { points: { label: "Points" } } };
const sum = { columns: { points: "Points" } };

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
        deeds: { give },
      },
      own: { label: "Points", about: "One for each paid invoice", parts: { sum } },
    },
    sections: { held: { label: "Points", about: "One for each paid invoice", parts: { sum }, deeds: { give } } },
    commands: {
      "catch-up": {
        about: "Gives points for invoices paid before the plugin was there",
        settings: { points: { label: "Points for each" } },
      },
    },
  },
});
```

Another language stands beside `en`, and needs only the texts that you have. Whoever reads a language that the plugin lacks gets that of the company, or English.

## All together

`src/index.ts`:

```ts
/** A point for each paid invoice: what the plugin brings, and what it does by itself. */
import { Plugin } from "@nmnmcc/wsctl/plugin";
import { Effect } from "effect";

import { catchUp } from "./commands.ts";
import { held, own, ranking } from "./pages.ts";
import { give } from "./points.ts";
import { texts } from "./texts.ts";

export default Plugin.make({
  name: "loyalty",
  texts,
  provides: { pages: { ranking, own }, sections: { held }, commands: { "catch-up": catchUp } },
  migrations: "drizzle",
  listens: {
    InvoicePaid: ({ activity, customerId }) =>
      customerId === null ? Effect.void : give({ id: activity.invoiceId, customer: customerId, sum: 1 }),
  },
});
```

`listens` has the events that the plugin hears of. They have the names that [web hooks](notifications.md) use, and the reference has
[all of them](https://nmnmcc.github.io/wsctl/docs/api/reference/staff/events/) with what each tells.

## What has to hold

The test runs the plugin against a real wsctl with its database in memory.

`test/index.test.ts`:

```ts
import { assert, layer } from "@effect/vitest";
import { Ids } from "@nmnmcc/wsctl/plugin";
import { customer, database, hear, problemsOf, run, visit } from "@nmnmcc/wsctl/plugin/testing";
import { Effect } from "effect";

import plugin from "../src/index.ts";
import { heldBy } from "../src/points.ts";

const invoiceId = Ids.InvoiceId.make("019b3a5e-0000-7000-8000-00000000002a");

layer(database(new URL("../drizzle", import.meta.url)))("Loyalty", (it) => {
  it("loads", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("gives a point for a paid invoice, and only one if it hears of it again", () =>
    Effect.gen(function* () {
      const kim = yield* customer("Kim Lee");
      const paid = hear(plugin, { _tag: "InvoicePaid", invoiceId, invoice: "2027-0042" }, { customer: kim });
      yield* paid;
      yield* paid;
      assert.strictEqual(yield* heldBy(kim), 1);
    }),
  );

  it.effect("has staff give more, which the customer sees", () =>
    Effect.gen(function* () {
      const kim = yield* customer("Kim Lee");
      const section = yield* visit(plugin, "held", { customer: kim, record: kim });
      yield* section.does("give", { points: 2 });
      const ranking = yield* visit(plugin, "ranking");
      yield* ranking.does("give", { points: 3 }, kim);
      const own = yield* visit(plugin, "own", { customer: kim });
      assert.deepStrictEqual((yield* own.shown)?.parts, [
        {
          _tag: "Facts",
          name: "sum",
          title: null,
          facts: [{ label: { en: "Points" }, value: { _tag: "Count", value: 5 } }],
        },
      ]);
    }),
  );

  it.effect("has nothing to catch up with where no invoice was paid", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* run(plugin, "catch-up", { points: 1 }), ["Invoices that gave points: 0"]);
    }),
  );
});
```

```sh
pnpm check
pnpm test
```

## Try it

Name the folder of the plugin with its whole path where you start wsctl, and have it bring the tables:

```sh
export WSCTL_PLUGINS=$PWD
node /srv/wsctl/src/main.ts plugins
node /srv/wsctl/src/main.ts migrate
node /srv/wsctl/src/main.ts serve
```

`plugins` says whether the plugin loads, and why not if it does not. With `devenv up` in the checkout, set the variable before you start that, and it does the rest.

Then look for it in these places:

- Staff find **Points** under **Operations → Plugin pages**, and at the end of the page of each customer.
- Customers find **Points** under their account.
- **Settings → Plugins → loyalty** says what it provides and hears of, and what failed.

Enter a payment for an invoice by hand, and the customer has a point a moment later. For the invoices of the past:

```sh
node /srv/wsctl/src/main.ts plugins run loyalty catch-up --with points=1
```

If something goes wrong, people read only that it did not work. What the plugin said is in **Operations → Logs → Module calls**, and the cause of an error in the code is in
the log of wsctl, with the name of the plugin.

wsctl loads a plugin once, when it starts. So start it again after each change.

## Hand it on

In `package.json`, take out `private` and choose the name of the package, the version and the [license](writing-plugins.md#the-license). Then pack it, and try the package as others will
get it:

```sh
pnpm pack
export WSCTL_PLUGINS=wsctl-loyalty@file:$PWD/wsctl-loyalty-0.1.0.tgz
node /srv/wsctl/src/main.ts plugins install
```

The file is all that another wsctl needs: [Installing one](plugins.md#installing-one) says what its operator does with it. `pnpm publish` sends it to npm.

## Where to go from here

- [Writing a plugin](writing-plugins.md) says what there is besides, and what every plugin keeps to.
- [Pages, commands, reports and rules](plugin-pages.md) goes on with what wsctl shows and decides.
- [Plugins for other systems](plugin-systems.md) has the kinds that speak to one, such as a CRM, a payment provider or a panel.
- [Themes and languages](plugin-looks.md) change how wsctl looks and what it speaks.
- The plugins that come with wsctl are in its folder [`plugins`](https://github.com/nmnmcc/wsctl/tree/main/plugins), each with its tests.
