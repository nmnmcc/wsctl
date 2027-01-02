import { Answers, type Importer } from "@nmnmcc/wsctl/plugin";
/** What is sold at a Clientexec. The extensions of domains are products there as well, in groups of their own. */
import { Array, Effect, Option, Record, String } from "effect";

const { isNothing, isYes, partsOf, plainly, text, yes } = Answers;

/** A cycle by its ID there. What is paid once has none. */
export interface Rhythm {
  readonly cycle: string;
  readonly months: number;
}

const once: Rhythm = { cycle: "onetime", months: 0 };
export const isOnce = ({ cycle }: Rhythm): boolean => cycle === once.cycle;

const cycles: Readonly<Record<number, string>> = {
  1: "monthly",
  3: "quarterly",
  6: "semiannually",
  12: "annually",
  24: "biennially",
  36: "triennially",
};

/** The units are written in the language of whoever the key belongs to, which has to be English. */
const units: ReadonlyArray<readonly [pattern: RegExp, months: number]> = [
  [/^month/i, 1],
  [/^year/i, 12],
];

/**
 * The cycles by their ID and by their name, as some answers say one and some the other. One that wsctl does not know keeps
 * its name, and is found by the check.
 */
export const rhythmsOf = (billingCycles: ReadonlyArray<Answers.Entry>): ReadonlyMap<string, Rhythm> =>
  new Map([
    ["0", once],
    ...Array.flatMap(billingCycles, (cycle): ReadonlyArray<readonly [string, Rhythm]> => {
      const id = text(cycle, "id");
      const unit = Array.findFirst(units, ([pattern]) => pattern.test(text(cycle, "time_unit")));
      const months = Option.match(unit, {
        onNone: () => 0,
        onSome: ([, each]) => each * Number(text(cycle, "amount_of_units")),
      });
      const rhythm = { months, cycle: cycles[months] ?? text(cycle, "name") };
      return id === "0"
        ? []
        : [
            [id, rhythm],
            [text(cycle, "name"), rhythm],
          ];
    }),
  ]);

/** What a product costs in one currency and cycle. */
export interface Price {
  readonly currency: string;
  readonly rhythm: Rhythm;
  readonly told: Answers.Entry;
}

export const pricesIn = (product: Answers.Entry, rhythms: ReadonlyMap<string, Rhythm>): ReadonlyArray<Price> =>
  Array.flatMap(partsOf(product, "pricing"), (pricing) =>
    Array.flatMap(partsOf(pricing, "cycles"), (told) => {
      const id = text(told, "billing_cycle_id");
      const rhythm = rhythms.get(id) ?? { cycle: text(told, "billing_cycle_name") || id, months: 0 };
      // What is not offered is told as well.
      return told["included"] === false ? [] : [{ currency: text(pricing, "currency"), rhythm, told }];
    }),
  );

const groupTypes = { hosting: "1", domain: "3" };
export const isExtension = (product: Answers.Entry): boolean => text(product, "group_type") === groupTypes.domain;

const paidFor = (prices: ReadonlyArray<Price>): Importer.PayType => {
  const paying = Array.filter(prices, ({ told }) => !isNothing(text(told, "price")));
  if (Array.isReadonlyArrayEmpty(paying)) return "free";
  return Array.every(paying, ({ rhythm }) => isOnce(rhythm)) ? "onetime" : "recurring";
};

const productOf = (product: Answers.Entry, rhythms: ReadonlyMap<string, Rhythm>) => {
  const stock = product["stock"];
  return Effect.map(plainly(text(product, "description")), (description) => ({
    id: text(product, "id"),
    productGroup: text(product, "group_name"),
    name: text(product, "name"),
    description,
    kind: text(product, "group_type") === groupTypes.hosting ? "hosting" : "other",
    status: "",
    paid: paidFor(pricesIn(product, rhythms)),
    taxed: Array.some(partsOf(product, "pricing"), (pricing) => isYes(pricing, "taxable")) ? "yes" : "no",
    stock: Answers.isEntry(stock) && isYes(stock, "enabled") ? text(stock, "available_stock") : "",
  }));
};

/** An extension by its product, which is called `com` or `.com`. */
export const extensionNamed = (product: Answers.Entry): string =>
  `.${String.toLowerCase(String.replace(/^\./, "")(text(product, "name")))}`;

/** The products and the extensions. An extension that stands in several groups comes as it is in the first of them. */
export const catalogueOf = Effect.fnUntraced(function* (
  products: ReadonlyArray<Answers.Entry>,
  rhythms: ReadonlyMap<string, Rhythm>,
) {
  const goods = Array.filter(products, (product) => !isExtension(product));
  const endings = Array.map(
    Record.values(Array.groupBy(Array.filter(products, isExtension), extensionNamed)),
    Array.headNonEmpty,
  );
  return {
    products: yield* Effect.forEach(goods, (product) => productOf(product, rhythms)),
    prices: Array.flatMap(goods, (product) => {
      const prices = pricesIn(product, rhythms);
      // What is free has no prices here.
      return Array.flatMap(prices, ({ currency, rhythm, told }) =>
        text(told, "price") === "" || paidFor(prices) === "free"
          ? []
          : [
              {
                product: text(product, "id"),
                currency,
                cycle: rhythm.cycle,
                price: text(told, "price"),
                setupFee: text(told, "setup_fee"),
              },
            ],
      );
    }),
    extensions: Array.map(endings, (ending) => ({
      name: extensionNamed(ending),
      registrar: text(ending, "registrar"),
    })),
    terms: Array.flatMap(endings, (ending) =>
      Array.flatMap(pricesIn(ending, rhythms), ({ currency, rhythm, told }) =>
        text(told, "register") === "" || rhythm.months % 12 !== 0
          ? []
          : [
              {
                extension: extensionNamed(ending),
                currency,
                term: `${rhythm.months / 12}`,
                register: text(told, "register"),
                transfer: text(told, "transfer"),
                renew: text(told, "renew"),
              },
            ],
      ),
    ),
  };
});

/** What a promotion here takes off as well, so nobody needs to be told. */
const usual = ["package", "package_setup", "domain_registration", "domain_transfer"];

const listOf = (coupon: Answers.Entry, name: string): ReadonlyArray<string> => {
  const list = coupon[name];
  return Array.isArray(list) ? Array.map(list, (word) => text({ word }, "word")) : [];
};

/** Whether the price of a product or of a domain is among what a coupon is for. */
const isForGoods = (coupon: Answers.Entry): boolean => Array.contains(listOf(coupon, "applicable_to"), "package");

const promotionOf = (
  coupon: Answers.Entry,
  products: ReadonlyArray<Answers.Entry>,
  rhythms: ReadonlyMap<string, Rhythm>,
  currency: string,
) => {
  const wanted = Array.flatMap(partsOf(coupon, "packages"), (one) => {
    const id = text(one, "package_id");
    return Array.filter(products, (product) =>
      id === "" ? text(product, "group_id") === text(one, "group_id") : text(product, "id") === id,
    );
  });
  const goods = Array.map(
    Array.filter(wanted, (product) => !isExtension(product)),
    (product) => text(product, "id"),
  );
  const names = Array.map(Array.filter(wanted, isExtension), extensionNamed);
  const isForBoth = Array.isReadonlyArrayNonEmpty(goods) && Array.isReadonlyArrayNonEmpty(names);
  const isPercent = text(coupon, "discount_type") === "percentage";
  const given = Array.filter(listOf(coupon, "billing_cycles"), (id) => id !== "all");
  const beyond = [
    ...(isForBoth ? [`extensions: ${Array.join(names, " ")}`] : []),
    ...Array.map(
      Array.filter(listOf(coupon, "applicable_to"), (target) => !Array.contains(usual, target)),
      (target) => `applicable_to: ${target}`,
    ),
    ...(isForGoods(coupon) || Array.isReadonlyArrayEmpty(goods) ? [] : ["applicable_to: no package"]),
    ...(text(coupon, "recurring_months") === "" ? [] : [`recurring_months: ${text(coupon, "recurring_months")}`]),
  ];
  return {
    row: {
      code: text(coupon, "code"),
      kind: isPercent ? "percent" : "amount",
      value: text(coupon, "discount"),
      currency: isPercent ? "" : currency,
      recurring: yes(isYes(coupon, "recurring")),
      cycles: Array.join(
        Array.map(given, (id) => rhythms.get(id)?.cycle ?? id),
        " ",
      ),
      products: Array.join(Array.dedupe(goods), " "),
      extensions: isForBoth ? "" : Array.join(Array.dedupe(names), " "),
      startsOn: text(coupon, "start"),
      endsOn: text(coupon, "expires"),
      maxUses: text(coupon, "quantity"),
      // As it is told, for whoever decides whether it can be used here.
      notes: Array.join([...Array.filter([text(coupon, "description")], String.isNonEmpty), ...beyond], "\n"),
    },
    isOver:
      text(coupon, "quantity") === "0" ||
      isNothing(text(coupon, "discount")) ||
      (Array.isReadonlyArrayNonEmpty(partsOf(coupon, "packages")) && Array.isReadonlyArrayEmpty(wanted)),
    isBeyond: Array.isReadonlyArrayNonEmpty(beyond),
  };
};

/** The coupons that can be used on a day or later. */
export const promotionsOf = (
  coupons: ReadonlyArray<Answers.Entry>,
  products: ReadonlyArray<Answers.Entry>,
  rhythms: ReadonlyMap<string, Rhythm>,
  { currency, today }: { readonly currency: string; readonly today: string },
) => {
  const usable = Array.filter(
    Array.map(coupons, (coupon) => promotionOf(coupon, products, rhythms, currency)),
    ({ isOver, row }) => !isOver && (row.endsOn === "" || row.endsOn >= today),
  );
  return {
    rows: Array.map(usable, ({ row }) => row),
    lapsed: coupons.length - usable.length,
    conditional: Array.filter(usable, ({ isBeyond }) => isBeyond).length,
  };
};
