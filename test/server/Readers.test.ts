/** Readers of other systems, as whoever moves has them read before anything is set up here. */
import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Layer, Record, Redacted, Result, String } from "effect";

import * as Failure from "#plugin/Failure";
import * as Importer from "#plugin/Importer";
import * as Plugin from "#plugin/Plugin";
import * as Setting from "#plugin/Setting";
import { json, problemsOf, services, simulate } from "#plugin/Testing";
import { filesOf } from "#server/imports/Taken";
import type { Taken } from "#server/modules/Importer";
import type { ModuleError } from "#server/modules/ModuleError";
import * as Loader from "#server/plugins/Loader";

const settings = Setting.Struct({ key: Setting.Secret });
type Asked = typeof settings.Type;

const house = (read: (asked: Asked) => Effect.Effect<Taken, ModuleError>) =>
  Plugin.make({
    name: "house",
    texts: {
      en: {
        about: "The house",
        importers: { house: { label: "House", about: "Who", settings: { key: { label: "Key" } } } },
      },
    },
    provides: { importers: { house: Importer.make({ settings, read }) } },
  });

const readerOf = (plugin: Plugin.Plugin) =>
  Effect.gen(function* () {
    const { http } = yield* simulate(() => json({}));
    const context = yield* Layer.build(services(http));
    const [reader] = yield* Loader.readers([
      {
        source: "directory",
        origin: "/house",
        version: "1.0.0",
        directory: "/house",
        exported: Result.succeed(plugin),
      },
    ]);
    const { read } = yield* Effect.orDie(Effect.fromNullishOr(reader));
    return (key: string) => Effect.provideContext(read({ key }), context);
  });

const nothing = Effect.succeed({ plan: { source: "house" }, lines: {}, told: {} } satisfies Taken);

describe("A reader of another system", () => {
  it("has words for what it asks", () => {
    assert.deepStrictEqual(problemsOf(house(() => nothing)), []);
    const silent = { ...house(() => nothing), texts: { en: { about: "The house", importers: {} } } };
    assert.isNotEmpty(Loader.problems(silent));
  });

  it.effect("repeats no secret when it fails", () =>
    Effect.gen(function* () {
      const read = yield* readerOf(house(({ key }) => Failure.refused(`Nobody has the key ${Redacted.value(key)}.`)));
      const { detail } = yield* Effect.flip(read("sesame-open-1234"));
      assert.match(detail, /^Nobody has the key /);
      assert.notInclude(detail, "sesame");
    }),
  );

  it.effect("is not asked with settings that do not fit", () =>
    Effect.gen(function* () {
      const read = yield* readerOf(house(() => Effect.die("Nobody asks.")));
      assert.strictEqual((yield* Effect.flip(read(""))).reason, "Refused");
    }),
  );
});

describe("What was read", () => {
  it.effect("becomes a file for whatever there is, without the signs of HTML, and with columns that nobody knows", () =>
    Effect.gen(function* () {
      const customers: ReadonlyArray<Readonly<Record<string, string>>> = [
        { id: "7", name: "R&amp;D, Ada" },
        { id: "8", name: "A & B", shoes: "42" },
      ];
      const { files, told } = yield* filesOf({
        plan: { source: "house" },
        lines: { customers, services: [] },
        told: {},
      });
      assert.deepStrictEqual(Record.keys(files), ["customers"]);
      const [names, ...rows] = String.split(/\r?\n/)(String.trim(new TextDecoder().decode(files["customers"])));
      const columns = String.split(",")(names);
      assert.include(columns, "shoes");
      assert.lengthOf(rows, 2);
      assert.match(rows[0] ?? "", /"R&D, Ada"/);
      assert.match(rows[1] ?? "", /A & B/);
      assert.strictEqual(Array.length(columns), new Set(columns).size);
      assert.strictEqual(told.marked, 1);
    }),
  );
});
