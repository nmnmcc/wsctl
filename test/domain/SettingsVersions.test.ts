/** What of a draft is published as long as nobody chooses. */
import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Schema } from "effect";

import { Settings } from "#domain/Settings";
import { publishableIn, type RuleName, type RulesChange } from "#domain/SettingsVersions";

describe("What can be published at once", () => {
  it.effect("is all that is right and waits for no time, and nobody is asked for it who they are", () =>
    Effect.gen(function* () {
      const now = yield* Schema.decodeEffect(Settings)({});
      const offered = (rules: RulesChange, among: ReadonlyArray<RuleName>, mayDoAll = true) =>
        publishableIn(
          { now, rules, changes: Array.map(among, (rule) => ({ rule, publishAt: null })) },
          (needed) => mayDoAll || needed !== "all",
        );
      const fine = { dailyHour: 5, passwordLength: 14 };
      assert.deepStrictEqual(offered(fine, ["passwordLength", "dailyHour"]), ["dailyHour"]);
      // What needs that is offered once it is alone, to those who may do it.
      assert.deepStrictEqual(offered({ passwordLength: 14 }, ["passwordLength"]), ["passwordLength"]);
      assert.deepStrictEqual(offered({ passwordLength: 14 }, ["passwordLength"], false), []);
      // What does not fit stays there, and does not keep the others back.
      assert.deepStrictEqual(
        offered({ dailyHour: 5, suspendAfter: 9, terminateAfter: 3 }, ["terminateAfter", "dailyHour"]),
        ["dailyHour"],
      );
    }),
  );
});
