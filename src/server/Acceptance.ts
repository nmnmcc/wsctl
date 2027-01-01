/** Accepting orders, by staff or because they are paid, and setting up what waited for that. */
import { eq } from "drizzle-orm";
import { Array, Effect, Option, Predicate, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import { beginningOf, type WithdrawalRight } from "#domain/ContractWithdrawals";
import type { OrderId } from "#domain/Ids";
import type { Acceptance, Awaited } from "#domain/Orders";
import { isOpenService, type Setup } from "#domain/Vocabulary";

import { Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Domains from "./Domains.ts";
import { provision } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import { asked, auditAccount, known, Office } from "./Operation.ts";
import * as OrderReview from "./OrderReview.ts";
import { find, type Found, isDomainDue, isDue, isSettled, reference } from "./Orders.ts";
import { stateOf } from "./OrderStates.ts";
import * as Projects from "./Projects.ts";
import * as RenewalsForOthers from "./RenewalsForOthers.ts";
import { Vault } from "./security/Vault.ts";
import * as Services from "./Services.ts";
import * as WithdrawalRights from "./WithdrawalRights.ts";

const asUsual: Acceptance = { services: [], domains: [] };

/** What a product would have to say for a service to be set up at that time. */
const setups = { acceptance: "accept", payment: "payment", staff: "never" } as const satisfies Record<Awaited, Setup>;

/** Writes down what staff have chosen for a service that is not set up yet. */
const prepareService = Effect.fnUntraced(function* (
  order: Found,
  { id, password, waitsFor, ...chosen }: Acceptance["services"][number],
) {
  const vault = yield* Vault;
  const service = yield* asked(
    Effect.succeed(Option.getOrUndefined(Array.findFirst(order.services, (each) => each.id === id))),
  );
  if (service.status !== "pending") return yield* refuse("service_not_in_state");
  return yield* Services.update(id, {
    ...chosen,
    setup: setups[waitsFor],
    ...(password === undefined ? {} : { password: yield* vault.seal("service", password) }),
  });
});

const prepareDomain = Effect.fnUntraced(function* (
  order: Found,
  { id, registrar: chosen }: Acceptance["domains"][number],
) {
  const domain = yield* asked(
    Effect.succeed(Option.getOrUndefined(Array.findFirst(order.domains, (each) => each.id === id))),
  );
  if (domain.status !== "pending") return yield* refuse("domain_not_in_state");
  return yield* Domains.update(id, { registrar: chosen });
});

/** Has everything set up that waits for nothing else any more. */
const setUp = Effect.fnUntraced(function* (order: Found, domains: Acceptance["domains"] = []) {
  yield* Effect.forEach(order.services, (service) =>
    isDue(order, service) ? provision(service.id, "create") : Effect.void,
  );
  yield* Effect.forEach(order.domains, (domain) => {
    const isOrdered = Option.match(
      Array.findFirst(domains, ({ id }) => id === domain.id),
      { onNone: () => isDomainDue(order, domain), onSome: Struct.get("isOrdered") },
    );
    return isOrdered ? Domains.bring(domain.id) : Effect.void;
  });
});

/** What of an order has not begun, by which it can still wait. */
interface Waiting extends Pick<Found, "id" | "withdrawal"> {
  readonly services: ReadonlyArray<Pick<Found["services"][number], "id">>;
  readonly domains: ReadonlyArray<Pick<Found["domains"][number], "id">>;
}

/** Notes how an order begins and for how long it waits for that, and moves the time of what has not begun by as much. */
export const wait = Effect.fn("Acceptance.wait")(function* (
  { domains, id, services, withdrawal }: Waiting,
  right: WithdrawalRight,
) {
  const writer = yield* Writer;
  yield* writer.update(tables.orders).set({ withdrawal: right }).where(eq(tables.orders.id, id));
  const days = right.waited - (withdrawal?.waited ?? 0);
  if (days === 0) return;
  yield* Effect.forEach(services, (service) => Services.delay(service.id, days), { discard: true });
  yield* Effect.forEach(domains, (domain) => Domains.delay(domain.id, days), { discard: true });
});

const waitingIn = (order: Found): Waiting => ({
  ...Struct.pick(order, ["id", "withdrawal"]),
  services: Array.filter(order.services, ({ status }) => status === "pending"),
  domains: Array.filter(order.domains, ({ status }) => status === "pending"),
});

const activate = Effect.fnUntraced(function* (order: Found, domains: Acceptance["domains"] = []) {
  const writer = yield* Writer;
  const { now: acceptedAt, settings } = yield* Office;
  yield* writer
    .update(tables.orders)
    .set({ status: "active", acceptedAt, labelId: null })
    .where(eq(tables.orders.id, order.id));
  const { withdrawal: right } = order;
  const begunOn = right === null ? null : beginningOf(right, WithdrawalRights.acceptedOn(acceptedAt, settings));
  yield* right === null || begunOn === null
    ? setUp(order, domains)
    : wait(waitingIn(order), { ...right, waited: CalendarDate.daysUntil(order.placedOn, begunOn) });
  yield* auditAccount({ _tag: "OrderAccepted", ...reference(order) });
  yield* Effect.forEach(
    Array.filter(order.services, ({ status }) => isOpenService(status)),
    ({ id }) => Projects.comeWith(id),
    { discard: true },
  );
});

/** Accepts an order that waits for staff. */
export const accept = Effect.fn("Acceptance.accept")(function* (id: OrderId, choices: Acceptance = asUsual) {
  const order = yield* asked(find(id));
  if ((yield* stateOf(id)) !== "pending") return yield* refuse("order_not_pending");
  yield* Effect.forEach(choices.services, (chosen) => prepareService(order, chosen), { discard: true });
  yield* Effect.forEach(choices.domains, (chosen) => prepareDomain(order, chosen), { discard: true });
  yield* activate(yield* known(find(id)), choices.domains);
  return Predicate.isNull(order.invoice) ? undefined : yield* RenewalsForOthers.bring(order.invoice.id);
});

/** Accepts an order that staff have placed themselves, unless that has happened already because it is paid. */
export const acceptOwn = Effect.fn("Acceptance.acceptOwn")(function* (id: OrderId) {
  const order = yield* known(find(id));
  if (order.status === "pending") yield* activate(order);
});

/** Notes how an order begins that waited until now, and has it set up as far as it was accepted. */
const release = Effect.fnUntraced(function* (order: Found, right: WithdrawalRight, begins: WithdrawalRight["begins"]) {
  const { today } = yield* Office;
  const isAccepted = order.status === "active";
  yield* wait(waitingIn(order), {
    ...right,
    begins,
    waited: isAccepted ? CalendarDate.daysUntil(order.placedOn, today) : 0,
  });
  if (isAccepted) yield* setUp(order);
});

/** Has an order set up of which nothing began before its customer could not withdraw any more. */
export const begin = Effect.fn("Acceptance.begin")(function* (id: OrderId) {
  const order = yield* known(find(id));
  if (order.withdrawal?.begins !== "later" || (yield* WithdrawalRights.isHeld(id))) return;
  yield* release(order, order.withdrawal, "waited");
  yield* auditAccount({ _tag: "OrderBegun", ...reference(order) });
});

/** Has an order begin that waits, as its customer asks for that now. They pay for it from today on. */
export const beginNow = Effect.fn("Acceptance.beginNow")(function* (id: OrderId) {
  const order = yield* asked(find(id));
  if (order.withdrawal?.begins !== "later" || order.status === "cancelled" || order.status === "fraud") {
    return yield* refuse("order_not_waiting");
  }
  yield* release(order, order.withdrawal, "asked");
  return yield* auditAccount({ _tag: "BeginningAsked", ...reference(order) });
});

/** An order that only renews what there is leaves nothing to look at, and add-ons come with a change only if staff order both. */
const addsNothing = ({ domains, services, upgrade }: Found): boolean =>
  upgrade !== null || (Array.isReadonlyArrayEmpty(services) && Array.isReadonlyArrayEmpty(domains));

/** Whether a domain of the order is with a registry that wants staff to look at each order first. */
const waitsForStaff = ({ domains }: Found): boolean =>
  Array.some(domains, ({ status, tld }) => status === "pending" && tld.acceptanceRequired);

/** Accepts an order because it is paid, if the operator wants that and nothing of it has to wait for staff. */
export const paid = Effect.fn("Acceptance.paid")(function* (id: OrderId) {
  const { settings } = yield* Office;
  const order = yield* known(find(id));
  if (order.status !== "pending") return;
  const isLeftToStaff = waitsForStaff(order) || (yield* OrderReview.awaitsStaff(id));
  if (!isLeftToStaff && (settings.acceptPaidOrders || addsNothing(order))) yield* activate(order);
});

/** Has an order go on that nobody has to look at any more, with what would have happened without that by now. */
export const goOn = Effect.fn("Acceptance.goOn")(function* (id: OrderId) {
  const order = yield* known(find(id));
  if (order.status !== "pending" || (yield* OrderReview.awaitsStaff(id))) return;
  const ids = Array.map(order.services, Struct.get("id"));
  yield* Effect.forEach(ids, Services.begin, { discard: true });
  if (!isSettled(order)) return;
  yield* Effect.forEach(ids, Services.beginPaid, { discard: true });
  yield* Effect.forEach(order.domains, ({ id: domainId }) => Domains.beginPaid(domainId), { discard: true });
  if (order.invoice !== null) yield* RenewalsForOthers.bring(order.invoice.id);
  yield* paid(id);
});
