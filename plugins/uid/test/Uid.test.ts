import { assert, layer } from "@effect/vitest";
import { database, open, problemsOf, type Reply, vatNumber } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, String } from "effect";

import plugin from "../src/index.ts";
import { uid } from "../src/Uid.ts";

const number = vatNumber("CHE-123.456.788 MWST");

const answering = (inner: string): Reply => ({
  status: 200,
  body: `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>${inner}</s:Body></s:Envelope>`,
});

const validity = (isValid: string) =>
  answering(
    `<ValidateVatNumberResponse xmlns="http://www.uid.admin.ch/xmlns/uid-wse">` +
      `<ValidateVatNumberResult>${isValid}</ValidateVatNumberResult></ValidateVatNumberResponse>`,
  );

const company = answering(
  `<GetByUIDResponse xmlns="http://www.uid.admin.ch/xmlns/uid-wse"><GetByUIDResult>` +
    `<organisationType><organisation xmlns="http://www.ech.ch/xmlns/eCH-0108/5">` +
    `<q:organisationIdentification xmlns:q="http://www.ech.ch/xmlns/eCH-0098/5">` +
    `<uid xmlns="http://www.ech.ch/xmlns/eCH-0097/5"><uidOrganisationIdCategorie>CHE</uidOrganisationIdCategorie>` +
    `<uidOrganisationId>123456788</uidOrganisationId></uid>` +
    `<organisationName xmlns="http://www.ech.ch/xmlns/eCH-0097/5">Aare Daten AG</organisationName>` +
    `</q:organisationIdentification>` +
    `<address xmlns="http://www.ech.ch/xmlns/eCH-0098/5"><street>Bundesgasse</street><houseNumber>3</houseNumber>` +
    `<town>Bern</town><swissZipCode>3003</swissZipCode><countryIdISO2>CH</countryIdISO2></address>` +
    `</organisation></organisationType></GetByUIDResult></GetByUIDResponse>`,
);

const fault: Reply = {
  status: 500,
  body:
    `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault><faultcode>s:Client</faultcode>` +
    `<faultstring>Request_limit_exceeded</faultstring></s:Fault></s:Body></s:Envelope>`,
};

/** The register, which answers each operation in its own way. */
const asked = Effect.fnUntraced(function* (valid: Reply, holder: Reply = company) {
  const { opened: authority, received } = yield* open(uid, {}, ({ headers }) =>
    String.includes("GetByUID")(headers["soapaction"] ?? "") ? holder : valid,
  );
  return { answer: yield* Effect.result(authority.check(number, null)), received: yield* received };
});

layer(database())("The UID register", (it) => {
  it("loads, with its words in every language", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("says whether a number is registered for VAT, and whose it is", () =>
    Effect.gen(function* () {
      const { answer, received } = yield* asked(validity("true"));
      assert.deepNestedInclude(answer, {
        success: { isValid: true, name: "Aare Daten AG", address: "Bundesgasse 3\n3003 Bern\nCH", reference: "" },
      });
      assert.deepStrictEqual(
        Array.map(received, ({ headers, method, url }) => `${method} ${url.href} ${headers["soapaction"] ?? ""}`),
        Array.map(
          ["ValidateVatNumber", "GetByUID"],
          (operation) =>
            `POST https://www.uid-wse.admin.ch/V5.0/PublicServices.svc ` +
            `"http://www.uid.admin.ch/xmlns/uid-wse/IPublicServices/${operation}"`,
        ),
      );
    }),
  );

  it.effect("does not have to say whose it is", () =>
    Effect.gen(function* () {
      assert.deepNestedInclude((yield* asked(validity("true"), fault)).answer, {
        success: { isValid: true, name: "", address: "", reference: "" },
      });
    }),
  );

  it.effect("is not asked whose number it is that nobody has", () =>
    Effect.gen(function* () {
      const { answer, received } = yield* asked(validity("false"));
      assert.deepNestedInclude(answer, { success: { isValid: false, name: "", address: "", reference: "" } });
      assert.strictEqual(received.length, 1);
    }),
  );

  it.effect("says nothing of a number while it was asked too often, or answers in another way", () =>
    Effect.gen(function* () {
      for (const answer of [fault, validity("perhaps"), { status: 200, body: "<html>" }]) {
        assert.deepNestedInclude((yield* asked(answer)).answer, { "failure.reason": "Unreachable" });
      }
    }),
  );
});
