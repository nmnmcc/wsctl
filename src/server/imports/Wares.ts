/**
 * What is on sale: products with what they cost, and the options that some of them share. They are written as staff
 * would write them, so that every rule of the catalogue holds. What is here already stays as it is.
 */
import { Array, Effect, Function, HashSet, Option, Order, pipe, Record, Result, Schema, String, Struct } from "effect";

import * as Cycle from "#domain/Cycle";
import type { OptionId, OptionValueId, ProductGroupId, ProductId } from "#domain/Ids";
import { Answer, HowMany, type ImportFault, type ImportRemark, type RowOf } from "#domain/Imports";
import { type PanelPlan, planNamed } from "#domain/Modules";
import type { Currency } from "#domain/Money";
import type { OptionInput, ValueInput } from "#domain/Options";
import type { Prices } from "#domain/Prices";
import type { Problem } from "#domain/Problem";
import type { Payment, ProductInput } from "#domain/Products";
import { resolve } from "#domain/Translated";
import type { PayType } from "#domain/Vocabulary";

import { freeSlug } from "../Catalog.ts";
import { Database } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import * as Modules from "../Modules.ts";
import { Office } from "../Operation.ts";
import * as Options from "../Options.ts";
import * as ProductGroups from "../ProductGroups.ts";
import * as Products from "../Products.ts";
import { byId, type Catalog, type Ground, isCalled } from "./Ground.ts";
import {
  all,
  cameBefore,
  type Candidate,
  candidates,
  type Coming,
  every,
  finder,
  type Fit,
  type Judged,
  judgeParts,
  judging,
  type Parts,
  partsIn,
  pass,
  type Passed,
  put,
  unless,
  withoutWhole,
} from "./Passing.ts";
import { priceIn } from "./People.ts";
import { problemIn, readIn, type Tables } from "./Reading.ts";

/** What is here before anything of the files is. */
export interface Shop extends Pick<Ground, "before" | "same"> {
  readonly catalog: Catalog;
  /** That of prices of which no currency is told. */
  readonly own: Pick<Currency, "code">;
}

/** A price as a line says it, for one of the values of an option if there are several. */
interface Cost {
  readonly line: number;
  readonly value: string | undefined;
  readonly price: Prices[number];
}

/** What something costs, once for each currency and cycle. */
const costsOf = (
  { catalog, own }: Pick<Shop, "catalog" | "own">,
  prices: Parts<"prices">,
  id: string,
): Judged<ReadonlyArray<Cost>> =>
  judgeParts(
    prices,
    id,
    "cycle",
    (record, line) =>
      Result.flatMap(line.must("currency", catalog.currency(record.currency ?? own.code)), ({ code, decimals }) => {
        const price = priceIn(line, decimals);
        return Result.map(
          all({ price: price("price", record.price), setupFee: price("setupFee", record.setupFee) }),
          (sums): Cost => ({
            line: line.line,
            value: record.value,
            price: { currency: code, cycle: record.cycle, ...sums },
          }),
        );
      }),
    ({ price: { currency, cycle }, value = "" }) =>
      Array.join(Array.filter([value, cycle, currency], String.isNonEmpty), " "),
  );

/**
 * How a product is paid. Where nobody says it, its prices do, and without any it is not offered instead of being given
 * away.
 */
const paymentOf = (paid: PayType | undefined, costs: ReadonlyArray<Cost>): Judged<Payment> => {
  const isOnce = ({ price: { cycle } }: Cost) => cycle === "onetime";
  const type = paid ?? (Array.isReadonlyArrayNonEmpty(costs) && Array.every(costs, isOnce) ? "onetime" : "recurring");
  const others = Array.filter(costs, (cost) => type === "free" || isOnce(cost) !== (type === "onetime"));
  if (Array.isReadonlyArrayNonEmpty(others)) {
    return Result.fail(Array.map(others, ({ line }) => problemIn("prices", line, "cycle", { _tag: "OtherCycle" })));
  }
  if (type === "free") return Result.succeed({ _tag: "Free" });
  if (type === "onetime") {
    return Result.succeed({
      _tag: "Onetime",
      prices: Array.map(costs, ({ price }) => ({ ...price, cycle: "onetime" as const })),
    });
  }
  return Result.succeed({
    _tag: "Recurring",
    prices: Array.flatMap(costs, ({ price: { cycle, ...price } }) =>
      Cycle.isRecurring(cycle) ? [{ ...price, cycle }] : [],
    ),
    billingDay: null,
    chargeNextDays: 0,
    periods: null,
    renewAhead: null,
  });
};

/** A product as it comes: one that is here already, or a new one in a group of the store that may be new as well. */
type Ware =
  | { readonly _tag: "Met"; readonly id: ProductId }
  | { readonly _tag: "New"; readonly shelf: string | null; readonly input: Omit<ProductInput, "place"> };

/** What each product tells its panel, which says whether it can do with that. */
const plansOf = Effect.fnUntraced(function* (catalog: Catalog, files: Tables) {
  const found = yield* Effect.forEach(readIn(files.products), (record) =>
    Effect.gen(function* () {
      const plan = pipe(
        Option.all([Option.fromUndefinedOr(record.panel), Option.fromUndefinedOr(record.package)]),
        Option.flatMap(([panel, called]) =>
          Option.flatMap(Result.getSuccess(catalog.panel(panel)), (view) => Option.fromNullOr(planNamed(view, called))),
        ),
      );
      if (Option.isNone(plan)) return [];
      const checked = yield* Modules.checkedPlan(plan.value.name, plan.value.settings).pipe(
        Effect.as(plan.value),
        Effect.catchTag("Refused", ({ rule }) => Effect.succeed({ _tag: "Rule", rule } satisfies ImportFault)),
      );
      return [[record.id, checked] as const];
    }),
  );
  return new Map<string, ImportFault | PanelPlan>(Array.flatten(found));
});

/** The products. Add-ons come after what they are for. */
export const products = Effect.fn("Wares.products")(function* (shop: Shop, files: Tables) {
  const { settings } = yield* Office;
  const { catalog } = shop;
  const prices = partsIn("prices", "products", files.prices);
  const plans = yield* plansOf(catalog, files);
  const namesakes = Array.groupBy(readIn(files.products), ({ name }) => String.toLowerCase(name));

  /** What is here under the same name, unless several there have it, of which nobody knows which one is meant. */
  const metAs = ({ name }: RowOf<"products">) =>
    Option.filter(
      Result.getSuccess(catalog.product(name)),
      () => (namesakes[String.toLowerCase(name)] ?? []).length === 1,
    );

  const judge =
    (parentOf: (id: string) => Result.Result<ProductId, ImportFault>) =>
    (record: RowOf<"products">, { id, row }: Candidate<"products">): Judged<Fit<Ware>> => {
      const met = metAs(record);
      if (Option.isSome(met))
        return Result.succeed({ value: { _tag: "Met", id: met.value.id }, remarks: [{ _tag: "Met" }] });
      const line = judging("products", row.line);
      const { productGroup: shelf = null, kind = "other", panel, parents = [] } = record;
      const view = Option.flatMap(Option.fromUndefinedOr(panel), (name) => Result.getSuccess(catalog.panel(name)));
      const plan = plans.get(id);
      return Result.flatMap(
        all({
          costs: costsOf(shop, prices, id),
          parents:
            shelf === null
              ? every(Array.map(parents, (parent) => line.must("parents", parentOf(parent))))
              : Result.succeed([]),
          delivery:
            plan === undefined
              ? Result.succeed({ _tag: "Staff" } as const)
              : "_tag" in plan
                ? Result.fail([line.problem("package", plan)])
                : Result.succeed({ _tag: "Account", plan, serverGroup: "" } as const),
        }),
        (found) =>
          Result.map(paymentOf(record.paid, found.costs), (payment): Fit<Ware> => {
            const isUnpriced = payment._tag !== "Free" && payment.prices.length === 0;
            const remarks: ReadonlyArray<ReadonlyArray<ImportRemark>> = [
              panel !== undefined && Option.isNone(view) ? [{ _tag: "LeftOut", column: "panel" }] : [],
              shelf !== null && Array.isReadonlyArrayNonEmpty(parents) ? [{ _tag: "LeftOut", column: "parents" }] : [],
              Option.isSome(view) && plan === undefined
                ? [{ _tag: "NoPackage", panel: resolve(view.value.label, [settings.language]) }]
                : [],
              isUnpriced ? [{ _tag: "Unpriced" }] : [],
            ];
            const input: Omit<ProductInput, "place"> = {
              name: { [settings.language]: record.name },
              description: record.description === undefined ? {} : { [settings.language]: record.description },
              kind,
              delivery: found.delivery,
              tagline: {},
              label: {},
              pictureId: null,
              suspendsParent: false,
              payment,
              reducedUntil: null,
              ways: [],
              quantities: record.quantities ?? "one",
              setup: "payment",
              requireDomain: record.needsDomain ?? (kind !== "other" && shelf !== null),
              includedDomain: null,
              temporaryUnder: null,
              nameservers: [],
              taxable: record.taxed ?? true,
              taxClassId: null,
              withdrawable: "throughout",
              welcomeTemplateId: null,
              termDays: null,
              farewellTemplateId: null,
              upgrades: [],
              addons: [],
              parents: Array.map(Array.dedupe(found.parents), (parent) => ({ id: parent, atOrder: true })),
              optionGroups: [],
              recommended: [],
              stock: record.stock ?? null,
              status: record.status ?? "draft",
            };
            return { value: { _tag: "New", shelf, input }, remarks: Array.flatten(remarks) };
          }),
      );
    };

  /** The groups of the store that the products name, of which those that are not here are new. */
  const shelvesFor = Effect.fnUntraced(function* (coming: ReadonlyArray<Coming<Ware>>) {
    const named = Array.dedupeWith(
      Array.flatMap(coming, ({ value }): ReadonlyArray<string> =>
        value._tag === "New" && value.shelf !== null ? [value.shelf] : [],
      ),
      (one: string, other: string) => String.toLowerCase(one) === String.toLowerCase(other),
    );
    const found = yield* Effect.forEach(named, (name) =>
      Effect.map(
        Option.match(Result.getSuccess(catalog.shelf(name)), {
          onNone: () => ProductGroups.addNamed({ [settings.language]: name }),
          onSome: ({ id }) => Effect.succeed(id),
        }),
        (id) => [String.toLowerCase(name), id] as const,
      ),
    );
    const byName = new Map<string, ProductGroupId>(found);
    return (name: string) => Option.fromUndefinedOr(byName.get(String.toLowerCase(name)));
  });

  const write = Effect.fnUntraced(function* (coming: ReadonlyArray<Coming<Ware>>) {
    const shelfOf = yield* shelvesFor(coming);
    const written = yield* Effect.forEach(coming, ({ id, value }) =>
      Effect.gen(function* () {
        if (value._tag === "Met") return [id, value.id] as const;
        const groupId = Option.flatMap(Option.fromNullOr(value.shelf), shelfOf);
        const slug = yield* freeSlug(tables.products, resolve(value.input.name, [settings.language]));
        const place = Option.getOrNull(Option.map(groupId, (shelf) => ({ groupId: shelf, slug })));
        return [id, yield* Products.add({ ...value.input, place })] as const;
      }),
    );
    return new Map(written);
  });

  const given = yield* candidates(shop, "products", files.products, () => "", [prices]);
  const isAddon = ({ row }: (typeof given)[number]) => row.cells["productGroup"] === undefined;
  const [addons, alone] = Array.partition(given, (candidate) =>
    isAddon(candidate) ? Result.succeed(candidate) : Result.fail(candidate),
  );
  const idOf = ({ recordId }: { readonly recordId: string }) => catalog.products.get(recordId)?.id;
  const findIn = (passed: Pick<Passed<ProductId>, "found" | "refused">) =>
    finder(shop, "products", passed, Function.identity<ProductId>, idOf);
  const first = yield* put(
    pass(
      "products",
      alone,
      judge(() => Result.fail({ _tag: "NoRecord", kind: "products", id: "" })),
    ),
    write,
  );
  const second = yield* put(pass("products", addons, judge(findIn(first))), write);
  const refused = HashSet.union(first.refused, second.refused);
  const found = new Map([...first.found, ...second.found]);
  return {
    entries: [
      ...first.entries,
      ...second.entries,
      ...withoutWhole("products", cameBefore(shop, "products"), files.products, [prices]),
    ],
    origins: [...first.origins, ...second.origins],
    find: findIn({ found, refused }),
    /** Whether it was here before these files were read, so that customers might see what is changed of it. */
    isHere: (id: ProductId) => catalog.products.has(id),
  };
});
export type Goods = Effect.Success<ReturnType<typeof products>>;

/** An option as it comes: one that the same products have here already, or a new one. */
type Choice =
  | { readonly _tag: "Met"; readonly id: OptionId }
  | {
      readonly _tag: "New";
      /** What staff call the options that it stands with. */
      readonly group: string;
      readonly products: ReadonlyArray<ProductId>;
      readonly input: OptionInput;
    };

/** So many options stand in one group at most. */
const together = 100;

/** The options of products, with what there is to choose from and what each of that costs. */
export const options = Effect.fn("Wares.options")(function* (shop: Shop, files: Tables, goods: Goods) {
  const { settings } = yield* Office;
  const { read } = yield* Database;
  const prices = partsIn("prices", "options", files.prices);
  const values = partsIn("values", "options", files.values);
  const here = yield* read.query.options.findMany({
    columns: { id: true, name: true, kind: true },
    with: { group: { with: { products: { columns: { id: true } } } } },
  });
  const say = (name: string) => ({ [settings.language]: name });

  /** The option that all of these products have under the same name. */
  const metAs = ({ kind, name }: RowOf<"options">, wanted: ReadonlyArray<ProductId>) => {
    const met = Array.filter(
      here,
      (option) =>
        option.kind === kind &&
        isCalled(option.name, name) &&
        Array.every(wanted, (id) => Array.some(option.group.products, (product) => product.id === id)),
    );
    return Option.filter(Array.head(met), () => met.length === 1);
  };

  /** What there is to choose from. */
  const chosenFrom = (id: string) =>
    judgeParts(
      values,
      id,
      "name",
      ({ hidden = false, id: own, key = "", name }, line) =>
        Result.succeed({ line: line.line, own, name, key, hidden }),
      ({ name }) => String.toLowerCase(name),
    );
  type Value = Result.Result.Success<ReturnType<typeof chosenFrom>>[number];

  /** The values with what each of them costs, which the prices name by the ID or by the name. */
  const pricedOf = (found: ReadonlyArray<Value>, costs: ReadonlyArray<Cost>): Judged<ReadonlyArray<ValueInput>> => {
    const isOf =
      (text: string) =>
      ({ name, own }: Value) =>
        own === text || String.toLowerCase(name) === String.toLowerCase(text);
    const lost = Array.flatMap(costs, ({ line, value }) => {
      const { given, must } = judging("prices", line);
      const named = Result.flatMap(given("value", value), (text) =>
        must(
          "value",
          Result.fromOption(Array.findFirst(found, isOf(text)), (): ImportFault => ({
            _tag: "Unassigned",
            value: text,
          })),
        ),
      );
      return Result.isFailure(named) ? named.failure : [];
    });
    if (Array.isReadonlyArrayNonEmpty(lost)) return Result.fail(lost);
    return Result.succeed(
      Array.map(found, (value) => ({
        id: null,
        name: say(value.name),
        moduleValue: value.key,
        hidden: value.hidden,
        prices: Array.flatMap(costs, ({ price, value: text = "" }) => (isOf(text)(value) ? [price] : [])),
      })),
    );
  };

  const judge = (record: RowOf<"options">, { id, row }: Candidate<"options">): Judged<Fit<Choice>> => {
    const line = judging("options", row.line);
    const { kind, maximum = null, minimum = 0, name } = record;
    return Result.gen(function* () {
      const { costs, found, wanted } = yield* all({
        wanted: every(Array.map(record.products, (product) => line.must("products", goods.find(product)))),
        found: chosenFrom(id),
        costs: costsOf(shop, prices, id),
      });
      const own = Array.dedupe(wanted);
      const met = metAs(record, own);
      if (Option.isSome(met)) return { value: { _tag: "Met", id: met.value.id }, remarks: [{ _tag: "Met" }] };
      const isSeen = Array.some(own, goods.isHere) && record.hidden !== true;
      const common = {
        id: null,
        name: say(name),
        moduleKey: record.key ?? "",
        hidden: record.hidden === true || isSeen,
      };
      const whole = Array.map(costs, ({ price }) => price);
      // What is only switched on or counted has one value at most, which says what the panel is told, or what is counted.
      const [single] = found;
      const inputOf = (): Judged<OptionInput> => {
        if (kind === "select") {
          return Result.flatMap(pricedOf(found, costs), (priced) =>
            Array.isReadonlyArrayNonEmpty(priced)
              ? Result.succeed({ ...common, kind, values: priced })
              : Result.fail([line.problem(null, { _tag: "NoValues" })]),
          );
        }
        const more = Array.map(Array.drop(found, 1), (value) =>
          judging("values", value.line).problem("option", { _tag: "Field", problem: { _tag: "TooMany", most: 1 } }),
        );
        if (Array.isReadonlyArrayNonEmpty(more)) return Result.fail(more);
        return kind === "toggle"
          ? Result.succeed({ ...common, kind, moduleValue: single?.key ?? "", prices: whole })
          : Result.map(
              unless(maximum !== null && maximum < minimum, () =>
                line.problem("maximum", {
                  _tag: "Field",
                  problem: { _tag: "Misshapen", shape: "maximum_after_minimum" },
                }),
              ),
              () => ({
                ...common,
                kind,
                minimum,
                maximum,
                step: 1,
                unit: single === undefined ? {} : say(single.name),
                onlyMore: false,
                prices: whole,
              }),
            );
      };
      return {
        value: { _tag: "New", group: record.optionGroup ?? name, products: own, input: yield* inputOf() },
        remarks: isSeen ? [{ _tag: "Hidden" }] : [],
      } satisfies Fit<Choice>;
    });
  };

  const write = Effect.fnUntraced(function* (coming: ReadonlyArray<Coming<Choice>>) {
    const met = Array.flatMap(coming, ({ id, value }) => (value._tag === "Met" ? [[id, value.id] as const] : []));
    const wanted = Array.flatMap(coming, ({ id, value }) => (value._tag === "New" ? [{ id, ...value }] : []));
    const groups = Array.groupBy(wanted, ({ group, products: own }) =>
      Array.join([group, ...Array.sort(own, Order.String)], "\0"),
    );
    const written = yield* Effect.forEach(Array.flatMap(Record.values(groups), Array.chunksOf(together)), (some) =>
      Effect.gen(function* () {
        const { group, products: own } = Array.headNonEmpty(some);
        const id = yield* Options.add({
          name: say(group),
          description: {},
          products: own,
          options: Array.map(some, Struct.get("input")),
        });
        const added = yield* read.query.options.findMany({
          columns: { id: true },
          where: { groupId: id },
          orderBy: { position: "asc" },
        });
        return Array.zipWith(some, added, (one, option) => [one.id, option.id] as const);
      }),
    );
    return new Map([...met, ...Array.flatten(written)]);
  });

  const passed = yield* put(
    pass("options", yield* candidates(shop, "options", files.options, () => "", [values, prices]), judge),
    write,
  );

  const saved = yield* read.query.options.findMany({
    columns: { id: true, name: true, kind: true },
    with: {
      values: { columns: { id: true, name: true } },
      group: { with: { products: { columns: { id: true } } } },
    },
  });
  const now = byId(saved);
  const known = finder(shop, "options", passed, Function.identity<string>, ({ recordId }) => recordId);
  const choices = partsIn("choices", "services", files.choices);

  /** The option that a line names, if the product has it. */
  const findFor = (product: ProductId | null) => (id: string) =>
    Result.flatMap(known(id), (own) =>
      Result.filterOrFail(
        Result.fromNullishOr(now.get(own), (): ImportFault => ({ _tag: "Gone", id })),
        ({ group }) => Array.some(group.products, (one) => one.id === product),
        (): ImportFault => ({ _tag: "Rule", rule: "option_value_not_offered" }),
      ),
    );

  /** One of the values of an option, by the ID that it has in the files or by its name. */
  const valueIn = (option: string, own: (typeof saved)[number]["values"], text: string) => {
    const named = Array.findFirst(values.of(option), ({ cells }) => String.trim(cells["id"] ?? "") === text);
    const called = Option.getOrElse(
      Option.flatMap(named, ({ cells }) => Option.fromUndefinedOr(cells["name"])),
      () => text,
    );
    return Result.fromOption(
      Array.findFirst(own, ({ name }) => isCalled(name, called)),
      (): ImportFault => ({ _tag: "Unassigned", value: text }),
    );
  };

  return {
    entries: [
      ...passed.entries,
      ...withoutWhole("options", cameBefore(shop, "options"), files.options, [values, prices]),
    ],
    origins: passed.origins,
    /** What was chosen for services, which is a part of them. */
    choices,
    /** What was chosen for one. What it has none of, or what is switched off, is no choice. */
    chosen: (service: string, product: ProductId | null) =>
      Result.map(
        judgeParts(
          choices,
          service,
          "option",
          ({ option: id, value: text }, line) =>
            Result.flatMap(line.must("option", findFor(product)(id)), ({ kind, values: own }) => {
              const [single] = own;
              const some = (value: OptionValueId | undefined, quantity: number) => ({
                id,
                choices: value === undefined || quantity === 0 ? [] : [{ value, quantity }],
              });
              const wrong = (problem: Problem) => (): ImportFault => ({ _tag: "Field", problem, value: text });
              if (kind === "select")
                return Result.map(line.must("value", valueIn(id, own, text)), (value) => some(value.id, 1));
              if (kind === "toggle") {
                const isOn = Result.fromOption(Schema.decodeOption(Answer)(text), wrong({ _tag: "Unknown" }));
                return Result.map(line.must("value", isOn), (is) => some(single?.id, is ? 1 : 0));
              }
              const amount = Result.fromOption(Schema.decodeOption(HowMany)(text), wrong({ _tag: "NotWhole" }));
              return Result.map(line.must("value", amount), (quantity) => some(single?.id, quantity));
            }),
          Struct.get("id"),
        ),
        Array.flatMap((one) => one.choices),
      ),
  };
});
export type Chosen = Effect.Success<ReturnType<typeof options>>;
