/**
 * What plugins decide in place of wsctl. This is the one place that asks them: it checks what they answer, and
 * refuses what depends on an answer that does not come, so that nothing is ever sold at another price instead. What
 * is decided is written down with who has decided it, in the transaction that acts upon it.
 */
import { Array, type Cause, Duration, Effect, Option, Schema, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { addYears, type CalendarDate } from "#domain/CalendarDate";
import type { Adjustment, Decided, DecisionPoint } from "#domain/Decisions";
import { Refused } from "#domain/Errors";
import type { DomainId, InvoiceId, OrderId, ServiceId } from "#domain/Ids";
import type { ModuleName } from "#domain/Modules";
import type { CurrencyCode } from "#domain/Text";

import { Actor, type ActorKind, asCustomer } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Modules from "./Modules.ts";
import { type Answers, answers, type Matters, type Party, type Question } from "./modules/Decider.ts";
import { refused, unreachable } from "./modules/ModuleError.ts";
import { Account, known, Office, unlessItFails } from "./Operation.ts";
import { Registry } from "./plugins/Registry.ts";

/** An order waits for the answer, so nobody gets longer for it. */
const longest = Duration.seconds(2);

/** What a decider has answered, with its name. */
export interface Answered<Point extends DecisionPoint> {
  readonly by: ModuleName;
  readonly answer: Answers[Point];
}

/** Whom it is about, and what they pay in. */
export interface Concerned {
  readonly party: Party;
  readonly currency: CurrencyCode;
}

/** A customer, as deciders are told of them. */
export const concernedOf = ({
  address,
  currency,
  groupId,
  id,
}: Pick<typeof tables.customers.$inferSelect, "address" | "currency" | "groupId" | "id">): Concerned => ({
  party: { customer: id, group: groupId, country: address?.country ?? null },
  currency,
});

/** A decider reads. Whatever it wants to write is a mistake in it. */
const readingOnly = (database: Database["Service"]) =>
  Database.of({ ...database, transaction: () => Effect.die(new Error("A decider changes nothing.")) });

/** Nothing waits for a day that is over, nor for ever. */
const isSoon = (day: CalendarDate, today: CalendarDate): boolean => day > today && day <= addYears(today, 1);

/** Whether what a decider has given is an answer to what it was asked. Whoever has written it may not have looked at types. */
const isUsable = (point: DecisionPoint, given: Answers[DecisionPoint], today: CalendarDate): boolean =>
  Schema.is(Schema.toType(answers[point]))(given) && (!("until" in given) || isSoon(given.until, today));

const said = Effect.fnUntraced(function* <Point extends DecisionPoint>(
  name: ModuleName,
  point: Point,
  question: Question<Point>,
) {
  const database = yield* Database;
  const { decide } = yield* Modules.chosen("decider", name);
  // On its own, so that a query that fails breaks nothing that is under way.
  const answer = yield* database
    .snapshot(decide(point, question))
    .pipe(
      Effect.provideService(Database, readingOnly(database)),
      Effect.timeoutOrElse({ duration: longest, orElse: () => unreachable("There was no answer in two seconds.") }),
    );
  return answer === null || isUsable(point, answer, question.today)
    ? answer
    : yield* refused(
        "The answer cannot be used: a price is below zero, a day is over or further away than a year, or no reason is given in any language.",
      );
});

const Text = Schema.fromJsonString(Schema.Unknown);

/** Notes in the log of calls why a decider has not answered. If what needs the answer is undone, only the log of the program has it. */
const noted = (name: ModuleName, point: DecisionPoint, question: object) =>
  Effect.fnUntraced(function* (cause: Cause.Cause<unknown>) {
    yield* Effect.logWarning(`${name} has not decided: ${point}`, cause);
    const response = Modules.answerIn(cause);
    if (response === null) return;
    const request = yield* Effect.orDie(Schema.encodeEffect(Text)(question));
    yield* unlessItFails(
      Modules.log(Modules.nothing, { module: name, action: point, request, response, failed: true, took: null }),
      "The log of calls does not say that something was not decided",
    );
  });

/** Whether whoever acts is not to read which plugins there are. */
const isOutside = (actor: ActorKind): boolean => asCustomer(actor) || actor._tag === "Guest";

/** Asks one decider. What it does not answer cannot be done just now, and staff are told who it was. */
const asked = <Point extends DecisionPoint>(name: ModuleName, point: Point, question: Question<Point>) =>
  said(name, point, question).pipe(
    Effect.tapCause(noted(name, point, question)),
    Effect.catchCause(() =>
      Effect.flatMap(Effect.all([Actor, Modules.nameOf(name)]), ([actor, detail]) =>
        Effect.fail(new Refused({ rule: "decision_failed", ...(isOutside(actor) ? {} : { detail }) })),
      ),
    ),
    Effect.map((answer): Option.Option<Answered<Point>> =>
      answer === null ? Option.none() : Option.some({ by: name, answer }),
    ),
  );

/** The deciders in use that decide about something, in the order in which their plugins were loaded. */
const inUseFor = Effect.fnUntraced(function* (point: DecisionPoint) {
  const { decider: modules } = yield* Registry;
  const able = Array.filter(modules.values(), ({ nature }) => Array.contains(nature.decides, point));
  return Array.isReadonlyArrayEmpty(able) ? [] : yield* Modules.offeredOf("decider", able);
});

/** Those who are asked, and what every question tells them. */
const openTo = Effect.fnUntraced(function* (point: DecisionPoint, { currency, party }: Concerned) {
  const names = yield* inUseFor(point);
  if (Array.isReadonlyArrayEmpty(names)) return Option.none();
  const { read } = yield* Database;
  const { today } = yield* Office;
  const money = yield* known(
    read.query.currencies.findFirst({ columns: { code: true, decimals: true }, where: { code: currency } }),
  );
  return Option.some({ names, common: { today, party, currency: money } });
});

/**
 * Finds out who decides about something for somebody, and gives what asks them. The first that has an answer counts. A cart
 * asks the same for each of its parts.
 */
export const asking = Effect.fn("Decisions.asking")(function* <Point extends DecisionPoint>(
  point: Point,
  concerned: Concerned,
) {
  const open = yield* openTo(point, concerned);
  return Effect.fnUntraced(function* (matter: Matters[Point]) {
    if (Option.isNone(open)) return Option.none<Answered<Point>>();
    const { common, names } = open.value;
    for (const name of names) {
      const answered = yield* asked(name, point, { ...common, ...matter });
      if (Option.isSome(answered)) return answered;
    }
    return Option.none<Answered<Point>>();
  });
});

/** Asks one after the other what is added to a cart or taken off it, each with what those before have left of the sum. */
export const adjusting = Effect.fn("Decisions.adjusting")(function* (
  { sum, ...matter }: Matters["Cart"],
  concerned: Concerned,
) {
  const open = yield* openTo("Cart", concerned);
  if (Option.isNone(open)) return [];
  const { common, names } = open.value;
  return yield* Effect.reduce(
    names,
    (): ReadonlyArray<Adjustment> => [],
    (before, name) => {
      const left = Amount.sumAll([sum, ...Array.map(before, Struct.get("amount"))]);
      return Effect.map(
        asked(name, "Cart", { ...common, ...matter, sum: left }),
        Option.match({
          onNone: () => before,
          onSome: ({ answer: { amount: wanted, reason }, by }) => {
            const amount = Amount.max(wanted, Amount.negate(left));
            return amount === 0 ? before : [...before, { by, reason, amount }];
          },
        }),
      );
    },
  );
});

/** What a decision was about beside the account. */
interface Matter {
  readonly orderId?: OrderId;
  readonly invoiceId?: InvoiceId;
  readonly serviceId?: ServiceId;
  readonly domainId?: DomainId;
}

/** Writes down what was decided for the account, as a part of what comes of it. */
export const record = Effect.fn("Decisions.record")(function* (
  decided: ReadonlyArray<Decided & Matter>,
  /** What the amounts are in, if that is not what the customer pays in. */
  currency?: CurrencyCode,
) {
  if (!Array.isReadonlyArrayNonEmpty(decided)) return;
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { now: createdAt } = yield* Office;
  yield* writer.insert(tables.decisions).values(
    Array.map(decided, (one) => ({
      ...one,
      customerId: customer.id,
      currency: currency ?? customer.currency,
      createdAt,
    })),
  );
});
