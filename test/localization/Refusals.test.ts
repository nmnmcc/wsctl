/** What whoever is refused reads, in every language. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, pipe, String } from "effect";

import { Refused } from "#domain/Errors";
import { Language } from "#domain/Language";
import { unusableAddress } from "#domain/Manual";
import { CountryCode } from "#domain/Text";
import { catalogs } from "#localization/Catalogs";
import * as Format from "#localization/Format";
import { denialText } from "#localization/Refusals";

import { closedCountries } from "../support/places.ts";

layer(NodeServices.layer)("A company where wsctl must not be used", (it) => {
  it.effect("reads which country that is, and where the manual says why", () =>
    Effect.gen(function* () {
      for (const language of Language.literals) {
        const format = Format.make({ language, region: null, timeZone: null });
        for (const code of closedCountries) {
          const country = CountryCode.make(code);
          const text = denialText(new Refused({ rule: "company_country_refused", country }), {
            format,
            messages: catalogs[language],
          });
          assert.include(text, format.country(country));
          assert.include(text, unusableAddress);
          assert.notInclude(text, "\n");
        }
      }
      // The manual has that place, and says the same of each of them there.
      const index = yield* FileSystem.FileSystem.use((files) => files.readFileString("docs/index.md"));
      const [, anchor = ""] = String.split("#")(unusableAddress);
      const section = pipe(
        String.split(/^## /m)(index),
        Array.findFirst((part) => String.startsWith(String.replaceAll("-", " ")(anchor))(String.toLowerCase(part))),
      );
      const english = Format.make({ language: "en", region: null, timeZone: null });
      const said = yield* Effect.fromOption(section);
      for (const code of closedCountries) assert.include(said, english.country(CountryCode.make(code)));
    }),
  );
});
