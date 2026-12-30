/** Another billing cycle for several services, whosever they are: for all of them, or for none. */
import { Array, Effect, Record, Struct } from "effect";

import { Amount, sumAll } from "#domain/Amount";
import type { Consequence } from "#domain/Consequences";
import * as Cycle from "#domain/Cycle";
import type { CycleChange, CycleChoice, CycleOffer } from "#domain/CycleChange";
import { agree } from "#domain/Discount";
import { NotFound } from "#domain/Errors";
import type { CustomerId, ServiceId } from "#domain/Ids";

import { foretold } from "./Consequences.ts";
import { Database } from "./database/Database.ts";
import { mailCustomer } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import { inquiry, lockAccounts, ofAccount, withAccount } from "./Operation.ts";
import { ofCustomer, ofPayer, ofProduct, ofService, serviceName } from "./Reference.ts";
import * as Renewals from "./Renewals.ts";
import * as Services from "./Services.ts";
import * as Upgrades from "./Upgrades.ts";

/** What the services that are billed again and again cost now, and what they would cost in another cycle. */
export const offers = Effect.fn("CycleChanges.offers")(function* ({ cycle: wanted, services }: CycleChoice) {
  const { read } = yield* Database;
  const found = yield* read.query.services.findMany({
    where: { id: { in: [...services] }, cycle: { in: [...Cycle.Recurring.literals] } },
    with: { ...ofService.with, customer: ofCustomer },
    orderBy: { customerId: "asc", id: "asc" },
  });
  const each = yield* Effect.forEach(
    found,
    Effect.fnUntraced(function* ({ customer: { money: currency, ...customer }, ...service }) {
      const { cycle, id, nextInvoice, recurringAmount } = service;
      if (!Cycle.isRecurring(cycle)) return [];
      const listed = yield* Services.serviceOf(id).pipe(
        Effect.flatMap((whole) => Upgrades.listedIn(whole, wanted)),
        Effect.map((agreed) => Amount.make(agreed)),
        // It is not sold in that cycle, or not at all any more.
        Effect.catchTag("Refused", () => Effect.succeed(null)),
        ofAccount(customer.id),
      );
      const price = { amount: Amount.make(recurringAmount), currency };
      const offer: CycleOffer = {
        service: serviceName(service),
        customer,
        currency,
        cycle,
        price,
        begins: nextInvoice,
        listed,
      };
      return [offer];
    }),
  );
  return Array.flatten(each);
});

type Chosen = CycleChange["services"];

/** Has some services of the account billed in another cycle. */
const changeOwn = Effect.fnUntraced(function* (
  customerId: CustomerId,
  chosen: Chosen,
  { cycle, isTold, startsOn }: Omit<CycleChange, "services">,
) {
  const before = yield* Effect.forEach(
    chosen,
    Effect.fnUntraced(function* ({ id }) {
      const service = yield* Services.serviceOf(id);
      return Cycle.isRecurring(service.cycle)
        ? { id, cycle: service.cycle, price: service.recurringAmount, begins: service.nextInvoice }
        : yield* refuse("work_not_fitting");
    }),
  );
  const moving = Array.flatMap(before, ({ begins, id }) => (begins === startsOn ? [] : [id]));
  if (startsOn !== null && Array.isReadonlyArrayNonEmpty(moving)) {
    // Until then it costs what it did, and all of it is on one invoice.
    yield* Renewals.moveDueDays(moving[0], { day: startsOn, others: Array.drop(moving, 1), isBilled: true });
  }
  yield* Effect.forEach(
    chosen,
    Effect.fnUntraced(function* ({ id, price }) {
      const service = yield* Services.serviceOf(id);
      const recurringAmount = price === null ? yield* Upgrades.listedIn(service, cycle) : agree(price);
      yield* Services.revise(service, { cycle, recurringAmount });
    }),
    { discard: true },
  );
  if (isTold) {
    yield* mailCustomer(customerId, {
      _tag: "CyclesChanged",
      customerId,
      cycle,
      before: Array.map(before, ({ id, ...was }) => ({ serviceId: id, ...was, begins: startsOn ?? was.begins })),
    });
  }
});

/** What a customer is told of some services: what each costs now, for whoever pays for it. */
export const toldOf = Effect.fnUntraced(function* (customerId: CustomerId, ids: ReadonlyArray<ServiceId>) {
  const { read } = yield* Database;
  return yield* read.query.services.findMany({
    where: { id: { in: [...ids] }, customerId },
    columns: { ...ofService.columns, quantity: true, recurringAmount: true },
    with: { product: { columns: { ...ofProduct.columns, taxable: true, taxClassId: true } }, customer: ofPayer },
    orderBy: { id: "asc" },
  });
});

/** Whose some services are. */
const ownersOf = Effect.fnUntraced(function* (ids: ReadonlyArray<ServiceId>) {
  const { read } = yield* Database;
  const found = yield* read.query.services.findMany({
    where: { id: { in: [...ids] } },
    columns: { id: true, customerId: true },
    orderBy: { customerId: "asc", id: "asc" },
  });
  return found.length === ids.length ? found : yield* new NotFound();
});

const idsOf = ({ services }: Pick<CycleChange, "services">) => Array.map(services, Struct.get("id"));

/** Has each of them billed in another cycle, at the price that is given for it. */
export const change = Effect.fn("CycleChanges.change")(function* ({ services, ...wanted }: CycleChange) {
  const owned = yield* ownersOf(idsOf({ services }));
  const customers = Array.dedupe(Array.map(owned, Struct.get("customerId")));
  yield* lockAccounts(customers);
  yield* Effect.forEach(
    customers,
    (customerId) => {
      const own = Array.filter(services, ({ id }) =>
        Array.some(owned, (one) => one.id === id && one.customerId === customerId),
      );
      return Array.isReadonlyArrayNonEmpty(own)
        ? withAccount(customerId)(changeOwn(customerId, own, wanted))
        : Effect.void;
    },
    { discard: true },
  );
});

/** What such a change brings with it: what the next invoices have of it, and what is billed until then. */
export const foresee = Effect.fn("CycleChanges.foresee")(function* (wanted: CycleChange) {
  const ids = idsOf(wanted);
  const customers = Array.dedupe(Array.map(yield* inquiry(ownersOf(ids)), Struct.get("customerId")));
  return yield* foretold(
    customers,
    Effect.gen(function* () {
      yield* change(wanted);
      const next = yield* Effect.forEach(customers, (customerId) => withAccount(customerId)(Renewals.nextOf(ids)));
      const together = Array.groupBy(Array.flatten(next), ({ day, of }) => Array.join([day, of.currency.code], " "));
      return Array.map(Record.values(together), (some): Consequence => ({
        _tag: "Billing",
        day: some[0].day,
        of: { amount: sumAll(Array.map(some, ({ of }) => of.amount)), currency: some[0].of.currency },
      }));
    }),
  );
});
