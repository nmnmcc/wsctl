import { Answers, type Importer } from "@nmnmcc/wsctl/plugin";
/** What a WISECP has on sale. It tells no prices of products, but those of add-ons and of domains. */
import { Array, BigDecimal, Effect, Number, Option, Record, Schema, String } from "effect";

import { entryIn, spokenIn } from "./Asking.ts";

const { decimalIn, idIn, isEntry, isNothing, isYes, partsOf, plainly, text, yes } = Answers;

const months: Readonly<Record<string, number>> = { month: 1, year: 12 };
const cycles: Readonly<Record<number, string>> = {
  1: "monthly",
  3: "quarterly",
  6: "semiannually",
  12: "annually",
  24: "biennially",
  36: "triennially",
};

/** How often something is paid, by its unit and how many of it. One that wsctl does not know is found by the check. */
export const cycleOf = (entry: Answers.Entry): string => {
  const [period, times] = [text(entry, "period"), Option.getOrElse(Number.parse(text(entry, "period_time")), () => 1)];
  if (period === "none") return "onetime";
  return cycles[(months[period] ?? 0) * times] ?? `${times} ${period}`;
};

/** What a module is called there and here. */
export const moduleIn = (entry: Answers.Entry, name = "module"): string => {
  const module = text(entry, name);
  return module === "none" ? "" : String.toLowerCase(module);
};

const isOn = (entry: Answers.Entry): boolean => text(entry, "status") === "active";

const productOf = (product: Answers.Entry, language: string) => {
  const words = spokenIn(product, "langs", language);
  return Effect.map(plainly(text(words, "description") || text(words, "content")), (description) => ({
    id: text(product, "id"),
    productGroup: text(entryIn(product, "category"), "name") || text(product, "group_type") || text(product, "type"),
    name: text(words, "title"),
    description,
    kind: { hosting: "hosting", server: "server" }[text(product, "type")] ?? "other",
    // Nobody can order what has no price, and staff have to enter that here.
    status: isOn(product) ? "draft" : "retired",
    panel: moduleIn(product),
    // What a module has to know is its own matter, and the example of the reference has the package there.
    package: text(entryIn(product, "module_data"), "plan"),
    taxed: isYes(product, "tax_exempt") ? "no" : "yes",
    stock: text(product, "stock"),
  }));
};

/** What one choice of an add-on costs, which stands by the currency in some and by itself in others. */
const pricesOf = (option: Answers.Entry, currencies: ReadonlyMap<string, string>) => {
  const { pricing } = option;
  return isEntry(pricing)
    ? Array.flatMap(Record.toEntries(pricing), ([id, price]) =>
        isEntry(price) && isYes(price, "enabled")
          ? [{ currency: currencies.get(id) ?? id, price: text(price, "amount") }]
          : [],
      )
    : [{ currency: currencies.get(text(option, "cid")) ?? "", price: text(option, "amount") }];
};

export const addonName = (addon: string, option: string): string => `addon-${addon}-${option}`;

/** An add-on is one product for each of its choices, as each has a time and a price of its own there. */
const addonsOf = (
  addon: Answers.Entry,
  products: ReadonlyArray<Answers.Entry>,
  language: string,
  currencies: ReadonlyMap<string, string>,
) => {
  const id = text(addon, "id");
  const words = spokenIn(addon, "langs", language);
  const parents = Array.filter(
    products,
    ({ addon_ids: ids }) => Array.isArray(ids) && Array.some(ids, (each) => text({ each }, "each") === id),
  );
  const options = partsOf(words, "options");
  return Array.map(options, (option) => {
    const own = addonName(id, text(option, "id"));
    return {
      product: {
        id: own,
        parents: Array.join(
          Array.map(parents, (product) => text(product, "id")),
          " ",
        ),
        name: options.length === 1 ? text(words, "name") : `${text(words, "name")} (${text(option, "name")})`,
        status: isOn(addon) && !isYes(option, "hidden") ? "listed" : "retired",
        taxed: isYes(addon, "tax_exempt") ? "no" : "yes",
        quantities: text(addon, "type") === "quantity" ? "several" : "",
      },
      prices: Array.map(pricesOf(option, currencies), ({ currency, price }) => ({
        product: own,
        currency,
        cycle: cycleOf(option),
        price,
      })),
    };
  });
};

const operations = { register: "register", transfer: "transfer", renew: "renewal" };

/** The prices of an extension stand by what is done, for how many years and in which currency. */
const termsOf = (extension: Answers.Entry) => {
  const pricing = entryIn(extension, "pricing");
  const priceOf = (operation: string, years: string, currency: string): string => {
    const price = entryIn(entryIn(entryIn(pricing, operation), years), currency);
    return isYes(price, "status") ? text(price, "amount") : "";
  };
  const register = entryIn(pricing, operations.register);
  return Array.flatMap(Record.keys(register), (term) =>
    Array.flatMap(Record.keys(entryIn(register, term)), (currency) => {
      const prices = Record.map(operations, (operation) => priceOf(operation, term, currency));
      return prices.register === ""
        ? []
        : [{ extension: `.${text(extension, "extension")}`, currency, term, ...prices }];
    }),
  );
};

const features = ["dns_manage", "forwarding", "whois_privacy"];

export const catalogueOf = Effect.fnUntraced(function* ({
  addons,
  currencies,
  extensions,
  language,
  products,
}: {
  readonly addons: ReadonlyArray<Answers.Entry>;
  readonly currencies: ReadonlyMap<string, string>;
  readonly extensions: ReadonlyArray<Answers.Entry>;
  readonly language: string;
  readonly products: ReadonlyArray<Answers.Entry>;
}) {
  const more = Array.flatMap(addons, (addon) => addonsOf(addon, products, language, currencies));
  return {
    lines: {
      products: [
        ...(yield* Effect.forEach(products, (product) => productOf(product, language))),
        ...Array.map(more, ({ product }) => product),
      ],
      prices: Array.flatMap(more, ({ prices }) => prices),
      extensions: Array.map(extensions, (extension) => ({
        name: `.${text(extension, "extension")}`,
        registrar: moduleIn(extension),
        onSale: isOn(extension) ? "yes" : "no",
        authCode: isYes(entryIn(extension, "features"), "epp_code") ? "yes" : "no",
      })),
      terms: Array.flatMap(extensions, termsOf),
    } satisfies Importer.Lines,
    unpriced: Array.filter(extensions, (extension) =>
      Array.some(features, (feature) => isYes(entryIn(extension, "features"), feature)),
    ).length,
  };
});

/** Whether a condition holds something, in whichever way it is written. */
const isGiven = (condition: unknown): boolean =>
  Array.isArray(condition)
    ? Array.isReadonlyArrayNonEmpty(condition)
    : isEntry(condition)
      ? Array.isReadonlyArrayNonEmpty(Record.keys(condition))
      : false;

const written = Schema.encodeUnknownOption(Schema.fromJsonString(Schema.Json));

const conditions = ["product_services", "validity_cycles", "required_products", "required_product_cycles"];
const switches = ["auto_apply", "onetime_use_per_order", "dealership_only"];

const promotionOf = (coupon: Answers.Entry, currencies: ReadonlyMap<string, string>) => {
  const isAmount = text(coupon, "type") === "amount";
  const [lasting, most] = [decimalIn(coupon, "recurring_num"), decimalIn(coupon, "max_uses")];
  // Nobody says how products and cycles are written there, so they stand as they are for whoever looks at it.
  const beyond = [
    ...Array.flatMap(conditions, (name) =>
      isGiven(coupon[name]) ? [`${name}: ${Option.getOrElse(written(coupon[name]), () => "?")}`] : [],
    ),
    ...Array.flatMap(switches, (name) => (isYes(coupon, name) ? [name] : [])),
    ...(isNothing(text(coupon, "min_amount"))
      ? []
      : [`min_amount: ${text(coupon, "min_amount")} ${currencies.get(text(coupon, "min_amount_currency_id")) ?? ""}`]),
  ];
  const left = BigDecimal.subtract(most, decimalIn(coupon, "uses"));
  return {
    row: {
      code: text(coupon, "code"),
      kind: isAmount ? "amount" : "percent",
      value: text(coupon, isAmount ? "amount" : "rate"),
      currency: isAmount ? (currencies.get(text(coupon, "currency_id")) ?? "") : "",
      recurring: yes(isYes(coupon, "recurring")),
      // The first use counts there as well.
      renewals:
        isYes(coupon, "recurring") && BigDecimal.isPositive(lasting)
          ? BigDecimal.format(BigDecimal.subtract(lasting, BigDecimal.fromBigInt(1n)))
          : "",
      startsOn: text(coupon, "start_date"),
      endsOn: text(coupon, "due_date"),
      maxUses: BigDecimal.isZero(most) ? "" : BigDecimal.format(left),
      oncePerCustomer: yes(isYes(coupon, "apply_once")),
      newCustomersOnly: yes(isYes(coupon, "new_signups_only")),
      presentCustomersOnly: yes(isYes(coupon, "existing_customers_only")),
      notes: Array.join([...Array.filter([text(coupon, "notes")], String.isNonEmpty), ...beyond], "\n"),
    },
    isUsable:
      isOn(coupon) &&
      !isNothing(text(coupon, isAmount ? "amount" : "rate")) &&
      (BigDecimal.isZero(most) || BigDecimal.isPositive(left)),
    isBeyond: Array.isReadonlyArrayNonEmpty(beyond),
  };
};

/** The coupons that can be used on a day or later. */
export const promotionsOf = (
  coupons: ReadonlyArray<Answers.Entry>,
  currencies: ReadonlyMap<string, string>,
  today: string,
) => {
  const usable = Array.filter(
    Array.map(coupons, (coupon) => promotionOf(coupon, currencies)),
    ({ isUsable, row }) => isUsable && (row.endsOn === "" || row.endsOn >= today),
  );
  return {
    rows: Array.map(usable, ({ row }) => row),
    lapsed: coupons.length - usable.length,
    conditional: Array.filter(usable, ({ isBeyond }) => isBeyond).length,
  };
};

/** The taxes by country and state, and the rate for everybody else. */
export const taxesOf = (taxation: Answers.Entry, rules: ReadonlyArray<Answers.Entry>) => {
  const nameOf = (rule: Answers.Entry) =>
    Array.join(
      Array.filter(
        Array.map(partsOf(rule, "rates"), (part) => text(part, "name")),
        String.isNonEmpty,
      ),
      ", ",
    ) || "Tax";
  return isYes(taxation, "enabled")
    ? [
        ...(isNothing(text(taxation, "rate"))
          ? []
          : [{ id: "default", name: "Tax", taxRate: text(taxation, "rate"), country: "", area: "" }]),
        ...Array.map(rules, (rule) => ({
          id: `${text(rule, "country_id")}-${text(rule, "state_id")}`,
          name: nameOf(rule),
          taxRate: text(rule, "tax_rate"),
          country: text(rule, "cc"),
          area: idIn(rule, "state_id") === "" ? "" : text(rule, "state_name"),
        })),
      ]
    : [];
};
