import { assert, layer } from "@effect/vitest";
import { database, json, open, problemsOf, type Reply, vatNumber } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect } from "effect";

import { brreg } from "../src/Brreg.ts";
import plugin from "../src/index.ts";

const number = vatNumber("NO 123 456 785 MVA");

const company = {
  organisasjonsnummer: "123456785",
  navn: "FJELL DATA AS",
  organisasjonsform: { kode: "AS", beskrivelse: "Aksjeselskap" },
  registrertIMvaregisteret: true,
  konkurs: false,
  forretningsadresse: {
    land: "Norge",
    landkode: "NO",
    postnummer: "0150",
    poststed: "OSLO",
    adresse: ["Storgata 1", null],
    kommune: "OSLO",
    kommunenummer: "0301",
  },
};

const found = { isValid: true, name: "FJELL DATA AS", address: "Storgata 1\n0150 OSLO\nNO", reference: "" };
const nobody = { isValid: false, name: "", address: "", reference: "" };

const asked = Effect.fnUntraced(function* (answer: Reply) {
  const { opened: authority, received } = yield* open(brreg, {}, () => answer);
  return { answer: yield* Effect.result(authority.check(number, null)), received: yield* received };
});

layer(database())("The registers in Brønnøysund", (it) => {
  it("load, with their words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("say whose number it is, and whether it is registered for VAT", () =>
    Effect.gen(function* () {
      const { answer, received } = yield* asked(json(company));
      assert.deepNestedInclude(answer, { success: found });
      assert.deepStrictEqual(
        Array.map(received, ({ method, url }) => `${method} ${url.href}`),
        ["GET https://data.brreg.no/enhetsregisteret/api/enheter/123456785"],
      );
      const { answer: unregistered } = yield* asked(json({ ...company, registrertIMvaregisteret: false }));
      assert.deepNestedInclude(unregistered, { success: { ...found, isValid: false } });
    }),
  );

  it.effect("have companies that are gone, and some of which they may not tell any more", () =>
    Effect.gen(function* () {
      const deleted = { organisasjonsnummer: "123456785", navn: "FJELL DATA AS", slettedato: "2025-03-01" };
      const { answer } = yield* asked(json(deleted));
      assert.deepNestedInclude(answer, {
        success: { isValid: false, name: "FJELL DATA AS", address: "", reference: "" },
      });
      for (const status of [404, 410]) {
        assert.deepNestedInclude((yield* asked({ status, body: "" })).answer, { success: nobody });
      }
    }),
  );

  it.effect("say nothing of a number while they are away", () =>
    Effect.gen(function* () {
      assert.deepNestedInclude((yield* asked({ status: 503, body: "" })).answer, { "failure.reason": "Unreachable" });
    }),
  );
});
