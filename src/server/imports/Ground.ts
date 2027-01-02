/**
 * What is here already, as far as an import comes across it: what the records there may name, what came before, and
 * what may be there only once.
 */
import { and, eq, inArray, isNotNull, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { Array, Effect, Function, Option, Record, Result, String, Struct } from "effect";

import type { CustomerId } from "#domain/Ids";
import {
  type ImportFault,
  type ImportFile,
  type ImportKind,
  type ImportNames,
  type ImportPlan,
  OriginKind,
} from "#domain/Imports";
import { languagesOf, type Translated } from "#domain/Translated";
import { OpenDomainStatus } from "#domain/Vocabulary";

import { Database } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import * as Logins from "../Logins.ts";
import * as Modules from "../Modules.ts";
import { officeWording } from "../Operation.ts";
import { hasAccount } from "../PanelPackages.ts";
import { readIn, type Row, type Tables } from "./Reading.ts";

/** Whether a column has one of some values, of which there can be more than a query may have parameters. */
export const oneOf = (column: SQLWrapper, values: Iterable<string>, type: "text" | "uuid" = "text"): SQL =>
  sql`${column} = any(${sql.param([...values])}::${sql.raw(type)}[])`;

const folded = (name: string): string => String.toLowerCase(String.trim(name));

/** Whether something has a name in any language. */
export const isCalled = (names: Translated, name: string): boolean =>
  Array.some(languagesOf(names), (language) => folded(names[language] ?? "") === folded(name));

/** Something with the names that it goes by. People know it by the first. */
interface Named<A> {
  readonly one: A;
  readonly names: ReadonlyArray<string>;
}

const withNames = <A>(all: ReadonlyArray<A>, namesOf: (one: A) => ReadonlyArray<string>): ReadonlyArray<Named<A>> =>
  Array.map(all, (one) => ({ one, names: namesOf(one) }));

/** What each name means. What two are called names neither of them. */
const meanings = <A>(all: ReadonlyArray<Named<A>>): Readonly<Record<string, Option.Option<A>>> =>
  Record.map(
    Array.groupBy(
      Array.flatMap(all, ({ names, one }) =>
        Array.map(Array.dedupe(Array.map(names, folded)), (name) => [name, one] as const),
      ),
      ([name]) => name,
    ),
    ([[, first], ...others]) => (Array.isReadonlyArrayEmpty(others) ? Option.some(first) : Option.none<A>()),
  );

/** Finds what somebody names. */
const byName = <A>(all: ReadonlyArray<Named<A>>) => {
  const found = meanings(all);
  return (name: string): Result.Result<A, ImportFault> =>
    Record.get(found, folded(name)).pipe(
      Option.flatten,
      Result.fromOption((): ImportFault => ({ _tag: "Unassigned", value: name })),
    );
};

/** What an origin is called among all of a source. */
export const originName = (kind: ImportKind, id: string): string => `${kind}:${id}`;

/** What stands in a column of a file, each once. */
const cellsOf = (rows: ReadonlyArray<Pick<Row<ImportFile>, "cells">>, column: string): ReadonlyArray<string> =>
  Array.dedupe(
    Array.filterMap(rows, ({ cells }) =>
      Result.map(Result.fromNullishOr(cells[column], Function.constVoid), String.trim),
    ),
  );

/** The same of a column that can have several. */
const wordsOf = (rows: ReadonlyArray<Pick<Row<ImportFile>, "cells">>, column: string): ReadonlyArray<string> =>
  Array.dedupe(Array.flatMap(cellsOf(rows, column), String.split(/[\s,;]+/)));

/** The IDs that the files name, by what they are IDs of: the records themselves, and others that these belong to. */
const namedIn = (files: Tables): Readonly<Record<OriginKind, ReadonlyArray<string>>> => ({
  taxes: cellsOf(files.taxes, "id"),
  products: [
    ...cellsOf(files.products, "id"),
    ...wordsOf(files.products, "parents"),
    ...Array.flatMap(["options", "promotions", "downloads"] as const, (file) => wordsOf(files[file], "products")),
    ...Array.flatMap(["prices", "fields", "services"] as const, (file) => cellsOf(files[file], "product")),
  ],
  options: [
    ...cellsOf(files.options, "id"),
    ...Array.flatMap(["values", "prices", "choices"] as const, (file) => cellsOf(files[file], "option")),
  ],
  fields: [...cellsOf(files.fields, "id"), ...cellsOf(files.answers, "field")],
  announcements: cellsOf(files.announcements, "id"),
  categories: [
    ...cellsOf(files.categories, "id"),
    ...cellsOf(files.categories, "within"),
    ...Array.flatMap(["articles", "downloads"] as const, (file) => cellsOf(files[file], "category")),
  ],
  articles: cellsOf(files.articles, "id"),
  downloads: cellsOf(files.downloads, "id"),
  customers: [
    ...cellsOf(files.customers, "id"),
    ...Array.flatMap(
      [
        "contacts",
        "methods",
        "mandates",
        "affiliates",
        "services",
        "domains",
        "invoices",
        "payments",
        "quotes",
        "tickets",
        "answers",
      ] as const,
      (file) => cellsOf(files[file], "customer"),
    ),
  ],
  contacts: cellsOf(files.contacts, "id"),
  methods: cellsOf(files.methods, "id"),
  mandates: cellsOf(files.mandates, "id"),
  affiliates: [...cellsOf(files.affiliates, "id"), ...cellsOf(files.services, "affiliate")],
  services: [
    ...cellsOf(files.services, "id"),
    ...cellsOf(files.services, "parent"),
    ...Array.flatMap(["lines", "tickets", "choices", "answers"] as const, (file) => cellsOf(files[file], "service")),
  ],
  domains: [...cellsOf(files.domains, "id"), ...cellsOf(files.lines, "domain")],
  invoices: [
    ...cellsOf(files.invoices, "id"),
    ...cellsOf(files.lines, "invoice"),
    ...cellsOf(files.payments, "invoice"),
  ],
  payments: cellsOf(files.payments, "id"),
  quotes: [...cellsOf(files.quotes, "id"), ...cellsOf(files.items, "quote")],
  tickets: [
    ...cellsOf(files.tickets, "id"),
    ...Array.flatMap(["messages", "answers"] as const, (file) => cellsOf(files[file], "ticket")),
  ],
  messages: [...cellsOf(files.messages, "id"), ...cellsOf(files.attachments, "reply")],
  attachments: cellsOf(files.attachments, "id"),
});

/** The records of a table by their IDs. */
export const byId = <A extends { readonly id: string }>(records: ReadonlyArray<A>): ReadonlyMap<string, A> =>
  new Map(Array.map(records, (record) => [record.id, record] as const));

/** What the operator has set up that records of another system can be told to be. */
const things = Effect.gen(function* () {
  const { read } = yield* Database;
  const { translate } = yield* officeWording;
  /** The operator's own language comes first. */
  const translations = (name: Translated): ReadonlyArray<string> => [
    translate(name),
    ...Array.filterMap(languagesOf(name), (language) => Result.fromNullishOr(name[language], Function.constVoid)),
  ];
  const groups = yield* read
    .select({ id: tables.customerGroups.id, name: tables.customerGroups.name })
    .from(tables.customerGroups);
  const products = yield* read.query.products.findMany({ columns: { id: true, slug: true, name: true, module: true } });
  const shelves = yield* read.query.productGroups.findMany({ columns: { id: true, name: true, slug: true } });
  const panels = yield* Modules.panelList;
  const servers = yield* read.query.servers.findMany({
    columns: { id: true, name: true, hostname: true, module: true },
  });
  const departments = yield* read.query.departments.findMany({
    columns: { id: true, name: true, email: true, closesAfter: true },
  });
  const statuses = yield* read.query.ticketStatuses.findMany({ columns: { id: true, name: true, meaning: true } });
  const admins = yield* read.query.admins.findMany({ columns: { id: true, name: true, email: true } });
  const currencies = yield* read.query.currencies.findMany({
    columns: { code: true, decimals: true, rate: true, isDefault: true },
  });
  const extensions = yield* read.query.tlds.findMany({ columns: { tld: true } });
  // Records refer to the drivers that the database knows, and it knows those of every plugin that is there.
  const registrars = yield* read.select({ name: tables.registrars.name }).from(tables.registrars);
  const gateways = yield* read.select({ name: tables.gateways.name }).from(tables.gateways);
  return {
    group: withNames(groups, ({ name }) => [name]),
    product: withNames(products, ({ name, slug }) => [...translations(name), ...Array.fromNullishOr(slug)]),
    /** The sections of the store. */
    shelf: withNames(shelves, ({ name, slug }) => [...translations(name), slug]),
    panel: withNames(panels, ({ label, name }) => [name, ...translations(label)]),
    server: withNames(servers, ({ hostname, name }) => [name, hostname]),
    department: withNames(departments, ({ email, name }) => [...translations(name), ...Array.fromNullishOr(email)]),
    status: withNames(statuses, ({ id, name }) => [...translations(name), id]),
    admin: withNames(admins, ({ email, name }) => [name, email]),
    currency: withNames(currencies, ({ code }) => [code]),
    extension: withNames(extensions, ({ tld }) => [tld]),
    registrar: withNames(Array.map(registrars, Struct.get("name")), (name) => [name]),
    gateway: withNames(Array.map(gateways, Struct.get("name")), (name) => [name]),
  };
});

/** What the names mean that stand in the files. */
export const catalog = Effect.map(things, (all) => ({
  group: byName(all.group),
  product: byName(all.product),
  products: byId(Array.map(all.product, Struct.get("one"))),
  shelf: byName(all.shelf),
  panel: byName(all.panel),
  server: byName(all.server),
  department: byName(all.department),
  status: byName(all.status),
  admin: byName(all.admin),
  currency: byName(all.currency),
  /** That of customers of whom no currency is told. */
  ownCurrency: Array.findFirst(Array.map(all.currency, Struct.get("one")), Struct.get("isDefault")),
  extension: byName(all.extension),
  registrar: byName(all.registrar),
  gateway: byName(all.gateway),
}));

/** What it has read of what the operator has set up. */
export interface Catalog extends Effect.Success<typeof catalog> {}

/** What each is called that has a name of its own: the first that nothing else of its kind has. */
const ownNames = (all: ReadonlyArray<Named<unknown>>): ReadonlyArray<string> => {
  const found = meanings(all);
  const isOwn = (name: string) => Option.isSome(Option.flatten(Record.get(found, folded(name))));
  return Array.filterMap(all, ({ names: those }) =>
    Result.fromOption(Array.findFirst(those, isOwn), Function.constVoid),
  );
};

/** The names by which files can name what is here. */
export const names = Effect.map(things, (all): ImportNames =>
  Record.map(Struct.omit(all, ["extension", "shelf"]), ownNames),
).pipe(Effect.withSpan("Ground.names"));

/** What became of a record of the other system with an earlier import. */
export interface Origin {
  readonly recordId: string;
  readonly customerId: CustomerId | null;
  readonly digest: string;
}

/** What the records of the files became with earlier imports, by their names. */
export const originsOf = Effect.fn("Ground.originsOf")(function* (source: string, files: Tables) {
  const { read } = yield* Database;
  const named = namedIn(files);
  const { origins } = tables;
  const found = yield* Effect.forEach(OriginKind.literals, (kind) =>
    read
      .select()
      .from(origins)
      .where(and(eq(origins.source, source), eq(origins.kind, kind), oneOf(origins.foreignId, named[kind]))),
  );
  return new Map(
    Array.map(Array.flatten(found), (origin) => [originName(origin.kind, origin.foreignId), origin] as const),
  );
});

export type Before = Effect.Success<ReturnType<typeof originsOf>>;

/** The records of this kind that came before. */
const recordsOf = (before: Before, kind: OriginKind) =>
  Array.filterMap(Array.fromIterable(before.values()), (origin) =>
    origin.kind === kind ? Result.succeed(origin.recordId) : Result.failVoid,
  );

/** What two values are called together, where only both of them are there once. */
export const pair = (first: string, second: string): string => `${first} ${second}`;

const only = <A>(values: ReadonlyArray<A>): ReadonlySet<A> => new Set(values);

/**
 * Accounts here, and whether each came from this source before. It asks one table at a time: right after an import the
 * database knows too little of what is in it to join that well, and would go through all of it for each account.
 */
const accountsBy = Effect.fnUntraced(function* (source: string, column: "email" | "ownerId", values: Iterable<string>) {
  const { read } = yield* Database;
  const { customers, origins } = tables;
  const found = yield* read
    .select({ id: customers.id, email: customers.email, ownerId: customers.ownerId })
    .from(customers)
    .where(oneOf(customers[column], values, column === "email" ? "text" : "uuid"));
  const came = yield* read
    .select({ id: origins.recordId })
    .from(origins)
    .where(
      and(
        eq(origins.source, source),
        eq(origins.kind, "customers"),
        oneOf(origins.recordId, Array.map(found, Struct.get("id")), "uuid"),
      ),
    );
  const isBrought = only<string>(Array.map(came, Struct.get("id")));
  return Array.map(found, (account) => ({ ...account, isBrought: isBrought.has(account.id) }));
});

/**
 * The customers of the files with the address of an account here that did not come from there, by their IDs there, with
 * that account. The other customers of the files are new.
 */
const metBy = Effect.fnUntraced(function* (source: string, files: Tables, before: ReadonlyMap<string, unknown>) {
  const { read } = yield* Database;
  const rows = Array.filter(readIn(files.customers), ({ id }) => !before.has(originName("customers", id)));
  const found = Array.filter(
    yield* accountsBy(source, "email", Array.map(rows, Struct.get("email"))),
    ({ isBrought }) => !isBrought,
  );
  const accounts = yield* read
    .select()
    .from(tables.customers)
    .where(oneOf(tables.customers.id, Array.map(found, Struct.get("id")), "uuid"));
  const owners = yield* read.query.users.findMany({
    ...Logins.proof,
    where: {
      RAW: (user) =>
        oneOf(
          user.id,
          Array.flatMap(accounts, ({ ownerId }) => Array.fromNullishOr(ownerId)),
          "uuid",
        ),
    },
  });
  const proven = only(Array.map(Array.filter(owners, Logins.isProven), ({ email, id }) => pair(id, email)));
  const byEmail = new Map(Array.map(accounts, (account) => [account.email, account] as const));
  return new Map(
    Array.flatMap(rows, ({ email, id, name }) => {
      const account = byEmail.get(email);
      if (account === undefined) return [];
      const isProven = account.ownerId !== null && proven.has(pair(account.ownerId, email));
      return [[id, { name, email, account: { ...account, email }, isProven }] as const];
    }),
  );
});

/** What has to be the only one of its name, and is here already. */
const takenBy = Effect.fnUntraced(function* (files: Tables, customers: ReadonlyArray<string>) {
  const { read } = yield* Database;
  const { contacts, domains, invoices, services, ticketAliases, tickets, transactions } = tables;
  const numbers = cellsOf(files.tickets, "number");
  return yield* Effect.all({
    contacts: read
      .select({ customerId: contacts.customerId, email: contacts.email, userId: contacts.userId })
      .from(contacts)
      .where(oneOf(contacts.customerId, customers, "uuid")),
    domains: read
      .select({ name: domains.name })
      .from(domains)
      .where(
        and(
          oneOf(domains.name, Array.map(readIn(files.domains), Struct.get("name"))),
          inArray(domains.status, OpenDomainStatus.literals),
        ),
      ),
    accounts: read
      .select({ serverId: services.serverId, username: services.username, customerId: services.customerId })
      .from(services)
      .where(
        and(isNotNull(services.serverId), oneOf(services.username, cellsOf(files.services, "username")), hasAccount),
      ),
    numbers: read
      .select({ name: invoices.number })
      .from(invoices)
      .where(oneOf(invoices.number, [...cellsOf(files.invoices, "number"), ...cellsOf(files.invoices, "proforma")])),
    proformas: read
      .select({ name: invoices.proforma })
      .from(invoices)
      .where(oneOf(invoices.proforma, cellsOf(files.invoices, "proforma"))),
    payments: read
      .select({ gateway: transactions.gateway, reference: transactions.reference })
      .from(transactions)
      .where(and(eq(transactions.isPast, false), oneOf(transactions.reference, cellsOf(files.payments, "reference")))),
    tickets: read.select({ name: tickets.number }).from(tickets).where(oneOf(tickets.number, numbers)),
    aliases: read
      .select({ name: ticketAliases.number })
      .from(ticketAliases)
      .where(oneOf(ticketAliases.number, numbers)),
  });
});

/** Those who sign in with an address that the files name. */
const peopleOf = Effect.fnUntraced(function* (source: string, files: Tables) {
  const { read } = yield* Database;
  const emails = [
    ...Array.map(readIn(files.customers), ({ email, ownerEmail = email }) => ownerEmail),
    ...Array.map(readIn(files.contacts), Struct.get("email")),
  ];
  const found = yield* read.query.users.findMany({
    ...Logins.proof,
    where: { RAW: (user) => oneOf(user.email, emails) },
  });
  const accounts = yield* accountsBy(source, "ownerId", Array.map(found, Struct.get("id")));
  const isBrought = only(Array.map(Array.filter(accounts, Struct.get("isBrought")), Struct.get("ownerId")));
  return new Map(
    Array.map(
      found,
      (user) => [user.email, { id: user.id, isTheirs: Logins.isProven(user) || isBrought.has(user.id) }] as const,
    ),
  );
});

/** Reads all that the check of some files needs to know. */
export const survey = Effect.fn("Ground.survey")(function* (
  { same: chosen, source }: Pick<ImportPlan, "same" | "source">,
  files: Tables,
  before: Before,
) {
  const { read } = yield* Database;
  const { customers, domains, invoices, services, ticketReplies, tickets } = tables;
  const met = yield* metBy(source, files, before);
  const same = new Map(
    Array.flatMap(Array.fromIterable(met), ([id, { account, isProven }]) =>
      isProven && Array.contains(chosen, id) ? [[id, account] as const] : [],
    ),
  );
  const owners = [
    ...Array.filterMap(Array.fromIterable(before.values()), ({ customerId }) =>
      Result.fromNullishOr(customerId, Function.constVoid),
    ),
    ...Array.map(Array.fromIterable(same.values()), Struct.get("id")),
  ];
  const [accounts, running, held, billed, asked, said] = yield* Effect.all([
    read
      .select()
      .from(customers)
      .where(oneOf(customers.id, owners, "uuid")),
    read
      .select()
      .from(services)
      .where(oneOf(services.id, recordsOf(before, "services"), "uuid")),
    read
      .select()
      .from(domains)
      .where(oneOf(domains.id, recordsOf(before, "domains"), "uuid")),
    read
      .select()
      .from(invoices)
      .where(oneOf(invoices.id, recordsOf(before, "invoices"), "uuid")),
    read
      .select()
      .from(tickets)
      .where(oneOf(tickets.id, recordsOf(before, "tickets"), "uuid")),
    read
      .select({ id: ticketReplies.id, createdAt: ticketReplies.createdAt })
      .from(ticketReplies)
      .where(oneOf(ticketReplies.id, recordsOf(before, "messages"), "uuid")),
  ]);
  return {
    before,
    met,
    /** The accounts here of which staff have said that they are customers of the files, by the IDs of those there. */
    same,
    catalog: yield* catalog,
    people: yield* peopleOf(source, files),
    taken: yield* takenBy(files, owners),
    customers: byId(accounts),
    services: byId(running),
    domains: byId(held),
    invoices: byId(billed),
    tickets: byId(asked),
    replies: byId(said),
  };
});

/** What it has read. */
export interface Ground extends Effect.Success<ReturnType<typeof survey>> {}
