/**
 * What is sold at a WHMCS, as its answers tell of it. What they leave out, such as products that are gone and add-ons, is
 * found by what customers have of it, and what they do not name gets a name by which a person can tell what it is.
 */
import { Array, Effect, Option, Order, Record, String } from "effect";

import type { FieldKind, ImportFile } from "#domain/Imports";
import type { OptionKind, PayType } from "#domain/Vocabulary";

import { textOf } from "../../mail/HtmlText.ts";
import { type Entry, idIn, isEntry, isNothing, isYes, text, yes } from "../Answers.ts";
import type { Lines } from "../Reading.ts";
import { listIn } from "./Asking.ts";

/** What is asked for in one currency. */
export interface Tariff {
  readonly currency: string;
  /** The extensions with their prices. */
  readonly extensions: ReadonlyArray<Entry>;
}

/** What was told that says something about what is sold. */
export interface Said {
  readonly products: ReadonlyArray<Entry>;
  readonly tariffs: ReadonlyArray<Tariff>;
  readonly clients: ReadonlyArray<{ readonly id: string; readonly client: Entry }>;
  readonly services: ReadonlyArray<Entry>;
  readonly addons: ReadonlyArray<Entry>;
  readonly domains: ReadonlyArray<Entry>;
}

/** Services and their add-ons have IDs of their own, which can be the same, and so have the products of both. */
export const addonId = (id: string): string => `addon-${id}`;

/** What most of them say. */
const mostSaid = (said: ReadonlyArray<string>): string =>
  Option.match(
    Array.head(
      Array.sortWith(
        Record.values(Array.groupBy(said, (each) => each)),
        ({ length }) => length,
        Order.flip(Order.Number),
      ),
    ),
    { onNone: () => "", onSome: Array.headNonEmpty },
  );

/** A name can have another one before it, by which programs know what it is: `ram|Memory`. */
const named = (written: string): { readonly key: string; readonly name: string } => {
  const [before, ...rest] = String.split(written, "|");
  const name = String.trim(Array.join(rest, "|"));
  return name === "" ? { key: "", name: String.trim(before) } : { key: String.trim(before), name };
};

/** Some texts are HTML. Any other is what it says. */
export const plainly = (written: string): Effect.Effect<string> =>
  /<[a-z/!][^>]*>/i.test(written) ? Effect.map(textOf(written), String.trim) : Effect.succeed(written);

const cycleNames: Readonly<Record<string, string>> = {
  "one time": "onetime",
  "free account": "free",
  "semi-annually": "semiannually",
};

/** A cycle by what it is called there. */
export const cycleNamed = (name: string): string => {
  const said = String.toLowerCase(name);
  return cycleNames[said] ?? said;
};
export const cycleOf = (entry: Entry): string => cycleNamed(text(entry, "billingcycle"));

const cycles = [
  ["monthly", "m"],
  ["quarterly", "q"],
  ["semiannually", "s"],
  ["annually", "a"],
  ["biennially", "b"],
  ["triennially", "t"],
] as const;

/** What an amount says, if it is one: what is not offered costs less than nothing. */
const amountIn = (entry: Entry, name: string): string => {
  const amount = text(entry, name);
  return String.startsWith("-")(amount) ? "" : amount;
};

/** What something costs in each currency and cycle. What is paid once stands where others have the price of a month. */
const pricesIn = (entry: Entry, paid: ReadonlyArray<string>) =>
  Array.flatMap(isEntry(entry["pricing"]) ? Record.toEntries(entry["pricing"]) : [], ([currency, pricing]) => {
    if (!isEntry(pricing)) return [];
    const priceOf = (cycle: string, from: string, letter: string) => {
      const price = amountIn(pricing, from);
      return price === "" ? [] : [{ currency, cycle, price, setupFee: amountIn(pricing, `${letter}setupfee`) }];
    };
    return [
      ...(Array.contains(paid, "onetime") ? priceOf("onetime", "monthly", "m") : []),
      ...(Array.contains(paid, "recurring")
        ? Array.flatMap(cycles, ([cycle, letter]) => priceOf(cycle, cycle, letter))
        : []),
    ];
  });

const kinds: Readonly<Record<string, string>> = {
  hostingaccount: "hosting",
  reselleraccount: "reseller",
  server: "server",
};

/** How many of a product an order can have, in the order in which its settings offer it. */
const quantities: Readonly<Record<string, string>> = { 0: "one", 1: "several", 2: "scaling" };

const productIn = (service: Entry): string => idIn(service, "pid");

/** The products, also those that only customers still have. */
const productsOf = Effect.fnUntraced(function* ({ products, services }: Said) {
  const held = Array.groupBy(
    Array.filter(services, (service) => productIn(service) !== ""),
    productIn,
  );
  const shelves = Record.fromEntries(
    Array.flatMap(products, (product) => {
      const name = mostSaid(Array.map(held[text(product, "pid")] ?? [], (service) => text(service, "groupname")));
      return name === "" ? [] : [[text(product, "gid"), name] as const];
    }),
  );
  const shelfOf = (gid: string) => shelves[gid] ?? `Group ${gid}`;
  const listed = yield* Effect.forEach(products, (product) =>
    Effect.map(plainly(text(product, "description")), (description) => ({
      id: text(product, "pid"),
      productGroup: shelfOf(text(product, "gid")),
      name: text(product, "name"),
      description,
      kind: kinds[text(product, "type")] ?? "other",
      paid: text(product, "paytype"),
      panel: text(product, "module"),
      quantities: quantities[text(product, "allowqty")] ?? "",
      status: "",
    })),
  );
  const known = new Set(Array.map(listed, ({ id }) => id));
  const gone = Array.flatMap(Record.toEntries(held), ([id, [service]]) =>
    known.has(id)
      ? []
      : [
          {
            id,
            productGroup: text(service, "groupname") || "Discontinued",
            name: text(service, "name"),
            description: "",
            kind: "",
            paid: "",
            panel: "",
            quantities: "",
            status: "retired",
          },
        ],
  );
  return {
    rows: [...listed, ...gone],
    prices: Array.flatMap(products, (product) =>
      Array.map(pricesIn(product, [text(product, "paytype")]), (price) => ({
        product: text(product, "pid"),
        ...price,
      })),
    ),
    unnamed: Array.dedupe(
      Array.flatMap(products, (product) => {
        const gid = text(product, "gid");
        return shelves[gid] === undefined ? [gid] : [];
      }),
    ).length,
  };
});

/** What the kinds of options are called, by a number in one answer and by a word in another. */
const optionKinds: Readonly<Record<string, OptionKind>> = {
  3: "toggle",
  yesno: "toggle",
  4: "quantity",
  quantity: "quantity",
};
const kindOf = (option: Entry): OptionKind => optionKinds[String.toLowerCase(text(option, "type"))] ?? "select";

const isAlike = (one: string, other: string): boolean => String.toLowerCase(one) === String.toLowerCase(other);

/** What programs and people know an option or one of its values by. */
const nameOf = (entry: Entry) => named(text(entry, "rawName") || text(entry, "name") || text(entry, "option"));

const nothings = ["", "0", "no", "off", "none"];

/** What somebody has of an option, or an empty text if that is nothing. */
const chosenIn = (option: Entry): string => {
  const value = String.trim(text(option, "value"));
  const kind = kindOf(option);
  if (kind === "select") return named(value).name;
  if (Array.contains(nothings, String.toLowerCase(value))) return "";
  return kind === "toggle" ? "yes" : value;
};

/** What there is below an option. One that is switched on or counted has one thing there, which says what that is. */
const valuesIn = (option: Entry): ReadonlyArray<Entry> => {
  const values = listIn(option, "options");
  return kindOf(option) === "select" ? values : Array.take(values, 1);
};

/** So many products name a group of options. */
const few = 3;

/**
 * The options, with what customers have of them. What they have though nobody can choose it any more is hidden: a value, or
 * an option as a whole if their product lacks it by now.
 */
const optionsOf = ({ products, services }: Said) => {
  const names = new Map(
    Array.map([...products, ...services], (entry) => [text(entry, "pid"), text(entry, "name")] as const),
  );
  const offered = Array.groupBy(
    Array.flatMap(products, (product) =>
      Array.map(listIn(product, "configoptions"), (option) => ({
        id: text(option, "id"),
        product: text(product, "pid"),
        paid: [text(product, "paytype")],
        option,
      })),
    ),
    ({ id }) => id,
  );
  const choices = Array.flatMap(services, (service) =>
    Array.flatMap(listIn(service, "configoptions"), (option) => {
      const [id, product, value] = [text(option, "id"), productIn(service), chosenIn(option)];
      const isOffered = Array.some(offered[id] ?? [], (one) => one.product === product);
      const own = { id: isOffered ? id : `${id}-former`, product, paid: [], option, value };
      return value === "" ? [] : [{ ...own, service: text(service, "id") }];
    }),
  );
  const chosen = Array.groupBy(choices, ({ id }) => id);
  const offers = Array.map(Record.toEntries({ ...chosen, ...offered }), ([id, all]) => {
    const { option } = Array.headNonEmpty(all);
    const values = Array.map(valuesIn(option), (entry) => ({
      id: text(entry, "id"),
      ...nameOf(entry),
      hidden: "",
      entry,
    }));
    const held = kindOf(option) === "select" ? Array.map(chosen[id] ?? [], ({ value }) => value) : [];
    const gone = Array.differenceWith(isAlike)(
      Array.dedupeWith(held, isAlike),
      Array.map(values, ({ name }) => name),
    );
    return {
      id,
      option,
      kind: kindOf(option),
      products: Array.dedupe(Array.map(all, ({ product }) => product)),
      paid: Array.flatMap(all, ({ paid }) => paid),
      isGone: offered[id] === undefined,
      values: [
        ...values,
        ...Array.map(gone, (name, index) => ({ id: `former-${index + 1}`, key: "", name, hidden: "yes", entry: {} })),
      ],
    };
  });
  return {
    rows: Array.map(offers, ({ id, isGone, kind, option, products: own }) => ({
      id,
      products: Array.join(own, " "),
      // Options that the same products have stand together, under the names of these.
      optionGroup: Array.join(
        [...Array.map(Array.take(own, few), (pid) => names.get(pid) ?? pid), ...(own.length > few ? ["…"] : [])],
        ", ",
      ),
      ...nameOf(option),
      kind,
      minimum: kind === "quantity" ? text(option, "minqty") : "",
      maximum: kind === "quantity" ? idIn(option, "maxqty") : "",
      hidden: yes(isGone),
    })),
    values: Array.flatMap(offers, ({ id: option, values }) =>
      Array.map(values, ({ hidden, id, key, name }) => ({ option, id, name, key, hidden })),
    ),
    prices: Array.flatMap(offers, ({ id: option, kind, paid, values }) =>
      Array.flatMap(values, ({ entry, id }) =>
        Array.flatMap(pricesIn(entry, paid), (price) =>
          isNothing(price.price) && isNothing(price.setupFee)
            ? []
            : [{ option, value: kind === "select" ? id : "", ...price }],
        ),
      ),
    ),
    choices: Array.map(choices, ({ id: option, service, value }) => ({
      service,
      option,
      // The name of one value can be the ID of another, as with numbers of cores.
      value: Option.match(
        Array.findFirst(offers, ({ id, kind }) => id === option && kind === "select"),
        {
          onNone: () => value,
          onSome: ({ values }) =>
            Option.getOrElse(
              Option.map(
                Array.findFirst(values, ({ name }) => isAlike(name, value)),
                ({ id }) => id,
              ),
              () => value,
            ),
        },
      ),
    })),
  };
};

/** What people call what nobody else may read, in the languages in which wsctl speaks. */
const secret = /pass(?:word|wort|phrase)|kennwort|mot de passe|senha|secret|\bpin\b|パスワード|暗証|密码|密碼|口令/iu;

/** How long a line can be, behind which it is a text. */
const longestLine = 500;

/** What a field seems to be by its name and by what stands in it, as nobody tells it. */
const seemingly = (name: string, values: ReadonlyArray<string>): FieldKind => {
  if (secret.test(name)) return "password";
  if (Array.isReadonlyArrayNonEmpty(values) && Array.every(values, (value) => value === "on")) return "tick";
  return Array.some(values, (value) => value.length > longestLine || /[\r\n]/.test(value)) ? "lines" : "line";
};

/** Something that is filled in. */
interface Answered {
  readonly field: string;
  readonly name: string;
  readonly product: string;
  readonly holder: Readonly<Record<string, string>>;
  readonly value: string;
}

/** The custom fields, with what stands in them. Those that customers are asked for with an order are told with the product. */
const fieldsOf = ({ clients, products, services }: Said) => {
  const asked = Array.flatMap(products, (product) =>
    Array.map(listIn(product, "customfields"), (field) => ({ product: text(product, "pid"), field })),
  );
  const answers = [
    ...Array.flatMap(clients, ({ client, id }) =>
      Array.map(listIn(client, "customfields"), (field) => ({ holder: { customer: id }, product: "", field })),
    ),
    ...Array.flatMap(services, (service) =>
      Array.map(listIn(service, "customfields"), (field) => ({
        holder: { service: text(service, "id") },
        product: productIn(service),
        field,
      })),
    ),
  ];
  const filled = Array.map(answers, ({ field, holder, product }): Answered => ({
    field: text(field, "id"),
    name: text(field, "name"),
    product,
    holder,
    value: text(field, "value"),
  }));
  const byField = Array.groupBy(filled, ({ field }) => field);
  const valuesOf = (id: string) =>
    Array.flatMap(byField[id] ?? [], ({ value }) => (String.trim(value) === "" ? [] : [value]));
  const known = new Set(Array.map(asked, ({ field }) => text(field, "id")));
  const others = Array.flatMap(Record.toEntries(byField), ([id, [{ name, product }]]) =>
    known.has(id) ? [] : [{ id, product, name }],
  );
  return {
    rows: [
      ...Array.map(asked, ({ field, product }) => {
        const id = text(field, "id");
        const { name } = named(text(field, "name"));
        return {
          id,
          product,
          name,
          description: text(field, "description"),
          kind: seemingly(name, valuesOf(id)),
          internal: "no",
          atOrder: "yes",
          required: yes(isYes(field, "required")),
        };
      }),
      ...Array.map(others, ({ id, name, product }) => ({
        id,
        product,
        name: named(name).name || `Field ${id}`,
        description: "",
        kind: seemingly(name, valuesOf(id)),
        internal: "",
        atOrder: "",
        required: "",
      })),
    ],
    answers: Array.flatMap(filled, ({ field, holder, value }) =>
      String.trim(value) === "" ? [] : [{ field, ...holder, value }],
    ),
    unnamed: Array.filter(others, ({ name }) => name === "").length,
  };
};

const paidIn = (addon: Entry): PayType => {
  const cycle = cycleOf(addon);
  return cycle === "free" || cycle === "onetime" ? cycle : "recurring";
};

/**
 * The add-ons, which are nowhere told but by those that customers have: what most of them are called and pay is what it is
 * called and costs.
 */
const addonsOf = ({ addons, clients, services }: Said) => {
  const productBy = new Map(Array.map(services, (service) => [text(service, "id"), productIn(service)] as const));
  const currencyBy = new Map(Array.map(clients, ({ client, id }) => [id, text(client, "currency_code")] as const));

  const kept = Array.groupBy(
    Array.filter(addons, (addon) => idIn(addon, "addonid") !== ""),
    (addon) => addonId(text(addon, "addonid")),
  );
  const made = Array.map(Record.toEntries(kept), ([id, all]) => {
    const paid = mostSaid(Array.map(all, paidIn));
    const paying = Array.map(
      Array.filter(
        all,
        (addon) => paidIn(addon) === paid && paid !== "free" && Array.contains(["", "1"], text(addon, "qty")),
      ),
      (addon) => ({ addon, currency: currencyBy.get(text(addon, "userid")) ?? "", cycle: cycleOf(addon) }),
    );
    const alike = Array.groupBy(paying, ({ currency, cycle }) => `${currency} ${cycle}`);
    return {
      row: {
        id,
        parents: Array.join(
          Array.dedupe(
            Array.flatMap(all, (addon) => {
              const parent = productBy.get(text(addon, "serviceid")) ?? "";
              return parent === "" ? [] : [parent];
            }),
          ),
          " ",
        ),
        name: mostSaid(Array.map(all, (addon) => text(addon, "name"))),
        paid,
        taxed: mostSaid(Array.map(all, (addon) => (isYes(addon, "tax") ? "yes" : "no"))),
      },
      prices: Array.map(Record.values(alike), (some) => {
        const { currency, cycle } = Array.headNonEmpty(some);
        return {
          product: id,
          currency,
          cycle,
          price: mostSaid(Array.map(some, ({ addon }) => text(addon, "recurring"))),
          setupFee: mostSaid(Array.map(some, ({ addon }) => text(addon, "setupfee"))),
        };
      }),
    };
  });
  return { rows: Array.map(made, ({ row }) => row), prices: Array.flatMap(made, ({ prices }) => prices) };
};

const labels = ["hot", "new", "sale"];

/** How many days a period has, and what it costs then, if it is told. */
const periodIn = (extension: Entry, name: string) => {
  const period = extension[name];
  const days = isEntry(period) ? text(period, "days") : "";
  const price = isEntry(period) ? amountIn(period, "price") : "";
  return { days: /^\d+$/.test(days) ? days : "", price: /^\d+(?:\.\d+)?$/.test(price) ? price : "" };
};

/** The extensions. Its registrar is the one at which most of the domains with it are. */
const extensionsOf = ({ domains, tariffs }: Said) => {
  const all = Array.flatMap(tariffs, ({ currency, extensions }) =>
    Array.map(extensions, (extension) => ({ currency, extension, name: `.${text(extension, "tld")}` })),
  );
  const names = Array.sortWith(
    Array.dedupe(Array.map(all, ({ name }) => name)),
    String.length,
    Order.flip(Order.Number),
  );
  const registrars = Array.groupBy(
    Array.flatMap(domains, (domain) => {
      const registrar = text(domain, "registrar");
      const longest = Array.findFirst(names, (name) =>
        String.endsWith(name)(String.toLowerCase(text(domain, "domainname"))),
      );
      return registrar === "" || Option.isNone(longest) ? [] : [{ extension: longest.value, registrar }];
    }),
    ({ extension }) => extension,
  );
  const first = Array.dedupeWith(all, (one, other) => one.name === other.name);
  return {
    rows: Array.map(first, ({ extension, name }) => {
      const label = String.toLowerCase(text(extension, "group"));
      return {
        name,
        registrar: mostSaid(Array.map(registrars[name] ?? [], ({ registrar }) => registrar)),
        label: Array.contains(labels, label) ? label : "",
        graceDays: periodIn(extension, "grace_period").days,
        redemptionDays: periodIn(extension, "redemption_period").days,
      };
    }),
    terms: Array.flatMap(all, ({ currency, extension, name }) => {
      const sums = Record.fromIterableWith(["register", "transfer", "renew"], (what) => {
        const own = extension[what];
        return [what, isEntry(own) ? own : {}];
      });
      const terms = Array.dedupe(Array.flatMap(Record.values(sums), Record.keys));
      return Array.flatMap(terms, (term) => {
        const prices = Record.map(sums, (own) => amountIn(own, term));
        return Array.every(Record.values(prices), String.isEmpty)
          ? []
          : [{ extension: name, currency, term, ...prices }];
      });
    }),
    fees: Array.flatMap(all, ({ currency, extension, name }) => {
      const grace = periodIn(extension, "grace_period").price;
      const redemption = periodIn(extension, "redemption_period").price;
      return grace === "" && redemption === "" ? [] : [{ extension: name, currency, grace, redemption }];
    }),
    /** Those with extras, whose prices are not told. */
    withExtras: Array.filter(first, ({ extension }) => {
      const { addons } = extension;
      return isEntry(addons) && Array.some(Record.keys(addons), (extra) => isYes(addons, extra));
    }).length,
  };
};

/** The files of what is sold, with how many names, kinds and prices somebody has to look at. */
export const catalogueOf = Effect.fnUntraced(function* (said: Said) {
  const products = yield* productsOf(said);
  const addons = addonsOf(said);
  const options = optionsOf(said);
  const fields = fieldsOf(said);
  const extensions = extensionsOf(said);
  return {
    lines: {
      products: [...products.rows, ...addons.rows],
      options: options.rows,
      values: options.values,
      prices: [...products.prices, ...addons.prices, ...options.prices],
      fields: fields.rows,
      extensions: extensions.rows,
      terms: extensions.terms,
      fees: extensions.fees,
      choices: options.choices,
      answers: fields.answers,
    } satisfies Readonly<Partial<Record<ImportFile, Lines>>>,
    told: {
      unnamed: products.unnamed + fields.unnamed,
      guessed: fields.rows.length,
      addons: addons.rows.length,
      unpriced: extensions.withExtras,
    },
  };
});
