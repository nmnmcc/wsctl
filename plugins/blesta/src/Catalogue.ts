import { Answers, type Importer } from "@nmnmcc/wsctl/plugin";
/** What is sold at a Blesta. The extensions of domains are packages there as well, which its plugin for domains names. */
import { Array, Effect, Option, Record, String } from "effect";

import { type Ask, entryIn, listIn, momentIn, pairsIn } from "./Asking.ts";

const { idIn, isEntry, isNothing, isYes, partsOf, plainly, politely, text, yes } = Answers;

const cycles: Readonly<Record<string, string>> = {
  "1 month": "monthly",
  "3 month": "quarterly",
  "6 month": "semiannually",
  "12 month": "annually",
  "24 month": "biennially",
  "36 month": "triennially",
  "1 year": "annually",
  "2 year": "biennially",
  "3 year": "triennially",
};

const isOnce = (pricing: Answers.Entry): boolean => text(pricing, "period") === "onetime";

/** How often something is paid. What wsctl does not know stays, and is found by the check. */
export const cycleOf = (pricing: Answers.Entry): string => {
  const said = `${text(pricing, "term")} ${text(pricing, "period")}`;
  return isOnce(pricing) ? "onetime" : (cycles[said] ?? said);
};

/** What is paid each time, as another price for the first time is only a beginning. */
const lasting = (pricing: Answers.Entry): string => text(pricing, "price_renews") || text(pricing, "price");

/** What a package does at its module. */
export const moduleOf = (thing: Answers.Entry, modules: ReadonlyMap<string, string>): string =>
  modules.get(text(thing, "module_id")) ?? "";

const pricesIn = (entry: Answers.Entry) =>
  Array.map(partsOf(entry, "pricing"), (pricing) => ({
    currency: text(pricing, "currency"),
    cycle: cycleOf(pricing),
    price: lasting(pricing),
    setupFee: text(pricing, "setup_fee"),
  }));

const paidFor = (entry: Answers.Entry): Importer.PayType => {
  const pricing = partsOf(entry, "pricing");
  if (Array.isReadonlyArrayEmpty(pricing)) return "free";
  return Array.every(pricing, isOnce) ? "onetime" : "recurring";
};

const idsOf = (entries: ReadonlyArray<Answers.Entry>): ReadonlyArray<string> =>
  Array.map(entries, (entry) => text(entry, "id"));

/** IDs are told by themselves in some answers, and with what they are of in others. */
const idsIn = (said: unknown): ReadonlyArray<string> =>
  Array.isArray(said)
    ? Array.filter(
        Array.map(said, (one) => (isEntry(one) ? text(one, "id") : text({ id: one }, "id"))),
        String.isNonEmpty,
      )
    : idsOf(listIn(said));

const spaced = (words: ReadonlyArray<string>): string => Array.join(Array.dedupe(words), " ");

const isAddon = (group: Answers.Entry): boolean => text(group, "type") === "addon";

const inGroup = (packages: ReadonlyArray<Answers.Entry>, id: string) =>
  Array.filter(packages, (one) => Array.contains(idsOf(partsOf(one, "groups")), id));

/** A package is an add-on if all of its groups are for these. Such a group says to which others it belongs. */
const productsOf = (
  packages: ReadonlyArray<Answers.Entry>,
  addonGroups: ReadonlyArray<Answers.Entry>,
  modules: ReadonlyMap<string, string>,
) => {
  const above = new Map(
    Array.map(addonGroups, (group) => [
      text(group, "id"),
      Array.flatMap(idsIn(group["parents"]), (id) => idsOf(inGroup(packages, id))),
    ]),
  );
  return Effect.forEach(packages, (one) => {
    const groups = partsOf(one, "groups");
    const shelf = Array.findFirst(groups, (group) => !isAddon(group));
    return Effect.map(plainly(text(one, "description") || text(one, "description_html")), (description) => ({
      id: text(one, "id"),
      productGroup: Option.match(shelf, { onNone: () => "", onSome: (group) => text(group, "name") }),
      parents: Option.isSome(shelf) ? "" : spaced(Array.flatMap(groups, (group) => above.get(text(group, "id")) ?? [])),
      name: text(one, "name"),
      description,
      status: text(one, "status") === "inactive" ? "retired" : "",
      paid: paidFor(one),
      panel: moduleOf(one, modules),
      package: text(pairsIn(one["meta"]), "package"),
      taxed: isYes(one, "taxable") ? "yes" : "no",
    }));
  });
};

const optionKinds: Readonly<Record<string, Importer.OptionKind>> = {
  select: "select",
  radio: "select",
  checkbox: "toggle",
  quantity: "quantity",
};
/** What is written and not chosen is a custom field here. */
const fieldKinds: Readonly<Record<string, Importer.FieldKind>> = {
  text: "line",
  textarea: "lines",
  password: "password",
};

/** An option with the packages that offer it. */
interface Offer {
  readonly option: Answers.Entry;
  readonly packages: ReadonlyArray<string>;
}

/** What there is to choose. One that is switched on or counted has one value, which says what that is. */
const valuesIn = (option: Answers.Entry) => {
  const values = partsOf(option, "values");
  return optionKinds[text(option, "type")] === "select" ? values : Array.take(values, 1);
};

const optionsOf = (offers: ReadonlyArray<Offer>) => {
  const chosen = Array.filter(offers, ({ option }) => text(option, "type") in optionKinds);
  return {
    options: Array.map(chosen, ({ option, packages }) => {
      const kind = optionKinds[text(option, "type")] ?? "";
      const [counted = {}] = kind === "quantity" ? valuesIn(option) : [];
      return {
        id: text(option, "id"),
        products: spaced(packages),
        name: text(option, "label") || text(option, "name"),
        key: text(option, "name"),
        kind,
        minimum: text(counted, "min"),
        maximum: text(counted, "max"),
        hidden: yes(isYes(option, "hidden")),
      };
    }),
    values: Array.flatMap(chosen, ({ option }) =>
      Array.map(valuesIn(option), (value) => ({
        option: text(option, "id"),
        id: text(value, "id"),
        name: text(value, "name") || text(option, "label"),
        key: text(value, "value"),
        hidden: yes(text(value, "status") === "inactive"),
      })),
    ),
    prices: Array.flatMap(chosen, ({ option }) =>
      Array.flatMap(valuesIn(option), (value) =>
        Array.flatMap(pricesIn(value), (price) =>
          isNothing(price.price) && isNothing(price.setupFee)
            ? []
            : [
                {
                  option: text(option, "id"),
                  value: optionKinds[text(option, "type")] === "select" ? text(value, "id") : "",
                  ...price,
                },
              ],
        ),
      ),
    ),
    fields: Array.flatMap(offers, ({ option, packages }) => {
      const kind = fieldKinds[text(option, "type")];
      return kind === undefined
        ? []
        : Array.map(packages, (product) => ({
            id: `${text(option, "id")}-${product}`,
            product,
            name: text(option, "label") || text(option, "name"),
            kind,
            atOrder: isYes(option, "addable") ? "yes" : "no",
            internal: yes(isYes(option, "hidden")),
          }));
    }),
  };
};

/** An extension, with the package that has its prices. */
interface Ending {
  readonly tld: Answers.Entry;
  readonly pricing: Answers.Entry;
}

const nameOf = (tld: Answers.Entry): string => String.toLowerCase(text(tld, "tld"));

const extensionsOf = (endings: ReadonlyArray<Ending>, modules: ReadonlyMap<string, string>) => ({
  extensions: Array.map(endings, ({ pricing, tld }) => ({
    name: nameOf(tld),
    registrar: moduleOf(tld, modules) || moduleOf(pricing, modules),
    authCode: isYes(tld, "epp_code") ? "yes" : "no",
  })),
  terms: Array.flatMap(endings, ({ pricing, tld }) =>
    Array.flatMap(partsOf(pricing, "pricing"), (each) =>
      text(each, "period") === "year"
        ? [
            {
              extension: nameOf(tld),
              currency: text(each, "currency"),
              term: text(each, "term"),
              register: text(each, "price"),
              transfer: text(each, "price_transfer") || text(each, "price"),
              renew: lasting(each),
            },
          ]
        : [],
    ),
  ),
});

/** What domains can have besides, of which nobody tells what it costs. */
const extras = ["dns_management", "email_forwarding", "id_protection"];

/** What a coupon takes off in each currency. A promotion here has one amount, so it is that of the company's currency. */
const reductionOf = (coupon: Answers.Entry, currency: string) => {
  const amounts = partsOf(coupon, "amounts");
  const own = Option.getOrElse(
    Option.orElse(
      Array.findFirst(amounts, (amount) => text(amount, "currency") === currency),
      () => Array.head(amounts),
    ),
    (): Answers.Entry => ({}),
  );
  const isPercent = text(own, "type") === "percent";
  const alike = (other: Answers.Entry) =>
    isPercent && text(other, "type") === "percent" && Number(text(other, "amount")) === Number(text(own, "amount"));
  return {
    kind: isPercent ? "percent" : "amount",
    value: text(own, "amount"),
    currency: isPercent ? "" : text(own, "currency"),
    others: Array.filter(amounts, (amount) => amount !== own && !alike(amount)),
  };
};

const promotionOf = (coupon: Answers.Entry, sold: Sold) => {
  const wanted = Array.map(partsOf(coupon, "packages"), (one) => text(one, "package_id"));
  const goods = Array.filter(wanted, (id) => sold.products.has(id));
  const names = Array.flatMap(wanted, (id) => Array.fromNullishOr(sold.extensions.get(id)));
  const { others, ...reduction } = reductionOf(coupon, sold.currency);
  const isForBoth = Array.isReadonlyArrayNonEmpty(goods) && Array.isReadonlyArrayNonEmpty(names);
  const most = Number(text(coupon, "max_qty"));
  const left = most - Number(text(coupon, "used_qty"));
  const beyond = [
    ...(isForBoth ? [`extensions: ${spaced(names)}`] : []),
    ...(isYes(coupon, "internal_use_only") ? ["internal_use_only"] : []),
    ...Array.map(others, (other) => `${text(other, "amount")} ${text(other, "type")} ${text(other, "currency")}`),
  ];
  return {
    row: {
      code: text(coupon, "code"),
      ...reduction,
      recurring: yes(isYes(coupon, "recurring")),
      products: spaced(goods),
      extensions: isForBoth ? "" : spaced(names),
      startsOn: momentIn(coupon, "start_date"),
      endsOn: momentIn(coupon, "end_date"),
      maxUses: most > 0 ? `${left}` : "",
      // As it is told, for whoever decides whether it can be used here.
      notes: Array.join(beyond, "\n"),
    },
    isOver:
      text(coupon, "status") === "inactive" ||
      (most > 0 && left <= 0) ||
      goods.length + names.length === 0 ||
      isNothing(reduction.value),
    isBeyond: Array.isReadonlyArrayNonEmpty(beyond),
  };
};

/** What there is to sell, and in which currency the company counts. */
interface Sold {
  readonly currency: string;
  readonly products: ReadonlySet<string>;
  /** The names of the extensions by their packages. */
  readonly extensions: ReadonlyMap<string, string>;
}

/** The coupons that can be used on a day or later, and how many more there are. */
export const promotionsOf = (coupons: ReadonlyArray<Answers.Entry>, sold: Sold, today: string) => {
  const usable = Array.filter(
    Array.map(coupons, (coupon) => promotionOf(coupon, sold)),
    ({ isOver, row }) => !isOver && (row.endsOn === "" || row.endsOn >= today),
  );
  return {
    rows: Array.map(usable, ({ row }) => row),
    lapsed: coupons.length - usable.length,
    conditional: Array.filter(usable, ({ isBeyond }) => isBeyond).length,
  };
};

/** What is hidden is only told if it is asked for. */
const hidden = { "filters[hidden]": "1" };

/** Everything that is on sale, and what was once and that somebody still has. */
export const catalogueOf = Effect.fnUntraced(function* (
  ask: Ask,
  company: string,
  modules: ReadonlyMap<string, string>,
  held: ReadonlyArray<string>,
  tlds: ReadonlyArray<Answers.Entry>,
) {
  const listings = listIn(yield* ask("packages/getAll", { company_id: company, ...hidden }));
  const known = Array.filter(
    Array.dedupe([...idsOf(listings), ...Array.map(tlds, (tld) => idIn(tld, "package_id")), ...held]),
    String.isNonEmpty,
  );
  const packages = yield* Effect.forEach(
    known,
    (package_id) => Effect.map(ask("packages/get", { package_id }), entryIn),
    politely,
  );
  const extensions = new Map(Array.map(tlds, (tld) => [text(tld, "package_id"), nameOf(tld)] as const));
  const [goods, endings] = [
    Array.filter(packages, (one) => !extensions.has(text(one, "id"))),
    Array.map(tlds, (tld) => ({
      tld,
      pricing: Option.getOrElse(
        Array.findFirst(packages, (one) => text(one, "id") === text(tld, "package_id")),
        (): Answers.Entry => ({}),
      ),
    })),
  ];
  const addonGroups = yield* Effect.forEach(
    Array.filter(listIn(yield* ask("package_groups/getAll", { company_id: company })), isAddon),
    (group) => Effect.map(ask("package_groups/get", { package_group_id: text(group, "id") }), entryIn),
    politely,
  );
  const own = new Set(idsOf(goods));
  const grouped = yield* Effect.forEach(
    listIn(yield* ask("package_option_groups/getAll", { company_id: company, ...hidden })),
    Effect.fnUntraced(function* (group) {
      const given = { option_group_id: text(group, "id") };
      const packageIds = idsIn(yield* ask("package_option_groups/getAllPackageIds", given));
      return Array.map(
        listIn(yield* ask("package_option_groups/getAllOptions", { ...given, ...hidden })),
        (option) => ({
          id: text(option, "id"),
          packages: Array.filter(packageIds, (id) => own.has(id)),
        }),
      );
    }),
    politely,
  );
  const offers = yield* Effect.forEach(
    Record.toEntries(Array.groupBy(Array.flatten(grouped), ({ id }) => id)),
    ([option_id, groups]) =>
      Effect.map(ask("package_options/get", { option_id }), (option) => ({
        option: entryIn(option),
        packages: Array.dedupe(Array.flatMap(groups, (group) => group.packages)),
      })),
    politely,
  );
  const { prices, ...options } = optionsOf(
    Array.filter(offers, (offer) => Array.isReadonlyArrayNonEmpty(offer.packages)),
  );
  return {
    extensionsByPackage: extensions,
    productIds: own,
    lines: {
      products: yield* productsOf(goods, addonGroups, modules),
      prices: [
        ...Array.flatMap(goods, (one) => Array.map(pricesIn(one), (price) => ({ product: text(one, "id"), ...price }))),
        ...prices,
      ],
      ...options,
      ...extensionsOf(endings, modules),
    },
    unpriced: Array.filter(tlds, (tld) => Array.some(extras, (name) => isYes(tld, name))).length,
  };
});
