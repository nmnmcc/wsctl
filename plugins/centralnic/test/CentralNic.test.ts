import { assert, layer } from "@effect/vitest";
import { Domain, Registrar } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Registrars, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import {
  Array,
  DateTime,
  Effect,
  Option,
  pipe,
  Record,
  Redacted,
  type Schema,
  type Scope,
  String,
  Struct,
} from "effect";
import { TestClock } from "effect/testing";

import { centralnic } from "../src/CentralNic.ts";

const {
  ada,
  dollars,
  everyRole,
  expiresOn,
  extra,
  grace,
  name,
  noAnswers,
  parametersOf,
  placed,
  play,
  registration,
  transfer,
  valuesOf,
} = Registrars;

const password = "made-up-password";

/** A command, as the lines that were posted tell it. */
const commandIn = (body: string) => {
  const [first, ...others] = pipe(new URLSearchParams(body).get("s_command") ?? "", String.split("\n"));
  const entries = Array.map(others, (line) => {
    const [parameter, ...value] = String.split("=")(line);
    return [parameter, Array.join(value, "=")] as const;
  });
  return [String.replace("COMMAND=", "")(first), Record.fromEntries(entries)] as const;
};

const open = Effect.fnUntraced(function* (
  answers: Readonly<Record<string, Reply>>,
  changed: Readonly<Record<string, Schema.Json>> = {},
) {
  const { received, registrar } = yield* play(
    {
      kind: centralnic,
      settings: { account: "reseller", password, sandbox: false, ...changed },
      commandOf: ({ body }) => commandIn(body)[0],
      usual: [],
    },
    answers,
  );
  return {
    received,
    registrar,
    calls: Effect.map(
      received,
      Array.map(({ body }) => commandIn(body)),
    ),
  };
});

/** Lets the time pass that lies between two commands. */
const swiftly = <A, E, R>(test: Effect.Effect<A, E, R>): Effect.Effect<A, E, Exclude<R, Scope.Scope>> =>
  Effect.scoped(
    Effect.gen(function* () {
      yield* Effect.forkScoped(
        Effect.forever(Effect.andThen(TestClock.withLive(Effect.sleep("1 millis")), TestClock.adjust("1 second"))),
      );
      return yield* test;
    }),
  );

type Values = Readonly<Record<string, string | ReadonlyArray<string>>>;

const answered = (code: number, description: string, properties: Values = {}): Reply => ({
  body: Array.join(
    [
      "[RESPONSE]",
      `code = ${code}`,
      `description = ${description}`,
      "runtime = 0.034",
      ...Array.flatMap(Record.toEntries(properties), ([property, values]) =>
        Array.map(Array.ensure(values), (value, index) => `property[${property}][${index}] = ${value}`),
      ),
      "EOF",
    ],
    "\r\n",
  ),
});
const ok = (properties: Values = {}) => answered(200, "Command completed successfully", properties);
const lacking = answered(545, "Entity reference not found");
const lost: Reply = { status: 502, body: "<html>Bad gateway</html>" };

/** The account has nothing of the domain. */
const nothing = { StatusDomain: lacking, StatusDomainTransfer: lacking, QueryDomainHistoryList: lacking };

const standing = (changed: Values = {}) =>
  ok({
    DOMAIN: "example.co.uk",
    STATUS: ["clientTransferProhibited", "ACTIVE"],
    RENEWALMODE: "AUTOEXPIRE",
    TRANSFER_LOCK: "1",
    "OWNER CONTACT": "P-ADA1",
    ADMIN_CONTACT: "P-ADA1",
    TECH_CONTACT: "P-GRH2",
    BILLING_CONTACT: "P-ADA1",
    NAMESERVER: ["NS1.EXAMPLE.NET", "ns2.example.net"],
    PAIDUNTIL_DATE: "2027-03-01 07:46:34.0",
    "registration expiration date": "2028-03-01 07:46:34.0",
    ...changed,
  });

const contact = {
  FIRSTNAME: "Ada",
  LASTNAME: "Lovelace",
  ORGANIZATION: "Analytical Engines Ltd",
  STREET0: "12 St James's Square",
  CITY: "London",
  STATE: "London",
  ZIP: "SW1Y 4JH",
  COUNTRY: "GB",
  PHONE: "+44.2071234567",
  EMAIL: "ada@example.org",
};
const technician = {
  ...Struct.omit(contact, ["ORGANIZATION"]),
  FIRSTNAME: "Grace",
  LASTNAME: "Hopper",
  EMAIL: "grace@example.net",
};
const created = ok({ contact: "P-NEW9" });
const handles = {
  OWNERCONTACT0: "P-NEW9",
  ADMINCONTACT0: "P-NEW9",
  TECHCONTACT0: "P-NEW9",
  BILLINGCONTACT0: "P-NEW9",
};
const nameservers = { NAMESERVER0: "ns1.example.net", NAMESERVER1: "ns2.example.net" };
const ownServers = {
  NAMESERVER0: "ns1.dnsres.net",
  NAMESERVER1: "ns2.dnsres.net",
  NAMESERVER2: "ns3.dnsres.net",
};
const served = standing({ NAMESERVER: ["ns1.dnsres.net", "ns2.dnsres.net", "ns3.dnsres.net"] });

const commandsOf = (calls: ReadonlyArray<readonly [string, unknown]>) => Array.map(calls, ([command]) => command);

/** What a command was told the last time. */
const toldTo = (calls: ReadonlyArray<readonly [string, Readonly<Record<string, string>>]>, command: string) =>
  pipe(
    Array.findLast(calls, ([called]) => called === command),
    Option.match({ onNone: () => null, onSome: ([, parameters]) => parameters }),
  );

const named = (text: string) => Registrar.HostName.make(text);

const ordering = { ...nothing, AddContact: created };

const registeredAt = Effect.fnUntraced(function* (
  changed: Partial<Registrar.Registration>,
  answers: Readonly<Record<string, Reply>> = {},
) {
  const { calls, registrar } = yield* open({ ...ordering, AddDomain: ok({ status: "ACTIVE" }), ...answers });
  const status = yield* registrar.register({ ...registration, ...changed });
  return { status, told: toldTo(yield* calls, "AddDomain") ?? {} };
});

/** What is told of a domain beside what every registration has. */
const askedAt = (extension: string, fields: Readonly<Record<string, string | boolean>>) =>
  Effect.map(registeredAt({ name: named(`example.${extension}`), fields: valuesOf(fields) }), ({ told }) =>
    Record.filter(told, (_, parameter) => String.startsWith("X-")(parameter) && parameter !== "X-WHOISPRIVACY"),
  );

const findWith = (answers: Readonly<Record<string, Reply>>) =>
  Effect.flatMap(open({ ...nothing, ...answers }), ({ registrar }) => registrar.find(name));

const transferAs = (status: string, changed: Values = {}) =>
  ok({
    registrar: "foreign-registrar",
    "requesting registrar": "reseller",
    "requested date": "2027-01-04 14:02:04",
    "transfer status": status,
    ...changed,
  });
const lossAs = (status: string, deleted = "2026-02-01 00:00:00") =>
  ok({ DOMAIN: "example.co.uk", REASON: "EXPIRED", STATUS: status, DELETEDDATE: deleted });

const zone = (...lines: ReadonlyArray<string | readonly [locked: string]>) =>
  ok({
    "RR#": Array.map(lines, (line) => (typeof line === "string" ? line : line[0])),
    LOCKED: Array.map(lines, (line) => (typeof line === "string" ? "0" : "1")),
    TOTAL: `${lines.length}`,
  });

const ttl = 3600;
const web = Registrar.ZoneRecord.make({ _tag: "A", host: "@", ttl, address: Registrar.Ipv4.make("192.0.2.1") });
const leadingOn = (isPermanent: boolean) =>
  Registrar.ZoneRecord.make({
    _tag: "Redirect",
    host: "old",
    ttl,
    url: new URL("https://example.org/new?a=b"),
    isPermanent,
  });
const redirect = leadingOn(true);
const note = (text: string) => Registrar.ZoneRecord.make({ _tag: "TXT", host: "note", ttl, text });

const key = Registrar.SigningKey.make({
  keyTag: 2371,
  algorithm: 13,
  digestType: 2,
  digest: "1F987CC6583E92DF0890718C42A2C5B2D5F3A7C1E8B04D6F9A1C3E5B7D9F0A2C",
});

const failureIn = Effect.fnUntraced(function* (reply: Reply) {
  const { registrar } = yield* open({ ModifyDomain: reply });
  const failure = yield* failureOf(registrar.setLock(name, true));
  assert.notInclude(failure.detail, password);
  return failure;
});

/** The code for the transfer of a domain below an extension, and the commands that it took. */
const codeOf = (extension: string, answers: Readonly<Record<string, Reply>>) =>
  Effect.flatMap(open(answers), ({ calls, registrar }) =>
    Effect.zip(extra(registrar.authCode)(named(`example.${extension}`)), Effect.map(calls, commandsOf)),
  );

layer(database())("CentralNic", (it) => {
  it.effect("posts the password to an address without it, over a verified connection", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({ ModifyDomain: ok() });
      yield* registrar.setLock(name, true);
      const [request] = yield* received;
      assert.strictEqual(request?.method, "POST");
      assert.strictEqual(request?.url.href, "https://api.rrpproxy.net/api/call.cgi");
      assert.isTrue(request?.isVerified);
      assert.deepStrictEqual(request && parametersOf(request), {
        s_login: "reseller",
        s_pw: password,
        s_command: "COMMAND=ModifyDomain\nTRANSFERLOCK=1\nDOMAIN=example.co.uk",
      });
      assert.isFalse(registrar.isTest);
    }),
  );

  it.effect("acts in the test environment if it is told to", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({ ModifyDomain: ok() }, { sandbox: true });
      yield* registrar.setLock(name, false);
      const [request] = yield* received;
      assert.strictEqual(request?.url.host, "api-ote.rrpproxy.net");
      assert.isTrue(registrar.isTest);
    }),
  );

  it.effect("sends no more than one command in a second", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({ ModifyDomain: ok() });
      const sent = Effect.map(received, Array.length);
      yield* Effect.forkScoped(Effect.all([registrar.setLock(name, true), registrar.setLock(name, false)]));
      yield* TestClock.adjust("900 millis");
      assert.strictEqual(yield* sent, 1);
      yield* TestClock.adjust("100 millis");
      assert.strictEqual(yield* sent, 2);
    }),
  );

  it.effect("tells refusals, failures that pass and answers that make no sense from each other", () =>
    Effect.gen(function* () {
      const refused = yield* failureIn(answered(541, `Invalid attribute value; ${password}`));
      assert.strictEqual(refused.reason, "Refused");
      assert.strictEqual(refused.detail, "Invalid attribute value; …");
      for (const code of [421, 422, 520, 521]) {
        assert.strictEqual((yield* failureIn(answered(code, "Try again"))).reason, "Unreachable");
      }
      assert.strictEqual((yield* failureIn(lost)).reason, "Unreachable");
      assert.strictEqual((yield* failureIn({ body: "<html></html>" })).reason, "Unreachable");
      assert.strictEqual((yield* failureIn({ body: "[RESPONSE]\ncode = fine\nEOF" })).reason, "Unreachable");
    }),
  );

  it.effect("checks names together, in lots of thirty", () =>
    swiftly(
      Effect.gen(function* () {
        const lot = { domaincheck: Array.makeBy(30, (index) => (index === 0 ? "211 Domain not available" : "210 ok")) };
        const { calls, registrar } = yield* open({ CheckDomains: ok(lot) });
        const names = Array.makeBy(30, (index) => named(`example${index}.com`));
        const found = yield* registrar.check(names);
        assert.deepStrictEqual(
          Array.map(found, ({ isAvailable }) => isAvailable),
          Array.makeBy(30, (index) => index > 0),
        );
        const told = toldTo(yield* calls, "CheckDomains");
        assert.include(told, {
          DOMAIN0: "example0.com",
          DOMAIN29: "example29.com",
          "X-FEE-COMMAND29": "create",
          "X-FEE-DOMAIN29": "example29.com",
          "X-FEE-PERIOD29": "1",
          "X-FEE-PERIODTYPE29": "YEAR",
        });
        const many = yield* open({ CheckDomains: ok(lot) });
        yield* many.registrar.check([...names, ...names]);
        assert.deepStrictEqual(commandsOf(yield* many.calls), ["CheckDomains", "CheckDomains"]);
        // One that is not told of must not count as another.
        assert.strictEqual((yield* failureOf(registrar.check([...names, name]))).reason, "Unreachable");
      }),
    ),
  );

  it.effect("tells what premium names cost, and nothing of the prices of others", () =>
    swiftly(
      Effect.gen(function* () {
        const { calls, registrar } = yield* open({
          CheckDomains: ok({
            domaincheck: ["210 Domain name available", "210 Premium domain name available"],
            "x-fee-domain": ["plain.io", "FANCY.io"],
            "x-fee-amount": ["30.00", "1500.50"],
            "x-fee-currency": ["USD", "USD"],
            "x-fee-class": ["standard", "premium"],
          }),
        });
        const [plain, fancy] = [named("plain.io"), named("fancy.io")];
        const price = dollars("1500.50");
        assert.deepStrictEqual(yield* registrar.check([plain, fancy]), [
          { name: plain, isAvailable: true, premium: null },
          { name: fancy, isAvailable: true, premium: { register: price, renew: price } },
        ]);
        const [, renewals] = yield* calls;
        assert.deepStrictEqual(renewals, [
          "CheckDomains",
          {
            DOMAIN0: "fancy.io",
            "X-FEE-DOMAIN0": "fancy.io",
            "X-FEE-COMMAND0": "renew",
            "X-FEE-PERIOD0": "1",
            "X-FEE-PERIODTYPE0": "YEAR",
          },
        ]);
      }),
    ),
  );

  it.effect("registers a domain that ends unless wsctl renews it, with each person told once", () =>
    swiftly(
      Effect.gen(function* () {
        const { calls, registrar } = yield* open({ ...ordering, AddDomain: ok({ status: "ACTIVE" }) });
        assert.strictEqual(yield* registrar.register(registration), "active");
        assert.deepStrictEqual(yield* calls, [
          ["StatusDomain", { DOMAIN: name }],
          ["StatusDomainTransfer", { DOMAIN: name }],
          [
            "QueryDomainHistoryList",
            { DOMAIN: name, WIDE: "1", ORDERBY: "DELETEDDATE", ORDER: "DESC", FIRST: "0", LIMIT: "1" },
          ],
          ["AddContact", contact],
          ["AddContact", technician],
          [
            "AddDomain",
            {
              ...handles,
              ...nameservers,
              "X-WHOISPRIVACY": "1",
              DOMAIN: name,
              PERIOD: "2",
              TRANSFERLOCK: "1",
              RENEWALMODE: "AUTOEXPIRE",
            },
          ],
        ]);
      }),
    ),
  );

  it.effect("does not order a domain again that is there or on its way", () =>
    swiftly(
      Effect.gen(function* () {
        for (const there of [
          { StatusDomain: standing() },
          { StatusDomain: standing({ STATUS: "pendingCreate" }) },
          { ...nothing, StatusDomainTransfer: transferAs("pending") },
        ]) {
          const { calls, registrar } = yield* open({ SetDomainRenewalMode: ok(), ModifyDomain: ok(), ...there });
          assert.strictEqual(yield* registrar.register(registration), "active");
          yield* registrar.transfer(transfer);
          assert.notIncludeMembers(commandsOf(yield* calls), ["AddDomain"]);
          assert.notIncludeMembers(commandsOf(yield* calls), ["TransferDomain"]);
        }
      }),
    ),
  );

  it.effect("calls an order that got no answer unreachable, so that it is looked for before another", () =>
    swiftly(
      Effect.gen(function* () {
        for (const AddDomain of [lost, answered(421, "Server error. Client should try again")]) {
          const { registrar } = yield* open({ ...ordering, AddDomain });
          assert.strictEqual((yield* failureOf(registrar.register(registration))).reason, "Unreachable");
        }
        // As long as it is not known whether the domain is there, none is ordered.
        const { calls, registrar } = yield* open({ ...ordering, StatusDomain: lost, AddDomain: ok() });
        assert.strictEqual((yield* failureOf(registrar.register(registration))).reason, "Unreachable");
        assert.deepStrictEqual(commandsOf(yield* calls), ["StatusDomain"]);
      }),
    ),
  );

  it.effect("tells a registration that waits for its registry, and one that was refused", () =>
    swiftly(
      Effect.gen(function* () {
        const { status } = yield* registeredAt({}, { AddDomain: ok({ STATUS: ["pendingCreate"] }) });
        assert.strictEqual(status, "pending_registration");
        const { registrar } = yield* open({ ...ordering, AddDomain: answered(546, "Credit limit exceeded") });
        const failure = yield* failureOf(registrar.register(registration));
        assert.deepStrictEqual([failure.reason, failure.detail], ["Refused", "Credit limit exceeded"]);
      }),
    ),
  );

  it.effect("uses the name servers of CentralNic if there are no others, with a zone before the order", () =>
    swiftly(
      Effect.gen(function* () {
        const { calls, registrar } = yield* open({
          ...ordering,
          CheckDNSZone: answered(210, "Available"),
          AddDNSZone: ok(),
          AddDomain: ok({ status: "ACTIVE" }),
        });
        yield* registrar.register({ ...registration, nameservers: [], idProtection: false });
        const all = yield* calls;
        assert.deepStrictEqual(Array.takeRight(commandsOf(all), 3), ["CheckDNSZone", "AddDNSZone", "AddDomain"]);
        assert.include(toldTo(all, "AddDomain"), ownServers);
        assert.notProperty(toldTo(all, "AddDomain"), "X-WHOISPRIVACY");
        const led = yield* open({ CheckDNSZone: answered(211, "Not available"), ModifyDomain: ok() });
        yield* led.registrar.setNameservers(name, []);
        assert.deepStrictEqual(yield* led.calls, [
          ["CheckDNSZone", { DNSZONE: name }],
          ["ModifyDomain", { ...ownServers, DOMAIN: name }],
        ]);
      }),
    ),
  );

  it.effect("says which price is accepted for a premium name, for one year only", () =>
    swiftly(
      Effect.gen(function* () {
        const premium = dollars("1500.50");
        const { told } = yield* registeredAt({ premium, years: 1 });
        assert.include(told, { "X-FEE-AMOUNT": "1500.5", "X-FEE-CURRENCY": "USD" });
        const { calls, registrar } = yield* open(ordering);
        const failure = yield* failureOf(registrar.register({ ...registration, premium }));
        assert.strictEqual(failure.reason, "Refused");
        assert.deepStrictEqual(yield* calls, []);
      }),
    ),
  );

  it.effect("cannot be told of more than what is asked by what people write into their contacts", () =>
    swiftly(
      Effect.gen(function* () {
        const stranger = placed({
          ...ada,
          givenName: 'Zoë <b> & "x"',
          familyName: "",
          organization: "Ltd\r\nPERIOD=10\u2028=",
          address: { ...ada.address, lines: ["東京 1", "2nd floor"] },
        });
        const { calls, registrar } = yield* open({ ...ordering, AddDomain: ok() });
        yield* registrar.register({
          ...registration,
          contacts: everyRole(stranger),
          parameters: { "x-Remark": "a\nPERIOD=9", period: "9", "COMMAND\nA=": "B", command: "DeleteDomain" },
        });
        const all = yield* calls;
        assert.deepStrictEqual(toldTo(all, "AddContact"), {
          ...contact,
          FIRSTNAME: 'Zoë <b> & "x"',
          LASTNAME: 'Zoë <b> & "x"',
          ORGANIZATION: "Ltd PERIOD=10 =",
          STREET0: "東京 1",
          STREET1: "2nd floor",
        });
        assert.include(toldTo(all, "AddDomain"), { "X-REMARK": "a PERIOD=9", PERIOD: "2", COMMANDA: "B" });
      }),
    ),
  );

  it.effect("tells the registry the language of a name in other letters, if it asks", () =>
    swiftly(
      Effect.gen(function* () {
        const foreign = named("xn--mnchen-3ya.com");
        const QueryIDNTagList = ok({ "idn language tag": ["GER", "FRE"], description: ["German", "French"] });
        const { told } = yield* registeredAt({ name: foreign, language: "de" }, { QueryIDNTagList });
        assert.strictEqual(told["X-IDN-LANGUAGE"], "GER");
        const short = yield* registeredAt(
          { name: foreign, language: "de" },
          { QueryIDNTagList: ok({ IDN_LANGUAGE_TAG: ["fr", "de"] }) },
        );
        assert.strictEqual(short.told["X-IDN-LANGUAGE"], "de");
        const unasked = yield* registeredAt({ name: foreign, language: "de" }, { QueryIDNTagList: lacking });
        assert.notProperty(unasked.told, "X-IDN-LANGUAGE");
        const { registrar } = yield* open({ ...ordering, QueryIDNTagList });
        const failure = yield* failureOf(registrar.register({ ...registration, name: foreign, language: "ja" }));
        assert.strictEqual(failure.reason, "Refused");
        assert.include(failure.detail, "German, French");
      }),
    ),
  );

  it.effect("passes on what the registries ask", () =>
    swiftly(
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* askedAt("us", { us_nexus: "C31", us_nexus_country: "DE", us_purpose: "P1" }), {
          "X-US-NEXUS-CATEGORY": "C31",
          "X-US-NEXUS-VALIDATOR": "DE",
          "X-US-NEXUS-APPPURPOSE": "P1",
        });
        assert.deepStrictEqual(yield* askedAt("ca", { ca_legal_type: "CCO" }), { "X-CA-LEGAL-TYPE": "CCO" });
        assert.deepStrictEqual(yield* askedAt("eu", { eu_language: "DS", eu_citizenship: "AT" }), {
          "X-EU-REGISTRANT-LANG": "da",
          "X-EU-REGISTRANT-CITIZENSHIP": "at",
        });
        assert.deepStrictEqual(yield* askedAt("co.uk", { uk_legal_type: "LTD", uk_company_number: "01234567" }), {
          "X-UK-OWNER-CORPORATE-TYPE": "LTD",
          "X-UK-OWNER-CORPORATE-NUMBER": "01234567",
        });
        assert.deepStrictEqual(
          yield* askedAt("it", {
            it_entity_type: "1",
            it_nationality: "IT",
            it_tax_code: "X1",
            it_publication: false,
            it_agreement: true,
          }),
          {
            "X-IT-ENTITY-TYPE": "1",
            "X-IT-NATIONALITY": "IT",
            "X-IT-PIN": "X1",
            "X-IT-CONSENTFORPUBLISHING": "0",
            "X-IT-SECT3-LIABILITY": "1",
            "X-IT-SECT5-PERSONAL-DATA-FOR-REGISTRATION": "1",
            "X-IT-SECT6-PERSONAL-DATA-FOR-DIFFUSION": "1",
            "X-IT-SECT7-EXPLICIT-ACCEPTANCE": "1",
          },
        );
        assert.deepStrictEqual(yield* askedAt("com.br", { br_id: "12345678901" }), {
          "X-BR-REGISTER-NUMBER": "123.456.789-01",
        });
        assert.deepStrictEqual(yield* askedAt("com.br", { br_id: "12.345678/9012-34" }), {
          "X-BR-REGISTER-NUMBER": "12.345.678/9012-34",
        });
        assert.deepStrictEqual(yield* askedAt("nl", {}), { "X-NL-LEGALFORM": "ANDERS" });
      }),
    ),
  );

  it.effect("tells the registry of France where somebody was born only if that was there", () =>
    swiftly(
      Effect.gen(function* () {
        const born = { fr_legal_type: "Individual", fr_birth_date: "1985-12-10", fr_birth_place: "Lyon" };
        assert.deepStrictEqual(yield* askedAt("fr", { ...born, fr_birth_country: "FR", fr_birth_postcode: "69001" }), {
          "X-FR-BIRTHDATE": "1985-12-10",
          "X-FR-BIRTHPLACE": "FR",
          "X-FR-BIRTHCITY": "Lyon",
          "X-FR-BIRTHPC": "69001",
        });
        assert.deepStrictEqual(yield* askedAt("fr", { ...born, fr_birth_country: "BE", fr_birth_postcode: "1000" }), {
          "X-FR-BIRTHDATE": "1985-12-10",
          "X-FR-BIRTHPLACE": "BE",
        });
      }),
    ),
  );

  it.effect("has whoever looks after a domain in Spain do all of it, with the number of that person", () =>
    swiftly(
      Effect.gen(function* () {
        const { calls, registrar } = yield* open({ ...ordering, AddDomain: ok() });
        yield* registrar.register({
          ...registration,
          name: named("example.es"),
          fields: valuesOf({
            es_id_type: "VATID",
            es_id: "B12345678",
            es_legal_form: "LimitedCompany",
            es_admin_id_type: "ALIENID",
            es_admin_id: "X1234567L",
          }),
        });
        const all = yield* calls;
        // The technician is nobody there.
        assert.strictEqual(Array.filter(all, ([command]) => command === "AddContact").length, 1);
        assert.include(toldTo(all, "AddDomain"), {
          "X-ES-OWNER-TIPO-IDENTIFICACION": "1",
          "X-ES-OWNER-IDENTIFICACION": "B12345678",
          "X-ES-OWNER-LEGALFORM": "612",
          "X-ES-ADMIN-TIPO-IDENTIFICACION": "3",
          "X-ES-TECH-TIPO-IDENTIFICACION": "3",
          "X-ES-BILLING-IDENTIFICACION": "X1234567L",
        });
      }),
    ),
  );

  it.effect("says that somebody in the Netherlands is a person, unless the operator says more", () =>
    swiftly(
      Effect.gen(function* () {
        const person = { name: named("example.nl"), contacts: everyRole(grace) };
        const { told } = yield* registeredAt(person);
        assert.strictEqual(told["X-NL-LEGALFORM"], "PERSOON");
        const other = yield* registeredAt({ ...person, parameters: { "x-nl-legalform": "EENMANSZAAK" } });
        assert.strictEqual(other.told["X-NL-LEGALFORM"], "EENMANSZAAK");
      }),
    ),
  );

  it.effect("transfers a domain with its code, which no failure repeats", () =>
    swiftly(
      Effect.gen(function* () {
        const { calls, registrar } = yield* open({
          ...ordering,
          TransferDomain: ok({ "transfer status": "INITIATED" }),
          SetDomainRenewalMode: lacking,
          ModifyDomain: lacking,
        });
        yield* registrar.transfer(transfer);
        const all = yield* calls;
        assert.deepStrictEqual(toldTo(all, "TransferDomain"), {
          ...handles,
          ...nameservers,
          DOMAIN: name,
          ACTION: "REQUEST",
          AUTH: "a&b=c+d",
          TRANSFERLOCK: "1",
          FORCEREQUEST: "1",
        });
        // A domain that is there already is told at once that it ends.
        assert.deepStrictEqual(toldTo(all, "SetDomainRenewalMode"), { DOMAIN: name, RENEWALMODE: "AUTOEXPIRE" });
        const wrong = yield* open({ ...ordering, TransferDomain: answered(541, "Wrong code a&b=c+d") });
        const failure = yield* failureOf(wrong.registrar.transfer(transfer));
        assert.deepStrictEqual([failure.reason, failure.detail], ["Refused", "Wrong code …"]);
      }),
    ),
  );

  it.effect("tells what is known of a domain, by the day that is paid until", () =>
    swiftly(
      Effect.gen(function* () {
        const found = {
          status: "active",
          expiresOn,
          nameservers: registration.nameservers,
          isLocked: true,
        } as const;
        assert.deepStrictEqual(yield* findWith({ StatusDomain: standing() }), found);
        assert.deepStrictEqual(
          yield* findWith({ StatusDomain: standing({ TRANSFER_LOCK: "0", STATUS: ["ok", "autoRenewPeriod"] }) }),
          { ...found, isLocked: false },
        );
        assert.deepStrictEqual(yield* findWith({ StatusDomain: standing({ TRANSFER_LOCK: "", STATUS: "connect" }) }), {
          ...found,
          isLocked: null,
        });
        // A year that comes at the end of this one is ordered.
        for (const RENEWALMODE of ["RENEWONCE", "RENEWONCETHENAUTOEXPIRE"]) {
          const { expiresOn: until } = yield* findWith({ StatusDomain: standing({ RENEWALMODE }) });
          assert.strictEqual(until, Domain.CalendarDate.make("2028-03-01"));
        }
        for (const states of [
          { STATUS: ["pendingDelete"] },
          { STATUS: "serverHold", RGP_STATUS: "redemptionPeriod" },
        ]) {
          assert.strictEqual((yield* findWith({ StatusDomain: standing(states) })).status, "expired");
        }
        assert.strictEqual(
          (yield* findWith({ StatusDomain: standing({ STATUS: "pendingCreate" }) })).status,
          "pending_registration",
        );
      }),
    ),
  );

  it.effect("does not guess what a state means that is not documented", () =>
    swiftly(
      Effect.gen(function* () {
        for (const answers of [
          { StatusDomain: standing({ STATUS: "pendingMiracle" }) },
          { StatusDomain: standing({ PAIDUNTIL_DATE: "soon" }) },
          { StatusDomainTransfer: transferAs("perhaps") },
        ]) {
          assert.strictEqual((yield* failureOf(findWith(answers))).reason, "Unreachable");
        }
      }),
    ),
  );

  it.effect("tells how far a transfer is, and that one came to nothing", () =>
    swiftly(
      Effect.gen(function* () {
        const since = Domain.CalendarDate.make("2027-01-04");
        for (const [status, step] of [
          ["REQUESTED", "checks"],
          ["INITIATED", "release"],
          ["pending", "release"],
          ["USERTRANSFER", "release"],
        ] as const) {
          const { progress, status: known } = yield* findWith({ StatusDomainTransfer: transferAs(status) });
          assert.deepStrictEqual([known, progress], ["pending_transfer", { step, since }]);
        }
        const failed = yield* findWith({ StatusDomainTransfer: transferAs("clientRejected") });
        assert.deepStrictEqual([failed.status, failed.reason], ["cancelled", "clientRejected"]);
        const arriving = yield* findWith({ StatusDomainTransfer: transferAs("serverApproved") });
        assert.strictEqual(arriving.status, "pending_transfer");
        assert.strictEqual((yield* failureOf(findWith({}))).reason, "Refused");
      }),
    ),
  );

  it.effect("tells that a domain left, was deleted or can still be had back", () =>
    swiftly(
      Effect.gen(function* () {
        const away = { registrar: "reseller", "requesting registrar": "foreign-registrar" };
        const left = yield* findWith({
          StatusDomainTransfer: transferAs("clientApproved", away),
          QueryDomainHistoryList: lossAs("available", "2027-01-09 00:00:00"),
        });
        assert.strictEqual(left.status, "transferred_away");
        for (const [status, known] of [
          ["redemptionGrace", "expired"],
          ["REDEMPTIONPERIOD", "expired"],
          ["pendingRestore", "expired"],
          ["pendingDelete", "cancelled"],
          ["available", "cancelled"],
        ] as const) {
          assert.strictEqual((yield* findWith({ QueryDomainHistoryList: lossAs(status) })).status, known);
        }
        // It came with that transfer, and was deleted since.
        const deleted = yield* findWith({
          StatusDomainTransfer: transferAs("serverApproved"),
          QueryDomainHistoryList: lossAs("available", "2029-01-09 00:00:00"),
        });
        assert.strictEqual(deleted.status, "cancelled");
        // It was lost once, and is on its way again.
        const again = yield* findWith({
          StatusDomainTransfer: transferAs("pending"),
          QueryDomainHistoryList: lossAs("available"),
        });
        assert.strictEqual(again.status, "pending_transfer");
      }),
    ),
  );

  it.effect("renews a domain from the year on that is paid, and not twice", () =>
    swiftly(
      Effect.gen(function* () {
        const renewal = { name, years: 2, expiresOn, premium: null };
        const { calls, registrar } = yield* open({ StatusDomain: standing(), RenewDomain: ok() });
        yield* registrar.renew(renewal);
        assert.deepStrictEqual(yield* calls, [
          ["StatusDomain", { DOMAIN: name }],
          ["RenewDomain", { DOMAIN: name, PERIOD: "2", EXPIRATION: "2027" }],
        ]);
        const done = yield* open({ StatusDomain: standing({ PAIDUNTIL_DATE: "2029-03-01 07:46:34" }) });
        yield* done.registrar.renew(renewal);
        assert.deepStrictEqual(commandsOf(yield* done.calls), ["StatusDomain"]);
        const busy = yield* open({ StatusDomain: standing({ STATUS: "pendingRenew" }), RenewDomain: ok() });
        assert.strictEqual((yield* failureOf(busy.registrar.renew(renewal))).reason, "Unreachable");
        const silent = yield* open({ StatusDomain: standing(), RenewDomain: lost });
        assert.strictEqual((yield* failureOf(silent.registrar.renew(renewal))).reason, "Unreachable");
      }),
    ),
  );

  it.effect("ends the renewals that CentralNic would order by itself", () =>
    swiftly(
      Effect.gen(function* () {
        for (const RENEWALMODE of ["DEFAULT", "AUTORENEW", "AUTODELETE", ""]) {
          const { calls, registrar } = yield* open({
            StatusDomain: standing({ RENEWALMODE }),
            SetDomainRenewalMode: ok(),
            RenewDomain: ok(),
          });
          yield* registrar.renew({ name, years: 1, expiresOn, premium: dollars("20") });
          const all = yield* calls;
          assert.deepStrictEqual(toldTo(all, "SetDomainRenewalMode"), { DOMAIN: name, RENEWALMODE: "AUTOEXPIRE" });
          assert.include(toldTo(all, "RenewDomain"), { "X-FEE-AMOUNT": "20", "X-FEE-CURRENCY": "USD" });
        }
      }),
    ),
  );

  it.effect("has a domain go on for a year at its end where it cannot be renewed before", () =>
    swiftly(
      Effect.gen(function* () {
        const german = named("example.de");
        const renewal = { name: german, years: 1, expiresOn, premium: null };
        const { calls, registrar } = yield* open({ StatusDomain: standing(), SetDomainRenewalMode: ok() });
        yield* registrar.renew(renewal);
        assert.deepStrictEqual(yield* calls, [
          ["StatusDomain", { DOMAIN: german }],
          ["SetDomainRenewalMode", { DOMAIN: german, RENEWALMODE: "RENEWONCETHENAUTOEXPIRE" }],
        ]);
        const answers = { StatusDomain: standing({ RENEWALMODE: "RENEWONCETHENAUTOEXPIRE" }) };
        const done = yield* open(answers);
        yield* done.registrar.renew(renewal);
        assert.deepStrictEqual(commandsOf(yield* done.calls), ["StatusDomain"]);
        // The year after the next one cannot be ordered yet.
        const later = Domain.CalendarDate.make("2028-03-01");
        for (const more of [
          { ...renewal, years: 2 },
          { ...renewal, expiresOn: later },
        ]) {
          const { registrar: other } = yield* open(more.years > 1 ? { StatusDomain: standing() } : answers);
          assert.strictEqual((yield* failureOf(other.renew(more))).reason, "Refused");
        }
      }),
    ),
  );

  it.effect("gets a domain back once, and pays for no year that nobody has ordered", () =>
    swiftly(
      Effect.gen(function* () {
        yield* TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe("2026-06-01T00:00:00Z")));
        const restoring = { RestoreDomain: ok(), SetDomainRenewalMode: ok() };
        const redeemed = yield* open({
          ...nothing,
          ...restoring,
          QueryDomainHistoryList: lossAs("redemptionGrace"),
        });
        yield* extra(redeemed.registrar.restore)(name, dollars("90"));
        assert.deepStrictEqual(toldTo(yield* redeemed.calls, "RestoreDomain"), {
          "X-FEE-AMOUNT": "90",
          "X-FEE-CURRENCY": "USD",
          DOMAIN: name,
        });
        // Its answer was lost, and the domain is there with most of its year left.
        const early = yield* open({ ...restoring, StatusDomain: standing({ RENEWALMODE: "RENEWONCE" }) });
        yield* extra(early.registrar.restore)(name, null);
        const all = yield* early.calls;
        assert.isNull(toldTo(all, "RestoreDomain"));
        assert.deepStrictEqual(toldTo(all, "SetDomainRenewalMode"), { DOMAIN: name, RENEWALMODE: "AUTOEXPIRE" });
        const atEnd = yield* open({
          ...restoring,
          StatusDomain: standing({ RENEWALMODE: "RENEWONCE", PAIDUNTIL_DATE: "2026-05-01 00:00:00" }),
        });
        yield* extra(atEnd.registrar.restore)(name, null);
        assert.deepStrictEqual(commandsOf(yield* atEnd.calls), ["StatusDomain", "StatusDomain"]);
        for (const answers of [
          { ...nothing, QueryDomainHistoryList: lossAs("pendingRestore") },
          { StatusDomain: standing({ RGP_STATUS: "pendingRestore" }) },
        ]) {
          const waiting = yield* open({ ...restoring, ...answers });
          yield* extra(waiting.registrar.restore)(name, null);
          assert.isNull(toldTo(yield* waiting.calls, "RestoreDomain"));
        }
      }),
    ),
  );

  it.effect("tells the code for a transfer, which some registries make or mail", () =>
    swiftly(
      Effect.gen(function* () {
        const StatusDomain = standing({ AUTH: "made=up&code" });
        const [code] = yield* codeOf("com", { StatusDomain });
        assert.strictEqual(code && Redacted.value(code), "made=up&code");
        const [german, asked] = yield* codeOf("de", { SetAuthCode: ok({ auth: "made-up-new" }) });
        assert.strictEqual(german && Redacted.value(german), "made-up-new");
        assert.deepStrictEqual(asked, ["SetAuthCode"]);
        assert.isNull((yield* codeOf("be", { SetAuthCode: ok() }))[0]);
        assert.deepStrictEqual((yield* codeOf("es", { StatusDomain, ModifyDomain: ok() }))[1], [
          "ModifyDomain",
          "StatusDomain",
        ]);
        assert.strictEqual((yield* failureOf(codeOf("uk", { StatusDomain: standing() }))).reason, "Refused");
      }),
    ),
  );

  it.effect("reads the contacts, without an extension of the phone", () =>
    swiftly(
      Effect.gen(function* () {
        const { calls, registrar } = yield* open({
          StatusDomain: standing(),
          StatusContact: ok({
            first_name: "Ada",
            "last name": "Lovelace",
            organization: "Engines = Ltd",
            STREET: ["12 St James's Square", "2nd floor"],
            CITY: "London",
            STATE: "London",
            ZIP: "SW1Y 4JH",
            COUNTRY: "GB",
            PHONE: "+44.2071234567 x123",
            EMAIL: "ada@example.org",
          }),
        });
        const { billing, registrant } = yield* extra(registrar.contacts).get(name);
        assert.deepStrictEqual(registrant, {
          ...Struct.pick(ada, ["email", "familyName", "givenName", "phone"]),
          organization: "Engines = Ltd",
          address: { ...ada.address, lines: ["12 St James's Square", "2nd floor"] },
        });
        assert.deepStrictEqual(billing, registrant);
        assert.deepStrictEqual(Array.drop(yield* calls, 1), [
          ["StatusContact", { CONTACT: "P-ADA1" }],
          ["StatusContact", { CONTACT: "P-GRH2" }],
        ]);
      }),
    ),
  );

  it.effect("changes the contacts that are others now, and only those", () =>
    swiftly(
      Effect.gen(function* () {
        const recorded = ok({ firstname: "Ada", lastname: "Lovelace", organization: "Analytical Engines Ltd" });
        const set = (
          extension: string,
          answers: Readonly<Record<string, Reply>>,
          contacts: Registrar.Contacts = registration.contacts,
        ) =>
          Effect.gen(function* () {
            const { calls, registrar } = yield* open({ ModifyDomain: ok(), TradeDomain: ok(), ...answers });
            yield* extra(registrar.contacts).set(named(`example.${extension}`), contacts, noAnswers, false);
            return Array.filter(yield* calls, ([command]) => /^(?:Modify|Trade)/.test(command));
          });
        const same = { StatusDomain: standing({ TECH_CONTACT: "P-ADA1" }), AddContact: ok({ contact: "P-ADA1" }) };
        assert.deepStrictEqual(yield* set("com", same), []);
        const others = { StatusDomain: standing(), AddContact: created, StatusContact: recorded };
        assert.deepStrictEqual(yield* set("com", others), [["ModifyDomain", { ...handles, DOMAIN: "example.com" }]]);
        // The registry has a registrant only, and refuses the others.
        const alone = standing({ ADMIN_CONTACT: "", TECH_CONTACT: "", BILLING_CONTACT: "" });
        assert.deepStrictEqual(yield* set("com", { ...others, StatusDomain: alone }), [
          ["ModifyDomain", { OWNERCONTACT0: "P-NEW9", DOMAIN: "example.com" }],
        ]);
        // The same company with another address is no other registrant.
        assert.deepStrictEqual(commandsOf(yield* set("it", others)), ["ModifyDomain"]);
        const toGrace = everyRole(grace);
        assert.deepStrictEqual(yield* set("it", others, toGrace), [
          ["TradeDomain", { OWNERCONTACT0: "P-NEW9", DOMAIN: "example.it" }],
          ["ModifyDomain", { ...Struct.omit(handles, ["OWNERCONTACT0"]), DOMAIN: "example.it" }],
        ]);
        assert.deepStrictEqual(yield* set("es", others, toGrace), [
          ["TradeDomain", { ...handles, DOMAIN: "example.es" }],
        ]);
        const busy = { ...others, StatusDomain: standing({ STATUS: "pendingUpdate" }) };
        assert.strictEqual((yield* failureOf(set("it", busy, toGrace))).reason, "Unreachable");
        assert.strictEqual((yield* failureOf(set("com.br", others, toGrace))).reason, "Unsupported");
      }),
    ),
  );

  it.effect("tells who has to agree to another registrant, and asks them again", () =>
    swiftly(
      Effect.gen(function* () {
        const StatusContact = ok({ EMAIL: "ada@example.org", VERIFIED: "0", VERIFICATION_REQUESTED: "1" });
        const changing = (status: string) => ({
          StatusContact,
          StatusDomain: standing({ STATUS: "pendingUpdate", "ownerchange status": status }),
          StatusOwnerChange: ok({ status, "expire date": "2027-01-15 00:00:00" }),
          ResendNotification: ok(),
        });
        for (const [status, waitsFor, RECIPIENT] of [
          ["REQUESTED", ["former", "next"], "both"],
          ["LOSING_APPROVED", ["next"], "gaining"],
          ["GAINING_APPROVED", ["former"], "losing"],
        ] as const) {
          const { calls, registrar } = yield* open(changing(status));
          const { get, resend } = extra(registrar.verification);
          assert.deepStrictEqual(yield* get(name), {
            isVerified: false,
            change: { until: DateTime.makeUnsafe("2027-01-15T00:00:00Z"), waitsFor },
          });
          yield* resend(name);
          assert.deepStrictEqual(Array.takeRight(yield* calls, 2), [
            ["ResendNotification", { TYPE: "OwnerChange", OBJECT: name, RECIPIENT }],
            ["ResendNotification", { TYPE: "CONTACTVERIFICATION", OBJECT: "ada@example.org" }],
          ]);
        }
        const unknown = yield* open(changing("PERHAPS"));
        assert.strictEqual((yield* failureOf(extra(unknown.registrar.verification).get(name))).reason, "Unreachable");
        const calm = yield* open({ StatusDomain: standing(), StatusContact: ok({ VERIFIED: "1" }) });
        assert.deepStrictEqual(yield* extra(calm.registrar.verification).get(name), {
          isVerified: true,
          change: null,
        });
      }),
    ),
  );

  it.effect("reads the records of a zone in whatever way they are written", () =>
    swiftly(
      Effect.gen(function* () {
        const { registrar } = yield* open({
          StatusDomain: served,
          QueryDNSZoneRRList: zone(
            "example.co.uk. 3600 IN A 192.0.2.1",
            "www 3600 IN CNAME example.co.uk.",
            "@ 3600 IN MX 20 mx.example.net.",
            'note.example.co.uk. 3600 IN TXT "v=x <b> & " "y=z"',
            "_sip._tcp 3600 IN SRV 1 2 5060 sip.example.net",
            '@ 3600 IN CAA 128 issue ";"',
            "sub 3600 NS ns1.example.net.",
            "@ 3600 IN NS ns1.dnsres.net.",
            'odd 3600 IN TXT "a \\" b"',
            ["old 3600 IN A 198.51.100.7"],
            ["@ 3600 IN MX 10 forward.example.net."],
          ),
          QueryWebFwdList: ok({ source: "old.example.co.uk", target: "https://example.org/new?a=b", type: "RD" }),
        });
        const { isServed, others, records } = yield* extra(registrar.records).get(name);
        assert.isTrue(isServed);
        assert.deepStrictEqual(records, [
          web,
          Registrar.ZoneRecord.make({ _tag: "CNAME", host: "www", ttl, target: name }),
          Registrar.ZoneRecord.make({ _tag: "MX", host: "@", ttl, target: named("mx.example.net"), priority: 20 }),
          note("v=x <b> & y=z"),
          Registrar.ZoneRecord.make({
            _tag: "SRV",
            host: "_sip._tcp",
            ttl,
            target: named("sip.example.net"),
            priority: 1,
            weight: 2,
            port: 5060,
          }),
          Registrar.ZoneRecord.make({ _tag: "CAA", host: "@", ttl, rule: "issue", value: ";", isCritical: true }),
          Registrar.ZoneRecord.make({ _tag: "NS", host: "sub", ttl, target: named("ns1.example.net") }),
          redirect,
        ]);
        assert.deepStrictEqual(others, [
          "@ 3600 IN NS ns1.dnsres.net.",
          'odd 3600 IN TXT "a \\" b"',
          "@ 3600 IN MX 10 forward.example.net.",
        ]);
      }),
    ),
  );

  it.effect("has no records for a domain that is served elsewhere, and does not take a part for the whole", () =>
    swiftly(
      Effect.gen(function* () {
        const elsewhere = yield* open({ StatusDomain: standing(), QueryDNSZoneRRList: lacking });
        assert.deepStrictEqual(yield* extra(elsewhere.registrar.records).get(name), {
          isServed: false,
          records: null,
          others: [],
        });
        const half = yield* open({
          StatusDomain: served,
          QueryDNSZoneRRList: ok({ "RR#": "@ 3600 IN A 192.0.2.1", TOTAL: "2" }),
        });
        assert.strictEqual((yield* failureOf(extra(half.registrar.records).get(name))).reason, "Unreachable");
      }),
    ),
  );

  it.effect("changes only the records that differ, and leaves those that it does not know", () =>
    swiftly(
      Effect.gen(function* () {
        const answers = {
          CheckDNSZone: answered(211, "Not available"),
          QueryDNSZoneRRList: zone(
            "example.co.uk. 3600 IN A 192.0.2.1",
            "www.example.co.uk.  7200 IN CNAME example.co.uk.",
            "host IN LOC 51 28 0.000 N 0 0 0.000 E 10.00m",
            ["old 3600 IN A 198.51.100.7"],
          ),
          QueryWebFwdList: ok({ source: "old.example.co.uk", target: "https://example.org/", type: "MRD" }),
          ModifyDNSZone: ok(),
          DeleteWebFwd: ok(),
          AddWebFwd: ok(),
        };
        const { calls, registrar } = yield* open(answers);
        const text = String.repeat(300)("a");
        yield* extra(registrar.records).set(name, [web, note(text), redirect]);
        assert.deepStrictEqual(Array.drop(yield* calls, 3), [
          ["DeleteWebFwd", { SOURCE: "old.example.co.uk" }],
          [
            "ModifyDNSZone",
            {
              DELRR0: "www.example.co.uk.  7200 IN CNAME example.co.uk.",
              ADDRR0: `note 3600 IN TXT "${String.repeat(255)("a")}" "${String.repeat(45)("a")}"`,
              DNSZONE: name,
            },
          ],
          ["AddWebFwd", { SOURCE: "old.example.co.uk", TARGET: "https://example.org/new?a=b", TYPE: "RD", HTTPS: "1" }],
        ]);
        for (const record of [note('say "a"'), leadingOn(false)]) {
          const other = yield* open(answers);
          const failure = yield* failureOf(extra(other.registrar.records).set(name, [record]));
          assert.strictEqual(failure.reason, "Unsupported");
          assert.deepStrictEqual(yield* other.calls, []);
        }
      }),
    ),
  );

  it.effect("forwards the mail of single mailboxes", () =>
    swiftly(
      Effect.gen(function* () {
        const [toAda, toGrace] = [
          Registrar.Forward.make({ mailbox: "info", target: ada.email }),
          Registrar.Forward.make({ mailbox: "sales", target: grace.email }),
        ];
        const answers = {
          StatusDomain: served,
          QueryMailFwdList: ok({ FROM: "info@example.co.uk", TO: "ada@example.org", TOTAL: "1" }),
          CheckDNSZone: answered(211, "Not available"),
          AddMailFwd: ok(),
          DeleteMailFwd: ok(),
        };
        const { calls, registrar } = yield* open(answers);
        const { get, set } = extra(registrar.forwards);
        assert.deepStrictEqual(yield* get(name), { isServed: true, forwards: [toAda] });
        yield* set(name, [toGrace]);
        assert.deepStrictEqual(Array.drop(yield* calls, 3), [
          ["DeleteMailFwd", { FROM: "info@example.co.uk", TO: "ada@example.org" }],
          ["CheckDNSZone", { DNSZONE: name }],
          ["AddMailFwd", { FROM: "sales@example.co.uk", TO: "grace@example.net" }],
        ]);
        const all = Registrar.Forward.make({ mailbox: "*", target: ada.email });
        assert.strictEqual((yield* failureOf(set(name, [all]))).reason, "Unsupported");
      }),
    ),
  );

  it.effect("registers name servers below a domain, gives them other addresses, and deletes them once", () =>
    swiftly(
      Effect.gen(function* () {
        const server = named("ns1.example.co.uk");
        const [four, six] = [Registrar.Ipv4.make("192.0.2.1"), Registrar.Ipv6.make("2001:db8::1")];
        const there = {
          QueryNameserverList: ok({ NAMESERVER: server, TOTAL: "1" }),
          StatusNameserver: ok({ IPADDRESS: [four, six] }),
          ModifyNameserver: ok(),
          DeleteNameserver: lacking,
        };
        const { calls, registrar } = yield* open(there);
        const hosts = extra(registrar.hosts);
        assert.deepStrictEqual(yield* hosts.list(name), [{ name: server, addresses: [four, six] }]);
        yield* hosts.put(name, { name: server, addresses: [six] });
        assert.deepStrictEqual(toldTo(yield* calls, "ModifyNameserver"), { NAMESERVER: server, IPADDRESS0: six });
        assert.strictEqual((yield* failureOf(hosts.remove(name, server))).reason, "Refused");
        const none = yield* open({ StatusNameserver: lacking, AddNameserver: ok(), DeleteNameserver: lacking });
        yield* extra(none.registrar.hosts).put(name, { name: server, addresses: [four] });
        assert.deepStrictEqual(toldTo(yield* none.calls, "AddNameserver"), { NAMESERVER: server, IPADDRESS0: four });
        yield* extra(none.registrar.hosts).remove(name, server);
      }),
    ),
  );

  it.effect("has the registry know the keys of a domain", () =>
    swiftly(
      Effect.gen(function* () {
        const line = `2371 13 2 ${String.toLowerCase(key.digest)}`;
        const signed = yield* open({ StatusDomain: standing({ DNSSECDSDATA: line }), ModifyDomain: ok() });
        const signing = extra(signed.registrar.signing);
        assert.deepStrictEqual(yield* signing.list(name), [key]);
        yield* signing.add(name, key);
        assert.isNull(toldTo(yield* signed.calls, "ModifyDomain"));
        yield* signing.remove(name, key);
        assert.deepStrictEqual(toldTo(yield* signed.calls, "ModifyDomain"), { DELDNSSECDSDATA0: line, DOMAIN: name });
        const unsigned = yield* open({ StatusDomain: standing(), ModifyDomain: ok() });
        yield* extra(unsigned.registrar.signing).add(name, key);
        assert.deepStrictEqual(toldTo(yield* unsigned.calls, "ModifyDomain"), {
          ADDDNSSECDSDATA0: `2371 13 2 ${key.digest}`,
          DOMAIN: name,
        });
        for (const keys of [{ DNSSECDSDATA: "2371 13" }, { DNSSEC: "257 3 13 AAAA" }]) {
          const odd = yield* open({ StatusDomain: standing(keys) });
          assert.strictEqual((yield* failureOf(extra(odd.registrar.signing).list(name))).reason, "Unreachable");
        }
      }),
    ),
  );

  it.effect("hides the registrant, and gives a domain to another registrar by its tag", () =>
    swiftly(
      Effect.gen(function* () {
        const { calls, registrar } = yield* open({ ModifyDomain: ok(), PushDomain: ok() });
        yield* extra(registrar.idProtection)(name, true);
        yield* extra(registrar.idProtection)(name, false);
        yield* extra(registrar.release)(name, "OTHER-TAG");
        assert.deepStrictEqual(yield* calls, [
          ["ModifyDomain", { "X-WHOISPRIVACY": "1", DOMAIN: name }],
          ["ModifyDomain", { "X-WHOISPRIVACY": "0", DOMAIN: name }],
          ["PushDomain", { DOMAIN: name, TARGET: "OTHER-TAG" }],
        ]);
      }),
    ),
  );

  it.effect("stops a transfer and deletes a domain, also if that was done before", () =>
    swiftly(
      Effect.gen(function* () {
        const coming = yield* open({ StatusDomainTransfer: transferAs("pending"), TransferDomain: ok() });
        yield* extra(coming.registrar.recall)(name);
        assert.deepStrictEqual(toldTo(yield* coming.calls, "TransferDomain"), { DOMAIN: name, ACTION: "CANCEL" });
        const stopped = yield* open({ StatusDomainTransfer: transferAs("clientCancelled") });
        yield* extra(stopped.registrar.recall)(name);
        const { calls, registrar } = yield* open({ DeleteDomain: ok() });
        yield* extra(registrar.removal)(name);
        assert.deepStrictEqual(yield* calls, [["DeleteDomain", { DOMAIN: name, ACTION: "INSTANT" }]]);
        const deleted = yield* open({
          ...nothing,
          DeleteDomain: lacking,
          QueryDomainHistoryList: lossAs("pendingDelete"),
        });
        yield* extra(deleted.registrar.removal)(name);
        const kept = yield* open({ DeleteDomain: answered(549, "Command failed"), StatusDomain: standing() });
        assert.strictEqual((yield* failureOf(extra(kept.registrar.removal)(name))).detail, "Command failed");
      }),
    ),
  );

  it.effect("lists what the account has, page by page", () =>
    swiftly(
      Effect.gen(function* () {
        const { calls, registrar } = yield* open({
          QueryDomainList: ok({
            DOMAIN: ["example.com", "xn--mnchen-3ya.de", "not a name"],
            "DOMAIN REGISTRATION EXPIRATION DATE": ["2027-03-01 07:46:34", "2027-05-01 00:00:00.0", "2027-05-01"],
            TOTAL: "3",
          }),
        });
        assert.deepStrictEqual(yield* extra(registrar.inventory), [
          { name: named("example.com"), expiresOn, isLocked: null },
          { name: named("xn--mnchen-3ya.de"), expiresOn: Domain.CalendarDate.make("2027-05-01"), isLocked: null },
        ]);
        const all = yield* calls;
        assert.deepStrictEqual(all[0], ["QueryDomainList", { WIDE: "1", FIRST: "0", LIMIT: "1000" }]);
      }),
    ),
  );

  it.effect("tells what a year costs below each extension", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        QueryZoneList: ok({
          ZONE: ["com", "co.uk", "de", "io"],
          PERIODTYPE: ["YEAR", "YEAR", "MONTH", "YEAR"],
          SETUP: ["0.00", "1.50", "0", "0"],
          ANNUAL: ["10.50", "6.00", "0.30", "30"],
          TRANSFER: ["10.50", "0.00", "0", "30"],
          RESTORE: ["80.00", "0.00", "0", "90"],
          CURRENCY: ["USD", "USD", "USD", "USD"],
          ACTIVE: ["1", "1", "1", "0"],
        }),
      });
      const [com, british, ...others] = yield* extra(registrar.prices);
      assert.deepStrictEqual(others, []);
      assert.strictEqual(com?.extension, Registrar.Extension.make(".com"));
      assert.deepStrictEqual(com?.restore, dollars("80.00"));
      assert.deepStrictEqual(british?.register?.amount, dollars("7.50").amount);
      assert.deepStrictEqual(british?.renew, dollars("6.00"));
    }),
  );
});
