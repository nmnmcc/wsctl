/** The taxes of countries and their areas. What is charged here for the same already stays as it is. */
import { Array, Effect, Result, String } from "effect";

import { TaxRuleId } from "#domain/Ids";
import type { RowOf } from "#domain/Imports";
import type { Rate } from "#domain/Rate";
import type { TaxLevel, TaxRuleInput } from "#domain/TaxRules";
import type { CountryCode } from "#domain/Text";

import { Database } from "../database/Database.ts";
import { Office } from "../Operation.ts";
import { located } from "../Places.ts";
import * as TaxRules from "../TaxRules.ts";
import type { Before } from "./Ground.ts";
import { all, candidates, type Fit, judging, pass, put, repeats, unless } from "./Passing.ts";
import { readIn, type Tables } from "./Reading.ts";

type Rule =
  | { readonly _tag: "Met"; readonly id: TaxRuleId }
  | { readonly _tag: "New"; readonly rule: Omit<TaxRuleInput, "source">; readonly rate: Rate };

interface Region {
  readonly level: TaxLevel;
  readonly country: CountryCode | null;
  readonly area: string | null;
}

/** An area by the code that its country has for it, whichever of its names was written, or nothing if it has no such. */
const areaIn = (country: CountryCode, area: string) => {
  const { area: code } = located({ country, area });
  return String.isEmpty(code) ? undefined : code;
};

const regionOf = ({ area, country, second }: RowOf<"taxes">): Region => ({
  level: second === true ? 2 : 1,
  country: country ?? null,
  area: area === undefined ? null : country === undefined ? area : (areaIn(country, area) ?? area),
});

const nameOf = ({ area, country, level }: Region): string =>
  Array.join([`${level}`, country ?? "", String.toLowerCase(area ?? "")], " ");

export const taxes = Effect.fn("Taxes.taxes")(function* (files: Tables, before: Before) {
  const { settings } = yield* Office;
  const { read } = yield* Database;
  const known = yield* read.query.taxRules.findMany({ where: { taxClassId: { isNull: true } } });
  const here = new Map(Array.map(known, (rule) => [nameOf(rule), TaxRuleId.make(rule.id)] as const));
  const isRepeated = repeats(readIn(files.taxes), (record) => nameOf(regionOf(record)));

  const given = yield* candidates({ before, same: new Map() }, "taxes", files.taxes, () => "");
  const passed = pass("taxes", given, (record, { row }) => {
    const { given: must, problem } = judging("taxes", row.line);
    const { area, country, name, taxRate } = record;
    const region = regionOf(record);
    return Result.map(
      all({
        country: area === undefined ? Result.succeed(null) : must("country", country),
        area: unless(area !== undefined && country !== undefined && areaIn(country, area) === undefined, () =>
          problem("area", { _tag: "Unassigned", value: area ?? "" }),
        ),
        isOnce: unless(isRepeated(record), () => problem("name", { _tag: "Twice", value: name })),
      }),
      (): Fit<Rule> => {
        const id = here.get(nameOf(region));
        return id === undefined
          ? {
              value: {
                _tag: "New",
                rule: { ...region, name: { [settings.language]: name }, taxClassId: null },
                rate: taxRate,
              },
              remarks: [],
            }
          : { value: { _tag: "Met", id }, remarks: [{ _tag: "Present" }] };
      },
    );
  });
  return yield* put(passed, (coming) =>
    Effect.map(
      Effect.forEach(coming, ({ id, value }) =>
        Effect.map(
          value._tag === "Met" ? Effect.succeed(value.id) : TaxRules.addFixed(value.rule, value.rate),
          (rule) => [id, rule] as const,
        ),
      ),
      (written): ReadonlyMap<string, TaxRuleId> => new Map(written),
    ),
  );
});
