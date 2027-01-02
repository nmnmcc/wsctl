/**
 * The addresses of other systems that lead on to what came here from them. What everybody can see leads on for good, so
 * that search engines learn its new address. What belongs to a customer is only looked for in the accounts that whoever
 * follows the address gets into, and nobody else learns whether it is there.
 */
import { and, asc, desc, eq, inArray, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { Array, Effect, HashSet, Option, Result, Schema, Struct } from "effect";

import { CustomerRoute } from "#customer/routes";
import { AddressedKind, type Asked, type FormerAddress, leading } from "#domain/FormerAddresses";
import {
  AnnouncementId,
  CategoryId,
  type CustomerId,
  DownloadId,
  type FormerAddressId,
  ProductId,
  type UserId,
} from "#domain/Ids";
import type { FormerAddressInput, FormerAddressView } from "#domain/Imports";
import { pageAt } from "#domain/Site";
import { TicketNumber } from "#domain/Support";
import { Slug } from "#domain/Text";
import { SoldProductStatus } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { asked, audit, first, known, Office } from "./Operation.ts";
import { admitted, publicationOf } from "./Readers.ts";
import * as Sessions from "./Sessions.ts";
import { customerPage, Site, Within } from "./Site.ts";

const {
  affiliates,
  articles,
  domains,
  formerAddresses,
  invoices,
  origins,
  productGroups,
  products,
  quotes,
  services,
  tickets,
} = tables;

/** The addresses, by the system that they are from. */
export const list = Effect.gen(function* () {
  const { read } = yield* Database;
  return (yield* read
    .select()
    .from(formerAddresses)
    .orderBy(asc(formerAddresses.source), asc(formerAddresses.from))) satisfies ReadonlyArray<FormerAddressView>;
}).pipe(Effect.withSpan("FormerAddresses.list"));

const saved = (id: FormerAddressId, name: string) =>
  audit({ _tag: "RecordSaved", record: "formerAddress", name, recordId: id });

export const add = Effect.fn("FormerAddresses.add")(function* (input: FormerAddressInput) {
  const writer = yield* Writer;
  const { id } = yield* known(
    first(writer.insert(formerAddresses).values(input).returning({ id: formerAddresses.id })),
  );
  yield* saved(id, input.from);
  return id;
});

export const edit = Effect.fn("FormerAddresses.edit")(function* (id: FormerAddressId, input: FormerAddressInput) {
  const writer = yield* Writer;
  yield* asked(
    first(
      writer.update(formerAddresses).set(input).where(eq(formerAddresses.id, id)).returning({ id: formerAddresses.id }),
    ),
  );
  yield* saved(id, input.from);
});

export const remove = Effect.fn("FormerAddresses.remove")(function* (id: FormerAddressId) {
  const writer = yield* Writer;
  const { from } = yield* asked(
    first(writer.delete(formerAddresses).where(eq(formerAddresses.id, id)).returning({ from: formerAddresses.from })),
  );
  yield* audit({ _tag: "RecordDeleted", record: "formerAddress", name: from });
});

/** Keeps those that come with an import. One that is there already leads where staff have let it lead. */
export const bring = Effect.fn("FormerAddresses.bring")(function* (
  source: string,
  addresses: ReadonlyArray<FormerAddress>,
) {
  const writer = yield* Writer;
  const there = HashSet.fromIterable(
    Array.map(
      yield* writer
        .select({ from: formerAddresses.from })
        .from(formerAddresses)
        .where(eq(formerAddresses.source, source)),
      Struct.get("from"),
    ),
  );
  const coming = Array.filter(addresses, ({ from }) => !HashSet.has(there, from));
  if (Array.isReadonlyArrayEmpty(coming)) return;
  yield* writer.insert(formerAddresses).values(Array.map(coming, (address) => ({ ...address, source })));
});

/** Whoever follows an address: the account that they are signed in to, and who they are. Strangers have neither. */
export interface Follower {
  readonly customerId: CustomerId | null;
  readonly userId: UserId | null;
}

/** Where an address leads somebody. */
type Way =
  /** It has moved there for good, and everybody may know. */
  | { readonly _tag: "Moved"; readonly url: URL }
  /** What they look for in their account is there. */
  | { readonly _tag: "Found"; readonly url: URL }
  /** They have to sign in before anything can be said of it. */
  | { readonly _tag: "Closed" };

const closed: Way = { _tag: "Closed" };

/** The record that is meant: one by its ID here, or one by its name. */
type Meant = { readonly here: string } | { readonly name: string };

const isMeant = (meant: Meant, id: PgColumn, ...names: ReadonlyArray<PgColumn>): SQL | undefined =>
  "here" in meant ? eq(id, meant.here) : or(...Array.map(names, (name) => eq(name, meant.name)));

const moved = (page: CustomerRoute) => Effect.map(customerPage(page), (url): Way => ({ _tag: "Moved", url }));

/** A page that says itself who may read it, and whose address tells nothing. */
const movedById = (meant: Meant, page: (here: string) => CustomerRoute) =>
  "here" in meant ? Effect.asSome(moved(page(meant.here))) : Effect.succeedNone;

/**
 * The address of a product tells its name. Anybody can count through the IDs of another system, so an ID leads only to
 * what the store shows to everybody. Whoever knows the name of one that it does not show got it from the operator.
 */
const toProduct = Effect.fnUntraced(function* (meant: Meant) {
  const { read } = yield* Database;
  const [found] = yield* read
    .select({ group: productGroups.slug, product: products.slug })
    .from(products)
    .innerJoin(productGroups, eq(productGroups.id, products.groupId))
    .where(
      "here" in meant
        ? and(
            eq(products.id, ProductId.make(meant.here)),
            eq(products.status, "listed"),
            eq(productGroups.hidden, false),
          )
        : and(eq(products.slug, Slug.make(meant.name)), inArray(products.status, SoldProductStatus.literals)),
    );
  if (found === undefined || found.product === null) return Option.none();
  const { group, product } = found;
  return Option.some(yield* moved(CustomerRoute.Product({ params: { group, product }, search: {} })));
});

/** The address of an article tells its title, so only its readers learn it. */
const toArticle = Effect.fnUntraced(function* (meant: Meant, { customerId }: Follower) {
  const { read } = yield* Database;
  const publication = yield* publicationOf;
  const [found] = yield* read
    .select()
    .from(articles)
    .where(isMeant(meant, articles.id, articles.slug));
  if (found === undefined || publication(found) !== "published") return Option.none();
  const customer = customerId === null ? null : { id: customerId, seesServices: false, seesMoney: false };
  const { settings } = yield* Office;
  return yield* admitted(found, { language: settings.language, customer }).pipe(
    Effect.flatMap(() => moved(CustomerRoute.Article({ params: { slug: found.slug } }))),
    Effect.catchTag("Unauthorized", () => Effect.succeed(closed)),
    Effect.option,
  );
});

const toAffiliate = Effect.fnUntraced(function* (meant: Meant) {
  const { read } = yield* Database;
  const [found] = yield* read
    .select({ code: affiliates.code })
    .from(affiliates)
    .where(isMeant(meant, affiliates.id, affiliates.code));
  return found === undefined
    ? Option.none()
    : Option.some(yield* moved(CustomerRoute.Referral({ params: found, search: {} })));
});

/** The records of a customer that are meant. */
type Own = (
  table: { readonly id: PgColumn; readonly customerId: PgColumn },
  ...names: ReadonlyArray<PgColumn>
) => SQL | undefined;

/** Looks in the accounts that somebody gets into, first in the one that they are in. */
const inAccounts = <Key, E>(
  find: (
    read: Database["Service"]["read"],
    own: Own,
  ) => Effect.Effect<ReadonlyArray<{ readonly customerId: CustomerId | null; readonly key: Key }>, E>,
  page: (key: Key) => CustomerRoute,
) =>
  Effect.fnUntraced(function* (meant: Meant, { customerId, userId }: Follower) {
    const { read } = yield* Database;
    const others = userId === null ? [] : Array.map(yield* Sessions.memberships(userId), Struct.get("id"));
    const accounts = customerId === null ? others : [customerId, ...others];
    const found = yield* find(read, (table, ...names) =>
      and(inArray(table.customerId, accounts), isMeant(meant, table.id, ...names)),
    );
    const own = Option.orElse(
      Array.findFirst(found, (one) => one.customerId === customerId),
      () => Array.head(found),
    );
    if (Option.isNone(own)) return Option.none<Way>();
    const isElsewhere = own.value.customerId !== customerId;
    const url = yield* Effect.provideService(
      customerPage(page(own.value.key)),
      Within,
      isElsewhere ? own.value.customerId : null,
    );
    return Option.some<Way>({ _tag: "Found", url });
  });

const ways = {
  products: toProduct,
  articles: toArticle,
  affiliates: toAffiliate,
  categories: (meant: Meant) =>
    movedById(meant, (here) => CustomerRoute.HelpCategory({ params: { id: CategoryId.make(here) } })),
  announcements: (meant: Meant) =>
    movedById(meant, (here) => CustomerRoute.Announcement({ params: { id: AnnouncementId.make(here) } })),
  downloads: (meant: Meant) =>
    movedById(meant, (here) => CustomerRoute.Download({ params: { id: DownloadId.make(here) }, search: {} })),
  services: inAccounts(
    (read, own) =>
      read.select({ key: services.id, customerId: services.customerId }).from(services).where(own(services)),
    (id) => CustomerRoute.Service({ params: { id }, search: {} }),
  ),
  domains: inAccounts(
    (read, own) =>
      read
        .select({ key: domains.name, customerId: domains.customerId })
        .from(domains)
        .where(own(domains, domains.name))
        .orderBy(desc(domains.id)),
    (name) => CustomerRoute.Domain({ params: { name } }),
  ),
  invoices: inAccounts(
    (read, own) =>
      read
        .select({ key: invoices.id, customerId: invoices.customerId })
        .from(invoices)
        .where(own(invoices, invoices.number, invoices.proforma)),
    (id) => CustomerRoute.Invoice({ params: { id }, search: {} }),
  ),
  quotes: inAccounts(
    (read, own) =>
      read.select({ key: quotes.id, customerId: quotes.customerId }).from(quotes).where(own(quotes, quotes.number)),
    (id) => CustomerRoute.Quote({ params: { id }, search: {} }),
  ),
  tickets: inAccounts(
    (read, own) =>
      read
        .select({ key: tickets.number, customerId: tickets.customerId })
        .from(tickets)
        .where(own(tickets, tickets.number)),
    (number) => CustomerRoute.Ticket({ params: { number }, search: {} }),
  ),
} satisfies Record<AddressedKind, unknown>;

/** What belongs to a customer. */
const { literals: ownKinds } = AddressedKind.pick(["services", "domains", "invoices", "quotes", "tickets"]);

/**
 * Where a stranger is sent who looks for something of a customer, whether it is there or not. A ticket has a page that
 * sends a link to whoever wrote it, which guests need as they cannot sign in.
 */
const forStrangers = (kind: AddressedKind, record: Asked) =>
  kind === "tickets" && "name" in record
    ? Option.match(Schema.decodeOption(TicketNumber)(record.name), {
        onNone: () => Effect.succeed(closed),
        onSome: (number) =>
          Effect.map(customerPage(CustomerRoute.Ticket({ params: { number }, search: {} })), (url): Way => ({
            _tag: "Found",
            url,
          })),
      })
    : Effect.succeed(closed);

/** What is meant by the ID that it had there, or by a name that it still has. */
const meantBy = Effect.fnUntraced(function* (source: string, kind: AddressedKind, record: Asked) {
  if ("name" in record) return Option.some<Meant>(record);
  const { read } = yield* Database;
  const [found] = yield* read
    .select({ here: origins.recordId })
    .from(origins)
    .where(and(eq(origins.source, source), eq(origins.kind, kind), eq(origins.foreignId, record.id)));
  return Option.fromUndefinedOr(found);
});

const wayOf = Effect.fnUntraced(function* (
  { source, to }: Pick<FormerAddressInput, "source" | "to">,
  record: Asked | null,
  follower: Follower,
) {
  if (to._tag === "Page") {
    const { url } = yield* Site;
    return Option.some<Way>({ _tag: "Moved", url: new URL(pageAt({ url: url.href }, to.page)) });
  }
  if (record === null) return Option.none<Way>();
  if (Array.contains(ownKinds, to.kind) && follower.customerId === null && follower.userId === null) {
    return Option.some(yield* forStrangers(to.kind, record));
  }
  const meant = yield* meantBy(source, to.kind, record);
  return Option.isNone(meant) ? Option.none<Way>() : yield* ways[to.kind](meant.value, follower);
});

/** Where an address of another system leads whoever follows it, if it leads anywhere. */
export const follow = Effect.fn("FormerAddresses.follow")(function* (address: URL, follower: Follower) {
  const { read } = yield* Database;
  const all = yield* read.select().from(formerAddresses).orderBy(asc(formerAddresses.id));
  return yield* Effect.findFirstFilter(leading(all, address), ({ address: { source, to }, record }) =>
    Effect.map(
      wayOf({ source, to }, record, follower),
      Result.fromOption(() => undefined),
    ),
  );
});
