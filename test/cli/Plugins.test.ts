import { assert, describe, it, layer } from "@effect/vitest";
import { Effect, Layer, Ref } from "effect";
import { TestConsole } from "effect/testing";

import { commands, reportOf, run } from "#cli/Plugins";
import { ModuleName } from "#domain/Modules";
import { Database } from "#server/database/Database";
import * as Plugins from "#server/Plugins";
import type { Found } from "#server/plugins/Loader";

import { phones, told } from "../support/phones.ts";
import * as World from "../support/world.ts";

const own = {
  name: "stripe",
  source: "bundled",
  origin: "@nmnmcc/wsctl-stripe",
  version: "0.1.0",
  problems: [],
} satisfies Partial<Found>;
const pay = {
  name: "acme-pay",
  source: "npm",
  origin: "@acme/wsctl-pay@^1",
  version: "1.4.0",
  problems: [],
} satisfies Partial<Found>;

describe("What is said of the plugins of an installation", () => {
  it("names each that was added, and counts those that come with wsctl", () => {
    assert.deepStrictEqual(reportOf([own, { ...own, name: "openprovider" }, pay]), [
      "acme-pay 1.4.0 (npm, @acme/wsctl-pay@^1): loads",
      "Of those that come with wsctl, 2 load",
    ]);
  });

  it("names every one that does not load, with all reasons", () => {
    const problems = ["It has no English text.", "Its name is taken."];
    assert.deepStrictEqual(reportOf([own, { ...own, name: "openprovider", problems }, { ...pay, problems }]), [
      "openprovider 0.1.0 (bundled, @nmnmcc/wsctl-stripe): cannot be loaded",
      "  It has no English text.",
      "  Its name is taken.",
      "acme-pay 1.4.0 (npm, @acme/wsctl-pay@^1): cannot be loaded",
      "  It has no English text.",
      "  Its name is taken.",
      "Of those that come with wsctl, 1 load",
    ]);
  });
});

const plugin = ModuleName.make("our-phones");
const sweep = (given: Readonly<Record<string, string>>) => run({ plugin, command: ModuleName.make("sweep"), given });

layer(
  World.layer.pipe(
    Layer.provide(Layer.succeed(World.Others, [phones])),
    Layer.provideMerge(Layer.effectDiscard(Ref.set(told, []))),
  ),
  { buildPerTest: true },
)("The commands of plugins", (test) => {
  test.effect("are said with what each asks for, as long as their plugin is on", () =>
    Effect.gen(function* () {
      yield* commands;
      yield* Plugins.switchTo(plugin, false);
      yield* commands;
      assert.deepStrictEqual(yield* TestConsole.logLines, [
        // The other one speaks through a connector that is not in use.
        "our-phones sweep: Forgets calls\n" +
          "  Days (How old they are): --with days=…\n" +
          "  Kind (all: All, missed: Missed): --with kind=all|missed, or else all\n" +
          "  Ring: --with loud=yes|no, or else no",
        "No plugin that is on adds a command.",
      ]);
      const gone = yield* Effect.flip(sweep({}));
      World.isWith(gone, { _tag: "Ended", code: 65 });
    }),
  );

  test.effect("run with what they are told, print what they answer, and are in the log of calls", () =>
    Effect.gen(function* () {
      yield* sweep({ days: "30", kind: "missed", loud: "yes" });
      yield* sweep({ days: "7" });
      assert.deepStrictEqual(yield* TestConsole.logLines, [
        "Calls older than 30 days are gone.",
        "Ding!",
        "Calls older than 7 days are gone.",
      ]);
      assert.deepStrictEqual(yield* Ref.get(told), ["sweep 30 missed", "sweep 7 all"]);
      const logged = yield* Database.use(({ read }) => read.query.moduleLogs.findMany());
      World.isWith(logged[0], { module: "our-phones", action: "run sweep", failed: false });
    }),
  );

  test.effect("do nothing with what they have not asked for, or with what is no answer to it", () =>
    Effect.gen(function* () {
      const strange = yield* Effect.flip(sweep({ dayz: "30" }));
      World.isWith(strange, { _tag: "Ended", code: 64 });
      World.isWith(yield* Effect.flip(sweep({ kind: "all" })), {
        _tag: "Ended",
        says: "sweep asks for more:\n  Days (How old they are): --with days=…",
      });
      const wrong = yield* Effect.flip(sweep({ days: "thirty" }));
      World.isWith(wrong, {
        _tag: "Ended",
        code: 64,
        says: "sweep cannot do anything with days: Expected number.\n  Days (How old they are): --with days=…",
      });
      assert.deepStrictEqual(yield* Ref.get(told), []);
    }),
  );
});
