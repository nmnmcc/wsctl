import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Schema } from "effect";

import { orAllBut, SomeDays, written } from "#domain/AllBut";
import { CustomerId } from "#domain/Ids";

const Filter = Schema.Struct({
  status: Schema.optionalKey(orAllBut(Schema.Literals(["open", "closed"]))),
  within: Schema.optionalKey(orAllBut(SomeDays)),
  id: Schema.optionalKey(orAllBut(CustomerId)),
});
const InAddress = Schema.toCodecStringTree(Filter);
const id = CustomerId.make("01a2c5ed-809a-7d8d-9ea9-45c54402e67e");

describe("AllBut", () => {
  it.effect("is told from what is asked for by the sign before it", () =>
    Effect.gen(function* () {
      const read = Schema.decodeUnknownEffect(InAddress);
      assert.deepStrictEqual(yield* read({ status: "closed", within: "30", id }), { status: "closed", within: 30, id });
      const others = { status: { allBut: "closed" }, within: { allBut: 30 }, id: { allBut: id } } as const;
      assert.deepStrictEqual(yield* read({ status: "-closed", within: "-30", id: `-${id}` }), others);
      assert.deepStrictEqual(yield* Schema.encodeEffect(InAddress)(others), {
        status: "-closed",
        within: "-30",
        id: `-${id}`,
      });
      assert.deepStrictEqual(yield* Schema.encodeEffect(Filter)(others), {
        status: "-closed",
        within: "-30",
        id: `-${id}`,
      });
      assert.deepStrictEqual(yield* read({ within: "-0" }), { within: { allBut: 0 } });
    }),
  );

  it("is nothing where there is no such thing", () => {
    const isFilter = Schema.is(Schema.toEncoded(Filter));
    const wrong = [{ status: "-new" }, { status: "--closed" }, { status: "-" }, { within: "-9999" }, { id: "-1" }];
    assert.deepStrictEqual(Array.filter(wrong, isFilter), []);
    assert.isTrue(isFilter({ status: "-open", within: "-30" }));
  });

  it("is written as an address has it", () => {
    assert.deepStrictEqual(
      [written("open"), written({ allBut: "open" }), written({ allBut: 7 })],
      ["open", "-open", "-7"],
    );
  });
});
