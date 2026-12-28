/** What somebody has asked for is done, also once they do not wait for it any more. */
import { assert, layer } from "@effect/vitest";
import { Array, Deferred, Effect, Fiber, Ref, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { HttpApiClientError } from "effect/http-api";

import { questionsOf, lasting, settling, Unattended, wholly } from "#components/Unattended";
import { Refused } from "#domain/Errors";

const here = "/tickets?open=1";

/** A client of a server that answers once it is let, and what that has begun and done until then. */
const serving = Effect.fnUntraced(function* (answer: () => Response = () => new Response(null, { status: 204 })) {
  const begun = yield* Ref.make<ReadonlyArray<string>>([]);
  const done = yield* Ref.make<ReadonlyArray<string>>([]);
  const free = yield* Deferred.make<void>();
  const server = HttpClient.make((request, { pathname }) =>
    Effect.gen(function* () {
      const asked = `${request.method} ${pathname}`;
      yield* Ref.update(begun, Array.append(asked));
      yield* Deferred.await(free);
      yield* Ref.update(done, Array.append(asked));
      return HttpClientResponse.fromWeb(request, answer());
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("https://billing.example")));
  const client = lasting(yield* Unattended)(server);

  /** Asks for something, and goes on as soon as the server has begun with it. */
  const leaving = Effect.fnUntraced(function* <A, E>(asked: Effect.Effect<A, E>) {
    const waiting = yield* Effect.forkChild(asked, { startImmediately: true });
    yield* Effect.repeat(Ref.get(begun), { until: Array.isReadonlyArrayNonEmpty });
    yield* Fiber.interrupt(waiting);
    assert.deepStrictEqual(yield* Ref.get(done), []);
    yield* Deferred.succeed(free, undefined);
  });
  return { client, done, free, leaving };
});

/** The next thing that has ended without the one who asked for it. */
const next = Unattended.use(({ ends }) => Stream.runHead(ends)).pipe(Effect.flatMap(Effect.fromOption));

layer(Unattended.layer(Effect.succeed(here)))("What somebody has asked for", (it) => {
  it.effect("is done once they have gone on, and is told of by where they asked", () =>
    Effect.gen(function* () {
      const { client, done, leaving } = yield* serving();
      yield* leaving(client.patch("/tickets/1"));
      assert.deepStrictEqual(yield* next, { failure: null, href: here });
      assert.deepStrictEqual(yield* Ref.get(done), ["PATCH /tickets/1"]);
    }),
  );

  it.effect("is told of with the reason if it was refused, or if nobody could read the answer", () =>
    Effect.gen(function* () {
      const refusal = new Refused({ rule: "ticket_changed" });
      const said = yield* Schema.encodeEffect(Refused)(refusal);
      const refusing = yield* serving(() => Response.json(said, { status: 409 }));
      yield* refusing.leaving(refusing.client.patch("/tickets/1"));
      assert.deepStrictEqual(yield* next, { failure: refusal, href: here });

      const failing = yield* serving(() => new Response("<html>", { status: 502 }));
      yield* failing.leaving(failing.client.patch("/tickets/1"));
      const failure = new HttpApiClientError.HttpApiClientError({ kind: "StatusCodeError", status: 502 });
      assert.deepStrictEqual(yield* next, { failure, href: here });
    }),
  );

  it.effect("is done as a whole if it takes several requests", () =>
    Effect.gen(function* () {
      const { client, done, leaving } = yield* serving();
      const both = yield* wholly((id: number) =>
        Effect.andThen(client.post(`/orders/${id}`), client.post(`/orders/${id}/payment`)).pipe(
          HttpApiClientError.wrap,
          Effect.asVoid,
        ),
      );
      yield* leaving(both(1));
      assert.deepStrictEqual(yield* next, { failure: null, href: here });
      assert.deepStrictEqual(yield* Ref.get(done), ["POST /orders/1", "POST /orders/1/payment"]);
    }),
  );

  it.effect("is given up if it was only a question, however that is sent", () =>
    Effect.gen(function* () {
      const reading = yield* serving();
      yield* reading.leaving(reading.client.get("/tickets/1"));
      const quoting = yield* serving();
      const { carts } = questionsOf({ carts: { quote: (path: string) => quoting.client.post(path) } });
      yield* quoting.leaving(carts.quote("/quotes"));
      // Whatever is asked for afterwards is the first of which anything is told.
      const { client, leaving } = yield* serving(() => new Response(null, { status: 500 }));
      yield* leaving(client.del("/tickets/1"));
      assert.isNotNull((yield* next).failure);
      assert.deepStrictEqual(yield* Effect.all([Ref.get(reading.done), Ref.get(quoting.done)]), [[], []]);
    }),
  );
  it.effect("is underway until it is done, whoever waits for it", () =>
    Effect.gen(function* () {
      const { isUnderway } = yield* Unattended;
      const heard = yield* Ref.make<ReadonlyArray<boolean>>([]);
      yield* Effect.forkChild(
        Stream.runForEach(isUnderway, (is) => Ref.update(heard, Array.append(is))),
        { startImmediately: true },
      );
      const { client, leaving } = yield* serving();
      yield* leaving(client.del("/tickets/1"));
      yield* next;
      yield* settling;
      assert.deepStrictEqual(yield* Ref.get(heard), [false, true, false]);
    }),
  );

  it.effect("is told of by the page alone while they wait for it", () =>
    Effect.gen(function* () {
      const attended = yield* serving(() => new Response(null, { status: 500 }));
      yield* Deferred.succeed(attended.free, undefined);
      assert.strictEqual((yield* attended.client.post("/tickets")).status, 500);
      const { client, leaving } = yield* serving();
      yield* leaving(client.del("/tickets/1"));
      assert.deepStrictEqual(yield* next, { failure: null, href: here });
    }),
  );
});
