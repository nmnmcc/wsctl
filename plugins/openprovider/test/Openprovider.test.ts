import { assert, layer } from "@effect/vitest";
import { Domain, Registrar } from "@nmnmcc/wsctl/plugin";
import {
  database,
  failureOf,
  json,
  type Received,
  Registrars,
  type Reply,
  services,
  simulate,
} from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Layer, Record, Redacted, Ref, Schema, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import { openprovider } from "../src/Openprovider.ts";

const { ada, dollars, everyRole, expiresOn, extra, grace, name, noAnswers, placed, registration, transfer, valuesOf } =
  Registrars;

const settings = { username: "reseller", sandbox: false, password: "made-up-password" };

/** What is asked for, without the version of the API. */
const commandOf = ({ method, url }: Received) => `${method} ${String.replace("/v1/", "")(url.pathname)}`;

/** An answer, or those to one command after another, of which the last one stays. */
type Answer = Reply | Array.NonEmptyReadonlyArray<Reply>;

const said = (data: Schema.Json, code = 0, desc = ""): Reply => json({ code, desc, data });
const failed = (code: number, desc: string, data: Schema.Json = null): Reply => said(data, code, desc);
const list = (...results: ReadonlyArray<Schema.Json>): Reply => said({ results, total: results.length });
const signedIn = (token: string): Reply => said({ token, reseller_id: 1 });

const Body = Schema.fromJsonString(Schema.Json);
/** What was told, by its names. */
const fieldsOf = (told: unknown) =>
  Effect.orDie(Schema.decodeUnknownEffect(Schema.Record(Schema.String, Schema.Json))(told));

const open = Effect.fnUntraced(function* (
  answers: Readonly<Record<string, Answer>>,
  changed: Readonly<Record<string, Schema.Json>> = {},
) {
  const counts = yield* Ref.make<Readonly<Record<string, number>>>({});
  const { http, received } = yield* simulate((request) =>
    Effect.gen(function* () {
      const command = commandOf(request);
      const before = yield* Ref.getAndUpdate(counts, (all) => ({ ...all, [command]: (all[command] ?? 0) + 1 }));
      const some = Array.ensure(
        { "POST auth/login": signedIn("token-1"), ...answers }[command] ?? { status: 404, body: "" },
      );
      return some[Math.min(before[command] ?? 0, some.length - 1)] ?? { status: 404, body: "" };
    }),
  );
  /** What was asked and told, without signing in. */
  const calls = Effect.flatMap(received, (requests) =>
    Effect.forEach(
      Array.filter(requests, (request) => commandOf(request) !== "POST auth/login"),
      (request) =>
        Effect.map(
          request.body === ""
            ? Effect.succeed(Record.fromEntries(request.url.searchParams))
            : Effect.orDie(Schema.decodeEffect(Body)(request.body)),
          (told) => [commandOf(request), told] as const,
        ),
    ),
  );
  const changes = Effect.map(
    calls,
    Array.filter(([command]) => !String.startsWith("GET ")(command)),
  );
  return {
    registrar: yield* Effect.provide(
      openprovider.open({ ...settings, ...changed }),
      yield* Layer.build(services(http)),
    ),
    received,
    calls,
    changes,
    commands: Effect.map(
      calls,
      Array.map(([command]) => command),
    ),
    /** What the last change told. */
    lastChange: Effect.flatMap(changes, (all) => Effect.map(Effect.fromOption(Array.last(all)), ([, told]) => told)),
  };
});

const inParts = { name: "example", extension: "co.uk" };
const servers = [{ name: "ns1.example.net" }, { name: "ns2.example.net" }];

const row = (changed: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  id: 7,
  domain: inParts,
  status: "ACT",
  type: "NEW",
  autorenew: "off",
  renewal_date: "2027-03-01 23:59:59",
  name_servers: servers,
  ns_group: "",
  is_locked: 0,
  is_premium: 0,
  is_private_whois_enabled: false,
  modify_owner_allowed: true,
  owner_handle: "AL000001-GB",
  admin_handle: "AL000001-GB",
  tech_handle: "GH000002-GB",
  billing_handle: "AL000001-GB",
  ...changed,
});
const domain = (changed: Readonly<Record<string, Schema.Json>> = {}) => list(row(changed));
const nothing = list();

const lovelace = {
  handle: "AL000001-GB",
  name: { initials: "A", first_name: "Ada", last_name: "Lovelace" },
  company_name: "Analytical Engines Ltd",
  email: "ada@example.org",
  phone: { country_code: "+44", area_code: "207", subscriber_number: "1234567" },
  address: {
    street: "St James's Square",
    number: "12",
    zipcode: "SW1Y 4JH",
    city: "London",
    country: "GB",
  },
};
const hopper = {
  ...Struct.omit(lovelace, ["company_name"]),
  handle: "GH000002-GB",
  name: { initials: "G", first_name: "Grace", last_name: "Hopper" },
  email: "grace@example.net",
};

const free = list({ domain: "example.co.uk", status: "free", is_premium: false });
/** Everything that an order needs, with both people being there. */
const ordering = {
  "GET domains": nothing,
  "POST domains/check": free,
  "GET customers": [list(lovelace), list(hopper)],
  "POST domains": said({ id: 7, status: "ACT" }),
  "POST domains/transfer": said({ id: 7, status: "REQ" }),
} as const satisfies Readonly<Record<string, Answer>>;
const handles = {
  owner_handle: "AL000001-GB",
  admin_handle: "AL000001-GB",
  tech_handle: "GH000002-GB",
  billing_handle: "AL000001-GB",
};

const costs = (price: number, currency = "USD", is_premium = true) =>
  said({
    is_premium,
    price: { product: { price, currency }, reseller: { price: price * 2, currency: "EUR" } },
  });

/** What something costs, in the currency of the registry and then in that of the operator. */
const price = (amount: number) => ({
  product: { price: amount * 2, currency: "EUR" },
  reseller: { price: amount, currency: "USD" },
});

const recordsOf = (some: ReadonlyArray<typeof Registrar.ZoneRecord.Encoded>) =>
  Effect.orDie(Effect.forEach(some, (one) => Schema.decodeEffect(Registrar.ZoneRecord)(one)));

layer(database())("Openprovider", (it) => {
  it.effect("signs in once for many requests, over a verified connection", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({ "GET domains": domain() });
      yield* Effect.all([registrar.find(name), registrar.find(name)], { concurrency: "unbounded" });
      const requests = yield* received;
      assert.deepStrictEqual(Array.map(requests, commandOf), ["POST auth/login", "GET domains", "GET domains"]);
      assert.isTrue(Array.every(requests, ({ isVerified, url }) => isVerified && url.host === "api.openprovider.eu"));
      assert.strictEqual(requests[0]?.body, '{"username":"reseller","password":"made-up-password"}');
      assert.strictEqual(requests[1]?.headers["authorization"], "Bearer token-1");
      assert.isFalse(registrar.isTest);
    }),
  );

  it.effect("acts in the test environment if it is told to", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({ "GET domains": domain() }, { sandbox: true });
      yield* registrar.find(name);
      assert.isTrue(registrar.isTest);
      assert.isTrue(Array.every(yield* received, ({ url }) => url.host === "api.sandbox.openprovider.nl"));
    }),
  );

  for (const refused of [failed(196, "Authentication/Authorization Failed"), { status: 401, body: "" }]) {
    it.effect(`takes a new token once if one is refused with the status ${refused.status}`, () =>
      Effect.gen(function* () {
        const { received, registrar } = yield* open({
          "POST auth/login": [signedIn("token-1"), signedIn("token-2")],
          "GET domains": [refused, domain()],
        });
        assert.strictEqual((yield* registrar.find(name)).status, "active");
        assert.deepStrictEqual(
          Array.map(yield* received, (request) => [commandOf(request), request.headers["authorization"]]),
          [
            ["POST auth/login", undefined],
            ["GET domains", "Bearer token-1"],
            ["POST auth/login", undefined],
            ["GET domains", "Bearer token-2"],
          ],
        );
      }),
    );
  }

  it.effect("does not go on signing in if every token is refused", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({ "GET domains": failed(196, "Authorization failed") });
      assert.deepStrictEqual(yield* failureOf(registrar.find(name)), {
        reason: "Refused",
        detail: "Authorization failed",
      });
      assert.lengthOf(yield* received, 4);
    }),
  );

  it.effect("takes a new token before the old one ends", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({ "GET domains": domain() });
      yield* registrar.find(name);
      yield* TestClock.adjust("46 hours");
      yield* registrar.find(name);
      assert.lengthOf(yield* received, 3);
      yield* TestClock.adjust("2 hours");
      yield* registrar.find(name);
      assert.lengthOf(yield* received, 5);
    }),
  );

  it.effect("says why it is not let in, and tells no secret with it", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        "POST auth/login": failed(196, "Authentication/Authorization Failed", "made-up-password"),
      });
      assert.deepStrictEqual(yield* failureOf(registrar.find(name)), {
        reason: "Refused",
        detail: "Authentication/Authorization Failed",
      });
    }),
  );

  it.effect("tells trouble that passes from what was refused and what cannot be read", () =>
    Effect.gen(function* () {
      const reasonOf = Effect.fnUntraced(function* (answer: Reply) {
        const { registrar } = yield* open({ "GET domains": answer });
        return (yield* failureOf(registrar.find(name))).reason;
      });
      assert.strictEqual(yield* reasonOf(failed(4005, "API disabled for maintenance")), "Unreachable");
      assert.strictEqual(yield* reasonOf({ status: 502, body: "<html></html>" }), "Unreachable");
      assert.strictEqual(yield* reasonOf(failed(311, "Something is wrong")), "Refused");
      assert.strictEqual(yield* reasonOf(domain({ status: "XYZ" })), "Unreachable");
    }),
  );

  it.effect("checks no more than fifteen names at once, and answers in their order", () =>
    Effect.gen(function* () {
      const names = Array.makeBy(16, (index) => Domain.HostName.make(`name${index}.com`));
      const { changes, registrar } = yield* open({
        "POST domains/check": list(
          { domain: "name15.com", status: "free" },
          { domain: "name1.com", status: "active", reason: "in use" },
          { domain: "name0.com", status: "free", is_premium: 0 },
        ),
      });
      const answers = yield* registrar.check(names);
      assert.deepStrictEqual(
        Array.map(answers, ({ isAvailable }) => isAvailable),
        Array.makeBy(16, (index) => index === 0 || index === 15),
      );
      assert.lengthOf(yield* changes, 2);
      assert.deepStrictEqual(yield* registrar.check([]), []);
      assert.lengthOf(yield* changes, 2);
    }),
  );

  it.effect("tells what a premium name costs in the currency of its registry", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        "POST domains/check": list({
          domain: "example.co.uk",
          status: "free",
          is_premium: true,
          premium: { currency: "USD", price: { create: 120.5 } },
        }),
        "GET domains/prices": costs(80),
      });
      assert.deepStrictEqual(yield* registrar.check([name]), [
        { name, isAvailable: true, premium: { register: dollars("120.5"), renew: dollars("80") } },
      ]);
    }),
  );

  it.effect("registers a domain that it does not renew by itself, with the contacts that are there", () =>
    Effect.gen(function* () {
      const { changes, registrar } = yield* open(ordering);
      assert.strictEqual(yield* registrar.register(registration), "active");
      assert.deepStrictEqual(yield* changes, [
        ["POST domains/check", { domains: [inParts], with_price: true }],
        [
          "POST domains",
          {
            domain: inParts,
            ...handles,
            name_servers: servers,
            autorenew: "off",
            is_private_whois_enabled: true,
            additional_data: {},
            period: 2,
          },
        ],
      ]);
    }),
  );

  it.effect("adds each contact once, whatever it is called", () =>
    Effect.gen(function* () {
      const odd = placed({
        ...ada,
        givenName: 'Zoë "<&>"',
        familyName: "",
        organization: "山田商店",
        phone: Domain.Phone.Phone.make("+442071234567;ext=89"),
      });
      const { changes, registrar } = yield* open({
        ...ordering,
        "GET customers": nothing,
        "POST customers": said({ handle: "ZZ000003-GB" }),
      });
      yield* registrar.register({ ...registration, contacts: everyRole(odd) });
      const added = Array.filter(yield* changes, ([command]) => command === "POST customers");
      assert.lengthOf(added, 1);
      const contact = Registrar.contactOf(odd);
      assert.deepStrictEqual(added[0]?.[1], {
        name: {
          initials: "Z",
          first_name: contact.givenName,
          last_name: contact.familyName,
        },
        company_name: "山田商店",
        email: "ada@example.org",
        phone: { country_code: "+44", area_code: "207", subscriber_number: "1234567" },
        address: Struct.omit(lovelace.address, []),
      });
    }),
  );

  it.effect("looks at every contact with an address before it adds one, and takes none that is deleted", () =>
    Effect.gen(function* () {
      const { commands, lastChange, registrar } = yield* open({
        ...ordering,
        "GET customers": [
          said({
            results: [
              { ...lovelace, handle: "OLD", is_deleted: 1 },
              { ...lovelace, company_name: "" },
            ],
            total: 3,
          }),
          said({ results: [{ ...lovelace, handle: "SAME", is_deleted: 0 }], total: 3 }),
        ],
      });
      yield* registrar.register({ ...registration, contacts: everyRole(ada) });
      assert.notInclude(yield* commands, "POST customers");
      assert.deepInclude(yield* lastChange, { owner_handle: "SAME", tech_handle: "SAME" });
    }),
  );

  it.effect("finds again what it added, in every country", () =>
    Effect.gen(function* () {
      const people = Array.map(
        [
          ["DE", "", "Berlin", "10115", "Invalidenstr. 5a"],
          ["US", "US-CA", "Los Angeles", "90001", "1200 Main Street"],
          ["AT", "", "Wien", "1010", "Graben 21"],
          ["SE", "", "Stockholm", "111 22", "Vasagatan 1"],
          ["IE", "D", "Dublin", "D02 X285", "Merrion Square"],
          ["ES", "C", "A Coruña", "15001", "Calle Real 7"],
        ] as const,
        ([country, area, locality, postcode, line]) =>
          placed({
            ...ada,
            address: {
              ...ada.address,
              country: Domain.CountryCode.make(country),
              area: String.replace(/^US-/, "")(area),
              locality,
              postcode,
              lines: [line],
            },
          }),
      );
      for (const person of people) {
        const first = yield* open({
          ...ordering,
          "GET customers": nothing,
          "POST customers": said({ handle: "NEW" }),
        });
        yield* first.registrar.register({ ...registration, contacts: everyRole(person) });
        const [, customer] = yield* Effect.fromOption(
          Array.findFirst(yield* first.changes, ([command]) => command === "POST customers"),
        );
        const kept = { ...(yield* fieldsOf(customer)), handle: "NEW" };
        const second = yield* open({ ...ordering, "GET customers": list(kept), "GET customers/NEW": said(kept) });
        yield* second.registrar.register({ ...registration, contacts: everyRole(person) });
        assert.notInclude(yield* second.commands, "POST customers");
        const third = yield* open({
          "GET domains": domain({
            owner_handle: "NEW",
            admin_handle: "NEW",
            tech_handle: "NEW",
            billing_handle: "NEW",
          }),
          "GET customers/NEW": said(kept),
        });
        assert.deepStrictEqual(
          (yield* extra(third.registrar.contacts).get(name)).registrant,
          Registrar.recordedOf(Registrar.contactOf(person)),
        );
      }
    }),
  );

  it.effect("tells a registry what it asks, of the domain or of its contacts", () =>
    Effect.gen(function* () {
      const told = Effect.fnUntraced(function* (host: string, fields: Readonly<Record<string, string | boolean>>) {
        const one = Domain.HostName.make(host);
        const { changes, registrar } = yield* open({
          ...ordering,
          "POST domains/check": list({ domain: host, status: "free" }),
          "GET customers": nothing,
          "POST customers": said({ handle: "NEW" }),
        });
        yield* registrar.register({
          ...registration,
          name: one,
          contacts: everyRole(ada),
          fields: valuesOf(fields),
          parameters: { "customer.vat": "GB1", plain: "1" },
        });
        return yield* Effect.forEach(yield* changes, ([, body]) =>
          Effect.map(
            fieldsOf(body),
            Record.filter((_, key) => Array.contains(["vat", "additional_data", "extension_additional_data"], key)),
          ),
        );
      });
      assert.deepStrictEqual(yield* told("example.us", { us_nexus: "C11", us_purpose: "P1" }), [
        {},
        {
          vat: "GB1",
          extension_additional_data: [{ name: "us", data: { nexus_category: "C11", applicant_purpose: "P1" } }],
        },
        { additional_data: { plain: "1" } },
      ]);
      assert.deepStrictEqual(yield* told("example.ca", { ca_legal_type: "CCO" }), [
        {},
        { vat: "GB1" },
        { additional_data: { legal_type: "CCO", plain: "1" } },
      ]);
      assert.deepStrictEqual(yield* told("example.com.br", { br_id: "12345678901" }), [
        {},
        { vat: "GB1", additional_data: { social_security_number: "123.456.789-01" } },
        { additional_data: { plain: "1" } },
      ]);
    }),
  );

  it.effect("has individuals look after a domain of Spain, and a company be known by its own number", () =>
    Effect.gen(function* () {
      const { changes, registrar } = yield* open({
        ...ordering,
        "POST domains/check": list({ domain: "example.es", status: "free" }),
        "GET customers": nothing,
        "POST customers": [said({ handle: "OWNER" }), said({ handle: "ADMIN" })],
      });
      yield* registrar.register({
        ...registration,
        name: Domain.HostName.make("example.es"),
        contacts: everyRole(ada),
        fields: valuesOf({ es_id: "B12345678", es_admin_id: "12345678Z", es_agreement: true }),
      });
      const [, owner, admin, order] = yield* changes;
      assert.deepInclude(owner?.[1], {
        company_name: ada.organization,
        extension_additional_data: [{ name: "es", data: { company_registration_number: "B12345678" } }],
      });
      assert.notProperty(admin?.[1], "company_name");
      assert.deepInclude(admin?.[1], {
        extension_additional_data: [{ name: "es", data: { social_security_number: "12345678Z" } }],
      });
      assert.deepInclude(order?.[1], {
        owner_handle: "OWNER",
        admin_handle: "ADMIN",
        tech_handle: "ADMIN",
        billing_handle: "ADMIN",
        additional_data: { es_annex_acceptance: "1" },
      });
    }),
  );

  it.effect("tells the language of a name in the words of its registry", () =>
    Effect.gen(function* () {
      const told = Effect.fnUntraced(function* (...supported_idn_scripts: ReadonlyArray<Schema.Json>) {
        const host = "xn--bcher-kva.com";
        const { lastChange, registrar } = yield* open({
          ...ordering,
          "POST domains/check": list({ domain: host, status: "free" }),
          "GET tlds/com": said({ supported_idn_scripts }),
        });
        yield* registrar.register({ ...registration, name: Domain.HostName.make(host), language: "de" });
        return yield* lastChange;
      });
      const order = yield* told({ value: "FRE", description: "French" }, { value: "GER", description: "German" });
      assert.deepInclude(order, { additional_data: { idn_script: "GER" } });
      const other = yield* told({ value: "Latn", description: "" });
      assert.deepInclude(other, { additional_data: { idn_script: "Latn" } });
    }),
  );

  it.effect("leaves the name servers to Openprovider if there are none", () =>
    Effect.gen(function* () {
      const { lastChange, registrar } = yield* open(ordering);
      yield* registrar.register({ ...registration, nameservers: [] });
      assert.deepInclude(yield* lastChange, { ns_group: "dns-openprovider" });
    }),
  );

  it.effect("registers a premium name for no more than was accepted", () =>
    Effect.gen(function* () {
      const premium = {
        ...ordering,
        "POST domains/check": list({
          domain: "example.co.uk",
          status: "free",
          is_premium: true,
          premium: { currency: "USD", price: { create: 120.5 } },
        }),
      };
      const paid = yield* open(premium);
      yield* paid.registrar.register({ ...registration, premium: dollars("120.50") });
      assert.deepInclude(yield* paid.lastChange, { accept_premium_fee: 120.5 });
      for (const accepted of [
        null,
        dollars("120.49"),
        { ...dollars("999"), currency: Domain.CurrencyCode.make("EUR") },
      ]) {
        const { commands, registrar } = yield* open(premium);
        assert.strictEqual(
          (yield* failureOf(registrar.register({ ...registration, premium: accepted }))).reason,
          "Refused",
        );
        assert.notInclude(yield* commands, "POST domains");
      }
    }),
  );

  it.effect("orders no name that is taken, and adds no contacts for it", () =>
    Effect.gen(function* () {
      const { commands, registrar } = yield* open({
        ...ordering,
        "POST domains/check": list({ domain: "example.co.uk", status: "active", reason: "Domain exists" }),
      });
      assert.deepStrictEqual(yield* failureOf(registrar.register(registration)), {
        reason: "Refused",
        detail: "Domain exists",
      });
      assert.deepStrictEqual(yield* commands, ["GET domains", "GET domains", "POST domains/check"]);
    }),
  );

  it.effect("says why an order was refused", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        ...ordering,
        "POST domains": failed(310, "Your balance is insufficient", "12.50 EUR"),
      });
      assert.deepStrictEqual(yield* failureOf(registrar.register(registration)), {
        reason: "Refused",
        detail: "Your balance is insufficient (12.50 EUR)",
      });
    }),
  );

  it.effect("orders nothing twice, also if the answer to an order was lost", () =>
    Effect.gen(function* () {
      const { changes, registrar } = yield* open({
        ...ordering,
        "GET domains": [nothing, nothing, nothing, nothing, domain({ status: "REQ" })],
        "POST domains": { status: 502, body: "" },
      });
      assert.strictEqual((yield* failureOf(registrar.register(registration))).reason, "Unreachable");
      assert.strictEqual(yield* registrar.register(registration), "pending_registration");
      assert.lengthOf(
        Array.filter(yield* changes, ([command]) => command === "POST domains"),
        1,
      );
    }),
  );

  it.effect("removes an order that failed before the next one", () =>
    Effect.gen(function* () {
      const { commands, registrar } = yield* open({
        ...ordering,
        "GET domains": domain({ status: "FAI" }),
        "DELETE domains/7": said({ success: true }),
        "POST domains": said({ status: "REQ" }),
      });
      assert.strictEqual(yield* registrar.register(registration), "pending_registration");
      assert.deepStrictEqual(Array.takeRight(yield* commands, 2), ["DELETE domains/7", "POST domains"]);
    }),
  );

  it.effect("transfers a domain with its code, and orders none that is on its way", () =>
    Effect.gen(function* () {
      const { changes, registrar } = yield* open(ordering);
      yield* registrar.transfer(transfer);
      assert.deepStrictEqual(yield* changes, [
        [
          "POST domains/transfer",
          {
            domain: inParts,
            ...handles,
            name_servers: servers,
            autorenew: "off",
            is_private_whois_enabled: true,
            additional_data: {},
            period: 1,
            auth_code: "a&b=c+d",
          },
        ],
      ]);
      const again = yield* open({ "GET domains": domain({ status: "REQ", type: "TRANSFER" }) });
      yield* again.registrar.transfer(transfer);
      assert.deepStrictEqual(yield* again.changes, []);
    }),
  );

  it.effect("tells what it knows of a domain", () =>
    Effect.gen(function* () {
      const found = Effect.fnUntraced(function* (...rows: ReadonlyArray<Schema.Json>) {
        const { registrar } = yield* open({ "GET domains": list(...rows) });
        return yield* registrar.find(name);
      });
      assert.deepStrictEqual(yield* found(row({ is_locked: 1 })), {
        status: "active",
        expiresOn,
        nameservers: registration.nameservers,
        isLocked: true,
      });
      assert.deepStrictEqual(yield* found(row({ status: "REQ" })), Registrar.beingRegistered);
      assert.deepStrictEqual(yield* found(row({ status: "REQ", type: "TRANSFER" })), Registrar.onItsWay);
      assert.deepStrictEqual(yield* found(row({ status: "SCH", type: "TRANSFER" })), Registrar.onItsWay);
      assert.deepStrictEqual(
        yield* found(row({ status: "PEN", type: "TRANSFER" })),
        Registrar.waitingFor("release", null),
      );
      assert.deepStrictEqual(
        yield* found(row({ status: "FAI" })),
        Registrar.didNotCome("The order failed at the registrar."),
      );
      assert.strictEqual((yield* found(row({ status: "FAI" }), row())).status, "active");
      assert.isNull((yield* found(row({ renewal_date: "0000-00-00 00:00:00" }))).expiresOn);
      yield* TestClock.setTime(Date.UTC(2027, 2, 10));
      const deleted = { status: "DEL", restorable_until: "2027-04-10 00:00:00" };
      assert.strictEqual((yield* found(row(deleted))).status, "expired");
      assert.strictEqual((yield* found(row({ status: "RRQ" }))).status, "expired");
      yield* TestClock.setTime(Date.UTC(2027, 4, 10));
      assert.strictEqual((yield* found(row(deleted))).status, "cancelled");
    }),
  );

  it.effect("looks among the deleted domains for one that it does not have", () =>
    Effect.gen(function* () {
      const gone = yield* open({ "GET domains": [nothing, domain({ status: "DEL" })] });
      assert.strictEqual((yield* gone.registrar.find(name)).status, "cancelled");
      assert.deepStrictEqual(yield* gone.calls, [
        ["GET domains", { full_name: name, with_additional_data: "true" }],
        ["GET domains", { full_name: name, with_additional_data: "true", is_deleted: "true" }],
      ]);
      const other = yield* open({ "GET domains": domain({ domain: { name: "example", extension: "com" } }) });
      assert.strictEqual((yield* failureOf(other.registrar.find(name))).reason, "Refused");
    }),
  );

  it.effect("renews a domain once, and has Openprovider not do it as well", () =>
    Effect.gen(function* () {
      const renewal = { name, years: 1, expiresOn, premium: null };
      const { changes, registrar } = yield* open({
        "GET domains": [domain({ autorenew: "default" }), domain({ renewal_date: "2028-03-01 23:59:59" })],
        "PUT domains/7": said({ status: "ACT" }),
        "POST domains/7/renew": said({ status: "ACT" }),
      });
      yield* registrar.renew(renewal);
      yield* registrar.renew(renewal);
      assert.deepStrictEqual(yield* changes, [
        ["PUT domains/7", { id: 7, domain: inParts, autorenew: "off" }],
        ["POST domains/7/renew", { id: 7, domain: inParts, period: 1 }],
      ]);
    }),
  );

  it.effect("takes no answer without a renewal for one", () =>
    Effect.gen(function* () {
      for (const answer of [failed(99, "No data returned"), failed(1, "No changes in the data")]) {
        const { registrar } = yield* open({ "GET domains": domain(), "POST domains/7/renew": answer });
        assert.strictEqual(
          (yield* failureOf(registrar.renew({ name, years: 1, expiresOn, premium: null }))).reason,
          "Refused",
        );
      }
    }),
  );

  it.effect("renews a premium name for no more than was accepted", () =>
    Effect.gen(function* () {
      const premium = {
        "GET domains": domain({ is_premium: 1 }),
        "GET domains/prices": costs(80),
        "POST domains/7/renew": said({ status: "ACT" }),
      };
      const paid = yield* open(premium);
      yield* paid.registrar.renew({ name, years: 1, expiresOn, premium: dollars("80") });
      assert.lengthOf(yield* paid.changes, 1);
      const dear = yield* open(premium);
      assert.strictEqual(
        (yield* failureOf(dear.registrar.renew({ name, years: 1, expiresOn, premium: null }))).reason,
        "Refused",
      );
      assert.deepStrictEqual(yield* dear.changes, []);
    }),
  );

  it.effect("renews an expired domain by having it back, and pays for that once", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.UTC(2027, 2, 10));
      const renewal = { name, years: 1, expiresOn, premium: null };
      const late = domain({ status: "DEL", soft_quarantine_expiry_date: "2027-04-10 00:00:00" });
      const done = {
        "POST domains/7/restore": said({ status: "ACT" }),
        "POST domains/7/renew": said({ status: "ACT" }),
      };
      const back = yield* open({ ...done, "GET domains": [late, domain({ renewal_date: "2028-03-01 23:59:59" })] });
      yield* back.registrar.renew(renewal);
      assert.deepStrictEqual(yield* back.changes, [["POST domains/7/restore", { id: 7, domain: inParts }]]);

      const sameTime = yield* open({ ...done, "GET domains": [late, domain()] });
      yield* sameTime.registrar.renew(renewal);
      assert.lengthOf(yield* sameTime.changes, 2);

      const queued = yield* open({ ...done, "GET domains": [late, domain({ status: "RRQ" })] });
      assert.strictEqual((yield* failureOf(queued.registrar.renew(renewal))).reason, "Unreachable");
      assert.strictEqual((yield* failureOf(queued.registrar.renew(renewal))).reason, "Unreachable");
      assert.lengthOf(yield* queued.changes, 1);

      const long = yield* open({ ...done, "GET domains": late });
      assert.strictEqual((yield* failureOf(long.registrar.renew({ ...renewal, years: 2 }))).reason, "Refused");
      assert.deepStrictEqual(yield* long.changes, []);
    }),
  );

  it.effect("changes name servers, the lock and what hides the registrant, if they are not so already", () =>
    Effect.gen(function* () {
      const { changes, registrar } = yield* open({ "GET domains": domain(), "PUT domains/7": said({}) });
      yield* registrar.setNameservers(name, Array.reverse(registration.nameservers));
      yield* registrar.setLock(name, false);
      yield* extra(registrar.idProtection)(name, false);
      assert.deepStrictEqual(yield* changes, []);
      yield* registrar.setNameservers(name, []);
      yield* registrar.setLock(name, true);
      yield* extra(registrar.idProtection)(name, true);
      const same = { id: 7, domain: inParts, autorenew: "off" };
      assert.deepStrictEqual(yield* changes, [
        ["PUT domains/7", { ...same, ns_group: "dns-openprovider" }],
        ["PUT domains/7", { ...same, is_locked: true }],
        ["PUT domains/7", { ...same, is_private_whois_enabled: true }],
      ]);
    }),
  );

  it.effect("tells the code of a domain, makes one where there is none, and knows when it is mailed", () =>
    Effect.gen(function* () {
      const codeOf = Effect.fnUntraced(function* (answers: Readonly<Record<string, Answer>>) {
        const { registrar } = yield* open({ "GET domains": domain(), ...answers });
        const code = yield* extra(registrar.authCode)(name);
        return code === null ? null : Redacted.value(code);
      });
      const none = said({ auth_code: "" });
      assert.strictEqual(yield* codeOf({ "GET domains/7/authcode": said({ auth_code: "a<b&c" }) }), "a<b&c");
      assert.strictEqual(
        yield* codeOf({ "GET domains/7/authcode": none, "POST domains/7/authcode/reset": said({ auth_code: "new" }) }),
        "new",
      );
      assert.isNull(yield* codeOf({ "GET domains/7/authcode": failed(393, "The code has been sent to the owner") }));
    }),
  );

  const people = { "GET customers/AL000001-GB": said(lovelace), "GET customers/GH000002-GB": said(hopper) };

  it.effect("tells who is in each role, and the registrant where there is nobody", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({ ...people, "GET domains": domain({ billing_handle: "" }) });
      assert.deepStrictEqual(yield* extra(registrar.contacts).get(name), {
        registrant: Registrar.recordedOf(Registrar.contactOf(ada)),
        admin: Registrar.recordedOf(Registrar.contactOf(ada)),
        tech: Registrar.recordedOf(Registrar.contactOf(grace)),
        billing: Registrar.recordedOf(Registrar.contactOf(ada)),
      });
    }),
  );

  it.effect("gives a role to another contact, and changes none that other domains may have", () =>
    Effect.gen(function* () {
      const { changes, registrar } = yield* open({
        ...people,
        "GET domains": domain({ billing_handle: null }),
        "PUT domains/7": said({}),
      });
      const { set } = extra(registrar.contacts);
      yield* set(name, registration.contacts, noAnswers, false);
      assert.deepStrictEqual(yield* changes, []);
      yield* set(name, everyRole(ada), noAnswers, false);
      assert.deepStrictEqual(yield* changes, [
        [
          "PUT domains/7",
          { id: 7, domain: inParts, autorenew: "off", tech_handle: "AL000001-GB", additional_data: {} },
        ],
      ]);
    }),
  );

  it.effect("gives a domain no other registrant where that is sold", () =>
    Effect.gen(function* () {
      const { changes, registrar } = yield* open({
        ...people,
        "GET domains": domain({ modify_owner_allowed: 0 }),
      });
      const attempt = extra(registrar.contacts).set(name, everyRole(grace), noAnswers, false);
      assert.strictEqual((yield* failureOf(attempt)).reason, "Unsupported");
      assert.deepStrictEqual(yield* changes, []);
    }),
  );

  it.effect("knows whether the registrant has confirmed the address, and asks again", () =>
    Effect.gen(function* () {
      const { changes, registrar } = yield* open({
        "GET customers/verifications/emails/domains": list({
          domain: "example.co.uk",
          email: "ada@example.org",
          status: "in progress",
        }),
        "POST customers/verifications/emails/restart": said({}),
      });
      const { get, resend } = extra(registrar.verification);
      assert.deepStrictEqual(yield* get(name), { isVerified: false, change: null });
      yield* resend(name);
      assert.deepStrictEqual(yield* changes, [
        ["POST customers/verifications/emails/restart", { email: "ada@example.org" }],
      ]);
      const none = yield* open({ "GET customers/verifications/emails/domains": failed(99, "No data returned") });
      assert.isNull((yield* extra(none.registrar.verification).get(name)).isVerified);
    }),
  );

  const rows = [
    { name: "", type: "SOA", value: "ns1.openprovider.nl", ttl: 86400 },
    { name: "example.co.uk", type: "NS", value: "ns1.openprovider.nl", ttl: 86400 },
    { name: "example.co.uk", type: "A", value: "192.0.2.1", ttl: 3600 },
    { name: "www.example.co.uk", type: "CNAME", value: "example.co.uk", ttl: 3600 },
    { name: "example.co.uk", type: "MX", value: "mail.example.net", prio: 10, ttl: 900 },
    { name: "example.co.uk", type: "TXT", value: '"say \\"yes\\"" " and no"', ttl: 900 },
    { name: "_sip._tcp.example.co.uk", type: "SRV", value: "5 5060 sip.example.net", prio: 1, ttl: 900 },
    { name: "example.co.uk", type: "CAA", value: '0 issue "sectigo.com"', ttl: 900 },
    { name: "sub.example.co.uk", type: "TLSA", value: "3 1 1 00", ttl: 900 },
  ];
  const zone = said({ id: 3, name: "example.co.uk", records: rows });
  const ownRecords = recordsOf([
    { _tag: "A", host: "@", ttl: 3600, address: "192.0.2.1" },
    { _tag: "CNAME", host: "www", ttl: 3600, target: "example.co.uk" },
    { _tag: "MX", host: "@", ttl: 900, target: "mail.example.net", priority: 10 },
    { _tag: "TXT", host: "@", ttl: 900, text: 'say "yes" and no' },
    { _tag: "SRV", host: "_sip._tcp", ttl: 900, target: "sip.example.net", priority: 1, weight: 5, port: 5060 },
    { _tag: "CAA", host: "@", ttl: 900, isCritical: false, rule: "issue", value: "sectigo.com" },
  ]);

  it.effect("tells the records, and in a line those that it does not change", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        "GET domains": domain({ ns_group: "dns-openprovider" }),
        "GET dns/zones/example.co.uk": zone,
      });
      assert.deepStrictEqual(yield* extra(registrar.records).get(name), {
        isServed: true,
        records: yield* ownRecords,
        others: ["sub TLSA 3 1 1 00"],
      });
      const elsewhere = yield* open({
        "GET domains": domain(),
        "GET dns/zones/example.co.uk": failed(872, "Zone specified is not found."),
      });
      assert.deepStrictEqual(yield* extra(elsewhere.registrar.records).get(name), {
        isServed: false,
        records: [],
        others: [],
      });
    }),
  );

  it.effect("changes only the records that differ, and makes way for an alias first", () =>
    Effect.gen(function* () {
      const records = yield* ownRecords;
      const answers = {
        "GET domains": domain(),
        "GET dns/zones/example.co.uk": zone,
        "PUT dns/zones/example.co.uk": said({}),
      };
      const same = yield* open(answers);
      yield* extra(same.registrar.records).set(name, records);
      assert.deepStrictEqual(yield* same.changes, []);

      const { changes, registrar } = yield* open(answers);
      const wanted = [
        ...Array.filter(records, ({ _tag }) => _tag !== "A" && _tag !== "CNAME"),
        ...(yield* recordsOf([
          { _tag: "A", host: "@", ttl: 900, address: "192.0.2.1" },
          { _tag: "A", host: "www", ttl: 300, address: "192.0.2.3" },
        ])),
      ];
      yield* extra(registrar.records).set(name, wanted);
      const all = yield* changes;
      assert.deepStrictEqual(all[0], [
        "PUT dns/zones/example.co.uk",
        {
          id: 3,
          name: "example.co.uk",
          records: { remove: [{ name: "www", type: "CNAME", value: "example.co.uk", ttl: 3600 }] },
        },
      ]);
      assert.lengthOf(all, 2);
      assert.deepStrictEqual(all[1], [
        "PUT dns/zones/example.co.uk",
        {
          id: 3,
          name: "example.co.uk",
          records: {
            update: [
              {
                original_record: { name: "", type: "A", value: "192.0.2.1", ttl: 3600 },
                record: { type: "A", value: "192.0.2.1", ttl: 900 },
              },
            ],
            add: [{ name: "www", type: "A", value: "192.0.2.3", ttl: 900 }],
          },
        },
      ]);
    }),
  );

  it.effect("makes a zone where there is none", () =>
    Effect.gen(function* () {
      const { changes, registrar } = yield* open({
        "GET domains": domain(),
        "GET dns/zones/example.co.uk": failed(872, "Zone specified is not found."),
        "POST dns/zones": said({ success: true }),
      });
      const long = yield* recordsOf([{ _tag: "TXT", host: "@", ttl: 5000, text: String.repeat(300)("a") }]);
      yield* extra(registrar.records).set(name, long);
      assert.deepStrictEqual(yield* changes, [
        [
          "POST dns/zones",
          {
            domain: inParts,
            type: "master",
            records: [{ type: "TXT", value: `"${String.repeat(255)("a")}" "${String.repeat(45)("a")}"`, ttl: 10800 }],
          },
        ],
      ]);
    }),
  );

  it.effect("keeps name servers below the domain", () =>
    Effect.gen(function* () {
      const host = Domain.HostName.make("ns1.example.co.uk");
      const known = list({ name: host, ip: "192.0.2.1", ip6: "" });
      const { changes, registrar } = yield* open({
        "GET dns/nameservers": [known, known, nothing, known, nothing],
        "PUT dns/nameservers/ns1.example.co.uk": said({}),
        "POST dns/nameservers": said({}),
        "DELETE dns/nameservers/ns1.example.co.uk": said({}),
      });
      const { list: listHosts, put, remove } = extra(registrar.hosts);
      const addresses = [Registrar.Ipv4.make("192.0.2.1")] as const;
      const both = { name: host, addresses: [...addresses, Registrar.Ipv6.make("2001:db8::1")] as const };
      assert.deepStrictEqual(yield* extra(listHosts ?? undefined)(name), [{ name: host, addresses }]);
      yield* put(name, { name: host, addresses });
      yield* put(name, both);
      yield* remove(name, host);
      yield* remove(name, host);
      assert.deepStrictEqual(yield* changes, [
        ["PUT dns/nameservers/ns1.example.co.uk", { name: host, ip: "192.0.2.1", ip6: "" }],
        ["POST dns/nameservers", { name: host, ip: "192.0.2.1", ip6: "2001:db8::1" }],
        ["DELETE dns/nameservers/ns1.example.co.uk", {}],
      ]);
      const two = put(name, { name: host, addresses: [...addresses, Registrar.Ipv4.make("192.0.2.2")] });
      assert.strictEqual((yield* failureOf(two)).reason, "Unsupported");
    }),
  );

  it.effect("hands a domain over, removes it and gets it back once", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.UTC(2027, 2, 10));
      const deleted = domain({ status: "DEL", restorable_until: "2027-04-10 00:00:00" });
      const { changes, registrar } = yield* open({
        "GET domains": [domain(), domain(), deleted, deleted, domain({ status: "RRQ" })],
        "POST domains/7/transfer/approve": said({}),
        "DELETE domains/7": said({}),
        "POST domains/7/restore": said({ status: "RRQ" }),
      });
      yield* extra(registrar.release)(name, "OTHER");
      yield* extra(registrar.removal)(name);
      yield* extra(registrar.removal)(name);
      yield* extra(registrar.restore)(name, null);
      yield* extra(registrar.restore)(name, null);
      assert.deepStrictEqual(yield* changes, [
        ["POST domains/7/transfer/approve", { id: 7, domain: inParts, approve: 1, registrar_tag: "OTHER" }],
        ["DELETE domains/7", { "domain.name": "example", "domain.extension": "co.uk" }],
        ["POST domains/7/restore", { id: 7, domain: inParts }],
      ]);
    }),
  );

  it.effect("tells every domain of the account, page by page", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({
        "GET domains": [
          said({ results: [row(), { id: "odd" }], total: 3 }),
          said({ results: [row({ is_locked: 1 })], total: 3 }),
        ],
      });
      assert.deepStrictEqual(yield* extra(registrar.inventory), [
        { name, expiresOn, isLocked: false },
        { name, expiresOn, isLocked: true },
      ]);
      assert.deepStrictEqual(
        Array.map(yield* calls, ([, asked]) => asked),
        [
          { status: "ACT", limit: "500", offset: "0" },
          { status: "ACT", limit: "500", offset: "2" },
        ],
      );
    }),
  );

  it.effect("tells prices in the currency of the operator, and the balance", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        "GET tlds": list({
          name: "co.uk",
          transfer_available: true,
          prices: {
            create_price: price(6.5),
            transfer_price: price(0),
            renew_price: price(7),
            restore_price: price(0),
          },
        }),
        "GET resellers": said({ balance: 12.34, settings: { currency: "USD" } }),
      });
      assert.deepStrictEqual(yield* extra(registrar.prices), [
        {
          extension: Registrar.Extension.make(".co.uk"),
          register: dollars("6.5"),
          transfer: dollars("0"),
          renew: dollars("7"),
          restore: null,
        },
      ]);
      assert.deepStrictEqual(yield* extra(registrar.balance), dollars("12.34"));
    }),
  );

  it.effect("suggests names that are free", () =>
    Effect.gen(function* () {
      const { changes, registrar } = yield* open({
        "POST domains/suggest-name": list(
          { name: "example", domain: "examples", tld: "com" },
          { name: "example", domain: "myexample", tld: "com" },
          { name: "example", domain: "example", tld: "xxx" },
        ),
        "POST domains/check": list(
          { domain: "examples.com", status: "active" },
          { domain: "myexample.com", status: "free" },
        ),
      });
      const suggest = extra(registrar.suggestions);
      assert.deepStrictEqual(yield* suggest("example", [Registrar.Extension.make(".com")], 5), [
        Domain.HostName.make("myexample.com"),
      ]);
      assert.deepStrictEqual((yield* changes)[0], [
        "POST domains/suggest-name",
        { name: "example", limit: 5, sensitive: true, tlds: ["com"] },
      ]);
      assert.deepStrictEqual(yield* suggest(" ", [Registrar.Extension.make(".com")], 5), []);
    }),
  );
});
