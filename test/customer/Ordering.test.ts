/** What an order asks, for whoever places it and for whoever has somebody else decide about it. */
import { assert, it } from "@effect/vitest";
import { Array, Record } from "effect";

import { beginningOrder } from "#customer/pages/store/Ordering";
import { zero } from "#domain/Amount";
import { type AskedField, FieldKey } from "#domain/CustomFields";
import { ProductId } from "#domain/Ids";

const asking = (key: string, shape: AskedField["shape"]): AskedField => ({
  key: FieldKey.make(key),
  name: { en: key },
  description: {},
  shape,
  required: "never",
});

const plan = {
  productId: ProductId.make("0198f000-0000-7000-8000-000000000001"),
  cycle: "monthly" as const,
  refusal: null,
  lines: [],
  period: null,
  isOwnDomain: false,
  fields: [
    asking("panel_password", { _tag: "Password", pattern: null }),
    asking("project", { _tag: "Line", most: 80, pattern: null }),
  ],
};
const priced = { ids: ["plan"], quote: { products: [plan], domains: [], later: [], total: zero } };

const askedFor = (isForQuote: boolean) => {
  const { passwords, products } = beginningOrder(priced, [], { isForQuote, frame: { terms: null } });
  return Array.map([products, passwords], (parts) =>
    Record.map(parts, ({ questions }) => Array.map(questions, ({ key }) => key)),
  );
};

it("asks for passwords beside everything else, and never for a quote, as whoever accepts that could not read them", () => {
  assert.deepStrictEqual(askedFor(false), [{ plan: ["project"] }, { plan: ["panel_password"] }]);
  assert.deepStrictEqual(askedFor(true), [{ plan: ["project"] }, {}]);
});
