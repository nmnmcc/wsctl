import { assert, layer } from "@effect/vitest";
import { database, failureOf, open, problemsOf } from "@nmnmcc/wsctl/plugin/testing";
import { Effect } from "effect";

import plugin, { sepadebit } from "../src/index.ts";

const settings = {
  creditor: "Example Hosting GmbH",
  identifier: "DE98ZZZ09999999999",
  account: "DE89370400440532013000",
  bic: "",
  noticeDays: 5,
};

layer(database())("SEPA direct debit", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("tells who takes the money, and leaves the rest to wsctl", () =>
    Effect.gen(function* () {
      const { opened } = yield* open(sepadebit, settings);
      assert.deepStrictEqual(opened, {
        debits: {
          creditor: {
            name: "Example Hosting GmbH",
            identifier: "DE98ZZZ09999999999",
            number: "DE89370400440532013000",
            bic: "",
          },
          noticeDays: 5,
        },
      });
    }),
  );

  it.effect("takes no notice that banks would not have", () =>
    Effect.gen(function* () {
      assert.strictEqual((yield* failureOf(open(sepadebit, { ...settings, noticeDays: 0 }))).reason, "Refused");
    }),
  );
});
