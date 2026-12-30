import { assert, describe, it } from "@effect/vitest";
import { Array } from "effect";

import { TaxRuleId } from "#domain/Ids";
import * as Rate from "#domain/Rate";
import type { TaxRuleView } from "#domain/TaxRules";
import { CountryCode } from "#domain/Text";
import { rowsOf } from "#staff/pages/setup/TaxRules";

const rate = Rate.Rate.make(20_000);

const ruleFor = (code: string, customers = 0, area: string | null = null): TaxRuleView => ({
  id: TaxRuleId.make("0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708"),
  level: 1,
  taxClassId: null,
  name: { en: "VAT" },
  country: CountryCode.make(code),
  area,
  rate,
  source: { _tag: "Fixed", rate },
  customers,
});

const union = Array.map(["AT", "BE", "ES", "FR"], (code) => ruleFor(code));
const canaries = ruleFor("ES", 0, "TF");
const home = ruleFor("DE");
const told = (rows: ReturnType<typeof rowsOf>) =>
  Array.map(rows, (row) =>
    row._tag === "Rule"
      ? `${row.rule.country}`
      : Array.join(
          Array.map(row.rules, ({ country }) => `${country}`),
          " ",
        ),
  );

describe("The rules for taxes", () => {
  it("show the own country, and in one row the other states of the union in which nobody is", () => {
    assert.deepStrictEqual(told(rowsOf([home, ...union, canaries, ruleFor("CH")], "DE", false)), [
      "DE",
      "CH",
      "AT BE ES FR ES",
    ]);
  });

  it("show a state by itself as soon as a customer is there", () => {
    assert.deepStrictEqual(told(rowsOf([home, ruleFor("IT", 1), ...union], "DE", false)), ["DE", "IT", "AT BE ES FR"]);
  });

  it("keep the row that folds the others again above them once they are unfolded", () => {
    assert.deepStrictEqual(told(rowsOf([home, ...union], "DE", true)), ["DE", "AT BE ES FR", "AT", "BE", "ES", "FR"]);
  });
});
