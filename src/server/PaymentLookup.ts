/**
 * Payments that staff look up at their provider. A notification can get lost, or come while the invoice was not there yet.
 * Then the books lack what the provider has, and staff have them catch up with it: what the provider says when it is asked
 * is booked as it would have been when it told it by itself.
 */
import { Array, DateTime, Effect, Option, Predicate, Struct } from "effect";

import type { GatewayName } from "#domain/Modules";
import type { MoneyMoved } from "#domain/MoneyMoved";
import type { BookedAs, FoundPayment, PaymentStanding } from "#domain/PaymentLookup";

import { beyond } from "./database/Changes.ts";
import { Database } from "./database/Database.ts";
import * as Ledger from "./Ledger.ts";
import * as Modules from "./Modules.ts";
import type { Event, Known } from "./modules/Gateway.ts";
import { inquiry } from "./Operation.ts";
import * as Payables from "./Payables.ts";
import * as Payments from "./Payments.ts";
import { Registry } from "./plugins/Registry.ts";
import { ofName } from "./Reference.ts";

/** A provider that can be asked about a payment, also if nobody can pay through it any more. */
const able = (name: GatewayName) =>
  Effect.map(
    Effect.option(Modules.formerGateway(name)),
    Option.flatMapNullishOr(({ lookUp }) => lookUp),
  );

/** The providers at which payments can be looked up. */
export const providers = Effect.flatMap(Registry, ({ gateway }) =>
  Effect.filter(gateway.keys(), (name) => Effect.map(able(name), Option.isSome)),
).pipe(Effect.withSpan("PaymentLookup.providers"));

const ask = Effect.fnUntraced(function* (gateway: GatewayName, reference: string) {
  const ability = yield* able(gateway);
  if (Option.isNone(ability)) return yield* Ledger.refuse("module_unavailable");
  return yield* ability.value(reference).pipe(Modules.logged(gateway, "look up payment", reference, Modules.nothing));
});

const standingOf = ({ events, isOurs }: Known): PaymentStanding => {
  const has = (tag: Event["_tag"]) => Array.some(events, ({ _tag }) => _tag === tag);
  if (!isOurs) return "foreign";
  if (has("Pending")) return "pending";
  if (has("Failed")) return "failed";
  return Array.some(events, Payments.hasMoved) ? "paid" : "unfinished";
};

/**
 * What has moved. A debit that failed is told as if it had been taken back as well, as only the books know whether it ever
 * came in. So what goes out of a payment counts if that payment is told of, or in the books.
 */
const movedOf = Effect.fnUntraced(function* (gateway: GatewayName, { events }: Known) {
  const { read } = yield* Database;
  const moved = Array.filter(events, Payments.hasMoved);
  if (Array.some(moved, ({ _tag }) => _tag === "Paid")) return moved;
  return yield* Effect.filter(moved, (event) =>
    event._tag === "Paid"
      ? Effect.succeed(true)
      : Effect.map(
          read.query.transactions.findFirst({
            where: Ledger.called(gateway, event.payment),
            columns: { id: true },
          }),
          Predicate.isNotUndefined,
        ),
  );
});

/** What the books have of something that has moved. A dispute that stands otherwise by now is not in them yet. */
const bookedAs = Effect.fnUntraced(function* (gateway: GatewayName, event: MoneyMoved) {
  const { read } = yield* Database;
  const { reference } = event;
  if (event._tag === "Disputed") {
    const dispute = yield* read.query.disputes.findFirst({
      where: { gateway, reference, state: event.state },
      columns: { id: true },
    });
    return dispute === undefined ? null : ({ _tag: "Dispute", id: dispute.id } satisfies BookedAs);
  }
  const entry = yield* read.query.transactions.findFirst({
    where: Ledger.called(gateway, reference),
    columns: { id: true },
  });
  return entry === undefined ? null : ({ _tag: "Payment", id: entry.id } satisfies BookedAs);
});

/** What a payment is for, and whose that is. */
const aboutOf = Effect.fnUntraced(function* (events: ReadonlyArray<Event>) {
  const { read } = yield* Database;
  const payableId = Array.findFirst(events, (event) =>
    "payableId" in event ? Option.some(event.payableId) : Option.none(),
  );
  if (Option.isNone(payableId)) return { customer: null, invoices: [] };
  const { customerId } = yield* Payables.concernOf(payableId.value);
  const customer =
    customerId === null ? undefined : yield* read.query.customers.findFirst({ ...ofName, where: { id: customerId } });
  const invoices = yield* Payables.namesOf([payableId.value]);
  return { customer: customer ?? null, invoices: invoices(payableId.value) };
});

const methodIn = (event: Event) => (event._tag === "Paid" ? Option.fromNullishOr(event.method) : Option.none());
const reasonIn = (event: Event) => (event._tag === "Failed" ? Option.some(event.reason) : Option.none());

/** A payment as its provider has it now, and what of it the books have. */
export const find = Effect.fn("PaymentLookup.find")(function* (gateway: GatewayName, reference: string) {
  yield* beyond;
  const known = yield* ask(gateway, reference);
  const { amount, events, name } = known;
  const told = (read: (event: Event) => Option.Option<string>) =>
    Option.getOrElse(Array.findFirst(events, read), () => "");
  return yield* inquiry(
    Effect.gen(function* () {
      const movements = yield* Effect.forEach(yield* movedOf(gateway, known), (event) =>
        Effect.map(bookedAs(gateway, event), (booked) => ({
          kind: event._tag,
          ...Struct.pick(event, ["amount", "reference"]),
          booked,
        })),
      );
      return {
        reference: name,
        standing: standingOf(known),
        amount,
        method: told(methodIn),
        reason: told(reasonIn),
        ...(yield* aboutOf(events)),
        movements,
      } satisfies FoundPayment;
    }),
  );
});

/**
 * Books what has moved of a payment according to its provider, which is asked once more. What is booked already stays as it
 * is, and the first that cannot be booked is refused.
 */
export const book = Effect.fn("PaymentLookup.book")(function* (gateway: GatewayName, reference: string) {
  const moved = yield* inquiry(movedOf(gateway, yield* ask(gateway, reference)));
  const toldAt = yield* DateTime.now;
  yield* Effect.forEach(moved, (event) => Payments.bookLater({ event, gateway, toldAt }), { discard: true });
});
