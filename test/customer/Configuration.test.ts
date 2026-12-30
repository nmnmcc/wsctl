import { assert, describe, it } from "@effect/vitest";
import { Array, Option, String, Struct } from "effect";

import { lackingOf, pricedOf, usual, wishFor } from "#customer/pages/store/Configuration";
import { CustomerRoute, type ProductWish } from "#customer/routes";
import * as Amount from "#domain/Amount";
import { OptionId, OptionValueId, ProductId, StockWaitId } from "#domain/Ids";
import type { StoreProduct } from "#domain/Store";
import { Slug } from "#domain/Text";
import type { Quantities } from "#domain/Vocabulary";

const which = {
  productId: ProductId.make("0198f000-0000-7000-8000-000000000001"),
  waitId: StockWaitId.make("0198f000-0000-7000-8000-000000000002"),
  look: { language: "en" },
} as const;

const server = (quantities: Quantities): Parameters<typeof usual>[0] => ({
  addons: [],
  naming: "hostname",
  offers: [{ cycle: "monthly", price: Amount.Amount.make(990), setupFee: Amount.zero }],
  options: [],
  quantities,
  sources: [],
  takesKey: true,
});

/** How many are ordered of each entry that somebody finds in the form who has waited for so many. */
const orderedOf = (quantities: Quantities, quantity: number) =>
  Option.map(pricedOf(usual(server(quantities), {}, { choices: [], quantity }), which), ({ products }) =>
    Array.map(products, Struct.get("quantity")),
  );

describe("What was waited for", () => {
  it("is as many servers with a name each, and not as many for each name", () => {
    assert.deepStrictEqual(orderedOf("several", 3), Option.some([1, 1, 1]));
  });

  it("is one server where one has a quantity of its own", () => {
    assert.deepStrictEqual(orderedOf("scaling", 3), Option.some([3]));
  });
});

const id = (number: number) => `0198f000-0000-7000-8000-${String.padStart(12, "0")(`${number}`)}`;
const named = (text: string) => ({ text, language: "en" as const });
const offer = (cycle: "annually" | "monthly") => ({ cycle, price: Amount.Amount.make(1200), setupFee: Amount.zero });
const value = (number: number): StoreProduct["options"][number]["values"][number] => ({
  id: OptionValueId.make(id(number)),
  name: named(`${number}`),
  offers: [offer("monthly")],
});
const range = { minimum: 0, maximum: 8, step: 2 };

/** A plan with an option of each kind, an add-on that is only paid by the year, and another of which there can be several. */
const plan: Parameters<typeof usual>[0] = {
  addons: [
    {
      id: ProductId.make(id(30)),
      name: named("Backups"),
      description: named(""),
      quantities: "one",
      offers: [{ ...offer("annually"), with: "annually" }],
    },
    {
      id: ProductId.make(id(31)),
      name: named("Address"),
      description: named(""),
      quantities: "scaling",
      offers: [
        { ...offer("monthly"), with: "monthly" },
        { ...offer("annually"), with: "annually" },
      ],
    },
  ],
  naming: "domain",
  offers: [offer("monthly"), offer("annually")],
  options: [
    {
      id: OptionId.make(id(1)),
      kind: "select",
      name: named("System"),
      unit: null,
      values: [value(10), value(11)],
      ...range,
    },
    { id: OptionId.make(id(2)), kind: "toggle", name: named("Panel"), unit: null, values: [value(12)], ...range },
    { id: OptionId.make(id(3)), kind: "quantity", name: named("Memory"), unit: null, values: [value(13)], ...range },
  ],
  quantities: "one",
  sources: ["register", "transfer", "own"],
  takesKey: false,
};

/** What an address makes of it that somebody has copied. */
const opened = (wish: ProductWish): ProductWish => {
  const params = { group: Slug.make("hosting"), product: Slug.make("starter") };
  const route = Option.getOrThrow(CustomerRoute.parse(CustomerRoute.Product.href({ params, search: wish })));
  assert(route._tag === "Product");
  return route.search;
};

describe("The link to a product", () => {
  it("leads to just what was chosen where it was copied", () => {
    const wish: ProductWish = {
      cycle: "annually",
      choice: [id(11), id(12), `${id(13)}:4`],
      addon: [id(30), `${id(31)}:3`],
      domain: "transfer",
      name: "ada.example",
      extra: ["idProtection"],
    };
    const written = usual(plan, opened(wish));
    assert.deepStrictEqual(lackingOf(wish, written), []);
    assert.deepInclude(written, {
      cycle: "annually",
      options: {
        [id(1)]: { value: id(11), quantity: 1 },
        [id(2)]: { value: id(12), quantity: 1 },
        [id(3)]: { value: id(13), quantity: 4 },
      },
      addons: { [id(30)]: 1, [id(31)]: 3 },
    });
    assert.deepInclude(written.domain, { source: "transfer", name: "ada.example", extras: ["idProtection"] });
    assert.deepStrictEqual(wishFor(plan, written), wish);
    // Nothing stands in it that whoever opens it would find anyway.
    assert.deepStrictEqual(wishFor(plan, usual(plan, {})), {});
  });

  it("leaves out what is offered no longer, and tells in which parts", () => {
    const lacking = (wish: ProductWish) => lackingOf(wish, usual(plan, opened(wish)));
    assert.deepStrictEqual(lacking({ cycle: "triennially" }), ["cycle"]);
    assert.deepStrictEqual(lacking({ choice: [id(11), id(99)] }), ["specifications"]);
    assert.deepStrictEqual(lacking({ choice: ["nothing that has an ID"] }), ["specifications"]);
    assert.deepStrictEqual(lacking({ choice: [`${id(13)}:3`] }), ["specifications"], "not in such steps");
    assert.deepStrictEqual(lacking({ quantity: 2 }), ["specifications"], "one at a time");
    assert.deepStrictEqual(lacking({ addon: [id(30)] }), ["addons"], "not by the month");
    assert.deepStrictEqual(lacking({ domain: "temporary", addon: [id(98)] }), ["domain", "addons"]);
    assert.deepStrictEqual(usual(plan, { choice: [id(99)], cycle: "triennially" }), usual(plan, {}));
  });

  it("looks for a new domain by its name, and says nothing of what somebody calls their servers", () => {
    assert.deepInclude(usual(plan, { name: "ada.example" }).domain, { wanted: "ada.example", name: "ada.example" });
    const servers = usual(server("several"), { name: "a.example", quantity: 3 });
    assert.deepStrictEqual(servers.hosts, ["a.example", "", ""]);
    assert.deepStrictEqual(wishFor(server("several"), servers), { quantity: 3 });
  });

  it("gives way to what somebody has waited for, and comes before a domain in the cart", () => {
    const kept = { choices: [{ value: OptionValueId.make(id(10)), quantity: 1 }], quantity: 1 };
    assert.strictEqual(usual(plan, { choice: [id(11)] }, kept).options[id(1)]?.value, id(10));
    assert.deepInclude(usual(plan, {}, null, "ada.example").domain, { source: "own", name: "ada.example" });
    assert.deepInclude(usual(plan, { name: "bob.example" }, null, "ada.example").domain, {
      source: "register",
      name: "bob.example",
    });
  });
});
