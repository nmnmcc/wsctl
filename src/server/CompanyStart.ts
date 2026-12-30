/** The first step of a new installation: the company, its taxes and its look, saved together. */
import { Effect, HashMap, Struct } from "effect";

import type { CompanySoFar, CompanyStart } from "#domain/CompanyStart";

import { Office, operation } from "./Operation.ts";
import * as Publishing from "./Publishing.ts";
import * as TaxRules from "./TaxRules.ts";

/** What is known of the company by now. */
export const view = Effect.gen(function* () {
  const { settings } = yield* Office;
  return {
    ...Struct.pick(settings, [
      "brandColor",
      "companyAddress",
      "companyEmail",
      "companyName",
      "companyPhone",
      "companyTaxId",
      "companyWebsite",
      "logo",
    ]),
    taxes: yield* TaxRules.ownTaxes,
  } satisfies CompanySoFar;
}).pipe(Effect.withSpan("CompanyStart.view"));

/** Saves all of it. The published rates are asked for before, as others may take their time to answer. */
export const save = Effect.fn("CompanyStart.save")(function* ({ taxes, ...details }: CompanyStart) {
  const rates = taxes === null ? HashMap.empty() : yield* TaxRules.ratesFor(taxes);
  yield* operation(
    Effect.gen(function* () {
      yield* Publishing.publish({
        ...details,
        taxes: taxes !== null,
        ...(taxes === null
          ? {}
          : {
              taxInclusive: taxes.inclusive,
              ...(taxes.elsewhere === null ? {} : { sellsInUnion: taxes.elsewhere !== "none" }),
            }),
      });
      if (taxes !== null) yield* TaxRules.settle(details.companyAddress, taxes, rates);
    }),
  );
});
