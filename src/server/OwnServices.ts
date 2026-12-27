/** The services of an account in the list that its customer sees: each with its add-ons and with how it does. */
import { and } from "drizzle-orm";
import { Array, Effect, HashSet, Option, Order, Predicate, Result, Struct } from "effect";

import { type CustomerSession, mayAccess } from "#domain/Access";
import * as CalendarDate from "#domain/CalendarDate";
import { Recurring } from "#domain/Cycle";
import type { ProductId, ServiceId } from "#domain/Ids";
import { pageOf, size } from "#domain/Page";
import { lateBy } from "#domain/Pursuit";
import {
  isWebsite,
  type OwnEnding,
  type OwnServiceEntry,
  type OwnServiceView,
  type ServiceFilter,
} from "#domain/Services";
import type { HostName } from "#domain/Text";
import { type EndCause, Hosting, isLiveService, isOpenService, OpenServiceStatus } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import { after, given, matching, searchable } from "./database/Search.ts";
import * as Domains from "./Domains.ts";
import * as Failures from "./Failures.ts";
import * as Hosted from "./Hosted.ts";
import * as Invoices from "./Invoices.ts";
import * as Ledger from "./Ledger.ts";
import * as Metering from "./Metering.ts";
import { Account, accountMoney, asked, known, Office } from "./Operation.ts";
import * as Orders from "./Orders.ts";
import * as Outlook from "./Outlook.ts";
import * as PanelChoices from "./PanelChoices.ts";
import { type Planned, withPlanned } from "./PlannedPrices.ts";
import * as Provisioning from "./Provisioning.ts";
import * as Reach from "./Reach.ts";
import { itemTaxable, ofPayer, ofProduct, payerFrom } from "./Reference.ts";
import * as Services from "./Services.ts";
import { otherHolder } from "./SharedAccounts.ts";
import * as Taxes from "./Taxes.ts";

interface Wanted extends ServiceFilter {
  /** Only these, whichever part of the list they are in, and add-ons as well. */
  readonly ids?: ReadonlyArray<ServiceId>;
}

const find = Effect.fnUntraced(function* ({ before, ids, search, status }: Wanted) {
  const { read } = yield* Database;
  const isReached = yield* Reach.ofServices;
  const { customer } = yield* Account;
  return yield* read.query.services.findMany({
    where: {
      id: ids === undefined ? after(before) : { in: [...ids] },
      customerId: customer.id,
      // An add-on is shown with the service that it is for.
      parentId: given(ids === undefined ? { isNull: true } : undefined),
      status: given(status),
      RAW: (service) => given(and(isReached(service), matching(search, searchable.service(service)))),
    },
    columns: { ...Services.ofEntry.columns, customerId: true, productId: true, serverId: true, firstAmount: true },
    with: {
      product: { columns: { ...ofProduct.columns, taxable: true, kind: true } },
      customer: ofPayer,
      addons: {
        ...Services.ofEntry,
        where: { status: { in: [...OpenServiceStatus.literals] } },
        orderBy: { id: "asc" },
      },
      cancelRequests: { where: { done: false }, columns: { cause: true, endsOn: true } },
      usageDays: { where: { metric: "disk" }, orderBy: { day: "desc" }, limit: 1 },
      look: {
        columns: { domain: true },
        with: { look: { columns: { certificate: true, certificateState: true } } },
      },
    },
    orderBy: { id: "desc" },
    limit: size + 1,
  });
});
type Found = Effect.Success<ReturnType<typeof find>>[number];

/** What was agreed for a service, and whether it is taxed. */
type Charged = Parameters<typeof itemTaxable>[0] & Pick<Services.Service, "cycle" | "recurringAmount">;

/** What is paid again and again for some services, together where they are paid in the same cycle, as on one invoice. */
const pricesOf = (services: ReadonlyArray<Charged>, { dueOf, total }: Paying): OwnServiceEntry["prices"] =>
  Array.flatMap(Recurring.literals, (cycle) => {
    const charged = Array.filter(services, (service) => service.cycle === cycle);
    const lines = Array.map(charged, (service) => {
      const what = itemTaxable(service);
      return { amount: dueOf(service.recurringAmount, what), taxable: what.taxable };
    });
    return Array.isReadonlyArrayEmpty(lines) ? [] : [{ cycle, price: total(lines) }];
  });
type Paying = Pick<ReturnType<typeof payerFrom>, "dueOf" | "total">;

/** The first day on which one of some services has another price that is planned for it, and what they cost together then. */
const laterOf = (
  services: ReadonlyArray<Charged & { readonly planned: Planned | null }>,
  paying: Paying,
): OwnServiceView["later"] => {
  const days = Array.flatMap(services, ({ planned }) => (planned === null ? [] : [planned.firstOn]));
  if (!Array.isReadonlyArrayNonEmpty(days)) return null;
  const from = Array.min(days, Order.String);
  const then = Array.map(services, ({ planned, ...service }) =>
    planned !== null && planned.firstOn <= from ? { ...service, recurringAmount: planned.next } : service,
  );
  return { from, prices: pricesOf(then, paying) };
};

/** What a service costs with its add-ons from the first day on which that changes. Nothing if nothing is planned. */
const laterFor = Effect.fnUntraced(function* (id: ServiceId) {
  const { read } = yield* Database;
  const [first, ...others] = yield* read.query.services.findMany({
    where: { OR: [{ id }, { parentId: id, status: { in: [...OpenServiceStatus.literals] } }] },
    columns: { custom: true, cycle: true, recurringAmount: true },
    with: { product: { columns: { taxable: true } }, customer: ofPayer, ...withPlanned },
    orderBy: { id: "asc" },
  });
  return first === undefined ? null : laterOf([first, ...others], payerFrom(first.customer, yield* Taxes.now));
});

/** The change that waits for its payment, with what is to be paid if whoever asks sees the invoices. */
const awaitedChange = Effect.fnUntraced(function* (session: CustomerSession, id: ServiceId) {
  const change = yield* Orders.unpaidChange(id);
  if (change === null) return null;
  const { invoice, ...ordered } = change;
  return {
    ...ordered,
    owed: mayAccess(session, "billing")
      ? {
          ...Struct.pick(invoice, ["id", "number"]),
          balance: yield* accountMoney(Ledger.balanceOf(invoice)),
          hold: invoice.hold?._tag ?? null,
        }
      : null,
  } satisfies OwnServiceView["awaitedChange"];
});

/**
 * The websites of the account by which some domains are known. Of several with one domain, that is one that goes on
 * before one that has ended, and the newest of those.
 */
const sitesOf = Effect.fnUntraced(function* (domains: ReadonlyArray<HostName>) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const found = yield* read.query.services.findMany({
    where: {
      customerId: customer.id,
      parentId: { isNull: true },
      domain: { in: [...domains] },
      product: { kind: { in: [...Hosting.literals] } },
    },
    columns: { id: true, domain: true, status: true },
    orderBy: { id: "desc" },
  });
  const goingOnFirst = Array.sort(
    found,
    Order.mapInput(Order.Boolean, ({ status }: (typeof found)[number]) => !isOpenService(status)),
  );
  return Array.dedupeWith(goingOnFirst, (one, other) => one.domain === other.domain);
});

/** The end that was asked for. What staff have decided for a reason of their own, its customer cannot take back. */
const endingOf = ({
  cause,
  endsOn,
}: {
  readonly cause: EndCause;
  readonly endsOn: CalendarDate.CalendarDate;
}): OwnEnding => ({
  endsOn,
  isOwn: cause === "wish",
});

/** The certificate of the website, if the domain that was looked at is still its own. */
const certificateOf = ({ domain, look }: Pick<Found, "domain" | "look">): OwnServiceEntry["certificate"] => {
  if (look === null || look.domain !== domain) return null;
  const { certificate, certificateState: state } = look.look;
  return { state, validUntil: certificate._tag === "Missing" ? null : certificate.validUntil };
};

const spaceOf = ({ usageDays: [last] }: Pick<Found, "usageDays">): OwnServiceEntry["space"] =>
  last === undefined ? null : { day: last.day, usedMegabytes: last.amount, limitMegabytes: last.quota };

/** The products from which customers can change to another one. */
const leftFor = Effect.fnUntraced(function* (products: ReadonlyArray<ProductId>) {
  const { read } = yield* Database;
  const found = yield* read.query.productUpgrades.findMany({
    where: { productId: { in: [...products] }, by: "customer" },
    columns: { productId: true },
  });
  return HashSet.fromIterable(Array.map(found, Struct.get("productId")));
});

const entriesOf = Effect.fnUntraced(function* (found: ReadonlyArray<Found>) {
  const taxation = yield* Taxes.now;
  const opened = yield* Provisioning.openTo(found);
  const sites = yield* sitesOf(Array.filter(Array.map(found, Struct.get("domain")), Predicate.isNotNull));
  const left = yield* leftFor(
    Array.flatMap(found, ({ endsOn, productId }) => (endsOn === null || productId === null ? [] : [productId])),
  );
  return Array.map(found, (service): OwnServiceEntry => {
    const { whole, ...paying } = payerFrom(service.customer, taxation);
    const own = Services.entryOf(service, { due: whole });
    const addons = Array.map(service.addons, (addon) => Services.entryOf(addon, { due: whole }));
    return {
      ...own,
      isWebsite: isWebsite(service),
      site: Array.some(sites, ({ id }) => id === service.id) ? service.domain : null,
      addons: Array.map(addons, Struct.pick(["product", "quantity"])),
      prices: pricesOf([service, ...service.addons], paying),
      paidOnce:
        service.cycle === "onetime"
          ? paying.total([{ amount: service.firstAmount, taxable: itemTaxable(service).taxable }])
          : null,
      space: spaceOf(service),
      certificate: certificateOf(service),
      cancellation: Option.getOrNull(Option.map(Array.head(service.cancelRequests), endingOf)),
      lastDay:
        service.endsOn === null || !isLiveService(service.status)
          ? null
          : {
              day: service.endsOn,
              hasOtherPlans: service.productId !== null && HashSet.has(left, service.productId),
            },
      signsIn: HashSet.has(opened, service.id),
    };
  });
});

/** The services of the account, the newest first. */
export const list = Effect.fn("OwnServices.list")(function* (filter: ServiceFilter) {
  const { entries, isLast } = pageOf(yield* find(filter));
  return { entries: yield* entriesOf(entries), isLast };
});

/** Some services of the account, not more than fit into a part of a list. */
export const those = Effect.fn("OwnServices.those")(function* (ids: ReadonlyArray<ServiceId>) {
  return Array.isReadonlyArrayEmpty(ids) ? [] : yield* entriesOf(yield* find({ ids }));
});

type Unpaid = Effect.Success<ReturnType<typeof Services.unpaidLines>>;

/** The invoice that is due first of those on which a service stands. */
const owedFirst = Effect.fnUntraced(function* (service: Services.Service, lines: Unpaid) {
  if (!Array.isReadonlyArrayNonEmpty(lines)) return null;
  const first = Array.min(
    lines,
    Order.mapInput(Order.String, ({ dueOn, invoiceId }: Unpaid[number]) => `${dueOn} ${invoiceId}`),
  );
  const { read } = yield* Database;
  const invoice = yield* known(
    read.query.invoices.findFirst({ where: { id: first.invoiceId }, with: { items: { orderBy: { id: "asc" } } } }),
  );
  const waived = yield* Effect.forEach([service, ...(yield* Services.addonsOf(service.id))], ({ id }) =>
    Services.waivedLines(id),
  );
  return {
    ...Struct.pick(invoice, ["id", "number", "dueOn"]),
    hold: invoice.hold?._tag ?? null,
    balance: yield* accountMoney(Ledger.balanceOf(invoice)),
    isWaived: Invoices.isOnlyFor(invoice, Array.flatten(waived)),
  };
});

/** The day on which a service is deleted that is suspended because nobody pays for it. */
const deletionOf = Effect.fnUntraced(function* (service: Services.Service, lines: Unpaid) {
  const { terminateAfter } = (yield* Office).settings;
  if (terminateAfter === null || !Services.isSuspendedOverdue(service)) return null;
  const days = Array.flatMap(lines, (line) => {
    const since = Services.lateSince(service, line);
    return since === null ? [] : [lateBy(since, terminateAfter)];
  });
  return Array.isReadonlyArrayNonEmpty(days) ? Array.min(days, Order.String) : null;
});

/** The day on which what is in a service is deleted once it has ended on a day. */
const deletionAfter = (endsOn: CalendarDate.CalendarDate | null, keptFor: number | null) =>
  endsOn === null ? null : CalendarDate.addDays(endsOn, keptFor ?? 0);

/** A service of the account with all that its page tells whoever asks. What is invoiced is for those who see the invoices. */
export const view = Effect.fn("OwnServices.view")(function* (session: CustomerSession, id: ServiceId) {
  const { read } = yield* Database;
  const service = yield* Services.serviceOf(id);
  const { registration, server, ...own } = Struct.omit(yield* Services.view(id), ["planned"]);
  const [entry] = yield* those([id]);
  const [domain] = yield* Domains.those(registration === null ? [] : [registration.id]);
  const request = yield* read.query.cancelRequests.findFirst({
    where: { serviceId: id, done: false },
    columns: { cause: true, endsOn: true, reason: true, createdAt: true },
  });
  const changes = yield* read.query.upgrades.findMany({
    where: { serviceId: id, appliedOn: { isNotNull: true } },
    columns: { appliedOn: true, cycle: true, quantity: true },
    with: { product: ofProduct },
    orderBy: { id: "asc" },
  });
  const unpaid = yield* Services.unpaidLines(id);
  const isShared = (yield* otherHolder(service)) !== undefined;
  const plan = (yield* Services.productOf(service)) ?? null;
  const systems = yield* PanelChoices.systemsAmong(service.choices, plan);
  const [chosen, others] = Array.partition(service.choices, (choice) =>
    HashSet.has(systems, choice.value) ? Result.succeed(choice) : Result.fail(choice),
  );
  const told = yield* Services.chosenAmong([service.choices]);
  return {
    ...own,
    options: told(others),
    system: Option.getOrNull(Array.head(told(chosen))),
    server: yield* PanelChoices.wayIn({ product: plan, server }),
    location: server?.publicName ?? "",
    ...Struct.pick(yield* known(Effect.succeed(entry)), ["isWebsite", "site", "prices", "paidOnce", "space"]),
    later: yield* laterFor(id),
    awaitedChange: yield* awaitedChange(session, id),
    abilities: yield* Provisioning.abilitiesOf(service),
    isDelayed: service.status === "pending" && (yield* Failures.setupOf(id)) !== null,
    hasPassword: yield* Provisioning.tellsPassword(service),
    isMetered: yield* Metering.isCounted(id),
    outlook: yield* Outlook.ofService(session, id),
    changes: Array.flatMap(changes, ({ appliedOn: on, product, ...change }) =>
      on === null ? [] : [{ on, product: product.name, ...change }],
    ),
    suspendedOn: service.suspendedOn,
    isShared,
    deletedOn: isShared
      ? null
      : (service.keptUntil ??
        (request === undefined ? yield* deletionOf(service, unpaid) : null) ??
        deletionAfter(request?.endsOn ?? service.endsOn, own.keptFor)),
    owed: mayAccess(session, "billing") ? yield* owedFirst(service, unpaid) : null,
    cancellation:
      request === undefined ? null : { ...endingOf(request), reason: request.reason, askedAt: request.createdAt },
    registration: domain ?? null,
    look: yield* Hosted.ofService(id),
  } satisfies OwnServiceView;
});

/** The website that the account has for a domain, as its list shows it. */
export const websiteOf = Effect.fn("OwnServices.websiteOf")(function* (domain: HostName) {
  const [entry] = yield* those(Array.map(yield* sitesOf([domain]), Struct.get("id")));
  return entry ?? null;
});

/** The website of the account that is known by a domain. */
export const site = Effect.fn("OwnServices.site")(function* (session: CustomerSession, domain: HostName) {
  const [found] = yield* sitesOf([domain]);
  return yield* view(session, (yield* asked(Effect.succeed(found))).id);
});
