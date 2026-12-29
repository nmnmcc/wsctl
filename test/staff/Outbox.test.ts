/** What staff do while the server is away is neither lost nor done twice, whatever happens to the connection and the window. */
import { assert, layer } from "@effect/vitest";
import {
  Array,
  Context,
  DateTime,
  Effect,
  Fiber,
  Layer,
  Option,
  Ref,
  Schema,
  String,
  Struct,
  SubscriptionRef,
} from "effect";
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import { KeyValueStore } from "effect/persistence";
import { TestClock } from "effect/testing";

import { AdminId, TicketId, TodoId } from "#domain/Ids";
import { clients, sendingKeys } from "#staff/Client";
import { Connection, looking } from "#staff/Connection";
import { Deed, Outbox, Upshot } from "#staff/Outbox";

const ada = AdminId.make("0199a0b2-0000-7000-8000-000000000001");
const grace = AdminId.make("0199a0b2-0000-7000-8000-000000000002");
const ticketId = TicketId.make("0199a0b2-0000-7000-8000-000000000003");

const note = (message: string) =>
  Deed.cases.Reply.make({ ticketId, number: "LEN-1", input: { message, internal: true, seen: null } });
const tick = (index: number) =>
  Deed.cases.Settle.make({
    todos: [TodoId.make(`0199a0b2-0000-7000-8000-00000000010${index}`)],
    isDone: true,
    title: `Disk ${index}`,
  });

/** How the server is: there, away, not to be heard, slow, or there with answers that get lost on the way back. */
type State = "away" | "mute" | "over" | "silent" | "slow" | "there";

/** A server that does once what comes with the same key, as wsctl does. */
class Server extends Context.Service<
  Server,
  {
    readonly state: Ref.Ref<State>;
    /** What it refuses, by a word in it. */
    readonly refuses: Ref.Ref<string | null>;
    /** On what it fails itself. */
    readonly breaks: Ref.Ref<string | null>;
    readonly asked: Ref.Ref<ReadonlyArray<string>>;
    /** What it has done, each with its key. */
    readonly done: Ref.Ref<ReadonlyArray<{ readonly key: string; readonly body: string }>>;
  }
>()("test/Server") {
  static readonly layer = Layer.effect(
    this,
    Effect.all({
      state: Ref.make<State>("there"),
      refuses: Ref.make<string | null>(null),
      breaks: Ref.make<string | null>(null),
      asked: Ref.make<ReadonlyArray<string>>([]),
      done: Ref.make<ReadonlyArray<{ readonly key: string; readonly body: string }>>([]),
    }),
  );
}

const denial = (status: number, body: object) => Response.json({ message: "", ...body }, { status });

const http = Layer.effect(
  HttpClient.HttpClient,
  Effect.gen(function* () {
    const { asked, breaks, done, refuses, state } = yield* Server;
    const { hearing } = yield* Connection;
    return HttpClient.make((request) =>
      Effect.gen(function* () {
        const lost = new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({ request }),
        });
        const now = yield* Ref.get(state);
        const key = request.headers["idempotency-key"] ?? "none";
        yield* Ref.update(asked, Array.append(key));
        if (now === "away") return yield* lost;
        if (now === "silent") return yield* Effect.never;
        if (now === "slow") yield* Effect.sleep("1 second");
        if (now === "over")
          return HttpClientResponse.fromWeb(request, denial(401, { _tag: "Unauthorized", why: "unknown" }));
        const body = request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "";
        const refused = yield* Ref.get(refuses);
        if (refused !== null && String.includes(refused)(body)) {
          return HttpClientResponse.fromWeb(request, denial(409, { _tag: "Refused", rule: "ticket_changed" }));
        }
        const broken = yield* Ref.get(breaks);
        if (broken !== null && String.includes(broken)(body)) {
          return HttpClientResponse.fromWeb(request, new Response("", { status: 500 }));
        }
        if (!Array.some(yield* Ref.get(done), (one) => one.key === key)) {
          yield* Ref.update(done, Array.append({ key, body }));
        }
        return now === "mute" ? yield* lost : HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }));
      }),
    ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("https://billing.example")), hearing, sendingKeys);
  }),
);

/** A window of the browser, whose store outlives it. */
const windowOf = Outbox.layer.pipe(
  Layer.provideMerge(clients),
  Layer.provide(http),
  Layer.provideMerge(Connection.layer),
);
const inWindow = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.scoped(
    Effect.flatMap(Layer.build(Layer.fresh(windowOf)), (services) => Effect.provideContext(effect, services)),
  );

const browser = Layer.merge(Server.layer, KeyValueStore.layerMemory);

const open = (owner = ada) => Outbox.use((outbox) => Effect.andThen(outbox.open(owner), outbox.carryOn));
const give = (deed: Deed) => Outbox.use((outbox) => outbox.give(deed));
const waiting = Outbox.use(({ entries }) => SubscriptionRef.get(entries));
const isNow = (state: State) => Server.use((server) => Ref.set(server.state, state));
/** The server is there again, and has answered something. */
const isBack = Effect.gen(function* () {
  yield* isNow("there");
  yield* SubscriptionRef.set((yield* Connection).lostSince, null);
  yield* Outbox.use(({ carryOn }) => carryOn);
});
/** What the server has done, by words in it. */
const doneOf = (...words: ReadonlyArray<string>) =>
  Server.use(({ done }) =>
    Effect.map(Ref.get(done), (all) =>
      Array.map(all, ({ body }) =>
        Option.getOrElse(
          Array.findFirst(words, (word) => String.includes(word)(body)),
          () => body,
        ),
      ),
    ),
  );

const kept = Upshot.cases.Kept.make({});
const over = Upshot.cases.Done.make({});

layer(browser, { buildPerTest: true })("What staff do", (test) => {
  test.effect("is done at once while the server is there, and leaves nothing on the device", () =>
    Effect.gen(function* () {
      yield* open();
      assert.deepStrictEqual(yield* give(note("Called back")), over);
      assert.deepStrictEqual(yield* doneOf("Called back"), ["Called back"]);
      assert.deepStrictEqual(yield* waiting, []);
    }).pipe(inWindow),
  );

  test.effect("waits while the server is away, and goes out once and in its order when that is back", () =>
    Effect.gen(function* () {
      yield* open();
      yield* isNow("away");
      assert.deepStrictEqual(yield* give(note("First")), kept);
      assert.deepStrictEqual(yield* give(tick(2)), kept);
      assert.deepStrictEqual(yield* give(note("Third")), kept);
      const { asked } = yield* Server;
      // It is not tried again and again meanwhile.
      assert.lengthOf(yield* Ref.get(asked), 1);
      yield* isBack;
      const { done } = yield* Server;
      const bodies = Array.map(yield* Ref.get(done), ({ body }) => body);
      assert.lengthOf(bodies, 3);
      assert.include(bodies[0], "First");
      assert.include(bodies[1], "isDone");
      assert.include(bodies[2], "Third");
      assert.deepStrictEqual(yield* waiting, []);
    }).pipe(inWindow),
  );

  test.effect("is done once if only the answer was lost, also in the next window and after another sign-in", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        yield* open();
        yield* isNow("mute");
        assert.deepStrictEqual(yield* give(note("Sent already")), kept);
      }).pipe(inWindow);
      const { asked, done } = yield* Server;
      assert.lengthOf(yield* Ref.get(done), 1);
      yield* Effect.gen(function* () {
        yield* isNow("over");
        yield* open();
        assert.lengthOf(yield* waiting, 1);
        yield* isBack;
        assert.deepStrictEqual(yield* waiting, []);
      }).pipe(inWindow);
      assert.lengthOf(yield* Ref.get(done), 1);
      assert.lengthOf(Array.dedupe(yield* Ref.get(asked)), 1);
    }),
  );

  test.effect("waits as well if a request hangs, as it does on a line that has gone quiet", () =>
    Effect.gen(function* () {
      yield* open();
      yield* isNow("silent");
      const giving = yield* Effect.forkChild(give(note("Into the void")), { startImmediately: true });
      yield* TestClock.adjust("30 seconds");
      assert.deepStrictEqual(yield* Fiber.join(giving), kept);
      const { lostSince } = yield* Connection;
      assert.isNotNull(yield* SubscriptionRef.get(lostSince));

      const looks = yield* Effect.forkChild(looking, { startImmediately: true });
      yield* TestClock.adjust("10 seconds");
      yield* Fiber.join(looks);
      assert.isNotNull(yield* SubscriptionRef.get(lostSince));
      yield* isNow("there");
      yield* looking;
      assert.isNull(yield* SubscriptionRef.get(lostSince));
      yield* Outbox.use(({ carryOn }) => carryOn);
      assert.deepStrictEqual(yield* waiting, []);
    }).pipe(inWindow),
  );

  test.effect(
    "stays with the reason if it is refused by then, does not hold up the rest, and can be sent all the same",
    () =>
      Effect.gen(function* () {
        yield* open();
        yield* isNow("away");
        yield* give(note("Too late"));
        yield* give(note("Fine"));
        const { refuses } = yield* Server;
        yield* Ref.set(refuses, "Too late");
        yield* isBack;
        assert.deepStrictEqual(yield* doneOf("Fine"), ["Fine"]);
        const [stopped] = yield* waiting;
        assert(stopped !== undefined);
        assert.deepNestedInclude(stopped, { "stop._tag": "Refused", "stop.failure.rule": "ticket_changed" });

        yield* Ref.set(refuses, null);
        yield* Outbox.use(({ carryOn }) => carryOn);
        assert.lengthOf(yield* waiting, 1);
        yield* Outbox.use(({ insist }) => insist(stopped.key));
        assert.deepStrictEqual(yield* waiting, []);
        const { done } = yield* Server;
        const [, last] = yield* Ref.get(done);
        assert.include(last?.body, "Too late");
        // They have looked at what is new, so it says no more what they had seen before.
        assert.notInclude(last?.body, "seen");
        assert.notStrictEqual(last?.key, stopped.key);
      }).pipe(inWindow),
  );

  test.effect("is listed as long as nobody has looked at it, and one on which the server fails holds up nothing", () =>
    Effect.gen(function* () {
      yield* open();
      yield* isNow("over");
      assert.deepStrictEqual(yield* give(note("Signed out meanwhile")), kept);
      assert.lengthOf(yield* waiting, 1);
      assert.isNull((yield* waiting)[0]?.stop);
      yield* isNow("away");
      yield* give(note("Breaks it"));
      yield* give(note("Whole"));
      const { breaks } = yield* Server;
      yield* Ref.set(breaks, "Breaks it");
      yield* isBack;
      assert.deepStrictEqual(yield* doneOf("Signed out meanwhile", "Whole"), ["Signed out meanwhile", "Whole"]);
      const left = yield* waiting;
      assert.lengthOf(left, 1);
      assert.deepNestedInclude(left[0], { "stop._tag": "Refused", "stop.failure.status": 500 });
    }).pipe(inWindow),
  );

  test.effect("fails where it was asked for if the server refuses it at once", () =>
    Effect.gen(function* () {
      yield* open();
      const { refuses } = yield* Server;
      yield* Ref.set(refuses, "Overtaken");
      assert.deepInclude(yield* Effect.flip(give(note("Overtaken"))), { _tag: "Refused", rule: "ticket_changed" });
      assert.deepStrictEqual(yield* waiting, []);
    }).pipe(inWindow),
  );

  test.effect("stays with the reason if whoever did it had gone on from the page before it was refused", () =>
    Effect.gen(function* () {
      yield* open();
      yield* isNow("slow");
      const { refuses } = yield* Server;
      yield* Ref.set(refuses, "Overtaken");
      const giving = yield* Effect.forkChild(give(note("Overtaken")), { startImmediately: true });
      yield* Fiber.interrupt(giving);
      yield* TestClock.adjust("1 second");
      const [stopped] = yield* waiting;
      assert.deepNestedInclude(stopped, { "stop._tag": "Refused", "stop.failure.rule": "ticket_changed" });
    }).pipe(inWindow),
  );

  test.effect("is not repeated by itself once the server would not know it again", () =>
    Effect.gen(function* () {
      yield* open();
      yield* isNow("mute");
      yield* give(note("Perhaps there"));
      yield* give(note("Never sent"));
      yield* TestClock.adjust("3 days");
      yield* isBack;
      assert.deepStrictEqual(yield* doneOf("Perhaps there", "Never sent"), ["Perhaps there", "Never sent"]);
      const [stopped] = yield* waiting;
      assert.deepInclude(stopped?.stop, { _tag: "Late" });
      assert.lengthOf(yield* waiting, 1);
    }).pipe(inWindow),
  );

  test.effect("belongs to whoever has done it", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        yield* open();
        yield* isNow("away");
        yield* give(note("From Ada"));
      }).pipe(inWindow);
      yield* isNow("there");
      yield* Effect.gen(function* () {
        yield* open(grace);
        assert.deepStrictEqual(yield* waiting, []);
        yield* isNow("away");
        yield* give(note("From Grace"));
        yield* Outbox.use(({ forget }) => forget);
      }).pipe(inWindow);
      assert.deepStrictEqual(yield* doneOf(), []);
      yield* isNow("there");
      yield* open().pipe(inWindow);
      assert.deepStrictEqual(yield* doneOf("From Ada", "From Grace"), ["From Ada"]);
    }),
  );

  test.effect("is left as it is if another version of wsctl has put it away", () =>
    Effect.gen(function* () {
      const store = yield* KeyValueStore.KeyValueStore;
      const Text = Schema.fromJsonString(Schema.Json);
      const foreign = { [ada]: [{ key: "one", deed: { _tag: "Unheard" } }] };
      yield* store.set("wsctl-outbox", yield* Schema.encodeEffect(Text)(foreign));
      yield* Effect.gen(function* () {
        yield* open();
        assert.deepStrictEqual(yield* give(tick(1)), over);
      }).pipe(inWindow);
      const left = yield* store.get("wsctl-outbox");
      assert.deepStrictEqual(yield* Schema.decodeUnknownEffect(Text)(left), foreign);
    }),
  );

  test.effect(
    "is kept with the time at which it was done, and what the server knows is as old as its last answer",
    () =>
      Effect.gen(function* () {
        yield* open();
        yield* give(tick(1));
        const heard = yield* DateTime.now;
        yield* TestClock.adjust("2 minutes");
        yield* isNow("away");
        yield* give(tick(2));
        assert.deepStrictEqual(yield* SubscriptionRef.get((yield* Connection).lostSince), heard);
        const now = yield* DateTime.now;
        assert.deepStrictEqual(Array.map(yield* waiting, Struct.get("at")), [now]);
      }).pipe(inWindow),
  );
});
