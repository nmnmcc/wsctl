import { assert, layer } from "@effect/vitest";
import { Ids } from "@nmnmcc/wsctl/plugin";
import { customer, database, heard, json, open, problemsOf, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Effect } from "effect";

import plugin, { connector } from "../src/index.ts";

const settings = { address: "https://acme.example", apiKey: "secret" };
const invoiceId = Ids.InvoiceId.make("019b3a5e-0000-7000-8000-00000000002a");

/** Has the connector hear of an invoice that somebody has paid, and Acme answer. */
const paid = Effect.fnUntraced(function* (answer: Reply) {
  const { opened, received } = yield* open(connector, settings, () => answer);
  yield* opened.hear(yield* heard({ _tag: "InvoicePaid", invoiceId, invoice: "2026-0042" }, yield* customer("Ada")));
  return yield* received;
});

layer(database())("Acme", (it) => {
  it("loads", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("learns of a paid invoice", () =>
    Effect.gen(function* () {
      const [request] = yield* paid(json({}));
      assert.strictEqual(request?.url.href, "https://acme.example/events");
      assert.include(request?.body, invoiceId);
    }),
  );

  it.effect("is told again after a while away, and never of what it does not want", () =>
    Effect.gen(function* () {
      assert.include(yield* Effect.flip(paid({ status: 503, body: "Back soon." })), { reason: "Unreachable" });
      assert.include(yield* Effect.flip(paid({ status: 422, body: "Unknown customer." })), { reason: "Refused" });
    }),
  );
});
