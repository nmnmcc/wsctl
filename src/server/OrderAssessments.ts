/** Asks a service that looks for fraud about orders, and has those go on that it lets pass. */
import { eq } from "drizzle-orm";
import { Array, Effect, pipe, Schema, String, Struct } from "effect";

import { Finding } from "#domain/Assessments";
import type { OrderId } from "#domain/Ids";
import { unfolded } from "#domain/Text";

import * as Acceptance from "./Acceptance.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Modules from "./Modules.ts";
import type { Assessment, Placed } from "./modules/Assessor.ts";
import { undocumented } from "./modules/ModuleError.ts";
import { asked, auditAccount, inquiry, Office, operation, withAccount } from "./Operation.ts";
import { ofPayer } from "./Reference.ts";

const { orderAssessments } = tables;

const find = Effect.fnUntraced(function* (id: OrderId) {
  const { read } = yield* Database;
  const { assessment, customer, user, ...order } = yield* asked(
    read.query.orders.findFirst({
      where: { id, assessment: true },
      columns: { number: true, total: true, createdAt: true, ip: true, status: true },
      with: {
        assessment: { columns: { module: true, state: true } },
        customer: {
          columns: { id: true, name: true, company: true, address: true, phone: true },
          with: { money: ofPayer.with.money },
        },
        user: { columns: { email: true, verifiedAt: true } },
      },
    }),
  );
  const { module, state } = yield* asked(Effect.succeed(assessment ?? undefined));
  return {
    module,
    isOpen: state === "waiting" && order.status === "pending",
    customerId: customer.id,
    order: {
      number: order.number,
      total: { amount: order.total, currency: customer.money },
      placedAt: order.createdAt,
      ip: order.ip,
      customer: { ...Struct.pick(customer, ["id", "name", "company", "phone"]), where: customer.address },
      email: user === null ? null : { address: user.email, isConfirmed: user.verifiedAt !== null },
    } satisfies Placed,
  };
});

/** Keeps what a service has said, and has the order go on if it lets it pass. */
const settle = Effect.fnUntraced(function* (
  { id: orderId, number }: { readonly id: OrderId; readonly number: string },
  { isSuspicious, reasons, reference, score }: Assessment,
) {
  const writer = yield* Writer;
  const { now: answeredAt } = yield* Office;
  yield* writer
    .update(orderAssessments)
    .set({ state: isSuspicious ? "held" : "passed", finding: { score, reasons, reference }, answeredAt })
    .where(eq(orderAssessments.orderId, orderId));
  yield* auditAccount({ _tag: "OrderAssessed", orderId, order: number, score, isHeld: isSuspicious });
  if (!isSuspicious) yield* Acceptance.goOn(orderId);
});

/** The most that is kept of why a service thinks so. */
const mostReasons = 10;
const longestReason = 300;

/** What a service says comes from outside: some short lines are enough, without what the database cannot hold. */
const legible = (text: string) =>
  pipe(text, String.slice(0, longestReason), String.replaceAll(/[\p{Cc}\p{Cs}]+/gu, " "), unfolded);

/** What a service has answered, as far as that is an answer. */
const understood = ({ isSuspicious, reasons, reference, score }: Assessment) =>
  Effect.map(
    Effect.catch(
      Schema.decodeEffect(Finding)({
        score,
        reasons: pipe(reasons, Array.map(legible), Array.filter(String.isNonEmpty), Array.take(mostReasons)),
        reference: legible(reference),
      }),
      () => undocumented,
    ),
    (finding) => ({ ...finding, isSuspicious }),
  );

const ask = Effect.fnUntraced(function* (
  id: OrderId,
  { customerId, module, order }: Effect.Success<ReturnType<typeof find>>,
) {
  const assessor = yield* Modules.chosen("assessor", module);
  const answer = yield* assessor
    .assess(order)
    .pipe(
      Effect.flatMap(understood),
      Modules.logged(module, "assess", order.number, { customerId, matters: [{ _tag: "Order", id }] }),
    );
  yield* operation(withAccount(customerId)(settle({ id, number: order.number }, answer)));
});

/** The number of an order, by which the log names a question about it. */
export const numberOf = Effect.fn("OrderAssessments.numberOf")(function* (id: OrderId) {
  const { read } = yield* Database;
  return (yield* asked(read.query.orders.findFirst({ where: { id }, columns: { number: true } }))).number;
});

/** Asks about an order that waits for an answer, unless staff have decided about it meanwhile. */
export const assess = Effect.fn("OrderAssessments.assess")(function* (id: OrderId) {
  const found = yield* inquiry(find(id));
  if (found.isOpen) yield* ask(id, found);
});

/** Asks again as staff want to know it now. If nobody answers, the answer from before stays. */
export const again = Effect.fn("OrderAssessments.again")(function* (id: OrderId) {
  yield* ask(id, yield* inquiry(find(id)));
});
