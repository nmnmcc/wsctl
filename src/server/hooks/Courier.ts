/**
 * Brings an event to where its hook leads, and notes what came back. A hook
 * through which nothing gets any more is told to the staff once, and not
 * with each event that is given up.
 */
import { and, eq, isNull, sql } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, pipe, Result, Schema, String } from "effect";

import type { ConnectionTrial } from "#domain/Connections";
import type { NotFound, Refused } from "#domain/Errors";
import { type Attempt, Event, type HookTrial, placeOf } from "#domain/Hooks";
import { type HookDeliveryId, type HookId, MailId } from "#domain/Ids";
import type { Language } from "#domain/Language";

import { Database, Writer } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import * as Channels from "../modules/Channels.ts";
import { isModuleError, type ModuleError } from "../modules/ModuleError.ts";
import { asked, audit, inquiry, known, Office, operation } from "../Operation.ts";
import { Postman } from "../Postman.ts";
import { last } from "./Herald.ts";
import * as Hooks from "./Hooks.ts";
import { destinationOf, newSecret, requireReachable, secretsOf } from "./Hooks.ts";
import { tellingIn } from "./Telling.ts";

const { hookDeliveries, hooks } = tables;

const jsonOf = Schema.encodeEffect(Schema.fromJsonString(Schema.toCodecJson(Event)));

/** In characters. Whoever looks for a mistake needs the beginning of an answer. */
const longest = 2000;

/** Text of another system as the database can hold it. */
const readable = (text: string): string =>
  pipe(text, String.replaceAll("\0", ""), String.slice(0, longest)).toWellFormed();

export const find = Effect.fnUntraced(function* (id: HookDeliveryId) {
  const { read } = yield* Database;
  return yield* asked(read.query.hookDeliveries.findFirst({ where: { id }, with: { hook: true } }));
});
type Found = Effect.Success<ReturnType<typeof find>>;

interface Sent {
  readonly status: number | null;
  readonly answer: string;
  /** Whether it has arrived. */
  readonly verdict: Result.Result<void, ModuleError | NotFound | Refused>;
}

const unanswered = ({ verdict }: Pick<Sent, "verdict">): Sent => ({
  status: null,
  answer: Result.isFailure(verdict) && verdict.failure._tag === "ModuleError" ? verdict.failure.detail : "",
  verdict,
});

/** Sends an event through a channel, and answers with what came back. */
const post = Effect.fnUntraced(function* (
  destination: Channels.Channelled,
  event: Event,
  { language, secrets }: Pick<Channels.Parcel, "secrets"> & { readonly language: Language },
) {
  const result = yield* Effect.result(
    Channels.send(destination, {
      id: event.id,
      json: yield* Effect.orDie(jsonOf(event)),
      secrets,
      telling: yield* tellingIn(event, language),
    }),
  );
  if (Result.isFailure(result)) return unanswered({ verdict: Result.fail(result.failure) });
  const { status, text } = result.success;
  const sent: Sent = {
    status,
    answer: text,
    verdict: yield* Effect.result(Channels.judge(destination, result.success)),
  };
  return sent;
});

/** Sends it once, and answers with what came back. */
const send = Effect.fnUntraced(function* ({ event, hook, id }: Found) {
  const destination = yield* destinationOf(hook);
  if (destination._tag === "Mail") {
    const postman = yield* Postman;
    const recipient = { _tag: "Addresses", customerId: null, to: destination.to } as const;
    const message = { _tag: "StaffEvent", deliveryId: id } as const;
    // The mail has the ID of the delivery, so that nobody gets it twice when only some of the addresses were refused.
    return unanswered({
      verdict: yield* Effect.result(postman.deliver({ id: MailId.make(id), recipient, message })),
    });
  }
  return yield* post(destination, event, { language: hook.language, secrets: yield* secretsOf(hook.id) });
});

/** Sends a test to where a hook would lead, before there is one. It fails with what stood against it there. */
export const tryOut = Effect.fn("Courier.tryOut")(function* ({ destination, language }: HookTrial) {
  const event = yield* operation(
    Effect.gen(function* () {
      yield* requireReachable(destination);
      yield* audit({ _tag: "HookTested", hook: placeOf(destination).name });
      return yield* known(
        Effect.map(
          last("HookTested", () => undefined),
          (found) => found ?? undefined,
        ),
      );
    }),
  );
  const { secret } = yield* newSecret;
  const { verdict } = yield* inquiry(post(destination, event, { language, secrets: [secret] }));
  yield* Effect.fromResult(verdict);
});

/** Brings it to where the hook leads, unless it has arrived already. Each try is noted. */
export const deliver = Effect.fn("Courier.deliver")(function* (id: HookDeliveryId) {
  const delivery = yield* inquiry(find(id));
  if (delivery.status === "delivered") return;
  const at = yield* DateTime.now;
  const [took, { answer, status, verdict }] = yield* Effect.timed(inquiry(send(delivery)));
  const attempt: Attempt = { at, took: Math.round(Duration.toMillis(took)), status, answer: readable(answer) };
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* writer
        .update(hookDeliveries)
        .set({
          attempts: [...delivery.attempts, attempt],
          ...(Result.isSuccess(verdict) ? { status: "delivered" as const } : {}),
        })
        .where(eq(hookDeliveries.id, id));
      if (Result.isSuccess(verdict))
        yield* writer.update(hooks).set({ failingSince: null }).where(eq(hooks.id, delivery.hook.id));
    }),
  );
  yield* Effect.fromResult(verdict);
});

/** Sends a test through a hook, even through one that is off, and answers with what came of it. */
export const test = Effect.fn("Courier.test")(function* (hookId: HookId) {
  const event = yield* operation(Hooks.test(hookId));
  const delivery = yield* inquiry(
    Database.use(({ read }) =>
      known(
        read.query.hookDeliveries.findFirst({
          where: { hookId, RAW: (table) => sql`${table.event} ->> 'id' = ${event}` },
          columns: { id: true },
        }),
      ),
    ),
  );
  return yield* Effect.matchEffect(deliver(delivery.id), {
    onSuccess: () => Effect.succeed<ConnectionTrial>({ _tag: "Works" }),
    onFailure: (error) =>
      isModuleError(error)
        ? Effect.succeed<ConnectionTrial>({ _tag: "Fails", detail: error.detail })
        : Effect.fail(error),
  });
});

/** Notes that it is not tried any more. Answers whether it is the first that does not get through its hook. */
export const giveUp = Effect.fn("Courier.giveUp")(function* (id: HookDeliveryId) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const [delivery] = yield* writer
    .update(hookDeliveries)
    .set({ status: "failed" })
    .where(eq(hookDeliveries.id, id))
    .returning({ hookId: hookDeliveries.hookId });
  if (delivery === undefined) return false;
  const failing = yield* writer
    .update(hooks)
    .set({ failingSince: now })
    .where(and(eq(hooks.id, delivery.hookId), isNull(hooks.failingSince)))
    .returning({ id: hooks.id });
  return Array.isReadonlyArrayNonEmpty(failing);
});
