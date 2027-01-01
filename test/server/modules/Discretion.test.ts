import { assert, describe, it } from "@effect/vitest";
import { Effect, Redacted, Stream } from "effect";

import { discreet } from "#server/modules/Discretion";
import { refused } from "#server/modules/ModuleError";

interface Account {
  readonly name: string;
  readonly password: Redacted.Redacted;
}

const account: Account = { name: "ada", password: Redacted.make("kept to oneself") };

/** A system that repeats everything it hears. */
const system = {
  name: "Echo",
  trial: refused("Nobody has the key 4711-0815."),
  create: ({ name, password }: Account) => refused(`${name} may not have ${Redacted.value(password)}.`),
  act: { start: (each: Account) => refused(`No machine for ${Redacted.value(each.password)}.`) },
};

/** A place for files that repeats its key, also in a folder of its own. */
const place = {
  read: (name: string) => Stream.fromEffect(refused(`${name} is not for the key 4711-0815.`)),
  list: Stream.fromEffect(refused("Nobody has the key 4711-0815.")),
};

describe("What went wrong elsewhere", () => {
  it.effect("is told without them also by what a stream brings, and by what a driver hands out", () =>
    Effect.gen(function* () {
      const { folder, list } = discreet({ ...place, folder: () => place }, Redacted.make("4711-0815"));
      const detailOf = (stream: typeof list) =>
        Effect.map(Effect.flip(Stream.runDrain(stream)), ({ detail }) => detail);
      assert.strictEqual(yield* detailOf(list), "Nobody has the key ••••••••.");
      assert.strictEqual(yield* detailOf(folder().read("a")), "a is not for the key ••••••••.");
    }),
  );

  it.effect("is told without the secrets that a driver was given", () =>
    Effect.gen(function* () {
      const { act, create, name, trial } = discreet(system, { access: [{ key: Redacted.make("4711-0815") }] });
      const detailOf = (effect: typeof trial) => Effect.map(Effect.flip(effect), ({ detail }) => detail);
      assert.strictEqual(name, "Echo");
      assert.strictEqual(yield* detailOf(trial), "Nobody has the key ••••••••.");
      assert.strictEqual(yield* detailOf(create(account)), "ada may not have ••••••••.");
      assert.strictEqual(yield* detailOf(act.start(account)), "No machine for ••••••••.");
      const lines = { ...system, trial: refused("This is no key: 4711") };
      assert.strictEqual(yield* detailOf(discreet(lines, Redacted.make("4711\n")).trial), "This is no key: ••••••••");
    }),
  );
});
