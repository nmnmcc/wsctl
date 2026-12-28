/**
 * Delivers e-invoices through the access point to Peppol of the operator.
 * Every document of an account that receives through Peppol is delivered
 * from the moment it is issued (`Electronic.orderDelivery`): a job hands it
 * over and sends it, and the access point is asked later what has become of
 * it, again and again with longer pauses, until it has arrived or not. A job
 * that could not deliver is given up, which tells the staff, who have it done
 * again.
 */
import { and, count, countDistinct, eq, min, ne, sql } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Match, Option, Record, Schema } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { Description } from "#domain/Electronic";
import { Refused } from "#domain/Errors";
import type { DeliveryId, InvoiceId } from "#domain/Ids";
import type { AccessPointName } from "#domain/Modules";
import { type CarriedDocuments, type DeliveryState, type DeliveryView, mostCarried } from "#domain/Peppol";
import { grants } from "#domain/Permission";

import { Database, Writer } from "./database/Database.ts";
import { deliveries, deliverySteps, invoices } from "./database/schema/index.ts";
import { ubl } from "./documents/Ubl.ts";
import { deliver as offer, mailStaff } from "./Jobs.ts";
import * as Modules from "./Modules.ts";
import type { Route } from "./modules/AccessPoint.ts";
import { ModuleError } from "./modules/ModuleError.ts";
import { asked, audit, Office, operation } from "./Operation.ts";
import { ofName } from "./Reference.ts";
import { self } from "./Staff.ts";

/** How long the access point has before it is first asked, and the longest pause between two questions. */
const firstLook = Duration.minutes(1);
const longestPause = Duration.hours(6);

const find = (id: DeliveryId) =>
  Database.use(({ read }) =>
    read.query.deliveries.findFirst({
      where: { id },
      with: {
        invoice: { columns: { customerId: true, number: true, electronic: true } },
        correction: { columns: { kind: true, number: true, electronic: true } },
      },
    }),
  );
type Found = NonNullable<Effect.Success<ReturnType<typeof find>>>;

/** The document that a delivery is about, as it was described when it was issued. */
const documentOf = ({ correction, invoice }: Pick<Found, "correction" | "invoice">) =>
  correction === null
    ? { kind: "invoice" as const, number: invoice.number ?? "", description: invoice.electronic }
    : { kind: correction.kind, number: correction.number, description: correction.electronic };

/** The number of the document that a delivery is about, by which staff know it. */
export const numberOf = (id: DeliveryId) => Effect.map(asked(find(id)), (delivery) => documentOf(delivery).number);

/** Peppol is only chosen with a Peppol ID on both sides, without which nothing was issued. */
const routeOf = ({ buyer, seller }: Description): Effect.Effect<Route> =>
  seller.endpoint === null || buyer.endpoint === null
    ? Effect.die("A document for Peppol names no participant.")
    : Effect.succeed({ sender: seller.endpoint, receiver: buyer.endpoint });

/** Notes a new state, and when the access point is to be asked about the delivery again. */
const change = (delivery: Found, state: DeliveryState, detail: string | null) =>
  operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { now } = yield* Office;
      const dueAt = state === "transit" ? DateTime.addDuration(now, firstLook) : null;
      yield* writer.update(deliveries).set({ state, dueAt }).where(eq(deliveries.id, delivery.id));
      yield* writer.insert(deliverySteps).values({ deliveryId: delivery.id, state, detail, at: now });
      const { correction, invoice } = delivery;
      yield* audit(
        {
          _tag: "DeliveryChanged",
          invoiceId: delivery.invoiceId,
          invoice: invoice.number ?? "",
          correction: correction === null ? null : { kind: correction.kind, number: correction.number },
          state,
        },
        invoice.customerId,
      );
      if (state === "delivered" || state === "failed")
        yield* mailStaff({ _tag: "StaffDelivery", deliveryId: delivery.id, state });
    }),
  );

/** What the access point refuses for good fails the delivery. Whatever else went wrong is tried again. */
const failing =
  (delivery: Found) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.tapError(effect, (error) =>
      Schema.is(ModuleError)(error) && error.reason === "Refused"
        ? change(delivery, "failed", error.detail)
        : Effect.void,
    );

/** Hands a document over, unless that was done, and sends it. */
const send = Effect.fnUntraced(function* (delivery: Found, description: Description) {
  const route = yield* routeOf(description);
  const { number } = documentOf(delivery);
  const { accessPoint, name } = yield* holder(delivery.accessPoint);
  const concern: Modules.Concern = {
    customerId: delivery.invoice.customerId,
    matters: [{ _tag: "Invoice", id: delivery.invoiceId }],
  };
  // What an access point has that is gone nobody can send any more.
  const kept = delivery.accessPoint === null ? null : delivery.reference;
  const reference =
    kept ?? (yield* accessPoint.upload(ubl(description)).pipe(Modules.logged(name, "upload", number, concern)));
  if (kept === null) {
    yield* operation(
      Writer.use((writer) =>
        writer.update(deliveries).set({ accessPoint: name, reference }).where(eq(deliveries.id, delivery.id)),
      ),
    );
  }
  yield* accessPoint.send(reference, route).pipe(Modules.logged(name, "send", number, concern));
  yield* change(delivery, "transit", null);
});

/** The access point that has a document, or the one in use for one that is still to be handed over. */
const holder = (name: AccessPointName | null) =>
  name === null
    ? Modules.accessPoint
    : Effect.map(Modules.formerAccessPoint(name), (accessPoint) => ({ name, accessPoint }));

/** Takes a delivery a step further. */
export const deliver = Effect.fn("Peppol.deliver")(function* (id: DeliveryId) {
  const delivery = yield* asked(find(id));
  const { description } = documentOf(delivery);
  if (description === null) return yield* Effect.die("A delivery is about a document without a description.");
  if (delivery.state === "delivered") return yield* Effect.void;
  const sent = send(delivery, description).pipe(failing(delivery));
  if (delivery.state !== "transit" || delivery.accessPoint === null || delivery.reference === null) return yield* sent;
  const { accessPoint } = yield* holder(delivery.accessPoint);
  const progress = yield* accessPoint.progress(delivery.reference);
  return yield* Match.value(progress).pipe(
    Match.discriminatorsExhaustive("state")({
      waiting: () => sent,
      transit: () => Effect.void,
      delivered: () => change(delivery, "delivered", null),
      failed: ({ detail }) =>
        Effect.andThen(change(delivery, "failed", detail), Effect.fail(new Refused({ rule: "einvoice_undelivered" }))),
    }),
  );
});

/**
 * Orders the questions about deliveries on their way whose time has come. The
 * pause after each is as long as the delivery has been on its way, so that
 * one that takes long is asked less often.
 */
export const orderLooks = operation(
  Effect.gen(function* () {
    const { read } = yield* Database;
    const writer = yield* Writer;
    const { now } = yield* Office;
    const due = yield* read.query.deliveries.findMany({
      columns: { id: true, invoiceId: true },
      where: { state: "transit", dueAt: { lte: now } },
      with: { steps: { columns: { at: true }, orderBy: { at: "desc", id: "desc" }, limit: 1 } },
    });
    yield* Effect.forEach(
      due,
      Effect.fnUntraced(function* ({ id, invoiceId, steps }) {
        const since = Array.match(steps, { onEmpty: () => now, onNonEmpty: ([{ at }]) => at });
        const pause = Duration.clamp(DateTime.distance(since, now), { minimum: firstLook, maximum: longestPause });
        yield* writer
          .update(deliveries)
          .set({ dueAt: DateTime.addDuration(now, pause) })
          .where(eq(deliveries.id, id));
        yield* offer(id, invoiceId);
      }),
      { discard: true },
    );
  }),
).pipe(Effect.withSpan("Peppol.orderLooks"));

/** How the documents of an invoice went through Peppol. */
export const deliveriesOf = Effect.fn("Peppol.deliveriesOf")(function* (invoiceId: InvoiceId) {
  const { read } = yield* Database;
  const found = yield* read.query.deliveries.findMany({
    where: { invoiceId },
    with: {
      invoice: { columns: { customerId: true, number: true, electronic: true } },
      correction: { columns: { kind: true, number: true, electronic: true } },
      steps: { columns: { at: true, state: true, detail: true }, orderBy: { at: "desc", id: "desc" } },
    },
    orderBy: { id: "asc" },
  });
  return Array.map(found, (delivery): DeliveryView => {
    const { kind, number } = documentOf(delivery);
    return { id: delivery.id, kind, number, state: delivery.state, steps: delivery.steps };
  });
});

/** What an access point has been given, for those who may see invoices. */
export const carriedBy = Effect.fn("Peppol.carriedBy")(function* (accessPoint: AccessPointName) {
  const { permissions } = yield* self;
  if (!grants(permissions, "billing")) return null;
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const given = read
    .select({ id: deliverySteps.deliveryId, givenAt: min(deliverySteps.at).as("given_at") })
    .from(deliverySteps)
    .where(ne(deliverySteps.state, "waiting"))
    .groupBy(deliverySteps.deliveryId)
    .as("given");
  const isOurs = eq(deliveries.accessPoint, accessPoint);
  const zone = DateTime.zoneToString(settings.timeZone);
  const counts = yield* read
    .select({ state: deliveries.state, count: count() })
    .from(deliveries)
    .innerJoin(given, eq(given.id, deliveries.id))
    .where(and(isOurs, sql`(${given.givenAt} at time zone ${zone})::date >= ${CalendarDate.startOfMonth(today)}::date`))
    .groupBy(deliveries.state);
  const [reached] = yield* read
    .select({ customers: countDistinct(invoices.customerId) })
    .from(deliveries)
    .innerJoin(invoices, eq(invoices.id, deliveries.invoiceId))
    .where(isOurs);
  const latest = yield* read.query.deliveries.findMany({
    where: { accessPoint },
    with: {
      invoice: {
        columns: { customerId: true, number: true, electronic: true },
        with: { customer: ofName },
      },
      correction: { columns: { kind: true, number: true, electronic: true } },
      steps: { columns: { at: true, state: true }, orderBy: { at: "asc", id: "asc" } },
    },
    orderBy: { id: "desc" },
    limit: mostCarried,
  });
  const stepIn = (steps: (typeof latest)[number]["steps"], ...states: ReadonlyArray<DeliveryState>) =>
    Option.map(
      Array.findFirst(steps, ({ state }) => Array.contains(states, state)),
      ({ at }) => at,
    );
  return {
    month: Record.map({ waiting: 0, transit: 0, delivered: 0, failed: 0 }, (_, state) =>
      Option.match(
        Array.findFirst(counts, (one) => one.state === state),
        { onNone: () => 0, onSome: (one) => one.count },
      ),
    ),
    customers: reached?.customers ?? 0,
    latest: Array.flatMap(latest, ({ correction, id, invoice, invoiceId, state, steps }) => {
      const { description, kind, number } = documentOf({ correction, invoice });
      const receiver = description?.buyer.endpoint ?? null;
      return Option.match(stepIn(steps, "transit", "delivered", "failed"), {
        onNone: () => [],
        onSome: (givenAt) => [
          {
            id,
            invoiceId,
            kind,
            number,
            customer: invoice.customer,
            receiver: receiver === null ? null : `${receiver.scheme}:${receiver.value}`,
            state,
            givenAt,
            endedAt: Option.getOrNull(stepIn(steps, "delivered", "failed")),
          },
        ],
      });
    }),
  } satisfies CarriedDocuments;
});
