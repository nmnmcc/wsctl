import { assert, describe, it } from "@effect/vitest";
import { Array, String, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { BundleId, OptionValueId, ProductId } from "#domain/Ids";
import type { SellableBundle, SellableProduct } from "#domain/Selling";
import { Extension } from "#domain/Text";
import {
  blankDomain,
  lacksDomain,
  nextDomain,
  registering,
  soFar,
  usual,
  withBundle,
  withDomains,
  withoutRests,
  withProducts,
  type Written,
} from "#staff/pages/sales/OrderInput";

import { euro } from "../support/reader.ts";

const product = (id: string, values: Partial<SellableProduct> = {}): SellableProduct => ({
  id: ProductId.make(`0199a0b2-0000-7000-8000-${String.padStart(12, "0")(id)}`),
  name: {},
  group: null,
  isHidden: false,
  payType: "recurring",
  quantities: "one",
  needsName: false,
  offers: [],
  ...values,
});

const money = (amount: number) => ({ amount: Amount.make(amount), currency: euro });
const named = (name: string) => ({ ...blankDomain, name });

const free = { offers: [], payType: "free" } as const;
const machine = product("1", free);
const hosting = product("2", { ...free, needsName: true });
const unpriced = product("3");

const nothing: Written = {
  products: [],
  domains: [],
  reduction: null,
  registrant: null,
  gateway: null,
  notes: "",
  remark: "",
  affiliateId: null,
  isAccepted: true,
  isConfirmed: true,
  beginsAtOnce: false,
  invoicing: { _tag: "Sent" },
  dueOn: null,
};
const read = (written: Partial<Written>) => soFar({ ...nothing, ...written });

describe("What an order comes to while it is written", () => {
  it("is nothing as long as nothing is chosen", () => {
    assert.deepStrictEqual(read({}), { cart: null, openItems: [], openNames: [], isReductionOpen: false });
  });

  it("is known for what is filled in, and says what is not", () => {
    const { cart, openItems } = read({ products: [usual(machine), usual(unpriced)] });
    assert.deepStrictEqual(Array.map(cart?.products ?? [], Struct.get("productId")), [machine.id]);
    assert.deepStrictEqual(Array.map(openItems, Struct.get("productId")), [unpriced.id]);
  });

  it("is known before a product has the domain that it needs", () => {
    const isUnnamed = lacksDomain([machine, hosting]);
    const { cart } = read({ products: [usual(machine), usual(hosting), { ...usual(hosting), domain: "ada.example" }] });
    assert.deepStrictEqual(Array.map(cart?.products ?? [], isUnnamed), [false, true, false]);
  });

  it("has a domain once, though it was entered twice, and none that is not a name yet", () => {
    const { cart, openNames } = read({ domains: [named("ada.example"), named("ada.example"), named("ada")] });
    assert.deepStrictEqual(Array.map(cart?.domains ?? [], Struct.get("name")), ["ada.example"]);
    assert.deepStrictEqual(openNames, ["ada"]);
  });

  it("is without a discount until that is filled in", () => {
    const { cart, isReductionOpen } = read({ products: [usual(machine)], reduction: { _tag: "Code", code: "" } });
    assert.isTrue(isReductionOpen);
    assert.isNull(cart?.reduction);
  });

  it("begins in the first cycle that has a price, and asks for one if there is none", () => {
    const offered = product("4", { offers: [{ cycle: "quarterly", price: money(300), setup: money(0) }] });
    assert.deepInclude(usual(offered), { cycle: "quarterly", fees: null });
    assert.isNotNull(usual(unpriced).fees);
    assert.isNull(usual(machine).fees);
  });
});

describe("The domain of a product in an order", () => {
  const extensions = [{ extension: Extension.make(".example"), fields: [] }];
  const offered = [machine, hosting];
  const assortment = { extensions, products: offered };
  const ordered: Written = { ...nothing, products: [{ ...usual(hosting), domain: "ada.example" }, usual(hosting)] };
  const registered = { ...ordered, domains: registering([], "ada.example", "register", extensions) };
  const renamedTo = (domain: string) =>
    Array.map(registered.products, (item, index) => (index === 0 ? { ...item, domain } : item));

  it("is registered or transferred with it, and stays what it is otherwise", () => {
    assert.deepStrictEqual(Array.map(registered.domains, Struct.pick(["kind", "name"])), [
      { kind: "register", name: "ada.example" },
    ]);
    const moved = registering(registered.domains, "ada.example", "transfer", extensions);
    assert.deepStrictEqual(Array.map(moved, Struct.get("kind")), ["transfer"]);
    assert.deepStrictEqual(registering(moved, "ada.example", null, extensions), []);
  });

  it("has one name in both places, whichever of them is written", () => {
    const { domains } = withProducts(registered, renamedTo("lena.example"), assortment);
    assert.deepStrictEqual(Array.map(domains, Struct.get("name")), ["lena.example"]);
    const { products } = withDomains(registered, [named("sam.example")], offered);
    assert.deepStrictEqual(Array.map(products, Struct.get("domain")), ["sam.example", null]);
    // Another domain has nothing to do with it, and neither has one that comes or goes.
    const two = { ...registered, domains: [named("other.example"), ...registered.domains] };
    assert.deepStrictEqual(withDomains(two, registered.domains, offered).products, registered.products);
    assert.strictEqual(withProducts(two, renamedTo("lena.example"), assortment).domains[0]?.name, "other.example");
  });

  it("is what the next domain is called, unless it is there or is sold by nobody", () => {
    assert.strictEqual(nextDomain(ordered, extensions).name, "ada.example");
    assert.strictEqual(nextDomain(registered, extensions).name, "");
    assert.strictEqual(nextDomain({ ...ordered, products: renamedTo("ada.test") }, extensions).name, "");
  });
});

/** The set and the place of each part. */
const marks = ({ domains, products }: Pick<Written, "domains" | "products">) =>
  Array.map([...products, ...domains], ({ bundled }) => bundled && `${bundled.set}.${bundled.part}`);

describe("A bundle in an order", () => {
  const given = [{ value: OptionValueId.make("0199a0b2-0000-7000-8000-00000000000a"), quantity: 2 }];
  const addon = product("5");
  const start: SellableBundle = {
    id: BundleId.make("0199a0b2-0000-7000-8000-00000000000b"),
    name: { en: "Good start" },
    price: money(1000),
    parts: [
      {
        _tag: "Product",
        productId: hosting.id,
        cycle: "annually",
        quantity: 1,
        choices: given,
        addons: [{ productId: addon.id, quantity: 3 }],
      },
      { _tag: "Domain", extensions: [], kinds: ["transfer"], years: 2, extras: ["idProtection"] },
    ],
  };
  const offered = [machine, hosting];
  const once = withBundle(nothing, start, offered);

  it("comes with all of its parts, as it has them", () => {
    assert.deepStrictEqual(marks(once), ["1.0", "1.1"]);
    assert.deepInclude(once.domains[0], { kind: "transfer", years: 2, extras: ["idProtection"] });
    const { cart } = read({ ...once, domains: Array.map(once.domains, (one) => ({ ...one, name: "ada.example" })) });
    assert.deepInclude(cart?.products[0], {
      cycle: "annually",
      choices: given,
      addons: [{ productId: addon.id, quantity: 3, fees: null }],
    });
  });

  it("has its price once all of its parts are filled in", () => {
    const { cart, openNames } = read(once);
    assert.deepStrictEqual(openNames, [""]);
    assert.isUndefined(cart?.products[0]?.bundled);
  });

  it("is told from another one of the same", () => {
    const twice = withBundle(once, start, offered);
    assert.deepStrictEqual(marks(twice), ["1.0", "2.0", "1.1", "2.1"]);
    const second = { products: Array.drop(twice.products, 1), domains: Array.drop(twice.domains, 1) };
    assert.deepStrictEqual(marks(withBundle(second, start, offered)), ["2.0", "1.0", "2.1", "1.1"]);
  });

  it("is none any more without one of its parts", () => {
    assert.deepStrictEqual(marks(withoutRests(once, [start])), ["1.0", "1.1"]);
    assert.deepStrictEqual(marks(withoutRests({ ...once, domains: [] }, [start])), [undefined]);
  });

  it("has its product under its domain, unless that is another one", () => {
    const domainsOf = (name: string) => Array.map(once.domains, (one) => ({ ...one, name }));
    const entered = withDomains(once, domainsOf("ada.exam"), offered);
    assert.strictEqual(entered.products[0]?.domain, "ada.exam");
    const changed = withDomains(entered, domainsOf("ada.example"), offered);
    assert.strictEqual(changed.products[0]?.domain, "ada.example");
    assert.isNull(withDomains(changed, domainsOf(""), offered).products[0]?.domain);
    const other = { ...changed, products: Array.map(changed.products, (one) => ({ ...one, domain: "b.example" })) };
    assert.strictEqual(withDomains(other, domainsOf("c.example"), offered).products[0]?.domain, "b.example");
  });
});
