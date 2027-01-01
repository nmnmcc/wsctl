/** The rules of the operator that have to fit each other. */
import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Schema, Struct } from "effect";

import { misfits, Settings, SettingsForm } from "#domain/Settings";

import { addressIn } from "../support/places.ts";

const usual = Schema.decodeEffect(Settings)({});
const numbers = (format: string) => ({ format, restarts: "never" as const });

describe("Rules that do not fit each other", () => {
  it.effect("are named together, the one first that people would change", () =>
    Effect.gen(function* () {
      const rules = yield* usual;
      const found = (some: Partial<Settings>) =>
        Array.map(misfits({ ...rules, ...some }), ({ reason, rules: among }) => [reason, ...among]);
      assert.deepStrictEqual(found({}), []);
      assert.deepStrictEqual(found({ suspendAfter: 3, terminateAfter: 4 }), []);
      const early = [["termination_before_suspension", "terminateAfter", "suspendAfter"]];
      assert.deepStrictEqual(found({ suspendAfter: 3, terminateAfter: 3 }), early);
      assert.deepStrictEqual(found({ suspendAfter: null, terminateAfter: 30 }), early);
      assert.deepStrictEqual(found({ untaxedCategory: "E" }), [
        ["exemption_unexplained", "untaxedReason", "untaxedCategory"],
      ]);
      assert.deepStrictEqual(found({ untaxedCategory: "E", untaxedReason: { ja: "免税" } }), []);
      const companyAddress = addressIn("AU");
      assert.deepStrictEqual(found({ companyAddress, companyTaxId: "51 824 753 556" }), []);
      assert.deepStrictEqual(found({ companyAddress, companyTaxId: "51 824 753 557" }), [
        ["tax_id_of_another_country", "companyTaxId", "companyAddress"],
      ]);
    }),
  );

  it.effect("are only those kinds of documents whose numbers look alike", () =>
    Effect.gen(function* () {
      const rules = yield* usual;
      const found = (some: Partial<Settings>) => Array.map(misfits({ ...rules, ...some }), Struct.get("rules"));
      const { format } = rules.invoiceNumbers;
      assert.deepStrictEqual(found({ creditNoteNumbers: numbers(format) }), [["invoiceNumbers", "creditNoteNumbers"]]);
      // The invoices have nothing to do with it.
      assert.deepStrictEqual(
        found({ proformaNumbers: numbers("A-{NUMBER}"), debitNoteNumbers: numbers("A-{NUMBER}") }),
        [["proformaNumbers", "debitNoteNumbers"]],
      );
    }),
  );

  it.effect("can be read and written, as they may wait together until somebody puts them right", () =>
    Effect.gen(function* () {
      const rules: SettingsForm = { ...Struct.omit(yield* usual, ["sendMails"]), terminateAfter: 2 };
      const written = yield* Schema.encodeEffect(SettingsForm)(rules);
      assert.strictEqual((yield* Schema.decodeEffect(SettingsForm)(written)).terminateAfter, 2);
    }),
  );
});
