/** Which key wsctl seals with is the same for all who work on one installation. */
import { NodeHttpClient, NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Fiber, Layer, Path, Schema, Struct } from "effect";

import { Examination } from "#domain/Health";

import * as TestDatabase from "../support/database.ts";
import { type Environment, installedBy, run, serving } from "../support/program.ts";

const examined = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.toCodecJson(Examination)));

const newKey = "ZmVkY2JhOTg3NjU0MzIxMGZlZGNiYTk4NzY1NDMyMTA=";

/** An installation with its environment, and the same with other keys. */
const some = Effect.gen(function* () {
  const env: Environment = yield* installedBy((yield* Path.Path).resolve("."));
  const { WSCTL_SECRET_KEY: oldKey = "" } = env;
  return { env, withKeys: (keys: string): Environment => ({ ...env, WSCTL_SECRET_KEY: keys }), oldKey };
});

/** What a command says to somebody with these keys that has nothing to do with them. */
const isLetIn = (env: Environment) => Effect.map(run(["unlock"], env), ({ code, err }) => ({ code, err }));
const yes = { code: 0, err: "" };
const no = {
  code: 78,
  err: "WSCTL_SECRET_KEY lacks the key with which wsctl seals what it stores. Add that one, also behind another. If it is lost, run `wsctl reseal`, and wsctl goes on without all that it has sealed.\n",
};

const settled = Layer.mergeAll(NodeServices.layer, NodeHttpClient.layerFetch, TestDatabase.copying);

/** Each command is a program of its own that has to start. */
const patience = 180_000;

layer(settled, { excludeTestServices: true, timeout: "2 minutes" })("The key of what is stored", (it) => {
  it.effect(
    "ends whoever serves without it as soon as another one takes its place",
    () =>
      Effect.gen(function* () {
        const { env, oldKey, withKeys } = yield* some;
        const both = withKeys(`${newKey},${oldKey}`);
        const server = yield* serving(env, ".");
        assert.strictEqual((yield* run(["reseal"], both)).err, "");
        const { code, err } = yield* Fiber.join(server.end);
        assert.deepStrictEqual({ code, err }, no);

        const again = yield* run(["serve"], env);
        assert.deepStrictEqual({ code: again.code, err: again.err }, no);
        const { checks } = yield* examined((yield* run(["doctor", "--json"], env)).out);
        assert.deepStrictEqual(
          Array.map(
            Array.filter(checks, ({ ok }) => !ok),
            Struct.get("name"),
          ),
          ["SealingKeyMissing"],
        );
        assert.deepStrictEqual(yield* isLetIn(env), no);

        // Nobody ends who has both, in whichever order.
        assert.deepStrictEqual(yield* isLetIn(both), yes);
        assert.deepStrictEqual(yield* isLetIn(withKeys(`${oldKey},${newKey}`)), yes);
        assert.deepStrictEqual(yield* isLetIn(env), yes);
        assert.deepStrictEqual(yield* isLetIn(withKeys(newKey)), no);
      }),
    patience,
  );

  it.effect(
    "is never replaced by mistake, but only once somebody says that it is lost",
    () =>
      Effect.gen(function* () {
        const { env, withKeys } = yield* some;
        assert.deepStrictEqual(yield* isLetIn(env), yes);
        const other = withKeys(newKey);
        assert.deepStrictEqual(yield* isLetIn(other), no);
        assert.deepStrictEqual(yield* isLetIn(env), yes);
        assert.strictEqual((yield* run(["reseal"], other)).err, "");
        assert.deepStrictEqual(yield* isLetIn(other), yes);
        assert.deepStrictEqual(yield* isLetIn(env), no);
      }),
    patience,
  );
});
