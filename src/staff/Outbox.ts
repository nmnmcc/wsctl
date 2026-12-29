/**
 * What staff do while the server cannot be reached: they answer tickets, tick off to-dos and write things down. Each of
 * these is put away on this device before it is sent, with a key of its own, and leaves only once the server has said what
 * became of it. So nothing is lost with the window or the connection. What is sent once more has the same key, by which
 * the server knows it again and does it once. They go out one after the other, in the order in which they were done.
 *
 * What the server does not want by then, such as an answer to a ticket in which somebody has written meanwhile, stays here
 * until whoever wrote it has looked at it. Nobody but them gets to see it.
 */
import {
  Array,
  Context,
  DateTime,
  Duration,
  Effect,
  Equal,
  Fiber,
  Layer,
  Option,
  PubSub,
  Record,
  Ref,
  Result,
  Schema,
  Semaphore,
  Stream,
  Struct,
  SubscriptionRef,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { HttpApiClientError } from "effect/http-api";
import { KeyValueStore } from "effect/persistence";

import { Failure } from "#components/Failure";
import { knownAgainFor } from "#domain/api/Protocol";
import { Sending } from "#domain/Drafts";
import { type AdminId, TicketId, TodoId, TodoStepId } from "#domain/Ids";
import { StaffNoteInput } from "#domain/Notes";
import { StaffReplyInput } from "#domain/Support";
import { TodoInput, TodosDone } from "#domain/Todos";

import { keyed, StaffQuestions } from "./Client.ts";
import { away, Connection } from "./Connection.ts";

/** What can wait until the server is there: nothing on the pages depends on what comes of it. */
export const Deed = Schema.TaggedUnion({
  /** An answer in a ticket, or a note for colleagues. */
  Reply: { ticketId: TicketId, number: Schema.String, input: StaffReplyInput },
  /** To-dos are done, or are not after all. One of them has a name. */
  Settle: { ...TodosDone.fields, title: Schema.NullOr(Schema.String) },
  SettleStep: { todoId: TodoId, title: Schema.String, stepId: TodoStepId, step: Schema.String, isDone: Schema.Boolean },
  AddTodo: { input: TodoInput },
  AddNote: { input: StaffNoteInput },
});
export type Deed = typeof Deed.Type;

/** What has come of it as soon as it was done: it is done, it goes out in a moment, or it waits here. */
export const Upshot = Schema.TaggedUnion({ Done: {}, Soon: { sending: Schema.toType(Sending) }, Kept: {} });
export type Upshot = typeof Upshot.Type;

/** Why something is not sent by itself any more: the server has refused it, or would not know any more that it has it. */
const Stop = Schema.TaggedUnion({ Refused: { failure: Failure }, Late: {} });
type Stop = typeof Stop.Type;

export const Entry = Schema.Struct({
  /** By which the server knows it again. */
  key: Schema.String,
  at: Schema.DateTimeUtcFromMillis,
  /** When it was sent for the first time. The answer may have been lost, and not the request. */
  triedAt: Schema.NullOr(Schema.DateTimeUtcFromMillis),
  stop: Schema.NullOr(Stop),
  deed: Deed,
});
export type Entry = typeof Entry.Type;

/** What each administrator has here. Whoever signs in on the same device finds only their own. */
const Drawer = Schema.Record(Schema.String, Schema.Array(Schema.Json));
const inBrowser = "wsctl-outbox";

const Written = Schema.toCodecJson(Entry);
const read = Schema.decodeUnknownResult(Written);
const write = Schema.encodeEffect(Written);
/** The entries, and what another version of wsctl has put away, which this one does not understand and leaves as it is. */
const sorted = (all: ReadonlyArray<Schema.Json>) =>
  Array.partition(all, (one) => Result.mapError(read(one), () => one));

/** Shorter than for as long as the server knows it again, as its clock is another one. */
const repeatableFor = Duration.subtract(knownAgainFor, Duration.hours(2));
/** Whoever waits longer is as good as without a connection. */
const patience = Duration.seconds(30);

/** The same once whoever has written it has looked at what is new in the ticket. */
const insisting = Deed.match({
  Reply: ({ input, ...reply }): Deed => Deed.cases.Reply.make({ ...reply, input: Struct.omit(input, ["seen"]) }),
  Settle: (deed): Deed => deed,
  SettleStep: (deed): Deed => deed,
  AddTodo: (deed): Deed => deed,
  AddNote: (deed): Deed => deed,
});

/** What is told of it wherever somebody is by then. */
export const News = Schema.Literals(["passed", "kept"]);
export type News = typeof News.Type;

/** What an attempt has come to. */
type Verdict =
  | { readonly _tag: "Over"; readonly outcome: Upshot }
  | { readonly _tag: "Stopped"; readonly failure: Failure }
  /** Nobody knows, or not now. */
  | { readonly _tag: "Later" };

/** What is answered before anybody has looked at it: by wsctl, or by a server in front of it. */
const notYet: ReadonlyArray<number | undefined> = [401, 408, 425, 429, ...away];

/**
 * Nobody has refused it yet: the server is away, or wants to know first who is there, or has too much to do. An error of
 * the server is not among these, as it would be the same the next time, and all else would wait behind it.
 */
export const isPassing = (failure: Failure): boolean => {
  switch (failure._tag) {
    case "HttpApiClientError":
      return failure.kind === "TransportError" || Array.contains(notYet, failure.status);
    case "Unavailable":
    case "Unauthorized":
    case "Unproven":
    case "Unconfirmed":
    case "TooMany":
      return true;
    case "Refused":
      return failure.rule === "in_progress";
    default:
      return false;
  }
};

const unreachable = Effect.fail(new HttpApiClientError.HttpApiClientError({ kind: "TransportError" }));

const over = (outcome: Upshot): Verdict => ({ _tag: "Over", outcome });
const done = over(Upshot.cases.Done.make({}));

/** One window at a time does this, where the browser can see to that. Elsewhere only one of this window does. */
const alone = (name: string) =>
  Effect.map(Semaphore.make(1), (semaphore) => <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> => {
    if (!("locks" in navigator)) return semaphore.withPermit(effect);
    const lock = Effect.callback<() => void>((resume, signal) => {
      navigator.locks
        .request(name, { signal }, () => {
          const { promise, resolve } = Promise.withResolvers<void>();
          resume(Effect.succeed(resolve));
          return promise;
        })
        // Whoever has stopped waiting for it does not want to hear of that.
        .catch(() => undefined);
    });
    return Effect.acquireUseRelease(
      lock,
      () => effect,
      (release) => Effect.sync(release),
    );
  });

export class Outbox extends Context.Service<
  Outbox,
  {
    /** What waits here of whoever is signed in, in the order in which it was done, without what is on its way just now. */
    readonly entries: SubscriptionRef.SubscriptionRef<ReadonlyArray<Entry>>;
    /** Tells each time that something was done, or is kept here instead. */
    readonly news: Stream.Stream<News>;
    /** Takes out what somebody has here from before. */
    readonly open: (owner: AdminId) => Effect.Effect<void>;
    /** Does something now, or as soon as that is possible. It fails only if the server has refused it. */
    readonly give: (deed: Deed) => Effect.Effect<Upshot, Failure>;
    /** Sends what waits, as far as it can be sent. */
    readonly carryOn: Effect.Effect<void>;
    /** Sends something all the same that was refused or may be there already. */
    readonly insist: (key: string) => Effect.Effect<void>;
    readonly drop: (key: string) => Effect.Effect<void>;
    /** Leaves nothing here of whoever signs out. */
    readonly forget: Effect.Effect<void>;
  }
>()("wsctl/staff/Outbox") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const store = KeyValueStore.toSchemaStore(yield* KeyValueStore.KeyValueStore, Drawer);
      const { planning, staffTickets } = yield* StaffQuestions;
      const { lose, lostSince } = yield* Connection;
      const random = yield* SecureRandom.SecureRandom;
      const scope = yield* Effect.scope;
      const writing = yield* alone("wsctl-outbox");
      const sending = yield* alone("wsctl-outbox-sending");
      const whose = yield* Ref.make<AdminId | null>(null);
      const entries = yield* SubscriptionRef.make<ReadonlyArray<Entry>>([]);
      /** Those of which somebody waits to hear what has come of them. */
      const awaited = yield* Ref.make<ReadonlyArray<string>>([]);
      const news = yield* PubSub.unbounded<News>();

      const drawer = store.get(inBrowser).pipe(
        Effect.map(Option.getOrElse((): typeof Drawer.Type => ({}))),
        Effect.orElseSucceed((): typeof Drawer.Type => ({})),
      );
      const own = (all: typeof Drawer.Type, owner: AdminId | null) =>
        sorted(owner === null ? [] : Option.getOrElse(Record.get(all, owner), Array.empty));
      /** What is there now, also what another window has put there. */
      const present = Effect.gen(function* () {
        const [all] = own(yield* drawer, yield* Ref.get(whose));
        const besides = yield* Ref.get(awaited);
        const waiting = Array.filter(all, ({ key }) => !Array.contains(besides, key));
        if (!Equal.equals(waiting, yield* SubscriptionRef.get(entries))) yield* SubscriptionRef.set(entries, waiting);
        return all;
      });
      /** Changes what is there. Answers whether the browser has kept it so: it may have no room, or keep nothing at all. */
      const change = (how: (all: ReadonlyArray<Entry>) => ReadonlyArray<Entry>) =>
        writing(
          Effect.gen(function* () {
            const owner = yield* Ref.get(whose);
            if (owner === null) return false;
            const all = yield* drawer;
            const [known, others] = own(all, owner);
            const next = yield* Effect.orDie(Effect.forEach(how(known), (entry) => write(entry)));
            const isKept = yield* Effect.isSuccess(store.set(inBrowser, { ...all, [owner]: [...others, ...next] }));
            yield* present;
            return isKept;
          }),
        );
      const drop = (key: string) => Effect.asVoid(change(Array.filter((entry) => entry.key !== key)));
      const mark = (key: string, values: Partial<Entry>) =>
        change(Array.map((entry) => (entry.key === key ? { ...entry, ...values } : entry)));

      const perform = Deed.match({
        Reply: ({ input, ticketId: id }) =>
          input.internal === true
            ? Effect.as(staffTickets.answer({ params: { id }, payload: { input } }), done)
            : Effect.map(staffTickets.answerSoon({ params: { id }, payload: { input } }), (soon) =>
                over(Upshot.cases.Soon.make({ sending: soon })),
              ),
        Settle: ({ isDone, todos }) => Effect.as(planning.settleTodos({ payload: { isDone, todos } }), done),
        SettleStep: ({ isDone, stepId, todoId: id }) =>
          Effect.as(planning.settleStep({ params: { id, stepId }, payload: { isDone } }), done),
        AddTodo: ({ input }) => Effect.as(planning.addTodo({ payload: input }), done),
        AddNote: ({ input }) => Effect.as(planning.addNote({ payload: input }), done),
      });
      const attempt = ({ deed, key }: Pick<Entry, "deed" | "key">): Effect.Effect<Verdict> =>
        perform(deed).pipe(
          HttpApiClientError.wrap,
          keyed(key),
          Effect.timeoutOrElse({
            duration: patience,
            orElse: () => Effect.andThen(lose, unreachable),
          }),
          Effect.catch((failure) =>
            Effect.succeed<Verdict>(isPassing(failure) ? { _tag: "Later" } : { _tag: "Stopped", failure }),
          ),
        );

      /**
       * Sends what waits, one after the other, until the server does not answer. With `mine` it ends with that one, and
       * answers what has come of it.
       */
      const carry = (mine: string | null): Effect.Effect<Verdict> =>
        sending(
          Effect.gen(function* () {
            while (true) {
              const all = yield* present;
              // Another window may have sent it meanwhile.
              if (mine !== null && !Array.some(all, ({ key }) => key === mine)) return done;
              const next = Array.findFirst(all, ({ stop }) => stop === null);
              if (Option.isNone(next) || (yield* SubscriptionRef.get(lostSince)) !== null) return { _tag: "Later" };
              const { key, triedAt } = next.value;
              const now = yield* DateTime.now;
              if (triedAt !== null && DateTime.isLessThan(DateTime.addDuration(triedAt, repeatableFor), now)) {
                yield* mark(key, { stop: Stop.cases.Late.make({}) });
                continue;
              }
              // It is written down before, as this window may be gone before the answer is there.
              if (triedAt === null) yield* mark(key, { triedAt: now });
              const verdict = yield* attempt(next.value);
              if (verdict._tag === "Later") return verdict;
              if (verdict._tag === "Over") {
                yield* drop(key);
                yield* PubSub.publish(news, "passed");
              } else yield* mark(key, { stop: Stop.cases.Refused.make({ failure: verdict.failure }) });
              if (key === mine) return verdict;
            }
          }),
        );

      return Outbox.of({
        entries,
        news: Stream.fromPubSub(news),
        open: (owner) => Effect.andThen(Ref.set(whose, owner), present),
        give: Effect.fnUntraced(function* (deed) {
          const key = yield* random.uuidV4();
          yield* Ref.update(awaited, Array.append(key));
          const doing = Effect.gen(function* () {
            const entry: Entry = { key, at: yield* DateTime.now, triedAt: null, stop: null, deed };
            const isKept = yield* change(Array.append(entry));
            // Without a place for it there is only now.
            const verdict = yield* isKept ? carry(key) : attempt(entry);
            if (verdict._tag !== "Later" || !isKept) return verdict;
            yield* PubSub.publish(news, "kept");
            return over(Upshot.cases.Kept.make({}));
          });
          // Whoever goes on from the page does not stop it. A refusal that they do not hear of any more stays here.
          const verdict = yield* Effect.flatMap(Effect.forkIn(doing, scope), Fiber.join).pipe(
            Effect.tap(({ _tag }) => (_tag === "Stopped" ? drop(key) : Effect.void)),
            Effect.ensuring(
              Effect.andThen(
                Ref.update(
                  awaited,
                  Array.filter((one) => one !== key),
                ),
                present,
              ),
            ),
          );
          if (verdict._tag === "Over") return verdict.outcome;
          return yield* verdict._tag === "Stopped" ? verdict.failure : unreachable;
        }),
        carryOn: Effect.asVoid(carry(null)),
        insist: Effect.fnUntraced(function* (key) {
          const fresh = yield* random.uuidV4();
          const found = Array.findFirst(yield* present, (entry) => entry.key === key);
          if (Option.isNone(found)) return;
          const again = { key: fresh, triedAt: null, stop: null, deed: insisting(found.value.deed) };
          // The button for it goes with the former key, and must not take this with it.
          yield* Effect.flatMap(Effect.forkIn(Effect.andThen(mark(key, again), carry(null)), scope), Fiber.join);
        }),
        drop,
        forget: writing(
          Effect.gen(function* () {
            const owner = yield* Ref.getAndSet(whose, null);
            if (owner !== null) yield* Effect.ignore(store.set(inBrowser, Record.remove(yield* drawer, owner)));
            yield* SubscriptionRef.set(entries, []);
          }),
        ),
      });
    }),
  ).pipe(Layer.provide(SecureRandom.layerWebCrypto));
}
