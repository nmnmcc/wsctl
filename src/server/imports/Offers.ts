/** The promotions, with what they take off in every currency and what they are for. */
import { Array, Effect, Option, Record, Result } from "effect";

import { isBefore } from "#domain/CalendarDate";
import type { Discount } from "#domain/Discount";
import type { RowOf } from "#domain/Imports";
import { convert } from "#domain/Money";
import type { PromotionInput } from "#domain/Promotions";
import * as Rate from "#domain/Rate";

import * as Currencies from "../Currencies.ts";
import { Database } from "../database/Database.ts";
import * as Promotions from "../Promotions.ts";
import { all, every, type Fit, type Judged, judging, passNamed, unless } from "./Passing.ts";
import { priceIn } from "./People.ts";
import type { Tables } from "./Reading.ts";
import type { Goods, Shop } from "./Wares.ts";

export const promotions = Effect.fn("Offers.promotions")(function* (
  { catalog, own }: Pick<Shop, "catalog" | "own">,
  files: Tables,
  goods: Goods,
) {
  const { read } = yield* Database;
  const here = new Set(
    Array.map(yield* read.query.promotions.findMany({ columns: { code: true } }), ({ code }) => code),
  );
  const currencies = yield* Currencies.list;

  /** What it takes off. An amount is as much in every currency, as people can pay in each. */
  const discountOf = (
    { currency = own.code, kind, value }: RowOf<"promotions">,
    line: ReturnType<typeof judging>,
  ): Judged<Discount> => {
    if (kind === "setup") return Result.succeed({ _tag: "FreeSetup" });
    if (kind === "percent") {
      return Result.flatMap(line.given("value", value), (text) =>
        Result.fromOption(
          Option.filter(Rate.parse(text), (rate) => rate > 0 && rate <= Rate.whole),
          () => [line.problem("value", { _tag: "Field", problem: { _tag: "Misshapen", shape: "share" }, value: text })],
        ).pipe(Result.map((rate) => ({ _tag: "Percent", rate: Rate.Share.make(rate) }))),
      );
    }
    return Result.flatMap(line.must("currency", catalog.currency(currency)), (from) =>
      Result.map(
        Result.flatMap(line.given("value", value), (text) => priceIn(line, from.decimals)("value", text)),
        (amount) => ({
          _tag: kind === "price" ? "Override" : "Fixed",
          amounts: Record.fromEntries(Array.map(currencies, (to) => [to.code, convert(amount, from, to)] as const)),
        }),
      ),
    );
  };

  const passed = passNamed(
    "promotions",
    files.promotions,
    ({ code }) => here.has(code),
    (record, row) => {
      const line = judging("promotions", row.line);
      const { endsOn = null, extensions = [], products = [], startsOn = null } = record;
      return Result.map(
        all({
          discount: discountOf(record, line),
          products: every(Array.map(products, (product) => line.must("products", goods.find(product)))),
          isOrdered: unless(startsOn !== null && endsOn !== null && isBefore(endsOn, startsOn), () =>
            line.problem("endsOn", { _tag: "Field", problem: { _tag: "Misshapen", shape: "end_after_start" } }),
          ),
          isOfOne: unless(products.length > 0 && extensions.length > 0, () =>
            line.problem("extensions", { _tag: "Field", problem: { _tag: "Unknown" } }),
          ),
        }),
        (found): Fit<{ readonly input: PromotionInput; readonly isStopped: boolean }> => ({
          value: {
            input: {
              code: record.code,
              discount: found.discount,
              recurring: record.recurring ?? false,
              renewals: record.recurring === true ? (record.renewals ?? null) : null,
              cycles: record.cycles ?? [],
              products: Array.dedupe(found.products),
              // The other system takes nothing off renewals by such a code.
              subject:
                extensions.length === 0
                  ? { _tag: "Products" }
                  : { _tag: "Domains", extensions, kinds: ["register", "transfer"], years: [] },
              minimum: null,
              needs: [],
              needsPresent: false,
              startsOn,
              endsOn,
              maxUses: record.maxUses ?? null,
              oncePerCustomer: record.oncePerCustomer ?? false,
              newCustomersOnly: record.newCustomersOnly ?? false,
              presentCustomersOnly: record.presentCustomersOnly ?? false,
              groups: [],
              notes: record.notes ?? "",
            },
            isStopped: record.running !== true,
          },
          remarks: [],
        }),
      );
    },
  );
  yield* Effect.forEach(
    passed.coming,
    ({ input, isStopped }) =>
      Effect.flatMap(Promotions.add(input), (id) => (isStopped ? Promotions.stop(id, { isStopped }) : Effect.void)),
    { discard: true },
  );
  return passed.entries;
});
