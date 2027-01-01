/** A server at the other end of a wire, as the test of a module plays it. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Struct } from "effect";

import { unreachable } from "#plugin/Failure";
import { converse } from "#plugin/Testing";
import { Wires } from "#plugin/Wires";

const bytes = (...values: ReadonlyArray<number>) => Uint8Array.from(values);

const opening = Effect.fnUntraced(function* (hostname: string) {
  const { open } = yield* Wires;
  return yield* open({ hostname, port: 700, identity: null, authority: null });
});

/** Says 1 and 2, and then whatever it hears backwards. */
const parrot = converse(({ hostname }) =>
  hostname === "away.example.com"
    ? unreachable("Later.")
    : Effect.succeed({
        greeting: bytes(1, 2),
        answer: (sent) => Effect.succeed(Uint8Array.from(Array.reverse(sent))),
      }),
);

const failing = <A, E extends { readonly detail: string }, R>(attempt: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(attempt), Struct.get("detail"));

layer(parrot)("A wire that a test plays", (it) => {
  it.effect("gives what the server says, as far as it is asked for", () =>
    Effect.gen(function* () {
      const { receive, send } = yield* opening("here.example.com");
      assert.deepStrictEqual(yield* receive(1), bytes(1));
      yield* send(bytes(3, 4));
      assert.deepStrictEqual(yield* receive(3), bytes(2, 4, 3));
      assert.strictEqual(yield* failing(receive(1)), "The answer broke off.");
    }),
  );

  it.effect("leads to nobody where the test says so", () =>
    Effect.gen(function* () {
      assert.strictEqual(yield* failing(opening("away.example.com")), "Later.");
    }),
  );
});
