/** What the customers of an import have: services with their add-ons, and domains. */
import { Array, Effect, Option, Record, Result, Schema, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import * as Cycle from "#domain/Cycle";
import { agree } from "#domain/Discount";
import { DomainId, ServiceId } from "#domain/Ids";
import type { ImportFault, ImportRemark } from "#domain/Imports";
import { ownRegistrant } from "#domain/Registrant";
import type { Suspension } from "#domain/Suspension";
import { extensionOf, likelyLanguage } from "#domain/Text";
import { isBilledService, isLiveDomain, isLiveService, isOpenService, OpenDomainStatus } from "#domain/Vocabulary";

import type * as tables from "../database/schema/index.ts";
import { Office } from "../Operation.ts";
import { located, type PlacedRegistrant } from "../Places.ts";
import type { Affiliates } from "./Affiliates.ts";
import type { Brought } from "./Catalogue.ts";
import { type Catalog, type Ground, type Origin, pair } from "./Ground.ts";
import {
  all,
  both,
  cameBefore,
  type Candidate,
  candidates,
  finder,
  judging,
  noonOf,
  pass,
  repeats,
  unless,
  withoutWhole,
} from "./Passing.ts";
import { type Customers, gatewayOf, type Owner, priceIn } from "./People.ts";
import { readIn, type Tables } from "./Reading.ts";

type NewService = Omit<typeof tables.services.$inferInsert, "password"> & {
  readonly id: ServiceId;
  readonly nextInvoice: CalendarDate.CalendarDate | null;
};
type NewDomain = typeof tables.domains.$inferInsert & { readonly id: DomainId };

type Product = Result.Result.Success<ReturnType<Catalog["product"]>>;

/** A service, as far as what belongs to it has to know. */
export type Held = Pick<
  typeof tables.services.$inferSelect,
  "anchorDay" | "customerId" | "cycle" | "domain" | "id" | "nextInvoice" | "parentId" | "status"
>;

/** A domain, as far as the lines of invoices have to know. */
export type Registered = Pick<
  typeof tables.domains.$inferSelect,
  "customerId" | "id" | "nextInvoice" | "status" | "years"
>;

/** Says since when nobody has paid for something, if none of the unpaid invoices that come is for it. */
const unbilledIn = (files: Tables, column: "domain" | "service", today: CalendarDate.CalendarDate) => {
  const unpaid = new Set(
    Array.filterMap(readIn(files.invoices), ({ id, status }) =>
      status === "unpaid" ? Result.succeed(id) : Result.failVoid,
    ),
  );
  const billed = new Set(
    Array.flatMap(readIn(files.lines), (line) => (unpaid.has(line.invoice) ? Array.fromNullishOr(line[column]) : [])),
  );
  return (id: string, since: CalendarDate.CalendarDate | null): ReadonlyArray<ImportRemark> =>
    since === null || billed.has(id) || !CalendarDate.isBefore(since, today) ? [] : [{ _tag: "Unbilled", since }];
};

const isOwn = (owner: Owner) => (thing: { readonly customerId: string }) => thing.customerId === owner.id;

/** Finds something that has to belong to a customer. */
export const ofOwner =
  <A extends { readonly customerId: string }>(
    owner: Owner,
    kind: "domains" | "services",
    find: (id: string) => Result.Result<A, ImportFault>,
  ) =>
  (id: string): Result.Result<A, ImportFault> =>
    Result.filterOrFail(find(id), isOwn(owner), () => ({ _tag: "OfAnother", kind, id }));

/** The services. Add-ons come after what they are for, as they come and go with it. */
export const services = Effect.fn("Holdings.services")(function* (
  ground: Ground,
  files: Tables,
  owners: Customers,
  affiliates: Affiliates,
  { asked, chosen, goods }: Brought,
) {
  const { settings, today } = yield* Office;
  const { catalog, taken } = ground;
  const unbilled = unbilledIn(files, "service", today);
  const rows = readIn(files.services);
  type Service = (typeof rows)[number];

  // An account at a panel is one customer's, whatever they have in it.
  const accountOf = ({ server = "", status, username = "" }: Service) =>
    username === "" || !isOpenService(status)
      ? null
      : Result.match(catalog.server(server), {
          onFailure: () => null,
          onSuccess: ({ id }) => pair(id, username),
        });
  const users = Array.groupBy(
    Array.flatMap(taken.accounts, ({ customerId, serverId, username }) =>
      serverId === null ? [] : [{ customerId, account: pair(serverId, username) }],
    ),
    ({ account }) => account,
  );
  const firstUsers = new Map(
    Array.flatMap(Array.reverse(rows), (row) => {
      const account = accountOf(row);
      return account === null ? [] : [[account, row.customer] as const];
    }),
  );

  /** A product by what the files call it, or else by a name that it has here. */
  const productOf = (text: string): Result.Result<Product, ImportFault> =>
    Result.match(goods.find(text), {
      onFailure: (fault) => (fault._tag === "NoRecord" ? catalog.product(text) : Result.fail(fault)),
      onSuccess: (id) => Result.fromNullishOr(catalog.products.get(id), () => ({ _tag: "Gone", id: text })),
    });

  const judge =
    (parentOf: (id: string) => Result.Result<Held, ImportFault>) =>
    (record: Service, { recordId, row }: Candidate<"services">) => {
      const line = judging("services", row.line);
      const { given, may, must, problem } = line;
      const { cycle, registeredOn, status, username = "" } = record;
      const isRecurring = Cycle.isRecurring(cycle);
      const account = accountOf(record);
      const gateway = gatewayOf(ground, record.gateway);
      return Result.gen(function* () {
        // What nobody here knows is told at once, also of a line whose customer is rejected.
        const { affiliateId, owner, product, server } = yield* all({
          owner: must("customer", owners.find(record.customer)),
          product: may("product", record.product, productOf),
          server: may("server", record.server, catalog.server),
          affiliateId: may("affiliate", record.affiliate, affiliates.find),
        });
        const price = priceIn(line, owner.decimals);
        const found = yield* all({
          parent: may("parent", record.parent, ofOwner(owner, "services", parentOf)),
          // What is none of the products has a name of its own instead.
          name: record.product === undefined ? given("product", record.name) : Result.succeed(null),
          recurring: isRecurring
            ? Result.flatMap(given("recurringAmount", record.recurringAmount), (text) => price("recurringAmount", text))
            : Result.succeed(Amount.zero),
          first: price("firstAmount", record.firstAmount ?? record.recurringAmount),
          paidUntil: isRecurring
            ? isBilledService(status)
              ? given("paidUntil", record.paidUntil)
              : Result.succeed(record.paidUntil ?? record.endedOn ?? registeredOn)
            : Result.succeed(null),
          isFree: unless(
            account !== null &&
              (firstUsers.get(account) !== record.customer ||
                Array.some(
                  Option.getOrElse(Record.get(users, account), () => []),
                  ({ customerId }) => customerId !== owner.id,
                )),
            () => problem("username", { _tag: "Taken", value: username }),
          ),
          choices: chosen.chosen(record.id, product?.id ?? null),
          filled: asked.filled(
            "services",
            record.id,
            ({ productId }) => productId !== null && productId === product?.id,
          ),
        });
        const { name, paidUntil, parent } = found;
        yield* all({
          depth: unless(parent !== null && parent.parentId !== null, () =>
            problem("parent", { _tag: "Rule", rule: "services_depth" }),
          ),
          panel: unless(
            product !== null && product.module !== null && server !== null && server.module !== product.module,
            () => problem("server", { _tag: "Rule", rule: "services_panel" }),
          ),
        });
        // What has passed meanwhile ends with the next daily work.
        const ending =
          record.endsOn === undefined || !isLiveService(status)
            ? null
            : { endsOn: CalendarDate.max(record.endsOn, today), reason: record.endsFor ?? "" };
        const suspension: Suspension | null =
          status !== "suspended"
            ? null
            : record.suspendedFor === undefined
              ? { _tag: "Overdue" }
              : { _tag: "Staff", note: record.suspendedFor };
        const service = {
          id: ServiceId.make(recordId),
          customerId: owner.id,
          parentId: parent?.id ?? null,
          productId: product?.id ?? null,
          custom:
            product === null && name !== null
              ? { name: { [settings.language]: name }, taxable: record.taxed ?? true, taxClassId: null }
              : null,
          quantity: record.quantity ?? 1,
          serverId: server?.id ?? null,
          status,
          domain: parent === null ? (record.domain ?? null) : parent.domain,
          username,
          ip: record.ip ?? "",
          cycle,
          firstAmount: found.first,
          recurringAmount: agree(found.recurring),
          anchorDay:
            paidUntil === null
              ? CalendarDate.dayOfMonth(registeredOn)
              : Cycle.anchorFrom(paidUntil, CalendarDate.dayOfMonth(registeredOn)),
          registeredOn,
          nextDue: paidUntil,
          nextInvoice: paidUntil,
          terminatedOn: isOpenService(status) ? null : (record.endedOn ?? null),
          suspension,
          overdueExempt: record.overdueExempt ?? false,
          subscription: record.subscription ?? "",
          gateway: gateway.value,
          choices: found.choices,
          notes: record.notes ?? "",
          createdAt: noonOf(registeredOn),
        } satisfies NewService;
        return {
          value: {
            service,
            password: record.password,
            filled: found.filled,
            ending,
            referral:
              affiliateId === null
                ? null
                : {
                    affiliateId,
                    serviceId: service.id,
                    renews: paidUntil === null || CalendarDate.isBefore(registeredOn, paidUntil),
                    createdAt: service.createdAt,
                  },
          },
          remarks: [
            ...gateway.remarks,
            ...unbilled(record.id, isBilledService(status) ? paidUntil : null),
            ...(record.endsOn !== undefined && ending === null ? [{ _tag: "LeftOut" as const, column: "endsOn" }] : []),
          ],
        };
      });
    };

  const parts = [chosen.choices, asked.parts.services];
  const given = yield* candidates(ground, "services", files.services, ({ registeredOn }) => registeredOn, parts);
  const isAddon = ({ row }: (typeof given)[number]) => row.cells["parent"] !== undefined;
  const addons = Array.filter(given, isAddon);
  const addonIds = new Set(Array.map(addons, ({ id }) => id));
  const ofHere = ({ recordId }: Origin): Held | undefined => ground.services.get(recordId);
  const alone = pass(
    "services",
    Array.filter(given, (candidate) => !isAddon(candidate)),
    judge((id) => Result.fail({ _tag: "NoRecord", kind: "services", id })),
  );
  const parents = finder(ground, "services", alone, Struct.get("service"), ofHere);
  const below = pass(
    "services",
    addons,
    judge((id) => (addonIds.has(id) ? Result.fail({ _tag: "Rule", rule: "services_depth" }) : parents(id))),
  );
  const passed = both(alone, below);
  const lost = withoutWhole("services", cameBefore(ground, "services"), files.services, parts);
  return {
    ...passed,
    entries: [...passed.entries, ...lost],
    find: finder(ground, "services", passed, Struct.get("service"), ofHere),
  };
});
export type Services = Effect.Success<ReturnType<typeof services>>;

/** The domains. Each is for its customer, as nothing in the files says whom the registry has. */
export const domains = Effect.fn("Holdings.domains")(function* (ground: Ground, files: Tables, owners: Customers) {
  const { today } = yield* Office;
  const { catalog, taken } = ground;
  const unbilled = unbilledIn(files, "domain", today);
  const isOpen = Schema.is(OpenDomainStatus);
  const isTaken = new Set(Array.map(taken.domains, ({ name }) => name));
  const isRepeated = repeats(readIn(files.domains), ({ name, status }) => (isOpen(status) ? name : null));
  const given = yield* candidates(ground, "domains", files.domains, ({ registeredOn }) => registeredOn);
  const passed = pass("domains", given, (record, { recordId, row }) => {
    const line = judging("domains", row.line);
    const { may, must, problem } = line;
    const { name, registeredOn, status } = record;
    const gateway = gatewayOf(ground, record.gateway);
    const nothing = (): ImportFault => ({ _tag: "Unassigned", value: name });
    return Result.gen(function* () {
      const { owner, registrar } = yield* all({
        owner: must("customer", owners.find(record.customer)),
        extension: must("name", Result.flatMap(Result.fromOption(extensionOf(name), nothing), catalog.extension)),
        registrar: may("registrar", record.registrar, catalog.registrar),
      });
      const price = priceIn(line, owner.decimals);
      const found = yield* all({
        registrant: must(
          "customer",
          Result.fromOption(registrantOf(owner), () => ({ _tag: "NoRegistrant" })),
        ),
        recurring: price("recurringAmount", record.recurringAmount),
        first: price("firstAmount", record.firstAmount ?? record.recurringAmount),
        paidUntil: isLiveDomain(status)
          ? line.given("paidUntil", record.paidUntil ?? record.expiresOn)
          : Result.succeed(record.paidUntil ?? record.expiresOn ?? registeredOn),
        isOnce: unless(isRepeated(record), () => problem("name", { _tag: "Twice", value: name })),
        isFree: unless(isOpen(status) && isTaken.has(name), () => problem("name", { _tag: "Taken", value: name })),
      });
      const domain = {
        id: DomainId.make(recordId),
        customerId: owner.id,
        name,
        registrar,
        kind: "register",
        status,
        years: record.years ?? 1,
        firstAmount: found.first,
        recurringAmount: agree(found.recurring),
        registeredOn,
        expiresOn: record.expiresOn ?? null,
        endedOn: isOpen(status) ? null : (record.endedOn ?? null),
        nextDue: found.paidUntil,
        nextInvoice: found.paidUntil,
        autoRenew: record.autoRenew ?? true,
        gateway: gateway.value,
        registrant: found.registrant,
        nameservers: record.nameservers ?? [],
        language: likelyLanguage(name, owner.language),
        notes: record.notes ?? "",
        createdAt: noonOf(registeredOn),
      } satisfies NewDomain;
      return {
        // What is over has nothing besides.
        value: { domain, extras: isLiveDomain(status) ? Array.dedupe(record.extras ?? []) : [] },
        remarks: [...gateway.remarks, ...unbilled(record.id, isLiveDomain(status) ? found.paidUntil : null)],
      };
    });
  });
  return {
    ...passed,
    find: finder(
      ground,
      "domains",
      passed,
      ({ domain }): Registered => domain,
      ({ recordId }) => ground.domains.get(recordId),
    ),
  };
});
export type Domains = Effect.Success<ReturnType<typeof domains>>;

/** The customer as whoever their domains are for, if they say all that a registry has to be told. */
const registrantOf = (owner: Owner): Option.Option<PlacedRegistrant> =>
  Option.map(ownRegistrant(owner), (registrant) => ({ ...registrant, address: located(registrant.address) }));
