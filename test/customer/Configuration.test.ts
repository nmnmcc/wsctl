import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Option, Schema, Struct } from "effect";

import { again, Configuration, pricedOf, usual, wantedOf } from "#customer/pages/store/Configuration";
import * as Amount from "#domain/Amount";
import { OptionId, OptionValueId, ProductId, StockWaitId } from "#domain/Ids";
import { HostName } from "#domain/Text";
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
  temporaryUnder: null,
});

/** How many are ordered of each entry that somebody finds in the form who has waited for so many. */
const orderedOf = (quantities: Quantities, quantity: number) =>
  Option.map(pricedOf(usual(server(quantities), {}, { choices: [], quantity }), which), ({ products }) =>
    Array.map(products, Struct.get("quantity")),
  );

describe("What is in the cart", () => {
  const called = { language: "en", text: "Storage" } as const;
  const monthly = { cycle: "monthly", price: Amount.Amount.make(990), setupFee: Amount.zero } as const;
  const large = OptionValueId.make("0198f000-0000-7000-8000-000000000005");
  const size = OptionId.make("0198f000-0000-7000-8000-000000000003");
  const backups = ProductId.make("0198f000-0000-7000-8000-000000000006");
  const plan: Parameters<typeof again>[0] = {
    addons: [
      {
        id: backups,
        name: called,
        description: called,
        quantities: "several",
        offers: [{ ...monthly, with: "annually" }],
      },
    ],
    naming: "domain",
    offers: [monthly, { ...monthly, cycle: "annually" }],
    options: [
      {
        id: size,
        kind: "quantity",
        name: called,
        unit: null,
        minimum: 1,
        maximum: 8,
        step: 1,
        values: [{ id: large, name: called, offers: [monthly] }],
      },
    ],
    quantities: "scaling",
    sources: ["register", "transfer", "own", "temporary"],
    takesKey: false,
    temporaryUnder: HostName.make("web.example"),
  };
  const subject = { ...which, shelf: null, name: called };

  const read = Schema.decodeEffect(Configuration);

  /** What comes into the cart, and what comes of it if somebody opens it again and changes nothing. */
  const both = Effect.fnUntraced(function* (offered: typeof plan, written: ReturnType<typeof usual>) {
    const inCart = wantedOf(yield* read(written), subject);
    const [item] = inCart.items;
    assert.isDefined(item);
    const reopened = again(offered, item.product, inCart.domains);
    return { inCart, reopened, back: wantedOf(yield* read(reopened), subject) };
  });

  it.effect.each([
    { source: "register", name: "bücher.example", years: 2, extras: ["idProtection"], language: "de" },
    { source: "transfer", name: "ada.example", years: 1, authCode: "secret-1" },
    { source: "own", name: "ada.example" },
    { source: "temporary", name: "ada.web.example" },
  ] as const)("is configured again as it was, with a domain that is there by $source", ({ source, ...terms }) =>
    Effect.gen(function* () {
      const usually = usual(plan, { cycle: "annually", domain: source });
      assert.isNotNull(usually.domain);
      const { back, inCart, reopened } = yield* both(plan, {
        ...usually,
        quantity: 3,
        options: { [size]: { value: large, quantity: 4 } },
        addons: { [backups]: 2 },
        domain: { ...usually.domain, ...terms },
      });
      assert.deepStrictEqual(back, inCart);
      assert.strictEqual(reopened.domain?.source, source);
      assert.strictEqual(reopened.domain?.name, terms.name);
    }),
  );

  it.effect.each([null, "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJ2kPq1nYbYzXy0m0c3v5l1m2n3o4p5q6r7s8t9u0v1w ada"])(
    "is a server with its name, and with the key %s",
    (sshKey) =>
      Effect.gen(function* () {
        const one = usual(server("several"), {});
        const { back, inCart } = yield* both(server("several"), { ...one, hosts: ["vps.example.org"], sshKey });
        assert.deepStrictEqual(back, inCart);
      }),
  );

  it.effect("is as it is at first where it is offered no longer like that", () =>
    Effect.gen(function* () {
      const usually = usual(plan, { cycle: "annually", domain: "transfer" });
      assert.isNotNull(usually.domain);
      const less = { ...plan, offers: [monthly] as const, sources: ["own"] as const, addons: [] };
      const { reopened } = yield* both(less, { ...usually, domain: { ...usually.domain, name: "ada.example" } });
      // The domain is ordered all the same, so it is known.
      assert.deepStrictEqual(reopened, usual(less, {}, { choices: [], quantity: 1 }, "ada.example"));
    }),
  );
});

describe("What was waited for", () => {
  it("is as many servers with a name each, and not as many for each name", () => {
    assert.deepStrictEqual(orderedOf("several", 3), Option.some([1, 1, 1]));
  });

  it("is one server where one has a quantity of its own", () => {
    assert.deepStrictEqual(orderedOf("scaling", 3), Option.some([3]));
  });
});
