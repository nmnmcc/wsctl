/** The records of services: what paying, cancelling and editing them changes. The panels are spoken to by jobs. */
import { and, eq, getColumns, gt, inArray, type SQL, sql } from "drizzle-orm";
import { Array, Effect, Function, HashSet, Option, Predicate, Record, Result, Schema, String, Struct } from "effect";

import { ServiceAction } from "#domain/Activity";
import type * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { Choices } from "#domain/Choice";
import type { Answers, FieldKey } from "#domain/CustomFields";
import * as Cycle from "#domain/Cycle";
import type { CustomerId, ServiceId } from "#domain/Ids";
import type { NewLicenseKey } from "#domain/Licenses";
import type { UsageLimit } from "#domain/Metering";
import { MachineAction } from "#domain/Modules";
import type { Money } from "#domain/Money";
import * as Proration from "#domain/Proration";
import { isFull } from "#domain/Servers";
import {
  Billing,
  isWebsite,
  Item,
  type Leniency,
  type ServiceEdit,
  type ServiceEntry,
  type ServicePlaces,
  type ServiceView,
  type StaffServiceView,
  type Usage,
} from "#domain/Services";
import type { Settings } from "#domain/Settings";
import {
  isBilledService,
  isLiveService,
  isOpenService,
  isRunningService,
  LiveServiceStatus,
  OpenDomainStatus,
  OpenServiceStatus,
  RunningServiceStatus,
  ServiceField,
  type ServiceStatus,
  type Setup,
} from "#domain/Vocabulary";

import * as AwaitedChanges from "./AwaitedChanges.ts";
import * as CustomFields from "./CustomFields.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { given } from "./database/Search.ts";
import * as Described from "./Described.ts";
import * as Failures from "./Failures.ts";
import * as IncludedDomains from "./IncludedDomains.ts";
import * as Invoices from "./Invoices.ts";
import * as IpRanges from "./IpRanges.ts";
import { provision } from "./Jobs.ts";
import { balanceOf, refuse } from "./Ledger.ts";
import * as Licenses from "./Licenses.ts";
import * as Metering from "./Metering.ts";
import {
  Account,
  accountMoney,
  accountWording,
  asked,
  auditAccount,
  first,
  known,
  Office,
  officeWording,
  withAccount,
} from "./Operation.ts";
import * as OwnNameservers from "./OwnNameservers.ts";
import * as PanelChoices from "./PanelChoices.ts";
import { accountsAt, othersIn, room } from "./PanelPackages.ts";
import * as Payments from "./Payments.ts";
import * as PlannedChanges from "./PlannedChanges.ts";
import { type Coming, follow, plannedView, withPlanned } from "./PlannedPrices.ts";
import { panelOf } from "./plugins/Registry.ts";
import * as Reach from "./Reach.ts";
import {
  invoiceName,
  itemName,
  itemTaxable,
  ofInvoice,
  ofOrder,
  ofPayer,
  ofProduct,
  ofService,
  payerFrom,
  serviceName,
} from "./Reference.ts";
import * as RelocationRecords from "./RelocationRecords.ts";
import { Vault } from "./security/Vault.ts";
import { otherHolder } from "./SharedAccounts.ts";
import * as SshKeys from "./SshKeys.ts";
import * as Stock from "./Stock.ts";
import * as Taxes from "./Taxes.ts";
import * as WithdrawalRights from "./WithdrawalRights.ts";

export type Service = typeof tables.services.$inferSelect;

const find = (id: ServiceId, among: (service: typeof tables.services) => SQL | undefined) =>
  Effect.gen(function* () {
    const { read } = yield* Database;
    const { customer } = yield* Account;
    return yield* read.query.services.findFirst({
      where: { id, customerId: customer.id, RAW: (service) => given(among(service)) },
    });
  });

/** A service of the account that whoever acts names, if they get to it. */
export const serviceOf = (id: ServiceId) => Effect.flatMap(Reach.ofServices, (isReached) => asked(find(id, isReached)));

/** A service of the account that another record refers to. */
export const serviceFrom = (id: ServiceId) => known(find(id, Function.constUndefined));

/** A service and whose it is, for whoever knows only its ID. */
export const subjectOf = Effect.fn("Services.subjectOf")((id: ServiceId) =>
  Database.use(({ read }) =>
    asked(read.query.services.findFirst({ where: { id }, columns: { id: true, customerId: true } })),
  ),
);

/** Which of some services have ended, with nothing of them left at a panel. */
export const endedAmong = Effect.fn("Services.endedAmong")(function* (ids: ReadonlyArray<ServiceId>) {
  const { read } = yield* Database;
  const ended = yield* read.query.services.findMany({
    where: { id: { in: [...ids] }, status: { notIn: [...OpenServiceStatus.literals] }, keptUntil: { isNull: true } },
    columns: { id: true },
  });
  return Array.map(ended, Struct.get("id"));
});

/** Runs an effect on the locked account of the customer whose service it is. */
export const withOwnerOf =
  (id: ServiceId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(subjectOf(id), ({ customerId }) => withAccount(customerId)(effect));

/** A service as the log refers to it: by its domain, or else by its product. */
export const reference = Effect.fn("Services.reference")(function* (service: Service) {
  const { custom, domain, id: serviceId, parentId } = service;
  // An add-on has the domain of its service, which would say nothing about it.
  if (Predicate.isNotNull(domain) && Predicate.isNull(parentId)) return { serviceId, service: domain };
  const { translate } = yield* officeWording;
  return { serviceId, service: translate(itemName({ custom, product: (yield* productOf(service)) ?? null })) };
});

/** The product that a service is, if it is one. */
export const productOf = Effect.fn("Services.productOf")(function* ({ productId }: Pick<Service, "productId">) {
  const { read } = yield* Database;
  return Predicate.isNull(productId)
    ? undefined
    : yield* known(read.query.products.findFirst({ where: { id: productId } }));
});

/** Whether nothing but the staff does something for a service of this product. What is not in the catalogue is theirs. */
export const isWorkOfStaff = (
  product: Pick<typeof tables.products.$inferSelect, "module" | "needsNothing"> | null | undefined,
): boolean => Predicate.isNullish(product) || (Predicate.isNull(product.module) && !product.needsNothing);

const setUpBy = { columns: { feature: true, module: true, needsNothing: true } } as const;

/** Whether the staff set a service up, be it that it has no panel or that the service has none that it adds something to. */
export const isByHand = Effect.fn("Services.isByHand")(function* (id: ServiceId) {
  const { read } = yield* Database;
  const { parent, product } = yield* known(
    read.query.services.findFirst({
      columns: {},
      with: { product: setUpBy, parent: { columns: {}, with: { product: setUpBy } } },
      where: { id },
    }),
  );
  return isWorkOfStaff(Predicate.isNotNullish(product?.feature) && parent !== null ? parent.product : product);
});

/** The add-ons of a service that have not ended. */
export const addonsOf = Effect.fn("Services.addonsOf")(function* (id: ServiceId) {
  const { read } = yield* Database;
  return yield* read.query.services.findMany({
    where: { parentId: id, status: { in: [...OpenServiceStatus.literals] } },
    orderBy: { id: "asc" },
  });
});

const earliest = (days: ReadonlyArray<CalendarDate.CalendarDate | null>) => {
  const set = Array.filter(days, Predicate.isNotNull);
  return Array.isReadonlyArrayNonEmpty(set) ? Array.reduce(set, set[0], CalendarDate.min) : null;
};

/** The day on which a service ends by itself. An add-on does not outlive its service. */
export const agreedEndOf = Effect.fnUntraced(function* ({ endsOn, parentId }: Pick<Service, "endsOn" | "parentId">) {
  return Predicate.isNull(parentId) ? endsOn : earliest([endsOn, (yield* serviceFrom(parentId)).endsOn]);
});

/** Until when a service ends so soon that its customer is reminded of it, or nothing if they never are. */
export const reminding = Effect.map(Office, ({ settings, today }) =>
  Predicate.isNull(settings.remindLastDay) ? null : CalendarDate.addDays(today, settings.remindLastDay),
);

/** The days of a service that lasts only so many of them. Who gets it for less than a reminder needs is told now, and not again. */
export const lasting = Effect.fnUntraced(function* (from: CalendarDate.CalendarDate, days: number | null) {
  if (Predicate.isNull(days)) return { endsOn: null };
  const endsOn = CalendarDate.addDays(from, days);
  const until = yield* reminding;
  return { endsOn, remindedOf: Predicate.isNotNull(until) && endsOn <= until ? endsOn : null };
});

/** The day on which a service ends, by itself or because that was asked for. */
export const lastDayOf = Effect.fnUntraced(function* (service: Pick<Service, "endsOn" | "id" | "parentId">) {
  const { read } = yield* Database;
  const { id, parentId } = service;
  const requests = yield* read.query.cancelRequests.findMany({
    where: { serviceId: { in: Predicate.isNull(parentId) ? [id] : [id, parentId] }, done: false },
    columns: { endsOn: true },
  });
  return earliest([yield* agreedEndOf(service), ...Array.map(requests, Struct.get("endsOn"))]);
});

/** Whether a service is suspended for a debt, and not for what staff decided. */
export const isSuspendedOverdue = ({ status, suspension }: Pick<Service, "status" | "suspension">): boolean =>
  status === "suspended" && suspension?._tag === "Overdue";

const states: Readonly<Record<ServiceAction, ReadonlyArray<ServiceStatus>>> = {
  create: ["pending"],
  suspend: LiveServiceStatus.literals,
  unsuspend: ["suspended"],
  terminate: [...OpenServiceStatus.literals, "cancelled", "fraud"],
  change: LiveServiceStatus.literals,
  password: RunningServiceStatus.literals,
  login: RunningServiceStatus.literals,
  changeUser: LiveServiceStatus.literals,
  start: RunningServiceStatus.literals,
  shutdown: RunningServiceStatus.literals,
  reboot: RunningServiceStatus.literals,
  // A machine that somebody has broken into is made anew before its service goes on.
  reinstall: LiveServiceStatus.literals,
};

/** What nobody does as long as the user of the account is that of another customer. */
const asUser: ReadonlyArray<ServiceAction> = ["login", "password"];

/**
 * Whether an action makes sense for a service as it is now. While the account of one that has ended is kept, staff can
 * delete it or have the service go on.
 */
export const isPossible = (
  action: ServiceAction,
  { awaitsUser, keptUntil, status }: Pick<Service, "awaitsUser" | "keptUntil" | "status">,
): boolean => {
  if (action === "changeUser" ? !awaitsUser : awaitsUser && Array.contains(asUser, action)) return false;
  return (
    Array.contains(states[action], status) ||
    (Predicate.isNotNull(keptUntil) && (action === "terminate" || action === "unsuspend" || action === "changeUser"))
  );
};

const isOfState = Schema.is(ServiceAction.pick(["create", "suspend", "unsuspend", "terminate"]));
const isMachineAction = Schema.is(MachineAction);

export type Values = Partial<typeof tables.services.$inferInsert>;

/** What the record of a service says of its suspension once it is not suspended. */
export const notSuspended = {
  suspension: null,
  suspendedOn: null,
  suspensionRemark: "",
  resumesOn: null,
  billingPausedOn: null,
} satisfies Values;

/** What the record of a service says of its end once it goes on, or is to be set up again. Its account is deleted no more. */
const notEnded = { terminatedOn: null, keptUntil: null } satisfies Values;

/** The periods of a service that nobody was invoiced for yet. It is billed until it has run them all, or until its last day. */
export const comingOf = Effect.fnUntraced(function* (service: Service) {
  const { anchorDay, completesOn, cycle, nextInvoice } = service;
  return {
    start: nextInvoice,
    next: (start) => (Cycle.isRecurring(cycle) ? Cycle.next(cycle, start, anchorDay) : Option.none()),
    limits: [completesOn, yield* lastDayOf(service)],
  } satisfies Coming;
});

/** Has the new price that is planned for a service begin with the first period that costs it, after its days have changed. */
const followPrice = Effect.fnUntraced(function* (id: ServiceId) {
  const service = yield* serviceFrom(id);
  yield* follow({ serviceId: id }, service, yield* comingOf(service));
});

/** Moves all days of a service on by so many, or back. That up to which it is paid for can be told apart from the others. */
const shift = Effect.fnUntraced(function* (
  { completesOn, id, nextDue, nextInvoice }: Service,
  days: number,
  /** For how many days that one moves. */
  { paid = days }: { readonly paid?: number } = {},
) {
  const writer = yield* Writer;
  if (Predicate.isNull(nextDue)) return;
  const due = CalendarDate.addDays(nextDue, paid);
  const { cancelRequests } = tables;
  // What was to end with the time that is paid for still does.
  yield* writer
    .update(cancelRequests)
    .set({ endsOn: due })
    .where(and(eq(cancelRequests.serviceId, id), eq(cancelRequests.done, false), eq(cancelRequests.endsOn, nextDue)));
  yield* PlannedChanges.delay(id, days);
  yield* writer
    .update(tables.services)
    .set({
      nextDue: due,
      nextInvoice: nextInvoice === null ? null : CalendarDate.addDays(nextInvoice, days),
      completesOn: completesOn === null ? null : CalendarDate.addDays(completesOn, days),
      anchorDay: CalendarDate.dayOfMonth(due),
    })
    .where(eq(tables.services.id, id));
  yield* followPrice(id);
});

/** Puts the time of a service off by the days since it stood still, until today or an earlier day. */
const postpone = Effect.fnUntraced(function* (
  service: Service,
  since: CalendarDate.CalendarDate,
  until: CalendarDate.CalendarDate | null = null,
) {
  const { today } = yield* Office;
  const from = CalendarDate.max(since, service.registeredOn);
  const days = CalendarDate.daysUntil(from, CalendarDate.min(until ?? today, today));
  if (days > 0) yield* shift(service, days);
});

/** Whether nobody has paid yet for the first time of a service, which its invoice counts from the day of the order. */
const isUnpaidYet = ({ nextDue, registeredOn }: Pick<Service, "nextDue" | "registeredOn">): boolean =>
  nextDue === registeredOn;

/**
 * Has the time of a service begin so many days later, or earlier again, as its order waits. As long as nobody has paid
 * for it, the day up to which it is paid for stays what its invoice begins with.
 */
export const delay = Effect.fn("Services.delay")(function* (id: ServiceId, days: number) {
  const service = yield* serviceFrom(id);
  yield* shift(service, days, isUnpaidYet(service) ? { paid: 0 } : {});
});

/**
 * Moves all days of a service and its add-ons on by as long as its time stood still. An add-on and its service can both
 * stand still. What they share of that counts once, when the last of the two goes on.
 */
const resumeTime = Effect.fnUntraced(function* (service: Service, since: CalendarDate.CalendarDate) {
  const parent = Predicate.isNull(service.parentId) ? null : yield* serviceFrom(service.parentId);
  yield* postpone(service, since, parent?.billingPausedOn ?? null);
  yield* Effect.forEach(yield* addonsOf(service.id), (addon) => postpone(addon, since, addon.billingPausedOn), {
    discard: true,
  });
});

export const update = Effect.fnUntraced(function* (id: ServiceId, values: Values) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const { services } = tables;
  const isMetered = "productId" in values || "quantity" in values || "status" in values;
  const before = isMetered ? yield* known(first(writer.select().from(services).where(eq(services.id, id)))) : undefined;
  const ofSuspension =
    values.status === undefined
      ? {}
      : values.status === "suspended"
        ? { suspendedOn: sql`coalesce(${services.suspendedOn}, ${today}::date)` }
        : notSuspended;
  const ofEnd = values.status !== undefined && isOpenService(values.status) ? notEnded : {};
  const isFirst = values.status !== undefined && isLiveService(values.status) && before?.begunOn === null;
  // A package that was chosen in place of that of one product says nothing of another.
  const ofPlan = values.productId === undefined || values.productId === before?.productId ? {} : { packageName: null };
  const next = { ...ofPlan, ...values, ...ofSuspension, ...ofEnd, ...(isFirst ? { begunOn: today } : {}) };
  // Its time goes on from where it stood still.
  const pausedOn = next.billingPausedOn === null ? (before?.billingPausedOn ?? null) : null;
  const goesOn = values.status === undefined || isLiveService(values.status);
  if (before !== undefined && pausedOn !== null && goesOn) yield* resumeTime(before, pausedOn);
  const { serverId, status } = yield* known(
    first(writer.update(services).set(next).where(eq(services.id, id)).returning()),
  );
  if (values.nextDue !== undefined && serverId !== null && isLiveService(status)) yield* provision(id, "paidUntil");
  // A link shows the password that it was sent for, and no later one.
  if ("password" in values) yield* writer.delete(tables.passwordLinks).where(eq(tables.passwordLinks.serviceId, id));
  if (values.productId !== undefined) yield* CustomFields.moveTo(id, values.productId);
  if (values.productId !== undefined || values.status !== undefined) yield* Licenses.provide(eq(services.id, id));
  if (values.status !== undefined && values.status !== "pending") yield* Failures.settleSetup([id]);
  // No renewal comes any more that could bring another plan.
  if (!goesOn || values.nextInvoice === null) yield* PlannedChanges.giveUp(id);
  if (before !== undefined) yield* Metering.follow(id, before);
});

type Dates = Pick<Service, "completesOn" | "endsOn" | "nextDue">;

/** Whether nothing more is to be paid for a service, which goes on running. */
const isPaidInFull = ({ completesOn, nextDue }: Pick<Dates, "completesOn" | "nextDue">): boolean =>
  Predicate.isNotNull(completesOn) && Predicate.isNotNull(nextDue) && nextDue >= completesOn;

/** Until when a service is paid for. Nothing if it is not paid for by the term, or if no term is left to pay for. */
export const paidUntil = (service: Pick<Dates, "completesOn" | "nextDue">): CalendarDate.CalendarDate | null =>
  isPaidInFull(service) ? null : service.nextDue;

/** The state of a service that runs. */
export const runningStatus = (service: Pick<Dates, "completesOn" | "nextDue">) =>
  isPaidInFull(service) ? ("completed" as const) : ("active" as const);

/**
 * Lifts the suspension of a service, and of the one that it is an add-on for,
 * if they were suspended for a debt. Whether they owe nothing any more is
 * looked at when the panel is asked.
 */
const release = Effect.fnUntraced(function* (service: Service) {
  const { settings } = yield* Office;
  if (!settings.unsuspendWhenPaid) return;
  const parents = Predicate.isNull(service.parentId) ? [] : [yield* serviceFrom(service.parentId)];
  yield* Effect.forEach(
    Array.filter([service, ...parents], isSuspendedOverdue),
    ({ id }) => provision(id, "unsuspendPaid"),
    { discard: true },
  );
});

/** Has services run again that were suspended for lines alone which nobody has to pay any more. */
export const relieve = Effect.fn("Services.relieve")(function* (lines: ReadonlyArray<Invoices.Item>) {
  const { read } = yield* Database;
  const named = <A>(of: (line: Invoices.Item) => A | null) =>
    Array.filterMap(lines, (line) => Result.fromNullishOr(of(line), () => undefined));
  const found = yield* read.query.services.findMany({
    where: {
      OR: [
        { id: { in: named(({ serviceId }) => serviceId) } },
        { upgrades: { id: { in: named(({ upgradeId }) => upgradeId) } } },
        { meters: { id: { in: named(({ meterId }) => meterId) } } },
      ],
    },
  });
  yield* Effect.forEach(found, release, { discard: true });
});

/** Gives a service the time that is paid for. Answers whether that reaches until today, which it does if it has no time. */
const giveTime = Effect.fnUntraced(function* (service: Service) {
  const { read } = yield* Database;
  const { anchorDay, completesOn, id, nextDue, nextInvoice, orderId, status } = service;
  const { today } = yield* Office;
  if (Predicate.isNull(nextDue) || Predicate.isNull(nextInvoice)) return true;
  const lines = yield* read.query.invoiceItems.findMany({
    where: { serviceId: id, kind: "service", ...Invoices.settled },
  });
  const waited = isUnpaidYet(service) ? yield* WithdrawalRights.waitedOf(orderId) : 0;
  const days = Invoices.advanceLate({ nextDue, nextInvoice }, lines, waited);
  // What it becomes with a renewal is paid for as often as that says.
  const isCompleted = isPaidInFull({ completesOn, nextDue: days.nextDue }) && !(yield* PlannedChanges.isComing(id));
  yield* update(id, {
    ...days,
    anchorDay: Cycle.anchorFrom(days.nextDue, anchorDay),
    ...(isCompleted && status === "active" ? { status: "completed" } : {}),
  });
  return isCompleted || !CalendarDate.isBefore(days.nextDue, today);
});

/** Has a service set up that waited for something, unless its order still waits for more than that. */
const beginAfter = Effect.fnUntraced(function* (id: ServiceId, awaited: Setup) {
  const service = yield* serviceFrom(id);
  const product = yield* productOf(service);
  if (
    service.status === "pending" &&
    (service.setup ?? product?.setup) === awaited &&
    !(yield* WithdrawalRights.isWaiting(service.orderId))
  ) {
    yield* provision(id, "create");
  }
});

/** Has a service set up that waits for nothing but its order. */
export const begin = (id: ServiceId) => beginAfter(id, "order");
/** Has a service set up that waits for its payment, once that has come. */
export const beginPaid = (id: ServiceId) => beginAfter(id, "payment");

/** Gives a service the time that is paid for, and sets it up or lifts its suspension if that waited for the money. */
export const paid = Effect.fn("Services.paid")(function* (id: ServiceId) {
  const service = yield* serviceFrom(id);
  if (yield* giveTime(service)) yield* release(service);
  yield* beginPaid(id);
});

/**
 * The lines about a service that are not paid yet, also on a draft: its own, those of its upgrades, with whether these
 * were made already, and those of what it has used.
 */
export const openLines = Effect.fn("Services.openLines")(function* (id: ServiceId) {
  const { read } = yield* Database;
  const { invoiceItems: items, invoices, upgrades } = tables;
  return yield* read
    .select({
      ...getColumns(items),
      ...Struct.pick(invoices, ["dueOn", "hold", "status"]),
      appliedOn: upgrades.appliedOn,
    })
    .from(items)
    .innerJoin(invoices, eq(invoices.id, items.invoiceId))
    .leftJoin(upgrades, eq(upgrades.id, items.upgradeId))
    .where(
      and(inArray(invoices.status, ["draft", "unpaid"]), eq(items.standing, "billed"), Invoices.linesFor(read, id)),
    );
});
type Open = Effect.Success<ReturnType<typeof openLines>>[number];

/** Those that the customer has to pay. */
export const unpaidLines = Effect.fnUntraced(function* (id: ServiceId) {
  return Array.filter(yield* openLines(id), ({ status }) => status === "unpaid");
});

/**
 * What was paid for the time of a service from a day on, by the lines that were paid for it or for changes of it: the part
 * of each that nobody has taken back and that is for these days.
 */
export const unusedLines = Effect.fn("Services.unusedLines")(function* (id: ServiceId, day: CalendarDate.CalendarDate) {
  const { read } = yield* Database;
  const { invoiceItems: items, invoices, upgrades } = tables;
  const isOf = [
    and(eq(items.serviceId, id), inArray(items.kind, ["service", "rest", "promo", "adjustment"])),
    inArray(items.upgradeId, read.select({ id: upgrades.id }).from(upgrades).where(eq(upgrades.serviceId, id))),
  ];
  const lines = yield* Effect.forEach(isOf, (condition) =>
    read
      .select({
        id: items.id,
        invoiceId: items.invoiceId,
        amount: sql<Amount.Amount>`${items.amount} - ${items.credited}`.mapWith(items.amount),
        start: items.periodStart,
        end: items.periodEnd,
      })
      .from(items)
      .innerJoin(invoices, eq(invoices.id, items.invoiceId))
      .where(and(eq(invoices.status, "paid"), eq(items.standing, "billed"), gt(items.periodEnd, day), condition)),
  );
  return Array.flatMap(Array.flatten(lines), ({ amount, end, start, ...line }) =>
    Predicate.isNull(start) || Predicate.isNull(end)
      ? []
      : [{ ...line, amount: Proration.since(amount, { start, end }, day) }],
  );
});

/** Whether a line is for a change that the service has already. */
export const isMade = ({ appliedOn }: Pick<Open, "appliedOn">): boolean => Predicate.isNotNull(appliedOn);

/**
 * Since when a line of an unpaid invoice is late, if the service has what it is
 * for. That is late when its invoice is. The time of a service is not late
 * before the day up to which it is paid either.
 */
export const lateSince = (
  { nextDue }: Pick<Service, "nextDue">,
  { appliedOn, dueOn, kind }: Pick<Open, "appliedOn" | "dueOn" | "kind">,
): CalendarDate.CalendarDate | null =>
  kind === "service"
    ? CalendarDate.max(nextDue ?? dueOn, dueOn)
    : kind === "usage" || kind === "rest" || isMade({ appliedOn })
      ? dueOn
      : null;

/** Takes back the time that lines were to pay for. What is paid for once has none, and is owed for with its invoice. */
export const retract = Effect.fn("Services.retract")(function* (id: ServiceId, lines: ReadonlyArray<Invoices.Item>) {
  const { completesOn, nextDue, status } = yield* serviceFrom(id);
  if (Predicate.isNull(nextDue)) return;
  const dates = { completesOn, nextDue: Invoices.resumeAt(nextDue, lines) };
  yield* update(id, { ...dates, ...(isRunningService(status) ? { status: runningStatus(dates) } : {}) });
});

/** Has a service billed again from the first day of the lines that were withdrawn. */
export const rebill = Effect.fnUntraced(function* (
  { id, nextInvoice }: Pick<Service, "id" | "nextInvoice">,
  lines: ReadonlyArray<Invoices.Item>,
) {
  if (Predicate.isNull(nextInvoice)) return;
  const day = Invoices.resumeAt(nextInvoice, lines);
  yield* update(id, { nextInvoice: day });
  yield* PlannedChanges.bring(id, day, day);
});

/** What nobody has to pay any more for a service that ends. What it has used is owed for in any case. */
export const waivedLines = Effect.fn("Services.waivedLines")(function* (id: ServiceId) {
  return Array.filter(yield* openLines(id), ({ kind }) => kind !== "usage");
});

/**
 * Takes what is unpaid for each of some services off the invoices, all at once, so that none of them gets more than one
 * credit note. Should a service be billed again, that resumes where it stopped.
 */
const withdrawFor = Effect.fnUntraced(function* <E, R>(
  services: ReadonlyArray<Service>,
  linesOf: (service: Service) => Effect.Effect<ReadonlyArray<Invoices.Item>, E, R>,
  reason: string,
) {
  const unpaid = yield* Effect.forEach(services, (service) =>
    Effect.map(linesOf(service), (lines) => ({ service, lines })),
  );
  yield* Invoices.unbill(Array.flatMap(unpaid, Struct.get("lines")), reason);
  yield* Effect.forEach(
    unpaid,
    ({ lines, service }) =>
      rebill(
        service,
        Array.filter(lines, ({ kind }) => kind === "service"),
      ),
    { discard: true },
  );
});

/** Takes what is unpaid for services that end off their invoices. */
export const unbill = Effect.fn("Services.unbill")(function* (services: ReadonlyArray<Service>) {
  const { messages } = yield* accountWording;
  yield* withdrawFor(services, ({ id }) => waivedLines(id), messages.invoice.serviceEnds);
});

/** What nobody has paid for yet that was ordered: its first period, and what it costs to set up. */
export const isFirstPayment = (
  { kind, periodStart }: Invoices.Item,
  { registeredOn }: Pick<Service, "registeredOn">,
): boolean =>
  kind === "setup" ||
  kind === "rest" ||
  (kind === "service" && (Predicate.isNull(periodStart) || periodStart <= registeredOn));

/** Refuses to have the time of a service stand still of which nobody has paid for any. */
export const requirePaidOnce = Effect.fn("Services.requirePaidOnce")(function* (service: Service) {
  const owes = yield* Effect.forEach([service, ...(yield* addonsOf(service.id))], (each) =>
    Effect.map(
      openLines(each.id),
      Array.some((line) => isFirstPayment(line, each)),
    ),
  );
  return Array.some(owes, (isOwed) => isOwed) ? yield* refuse("first_invoice_unpaid") : undefined;
});

/**
 * Takes what is unpaid for the time of a service and its add-ons off its invoices, as that stands still from now on. It
 * is billed again once the time goes on. What was used, and changes that were made, are owed for in any case.
 */
export const pause = Effect.fn("Services.pause")(function* (service: Service) {
  const { messages } = yield* accountWording;
  yield* withdrawFor(
    [service, ...(yield* addonsOf(service.id))],
    ({ id }) =>
      Effect.map(
        openLines(id),
        Array.filter(({ serviceId }) => serviceId === id),
      ),
    messages.invoice.paused,
  );
});

/** Refuses a change of a service that is not running, about to end or not paid for. */
export const requireChangeable = Effect.fn("Services.requireChangeable")(function* (service: Service) {
  const { read } = yield* Database;
  if (!isRunningService(service.status)) return yield* refuse("service_not_active");
  const ids = [service.id, ...(Predicate.isNull(service.parentId) ? [] : [service.parentId])];
  const request = yield* read.query.cancelRequests.findFirst({ where: { serviceId: { in: ids }, done: false } });
  if (request !== undefined) return yield* refuse("cancel_requests_one_open");
  const open = yield* openLines(service.id);
  return Array.some(open, (line) => line.kind === "service" || line.kind === "rest" || isMade(line))
    ? yield* refuse("invoice_renewal_exists")
    : undefined;
});

/** The registration of the domain of a service, if its customer has that here too, or has ordered it. */
export const registrationOf = Effect.fnUntraced(function* ({
  customerId,
  domain,
}: Pick<Service, "customerId" | "domain">) {
  if (Predicate.isNull(domain)) return undefined;
  const { read } = yield* Database;
  // The database sees to it that no account has a name twice among those that go on.
  return yield* read.query.domains.findFirst({
    where: { customerId, name: domain, status: { in: [...OpenDomainStatus.literals] } },
    columns: { id: true, autoRenew: true },
  });
});

/** Decides what the use of a service may cost in a month. */
export const limitUsage = Effect.fn("Services.limitUsage")(function* (id: ServiceId, usageLimit: UsageLimit | null) {
  const service = yield* serviceOf(id);
  yield* Metering.setLimit(id, usageLimit);
  const limit = Predicate.isNull(usageLimit) ? null : yield* accountMoney(usageLimit.amount);
  yield* auditAccount({ _tag: "UsageLimitSet", ...(yield* reference(service)), limit });
});

/** Keeps what staff or another program say that a service uses. */
export const reportUsage = Effect.fn("Services.reportUsage")(function* (id: ServiceId, usage: Usage) {
  const service = yield* serviceOf(id);
  yield* Metering.report(id, usage);
  yield* auditAccount({ _tag: "UsageReported", ...(yield* reference(service)) });
});

/** How the record of a service says what it is. */
export const itemColumns = Item.match({
  Product: ({ productId }) => ({ productId, custom: null }),
  Custom: ({ custom }) => ({ productId: null, custom }),
});

/** How the record of a service says from which day on it is to be paid. */
export const dueOn = (day: CalendarDate.CalendarDate) => ({
  nextDue: day,
  nextInvoice: day,
  anchorDay: CalendarDate.dayOfMonth(day),
});

/** How the record of a service says how it is billed. */
export const billingColumns = Billing.match({
  Once: ({ cycle }) => ({
    cycle,
    priceGuaranteedUntil: null,
    nextDue: null,
    nextInvoice: null,
    completesOn: null,
  }),
  Recurring: ({ cycle, amount, guaranteedUntil, nextDue, completesOn }) => ({
    cycle,
    recurringAmount: amount,
    priceGuaranteedUntil: guaranteedUntil,
    completesOn,
    ...dueOn(nextDue),
  }),
});

/**
 * Takes off what is billed and not paid for the time after a service has ended
 * or is paid in full. A period that ends in between is billed again up to
 * there. What was ordered costs what it did when it was ordered.
 */
const withdrawSurplus = Effect.fnUntraced(function* (service: Service) {
  const { completesOn, registeredOn } = service;
  const endsOn = yield* lastDayOf(service);
  const surplus = Array.filter(
    yield* openLines(service.id),
    ({ kind, periodEnd, periodStart }) =>
      kind === "service" &&
      Predicate.isNotNull(periodStart) &&
      Predicate.isNotNull(periodEnd) &&
      periodStart > registeredOn &&
      ((Predicate.isNotNull(endsOn) && periodEnd > endsOn) ||
        (Predicate.isNotNull(completesOn) && periodStart >= completesOn)),
  );
  const { messages } = yield* accountWording;
  yield* Invoices.unbill(surplus, messages.invoice.serviceEnds);
  yield* rebill(service, surplus);
});

/** Makes the dates of a service that staff have edited agree with each other and with its state. */
export const reconcile = Effect.fn("Services.reconcile")(function* (
  old: Pick<Service, "id" | "status">,
  oldLastDay: CalendarDate.CalendarDate | null,
) {
  const { id } = old;
  const service = yield* serviceFrom(id);
  const { anchorDay, nextDue, nextInvoice } = service;
  const isDeclared = service.status === "completed" && old.status !== "completed";
  const completesOn = isDeclared && !isPaidInFull(service) ? nextDue : service.completesOn;
  // Where a period was cut short, the periods begin anew from that day if the service goes on.
  const isCut =
    Predicate.isNotNull(nextInvoice) &&
    nextInvoice === oldLastDay &&
    nextInvoice !== (yield* lastDayOf(service)) &&
    CalendarDate.addMonths(nextInvoice, 0, anchorDay) !== nextInvoice;
  yield* update(id, {
    completesOn,
    ...(isRunningService(service.status) ? { status: runningStatus({ completesOn, nextDue }) } : {}),
    ...(isCut ? { anchorDay: CalendarDate.dayOfMonth(nextInvoice) } : {}),
  });
  yield* withdrawSurplus(yield* serviceFrom(id));
  yield* followPrice(id);
});

/** Does what may move the last day of a service. Its other dates and those of its add-ons follow. */
export const following = Effect.fnUntraced(function* <A, E, R>(service: Service, change: Effect.Effect<A, E, R>) {
  const dated = yield* Effect.forEach([service, ...(yield* addonsOf(service.id))], (each) =>
    Effect.map(lastDayOf(each), (lastDay) => [each, lastDay] as const),
  );
  const changed = yield* change;
  yield* Effect.forEach(dated, ([each, lastDay]) => reconcile(each, lastDay), { discard: true });
  return changed;
});

/** Changes the record of a service because staff want that, and nothing at its panel. */
export const revise = Effect.fn("Services.revise")(function* (service: Service, values: Values) {
  const { id, nextInvoice } = service;
  const before = yield* Described.service(service);
  yield* following(service, update(id, values));
  if (Predicate.isNotNull(nextInvoice) && Predicate.isNotNullish(values.nextInvoice)) {
    yield* PlannedChanges.bring(id, nextInvoice, values.nextInvoice);
  }
  const { domain } = values;
  if (domain !== undefined) {
    // An add-on has the domain of its service.
    yield* Writer.use((writer) =>
      writer.update(tables.services).set({ domain }).where(eq(tables.services.parentId, id)),
    );
  }
  const changes = Described.differing(ServiceField.literals, before, yield* Described.service(yield* serviceFrom(id)));
  if (Array.isReadonlyArrayNonEmpty(changes)) {
    yield* auditAccount({ _tag: "ServiceEdited", ...(yield* reference(service)), changes });
  }
});

/** Frees the license of a service from the place where its program runs. */
export const releaseLicense = Effect.fn("Services.releaseLicense")(function* (
  id: ServiceId,
  by: { readonly isOwn: boolean },
) {
  const service = yield* serviceOf(id);
  yield* Licenses.release(id, by);
  yield* auditAccount({ _tag: "LicenseReleased", ...(yield* reference(service)) });
});

/** Gives a service another key for its program. */
export const replaceLicenseKey = Effect.fn("Services.replaceLicenseKey")(function* (
  id: ServiceId,
  next: NewLicenseKey,
) {
  const service = yield* serviceOf(id);
  yield* Licenses.replace(id, next);
  yield* auditAccount({ _tag: "LicenseKeyReplaced", ...(yield* reference(service)) });
});

/** Decides what is done if nobody pays for a service. Its add-ons are on the same invoices, and are dealt with alike. */
export const spare = Effect.fn("Services.spare")(function* (id: ServiceId, leniency: Leniency) {
  yield* revise(yield* serviceOf(id), leniency);
  yield* Effect.forEach(yield* addonsOf(id), (addon) => update(addon.id, leniency), { discard: true });
});

/** What is kept for the panel of a service, after staff have put some of it right. What else there is stays. */
const keeping = Effect.fnUntraced(function* (service: Service, said: Readonly<Record<string, string>>) {
  const module = (yield* productOf(service))?.module ?? null;
  const names = Predicate.isNull(module) ? [] : Array.map((yield* panelOf(module)).nature.kept, Struct.get("name"));
  return Record.filter(
    { ...service.moduleData, ...Record.filter(said, (_, name) => Array.contains(names, name)) },
    String.isNonEmpty,
  );
});

export const edit = Effect.fn("Services.edit")(function* (
  id: ServiceId,
  { password, billing, item, payMethodId, values: said, ...values }: ServiceEdit,
) {
  const vault = yield* Vault;
  const service = yield* serviceOf(id);
  const method =
    payMethodId === null
      ? null
      : yield* asked(
          Effect.map(Payments.keptFor(service.customerId, id), (kept) =>
            Option.getOrUndefined(Array.findFirst(kept, (each) => each.id === payMethodId)),
          ),
        );
  yield* revise(service, {
    ...values,
    ...(said !== undefined && { moduleData: yield* keeping(service, said) }),
    payMethodId,
    ...(method === null ? {} : { gateway: method.gateway }),
    ...itemColumns(item),
    ...(password === undefined ? {} : { password: yield* vault.seal("service", password) }),
    ...(billing === undefined ? {} : billingColumns(billing)),
  });
});

/** Fills in the custom fields of a service, as staff do. */
export const answer = Effect.fn("Services.answer")(function* (id: ServiceId, answers: Answers) {
  const service = yield* serviceOf(id);
  const whose = { _tag: "Service", serviceId: id, productId: service.productId } as const;
  const changed = yield* CustomFields.answer(whose, answers, "staff");
  if (Array.isReadonlyArrayNonEmpty(changed))
    yield* auditAccount({
      _tag: "ServiceEdited",
      ...(yield* reference(service)),
      changes: [{ field: "answers", from: null, to: null }],
    });
});

/** A password that was filled in for a custom field of a service, for staff who need it. */
export const answeredPassword = Effect.fn("Services.answeredPassword")(function* (id: ServiceId, key: FieldKey) {
  const service = yield* serviceOf(id);
  const { customerId, productId } = service;
  const referred = yield* reference(service);
  return yield* CustomFields.password(
    { _tag: "Service", serviceId: id, productId },
    key,
    (field) => ({ _tag: "ServiceFieldPasswordShown", ...referred, field }),
    customerId,
  );
});

/** Has the add-ons of a service ended that has ended itself. */
export const endAddons = Effect.fn("Services.endAddons")(function* ({ id }: Pick<Service, "id">) {
  yield* Effect.forEach(yield* addonsOf(id), (addon) => provision(addon.id, "terminateWithParent"), { discard: true });
});

/** Ends the records of a service that does not exist any more, and has its add-ons ended too. */
export const ended = Effect.fn("Services.ended")(function* (
  service: Service,
  keptUntil: CalendarDate.CalendarDate | null = null,
) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const { cancelRequests } = tables;
  yield* unbill([service]);
  const closed = yield* writer
    .update(cancelRequests)
    // It can have ended before the day that was asked for.
    .set({ done: true, endsOn: sql`least(${cancelRequests.endsOn}, ${today}::date)` })
    .where(and(eq(cancelRequests.serviceId, service.id), eq(cancelRequests.done, false)))
    .returning({ cause: cancelRequests.cause });
  const isWished = Array.some(closed, ({ cause }) => cause === "wish" || cause === "contract_withdrawn");
  const status = isWished || service.status === "pending" ? "cancelled" : "terminated";
  // What never ran has no day on which it stopped.
  yield* update(service.id, {
    status,
    terminatedOn: service.status === "pending" ? null : today,
    keptUntil,
  });
  yield* release(service);
  // As long as its machine is kept, nobody else can have its addresses.
  if (keptUntil === null) yield* IpRanges.release(service.id);
  // Whoever has withdrawn and had not asked for it to begin owes nothing for what they used.
  const isFree = Array.some(closed, ({ cause }) => cause === "contract_withdrawn");
  if (isFree && (yield* WithdrawalRights.isWaived(service.orderId))) yield* Metering.waive(service.id);
  if (service.status === "pending") yield* Stock.giveBack([service]);
  yield* endAddons(service);
});

/** Deletes the record of a service that has ended, with its add-ons. The database keeps what it needs for its books. */
export const remove = Effect.fn("Services.remove")(function* (id: ServiceId) {
  const writer = yield* Writer;
  const { service } = yield* reference(yield* serviceOf(id));
  yield* RelocationRecords.forget({ serviceId: id });
  yield* writer.delete(tables.services).where(eq(tables.services.id, id));
  yield* auditAccount({ _tag: "RecordDeleted", record: "service", name: service });
});

/** The password that is kept of a service, unless there is none, or none that can still be read. */
export const keptPassword = Effect.fnUntraced(function* ({ password: sealed }: Pick<Service, "password">) {
  if (Predicate.isNull(sealed)) return Option.none();
  return yield* Effect.option(Vault.use((vault) => vault.open("service", sealed)));
});

/** The password of a service at its panel. The log keeps that it was shown. */
export const password = Effect.fn("Services.password")(function* (id: ServiceId) {
  const vault = yield* Vault;
  const service = yield* serviceOf(id);
  const sealed = yield* asked(Effect.succeed(service.password ?? undefined));
  yield* auditAccount({ _tag: "ServicePasswordShown", ...(yield* reference(service)) });
  return yield* vault.open("service", sealed);
});

/** What the lists tell of a service. */
export const ofEntry = {
  columns: {
    ...ofService.columns,
    parentId: true,
    status: true,
    quantity: true,
    cycle: true,
    firstAmount: true,
    recurringAmount: true,
    nextDue: true,
    completesOn: true,
    endsOn: true,
  },
  with: {
    order: WithdrawalRights.ofWait,
    product: { columns: { ...ofProduct.columns, taxable: true, taxClassId: true } },
  },
} as const;

type Listed = Pick<Service, keyof typeof ofEntry.columns> &
  Parameters<typeof WithdrawalRights.waitsUntil>[0] &
  Parameters<typeof serviceName>[0] &
  Parameters<typeof itemTaxable>[0];

/** The first day that is not paid for, if it will ever be due. */
export const nextPayment = (service: Dates & Pick<Service, "status">) => {
  const { endsOn, nextDue, status } = service;
  const isOver = Predicate.isNotNull(nextDue) && Predicate.isNotNull(endsOn) && nextDue >= endsOn;
  return isBilledService(status) && !isPaidInFull(service) && !isOver ? nextDue : null;
};

/** How staff, or customers in their own account, read what was agreed and what was settled for good. */
type Reading = Pick<ReturnType<typeof payerFrom>, "due"> & Pick<ReturnType<typeof payerFrom>["whole"], "money">;

/** What a service costs: each period, or all of it if it is paid for only once. */
export const costOf = (
  service: Pick<Service, "cycle" | "firstAmount" | "recurringAmount"> & Parameters<typeof itemTaxable>[0],
  { due, money }: Reading,
): Money =>
  service.cycle === "onetime"
    ? money(service.firstAmount, itemTaxable(service))
    : due(service.recurringAmount, itemTaxable(service));

export const entryOf = (service: Listed, reading: Reading, settings: Settings): ServiceEntry => ({
  ...Struct.pick(service, ["parentId", "status", "quantity", "cycle"]),
  waitsUntil: WithdrawalRights.waitsUntil(service, settings),
  ...serviceName(service),
  recurring: costOf(service, reading),
  nextDue: nextPayment(service),
});

/** Tells what was chosen in the words of the catalogue, which it asks once for all that it is to tell of. */
export const chosenAmong = Effect.fnUntraced(function* (all: ReadonlyArray<Choices>) {
  const { read } = yield* Database;
  const values = yield* read.query.optionValues.findMany({
    where: { id: { in: Array.dedupe(Array.map(Array.flatten(all), Struct.get("value"))) } },
    columns: { id: true, name: true },
    with: { option: { columns: { name: true, kind: true, unit: true } } },
  });
  return (choices: Choices) =>
    Array.getSomes(
      Array.map(choices, ({ value, quantity }) =>
        Option.map(
          Array.findFirst(values, ({ id }) => id === value),
          ({ name, option }) => ({ ...option, value: name, quantity }),
        ),
      ),
    );
});

/** What a service is, which its record says with one of two columns. */
const itemIn = ({ custom, productId }: Pick<Service, "custom" | "productId">): Item | undefined =>
  Predicate.isNotNull(productId)
    ? { _tag: "Product", productId }
    : Predicate.isNotNull(custom)
      ? { _tag: "Custom", custom }
      : undefined;

const billingIn = ({
  completesOn,
  cycle,
  nextDue,
  priceGuaranteedUntil: guaranteedUntil,
  recurringAmount: amount,
}: Pick<Service, "completesOn" | "cycle" | "nextDue" | "priceGuaranteedUntil" | "recurringAmount">):
  | Billing
  | undefined =>
  !Cycle.isRecurring(cycle)
    ? { _tag: "Once", cycle }
    : Predicate.isNotNull(nextDue)
      ? { _tag: "Recurring", cycle, amount, guaranteedUntil, nextDue, completesOn }
      : undefined;

const details = Effect.fnUntraced(function* (id: ServiceId, customerId?: CustomerId) {
  const { read } = yield* Database;
  const service = yield* asked(
    read.query.services.findFirst({
      where: { id, customerId: given(customerId) },
      columns: { customerId: false, orderId: false, promotionId: false },
      with: {
        product: {
          columns: {
            ...ofProduct.columns,
            kind: true,
            module: true,
            license: true,
            moduleSettings: true,
            nameservers: true,
            needsNothing: true,
            quantities: true,
            taxable: true,
            taxClassId: true,
          },
        },
        customer: ofPayer,
        order: { columns: { ...ofOrder.columns, ...WithdrawalRights.ofWait.columns } },
        server: { columns: { hostname: true, ip: true, name: true, nameservers: true, publicName: true } },
        promotion: { columns: { code: true } },
        ...withPlanned,
        upgrades: {
          columns: { cycle: true, quantity: true, recurringAmount: true, startsOn: true },
          where: PlannedChanges.isPlanned,
          with: { product: { columns: { ...ofProduct.columns, taxable: true, taxClassId: true } } },
        },
        parent: ofService,
        addons: { ...ofEntry, with: { ...ofEntry.with, ...withPlanned }, orderBy: { id: "asc" } },
        cancelRequests: {
          where: { done: false },
          columns: { cause: true, endsOn: true, isMailed: true, isRefunded: true, keptFor: true, reason: true },
        },
      },
    }),
  );
  const { customer: payer, firstAmount, addons, cancelRequests, parent, upgrades, ...rest } = service;
  const { settings } = yield* Office;
  const taxedAs = yield* Taxes.ofDomains;
  const { customer, due, money, whole } = payerFrom(payer, yield* Taxes.now);
  // Customers read what they pay in the end, and staff what was agreed.
  const paying = customerId === undefined ? { due, money } : whole;
  const [ending] = cancelRequests;
  const [change] = upgrades;
  const addresses = Array.map(yield* IpRanges.of(id), Struct.get("ip"));
  const own: ServiceView = {
    ...entryOf(service, paying, settings),
    order: rest.order === null ? null : Struct.pick(rest.order, ["id", "number"]),
    ...Struct.pick(rest, [
      "productId",
      "priceGuaranteedUntil",
      "registeredOn",
      "completesOn",
      "keptUntil",
      "endsOn",
      "username",
      "awaitsUser",
      "ip",
      "suspension",
      "resumesOn",
      "billingPausedOn",
      "choices",
    ]),
    furtherIps: Array.filter(addresses, (ip) => ip !== rest.ip),
    // What it is called is for staff.
    server:
      rest.server === null
        ? null
        : {
            ...Struct.omit(rest.server, ["name"]),
            nameservers: [...OwnNameservers.ofAccount(rest.product, rest.server)],
          },
    sshKey: Predicate.isNull(rest.sshKey) ? null : yield* SshKeys.named(rest.sshKey),
    fields: yield* CustomFields.filledFields({ _tag: "Service", serviceId: id, productId: rest.productId }, "customer"),
    options: (yield* chosenAmong([rest.choices]))(rest.choices),
    isLicense: Predicate.isNotNullish(rest.product?.license),
    parent: Predicate.isNull(parent) ? null : serviceName(parent),
    quantities: rest.product?.quantities ?? "one",
    addons: Array.map(addons, (addon) => ({
      ...entryOf(addon, paying, settings),
      planned: plannedView(addon.planned, (agreed) => paying.due(agreed, itemTaxable(addon))),
    })),
    // What was planned for its price is about the plan that it has now.
    planned: change === undefined ? plannedView(rest.planned, (agreed) => paying.due(agreed, itemTaxable(rest))) : null,
    renewsAs:
      change === undefined || Predicate.isNull(change.startsOn)
        ? null
        : {
            ...Struct.pick(change, ["cycle", "quantity"]),
            product: Struct.pick(change.product, ["id", "name"]),
            recurring: paying.due(change.recurringAmount, change.product),
            from: change.startsOn,
            isBilled: PlannedChanges.isBilled(change, rest),
          },
    cancellation: ending?.endsOn ?? null,
    keptFor: isWebsite({ domain: rest.domain, product: rest.product })
      ? (ending?.keptFor ?? settings.keepEndedFor ?? 0)
      : null,
    registration: (yield* registrationOf({ customerId: customer.id, domain: rest.domain })) ?? null,
    includedDomains: yield* IncludedDomains.broughtBy({ customerId: customer.id, id }, (agreed, domain) =>
      paying.due(agreed, taxedAs(domain)),
    ),
  };
  return {
    own,
    rest,
    customer,
    ending: ending === undefined ? null : Struct.omit(ending, ["keptFor"]),
    money,
    first: money(firstAmount),
    panel: rest.product?.module ?? null,
  };
});

/** The operating system that was chosen for the machine of a service, and all else that was chosen for it. */
export const chosenOf = Effect.fnUntraced(function* (
  { choices }: Pick<Service, "choices">,
  product: Pick<typeof tables.products.$inferSelect, "module"> | null,
) {
  const systems = yield* PanelChoices.systemsAmong(choices, product);
  const told = yield* chosenAmong([choices]);
  const [chosen, options] = Array.partition(choices, (choice) =>
    HashSet.has(systems, choice.value) ? Result.succeed(choice) : Result.fail(choice),
  );
  return { system: Option.getOrNull(Array.head(told(chosen))), options: told(options) };
});

/** A service of the account as its customer sees it. */
export const view = Effect.fn("Services.view")(function* (id: ServiceId) {
  const { customer } = yield* Account;
  return (yield* details(id, customer.id)).own;
});

/** A service as staff see it. */
export const staffView = Effect.fn("Services.staffView")(function* (id: ServiceId) {
  const { own, rest, customer, ending, first: firstPeriod, money, panel } = yield* details(id);
  const change = yield* AwaitedChanges.unpaidOf(id);
  const other = yield* otherHolder(rest);
  const isLeftToStaff = yield* isByHand(id);
  const kept = yield* Payments.keptFor(customer.id, id);
  const { actions: atMachine, kept: named } = Predicate.isNull(panel)
    ? { actions: [], kept: [] }
    : (yield* panelOf(panel)).nature;
  const { read } = yield* Database;
  const move = yield* read.query.invoiceItems.findFirst({
    where: { serviceId: id, moves: true, ...Invoices.open },
    columns: { periodEnd: true },
    with: { invoice: ofInvoice },
  });
  return {
    ...own,
    ...Struct.pick(rest, [
      "serverId",
      "terminatedOn",
      "overdueExempt",
      "spareUntil",
      "remindsWhileSpared",
      "suspendedOn",
      "suspensionRemark",
      "subscription",
      "gateway",
      "notes",
      "anchorDay",
    ]),
    payMethodId: Array.some(kept, (method) => method.id === rest.payMethodId) ? rest.payMethodId : null,
    payMethods: Array.map(kept, Struct.pick(["id", "gateway", "label", "name"])),
    move:
      move === undefined || Predicate.isNull(move.periodEnd) ? null : { day: move.periodEnd, invoice: move.invoice },
    awaitedChange:
      change === null
        ? null
        : {
            ...Struct.pick(change, ["from", "to", "order"]),
            owed: { ...invoiceName(change.invoice), balance: money(balanceOf(change.invoice)) },
          },
    serverName: rest.server?.name ?? null,
    needsNothing: rest.product?.needsNothing ?? false,
    customer,
    cancellation: ending,
    fields: yield* CustomFields.filledFields({ _tag: "Service", serviceId: id, productId: rest.productId }, "staff"),
    item: yield* known(Effect.succeed(itemIn(rest))),
    kept: named,
    values: Record.fromEntries(Array.map(named, ({ name }) => [name, rest.moduleData[name] ?? ""] as const)),
    first: firstPeriod,
    billing: yield* known(Effect.succeed(billingIn(rest))),
    promotion: rest.promotion?.code ?? null,
    hasPassword: Predicate.isNotNull(rest.password),
    isPasswordLost: Predicate.isNotNull(rest.password) && Option.isNone(yield* keptPassword(rest)),
    system: (yield* chosenOf(rest, rest.product)).system,
    panel,
    account: yield* PanelChoices.view(rest, rest.product),
    sharedWith: other === undefined ? null : serviceName(other),
    failedSetup: rest.status === "pending" ? yield* Failures.setupOf(id) : null,
    isByHand: isLeftToStaff,
    isWelcomed: rest.isWelcomed,
    // Without a panel there is only the state that can be changed. What a machine can do depends on its panel.
    actions: Array.filter(
      ServiceAction.literals,
      (action) =>
        isPossible(action, rest) &&
        !(isLeftToStaff && action === "create") &&
        (Predicate.isNull(panel) ? isOfState(action) : !isMachineAction(action) || Array.contains(atMachine, action)),
    ),
  } satisfies StaffServiceView;
});

/** The products and servers that staff can write into the record of a service. */
export const places = Effect.gen(function* () {
  const { read } = yield* Database;
  const module = true;
  return {
    products: yield* read.query.products.findMany({
      columns: { id: true, name: true, module },
      orderBy: { position: "asc", id: "asc" },
    }),
    servers: Array.map(
      yield* read.query.servers.findMany({
        columns: { id: true, name: true, module, disabled: true, maxAccounts: true, maxStorage: true },
        extras: { accounts: ({ id }) => accountsAt(read, id) },
        with: { ...room, packages: { columns: { name: true }, orderBy: { name: "asc" } } },
        orderBy: { groupName: "asc", name: "asc", id: "asc" },
      }),
      ({ comparison, disabled, id, module: panel, name, packages, ...server }) => ({
        id,
        name,
        module: panel,
        isOpen: !disabled && !isFull({ ...server, others: othersIn(comparison) }),
        packages: Array.map(packages, Struct.get("name")),
      }),
    ),
  } satisfies ServicePlaces;
}).pipe(Effect.withSpan("Services.places"));
