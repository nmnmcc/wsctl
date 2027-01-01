import { assert, layer } from "@effect/vitest";
import { type CertificateSupplier, Domain } from "@nmnmcc/wsctl/plugin";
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
import { Array, DateTime, Effect, Layer, Record, Ref, Schema, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import { gogetssl } from "../src/GoGetSSL.ts";

const settings = { username: "partner", password: "made-up-password" };

const { ada, parametersOf } = Registrars;

/** What is asked for, without what stands before it in every address. */
const commandOf = ({ method, url }: Received) => `${method} ${String.replace("/api/", "")(url.pathname)}`;

/** An answer, or those to one command after another, of which the last one stays. */
type Answer = Reply | Array.NonEmptyReadonlyArray<Reply>;

const signedIn = (key: string): Reply => json({ key });
const failed = (message: string, description = "", status = 200): Reply =>
  json({ error: true, message, description }, status);

/** The supplier, and GoGetSSL as it answers. What it does not know is refused, as an order that is not there. */
const open = Effect.fnUntraced(function* (answers: Readonly<Record<string, Answer>>) {
  const counts = yield* Ref.make<Readonly<Record<string, number>>>({});
  const { http, received } = yield* simulate((request) =>
    Effect.gen(function* () {
      const command = commandOf(request);
      const before = yield* Ref.getAndUpdate(counts, (all) => ({ ...all, [command]: (all[command] ?? 0) + 1 }));
      const some = Array.ensure({ "POST auth": signedIn("key-1"), ...answers }[command] ?? failed("Order not found."));
      return some[Math.min(before[command] ?? 0, some.length - 1)] ?? failed("Order not found.");
    }),
  );
  const asked = Effect.map(
    received,
    Array.filter((request) => commandOf(request) !== "POST auth"),
  );
  return {
    supplier: yield* Effect.provide(gogetssl.open(settings), yield* Layer.build(services(http))),
    received,
    commands: Effect.map(asked, Array.map(commandOf)),
    /** What the last request told. */
    told: Effect.flatMap(asked, (all) => Effect.map(Effect.fromOption(Array.last(all)), parametersOf)),
  };
});

const Name = Schema.String.pipe(Schema.brand("CertificateName"));
const named = (...names: ReadonlyArray<string>) => Array.map(names, (name) => Name.make(name));

const request = "-----BEGIN CERTIFICATE REQUEST-----\nTWFkZSB1cA==\n-----END CERTIFICATE REQUEST-----\n";
/** The same as GoGetSSL writes it down. */
const requestThere = "-----BEGIN CERTIFICATE REQUEST-----\r\nTWFk\r\nZSB1cA==\r\n-----END CERTIFICATE REQUEST-----";
const otherRequest = "-----BEGIN CERTIFICATE REQUEST-----\nQW5vdGhlcg==\n-----END CERTIFICATE REQUEST-----";
const certificate = "-----BEGIN CERTIFICATE-----\nb25l\n-----END CERTIFICATE-----";
const above = "-----BEGIN CERTIFICATE-----\ndHdv\n-----END CERTIFICATE-----";

const key = "019b3a5e-0000-7000-8000-0000000000c1";

const wanted: CertificateSupplier.WantedCertificate = {
  code: "45",
  months: 12,
  names: named("example.co.uk"),
  request,
  proof: "dns",
  approver: null,
  applicant: ada,
  key,
  askedAt: null,
};
const again = { ...wanted, askedAt: DateTime.makeUnsafe("2027-01-01T12:00:00Z") };

const ordered = (order_id: Schema.Json): Reply =>
  json({ product_id: "45", order_id, order_status: "active", success: true });
const listed = (...orders: ReadonlyArray<readonly [id: string, name: string]>): Reply =>
  json(Array.map(orders, ([order_id, common_name]) => ({ order_id, status: "processing", common_name })));

const file = (name: string) => ({
  http: {
    link: `http://${name}/.well-known/pki-validation/AB12.txt`,
    filename: "AB12.txt",
    content: "68499ECE\r\ncomodoca.com\r\nt0767",
  },
});
const record = (name: string) => ({ dns: { record: `_AB12.${name} CNAME 6849.9ece.t0767.comodoca.com` } });

/** An order whose names are to be proven. */
const row = (changed: Readonly<Record<string, Schema.Json>> = {}) => ({
  order_id: 1146748,
  status: "processing",
  status_description: "",
  dcv_status: "1",
  domain: "example.co.uk",
  approver_method: record("example.co.uk"),
  san: [],
  valid_from: "0000-00-00",
  begin_date: null,
  end_date: null,
  csr_code: requestThere,
  crt_code: "",
  ca_code: "",
  reissue: 0,
  reissue_now: 0,
  tech_title: `wsctl ${key}`,
  validation_description: "",
  admin_msg: "",
  success: true,
  ...changed,
});
const order = (changed: Readonly<Record<string, Schema.Json>> = {}) => json(row(changed));
const issued = {
  status: "active",
  status_description: "Valid",
  dcv_status: 2,
  crt_code: `${certificate}\n`,
  ca_code: above,
  end_date: "2027-04-13",
};

const product = (changed: Readonly<Record<string, Schema.Json>> = {}): Schema.Json => ({
  id: "45",
  name: "Sectigo PositiveSSL",
  periods: [12, 24],
  organization: "no",
  wildcard: "no",
  is_multidomain: "no",
  wildcard_san_enabled: "no",
  multidomains_included: 0,
  single_san_included: "0",
  wildcard_san_included: "0",
  multidomains_maximum: "0",
  dcv_email: true,
  dcv_dns: true,
  dcv_http: true,
  dcv_https: true,
  ...changed,
});
const kind = (id: string, product_type: string): Schema.Json => ({ id, product: "", product_type, san_enabled: 1 });

/** Ada, as whoever has a role is told. */
const someone = (role: string, title: string) => ({
  [`${role}_firstname`]: "Ada",
  [`${role}_lastname`]: "Lovelace",
  [`${role}_title`]: title,
  [`${role}_email`]: "ada@example.org",
  [`${role}_phone`]: "+44.2071234567",
  [`${role}_organization`]: "Analytical Engines Ltd",
  [`${role}_addressline1`]: "12 St James’s Square",
  [`${role}_city`]: "London",
  [`${role}_region`]: "London",
  [`${role}_postalcode`]: "SW1Y 4JH",
  [`${role}_country`]: "GB",
});

const at = "GET orders/status/1146748";
const buying = "POST orders/add_ssl_order";
const renewing = "POST orders/add_ssl_renew_order";

layer(database())("GoGetSSL", (it) => {
  it.effect("signs in once for many requests, over a verified connection", () =>
    Effect.gen(function* () {
      const { received, supplier } = yield* open({ [at]: order() });
      yield* Effect.all([supplier.find("1146748"), supplier.find("1146748")], { concurrency: "unbounded" });
      const requests = yield* received;
      assert.deepStrictEqual(Array.map(requests, commandOf), ["POST auth", at, at]);
      assert.isTrue(Array.every(requests, ({ isVerified, url }) => isVerified && url.host === "my.gogetssl.com"));
      assert.deepStrictEqual(Array.map(requests, parametersOf), [
        { user: "partner", pass: "made-up-password" },
        { auth_key: "key-1" },
        { auth_key: "key-1" },
      ]);
    }),
  );

  it.effect("takes a new key once if one is refused, and not again", () =>
    Effect.gen(function* () {
      const refused = failed("Auth key required for this method", "You must request auth key before", 403);
      const { received, supplier } = yield* open({
        "POST auth": [signedIn("key-1"), signedIn("key-2")],
        [at]: [refused, order(), refused],
      });
      assert.strictEqual((yield* supplier.find("1146748"))._tag, "Proving");
      assert.strictEqual((yield* received)[3]?.url.searchParams.get("auth_key"), "key-2");
      assert.strictEqual((yield* failureOf(supplier.find("1146748"))).reason, "Refused");
      assert.lengthOf(yield* received, 7);
    }),
  );

  it.effect("takes a new key before the old one ends", () =>
    Effect.gen(function* () {
      const { commands, received, supplier } = yield* open({ [at]: order() });
      yield* supplier.find("1146748");
      yield* TestClock.adjust("364 days");
      yield* supplier.find("1146748");
      assert.lengthOf(yield* commands, 2);
      assert.lengthOf(yield* received, 4);
    }),
  );

  it.effect("says what GoGetSSL says of a wrong password", () =>
    Effect.gen(function* () {
      const { supplier } = yield* open({
        "POST auth": failed("Wrong username/password", "Check your username and password"),
      });
      assert.deepStrictEqual(yield* failureOf(supplier.offers), {
        reason: "Refused",
        detail: "Wrong username/password Check your username and password",
      });
    }),
  );

  it.effect("sells what is for websites, with what the lists tell of it", () =>
    Effect.gen(function* () {
      const many = {
        is_multidomain: "yes",
        wildcard_san_enabled: "yes",
        multidomains_included: 2,
        multidomains_maximum: "248",
      };
      const { supplier } = yield* open({
        "GET products": json({
          products: [
            product(),
            product({ id: "46", name: "Wildcard", wildcard: "yes" }),
            // A single name, whatever the number says.
            product({ id: "66", name: "Domain", multidomains_maximum: "250" }),
            product({ id: "68", name: "Multi-Domain", single_san_included: "2", ...many }),
            product({ id: "100", name: "Multi-Domain Wildcard", wildcard_san_included: "2", ...many }),
            product({ id: "173", name: "Basic OV", ...many, multidomains_included: 0, multidomains_maximum: "250" }),
            product({ id: "144", name: "Public IP", dcv_email: false, dcv_dns: false }),
            // Nothing for a website, nothing that is known, and something that is not as documented.
            product({ id: "184", name: "VMC", dcv_email: false, dcv_dns: false, dcv_http: false }),
            product({ id: "183", name: "CertCentral" }),
            product({ id: "200", name: "Unknown" }),
            product({ id: "201", periods: [] }),
          ],
          success: true,
        }),
        "GET products/ssl": json({
          products: [
            ...Array.map(["45", "46", "66", "68", "144", "201"], (id) => kind(id, "domain_validation")),
            kind("100", "extended_validation"),
            kind("173", "business_validation"),
            kind("184", "extended_validation"),
            kind("200", "code_signing"),
          ],
          success: true,
        }),
      });
      const offer = {
        validation: "domain",
        months: [12, 24],
        names: { included: 1, most: 1 },
        wildcards: "none",
        proofs: ["dns", "file", "mail"],
      };
      assert.deepStrictEqual<unknown>(yield* supplier.offers, [
        { ...offer, code: "45", name: "Sectigo PositiveSSL" },
        { ...offer, code: "46", name: "Wildcard", wildcards: "only" },
        { ...offer, code: "66", name: "Domain" },
        { ...offer, code: "68", name: "Multi-Domain", names: { included: 3, most: 249 } },
        {
          ...offer,
          code: "100",
          name: "Multi-Domain Wildcard",
          validation: "extended",
          names: { included: 3, most: 249 },
          wildcards: "any",
        },
        { ...offer, code: "173", name: "Basic OV", validation: "organization", names: { included: 1, most: 250 } },
        { ...offer, code: "144", name: "Public IP", proofs: ["file"] },
      ]);
    }),
  );

  it.effect("orders a certificate with everything that is asked for", () =>
    Effect.gen(function* () {
      const { commands, supplier, told } = yield* open({ [buying]: ordered(1332864) });
      assert.strictEqual(yield* supplier.order(wanted), "1332864");
      assert.deepStrictEqual(yield* commands, [buying]);
      assert.deepStrictEqual<unknown>(yield* told, {
        product_id: "45",
        period: "12",
        server_count: "1",
        csr: request,
        dcv_method: "dns",
        ...someone("admin", "n/a"),
        ...someone("tech", `wsctl ${key}`),
        org_name: "Analytical Engines Ltd",
        org_division: "n/a",
        org_addressline1: "12 St James’s Square",
        org_city: "London",
        org_region: "London",
        org_postalcode: "SW1Y 4JH",
        org_country: "GB",
        org_phone: "+44.2071234567",
      });
    }),
  );

  it.effect("names a mailbox for each of several names, and no company where there is none", () =>
    Effect.gen(function* () {
      const { supplier, told } = yield* open({ [buying]: ordered("7") });
      const applicant = { ...ada, givenName: "Cher", familyName: "", organization: "" };
      const approver = Domain.Email.make("admin@example.co.uk");
      const names = named("example.co.uk", "www.example.co.uk", "*.shop.example.co.uk");
      yield* supplier.order({ ...wanted, names, applicant, proof: "mail", approver });
      const fields = yield* told;
      assert.deepStrictEqual(
        Struct.pick(fields, ["dcv_method", "dns_names", "approver_email", "approver_emails", "admin_lastname"]),
        {
          dcv_method: "email",
          dns_names: "www.example.co.uk,*.shop.example.co.uk",
          approver_email: "admin@example.co.uk",
          approver_emails: "admin@example.co.uk,admin@example.co.uk",
          admin_lastname: "Cher",
        },
      );
      assert.isFalse(Record.has(fields, "org_name"));
    }),
  );

  it.effect("says why an order is refused, without a number that nobody knows", () =>
    Effect.gen(function* () {
      const { supplier } = yield* open({ [buying]: failed("106", "Validity Period is not supported.") });
      assert.deepStrictEqual(yield* failureOf(supplier.order(wanted)), {
        reason: "Refused",
        detail: "Validity Period is not supported.",
      });
    }),
  );

  it.effect("takes no refusal from an answer that says nothing of it", () =>
    Effect.gen(function* () {
      for (const answer of [{ status: 502, body: "<html>" }, failed("Oops", "", 500), json({ success: true })]) {
        const { supplier } = yield* open({ [buying]: answer });
        assert.strictEqual((yield* failureOf(supplier.order(wanted))).reason, "Unreachable");
      }
    }),
  );

  for (const [called, command] of [
    ["an order", buying],
    ["a renewal", renewing],
  ] as const) {
    const buy = (supplier: CertificateSupplier.CertificateSupplier, what: CertificateSupplier.WantedCertificate) =>
      command === buying
        ? supplier.order(what)
        : (supplier.renew?.("1000", what) ?? Effect.die("There is no renewal."));

    it.effect(`finds ${called} whose answer was lost, and buys nothing`, () =>
      Effect.gen(function* () {
        const { commands, supplier } = yield* open({
          [command]: { status: 504, body: "" },
          "GET orders": listed(["1146700", "example.co.uk"], ["1146748", "EXAMPLE.co.uk"], ["1146749", "example.com"]),
          [at]: order(),
        });
        assert.strictEqual((yield* failureOf(buy(supplier, wanted))).reason, "Unreachable");
        assert.strictEqual(yield* buy(supplier, again), "1146748");
        assert.deepStrictEqual(yield* commands, [command, "GET orders", at]);
      }),
    );

    it.effect(`buys ${called} once more only if it did not arrive within some minutes`, () =>
      Effect.gen(function* () {
        const { commands, supplier } = yield* open({
          [command]: [{ status: 504, body: "" }, { status: 504, body: "" }, ordered(7)],
          "GET orders": json([]),
        });
        yield* failureOf(buy(supplier, wanted));
        yield* TestClock.adjust("9 minutes");
        assert.strictEqual((yield* failureOf(buy(supplier, again))).reason, "Unreachable");
        yield* TestClock.adjust("1 minute");
        yield* failureOf(buy(supplier, again));
        // The answer to the second was lost as well, so the time begins anew.
        yield* TestClock.adjust("9 minutes");
        yield* failureOf(buy(supplier, again));
        assert.lengthOf(
          Array.filter(yield* commands, (one) => one === command),
          2,
        );
        yield* TestClock.adjust("1 minute");
        assert.strictEqual(yield* buy(supplier, again), "7");
      }),
    );
  }

  it.effect("waits as long after a restart, when nobody knows how long ago it was asked", () =>
    Effect.gen(function* () {
      const { commands, supplier } = yield* open({ [buying]: ordered(7), "GET orders": json([]) });
      yield* failureOf(supplier.order(again));
      yield* TestClock.adjust("5 minutes");
      yield* failureOf(supplier.order(again));
      yield* TestClock.adjust("5 minutes");
      assert.strictEqual(yield* supplier.order(again), "7");
      assert.deepStrictEqual(yield* commands, ["GET orders", "GET orders", "GET orders", buying]);
    }),
  );

  it.effect("looks at orders without a name, and not at an earlier one with the same request", () =>
    Effect.gen(function* () {
      const { supplier } = yield* open({
        "GET orders": listed(["1", "example.co.uk"], ["2", ""]),
        "GET orders/status/1": order({ order_id: 1, tech_title: "wsctl 019b3a5e-0000-7000-8000-0000000000c0" }),
        "GET orders/status/2": order({ order_id: 2, status: "incomplete", domain: "" }),
      });
      assert.strictEqual(yield* supplier.order(again), "2");
    }),
  );

  it.effect("finds the order for a wildcard", () =>
    Effect.gen(function* () {
      const { supplier } = yield* open({ "GET orders": listed(["1146748", "*.example.co.uk"]), [at]: order() });
      assert.strictEqual(yield* supplier.order({ ...again, names: named("*.example.co.uk") }), "1146748");
    }),
  );

  it.effect("buys nothing if an order has the same request and does not say whose it is", () =>
    Effect.gen(function* () {
      const { commands, supplier } = yield* open({
        "GET orders": listed(["1146748", "example.co.uk"]),
        [at]: order({ tech_title: "n/a" }),
        [buying]: ordered(7),
      });
      yield* failureOf(supplier.order(again));
      yield* TestClock.adjust("1 day");
      assert.deepStrictEqual(yield* failureOf(supplier.order(again)), {
        reason: "Refused",
        detail: "GoGetSSL has an order with the same request that may be this one. Look at it there.",
      });
      assert.notInclude(yield* commands, buying);
    }),
  );

  it.effect("buys nothing if the orders cannot be seen", () =>
    Effect.gen(function* () {
      for (const answers of [
        { "GET orders": { status: 502, body: "" } },
        { "GET orders": json({ orders: [] }) },
        { "GET orders": listed(["1146748", "example.co.uk"]), [at]: { status: 502, body: "" } },
      ]) {
        const { commands, supplier } = yield* open({ ...answers, [buying]: ordered(7) });
        yield* failureOf(supplier.order(again));
        yield* TestClock.adjust("1 day");
        yield* failureOf(supplier.order(again));
        assert.notInclude(yield* commands, buying);
      }
    }),
  );

  const reissuing = "POST orders/ssl/reissue/1146748";

  it.effect("has a certificate issued anew for the same names", () =>
    Effect.gen(function* () {
      const { commands, supplier, told } = yield* open({ [reissuing]: ordered("1146748") });
      const names = named("example.co.uk", "example.com");
      assert.strictEqual(yield* supplier.reissue("1146748", { ...wanted, names }), "1146748");
      assert.deepStrictEqual(yield* commands, [reissuing]);
      assert.deepStrictEqual<unknown>(yield* told, { csr: request, dcv_method: "dns", dns_names: "example.com" });
    }),
  );

  it.effect("has it issued anew only once if the answer was lost", () =>
    Effect.gen(function* () {
      const { commands, supplier } = yield* open({
        [at]: [
          order({ status: "reissue" }),
          order({ ...issued, reissue_now: "1" }),
          order({ ...issued, csr_code: otherRequest }),
        ],
        [reissuing]: ordered("1146748"),
      });
      yield* supplier.reissue("1146748", again);
      yield* supplier.reissue("1146748", again);
      assert.deepStrictEqual(yield* commands, [at, at]);
      yield* supplier.reissue("1146748", again);
      assert.deepStrictEqual(yield* commands, [at, at, at, reissuing]);
    }),
  );

  it.effect("tells how each name is proven that is not proven yet", () =>
    Effect.gen(function* () {
      const { supplier } = yield* open({
        [at]: order({
          san: [
            { san_name: "example.com", status: "1", validation: record("EXAMPLE.com") },
            { san_name: "example.net", status: 2, validation: record("example.net") },
            { san_name: "example.org", status: 1, validation: file("example.org") },
            { san_name: "www.example.org", status: 1, validation: file("example.org") },
            { san_name: "example.info", status: 0, validation: { email: "admin@example.info" } },
          ],
        }),
      });
      const value = "6849.9ece.t0767.comodoca.com";
      assert.deepStrictEqual<unknown>(yield* supplier.find("1146748"), {
        _tag: "Proving",
        proofs: [
          { _tag: "Record", name: "example.co.uk", host: "_ab12.example.co.uk", type: "CNAME", value },
          { _tag: "Record", name: "example.com", host: "_ab12.example.com", type: "CNAME", value },
          {
            _tag: "File",
            name: "example.org",
            address: "http://example.org/.well-known/pki-validation/AB12.txt",
            content: "68499ECE\r\ncomodoca.com\r\nt0767",
          },
          { _tag: "Mail", name: "example.info", address: "admin@example.info" },
        ],
      });
    }),
  );

  it.effect("waits while nothing is told that could be done", () =>
    Effect.gen(function* () {
      for (const changed of [
        { approver_method: [], dcv_status: 0 },
        { approver_method: null, san: null },
        { dcv_status: 2 },
        // It is there as soon as it was ordered, or issued anew.
        { status: "active", dcv_status: 2 },
        { ...issued, reissue_now: 1 },
        { ...issued, status: "reissue" },
      ]) {
        const { supplier } = yield* open({ [at]: order(changed) });
        assert.deepStrictEqual(yield* supplier.find("1146748"), { _tag: "Proving", proofs: [] });
      }
    }),
  );

  it.effect("brings the certificate with those above it, and the end of the order", () =>
    Effect.gen(function* () {
      const { supplier } = yield* open({
        [at]: [order(issued), order({ ...issued, end_date: "2027-04-13 23:59:59" })],
      });
      for (const state of [yield* supplier.find("1146748"), yield* supplier.find("1146748")]) {
        assert.strictEqual(state._tag, "Issued");
        if (state._tag !== "Issued") return;
        assert.strictEqual(state.chain, `${certificate}\n${above}\n`);
        assert.strictEqual(state.orderUntil.toJSON(), "2027-04-13T00:00:00.000Z");
      }
    }),
  );

  it.effect("tells that an order has ended, and why if GoGetSSL says so", () =>
    Effect.gen(function* () {
      const { supplier } = yield* open({
        [at]: [
          order({ status: "rejected", validation_description: "The company does not exist." }),
          order({ status: "cancelled" }),
        ],
      });
      assert.deepStrictEqual(yield* supplier.find("1146748"), {
        _tag: "Refused",
        reason: "The company does not exist.",
      });
      assert.deepStrictEqual(yield* supplier.find("1146748"), {
        _tag: "Refused",
        reason: "GoGetSSL calls the order cancelled.",
      });
    }),
  );

  it.effect("guesses nothing of an order that staff have to look at, or that is not as documented", () =>
    Effect.gen(function* () {
      const cases = [
        [{ status: "unpaid" }, "Refused"],
        [{ status: "incomplete" }, "Refused"],
        [{ status: "paused" }, "Unreachable"],
        [{ ...issued, end_date: "0000-00-00" }, "Unreachable"],
        [{ ...issued, ca_code: "" }, "Unreachable"],
        [{ approver_method: { dns: { record: "6849" } } }, "Unreachable"],
      ] as const;
      for (const [changed, reason] of cases) {
        const { supplier } = yield* open({ [at]: order(changed) });
        assert.strictEqual((yield* failureOf(supplier.find("1146748"))).reason, reason);
      }
    }),
  );

  it.effect("has the names looked at that are not proven, and minds nothing that was just done", () =>
    Effect.gen(function* () {
      const revalidating = "POST orders/ssl/revalidate/1146748";
      const { received, supplier } = yield* open({
        [at]: order({
          san: [
            { san_name: "example.net", status: 2, validation: [] },
            { san_name: "example.com", status: 1, validation: [] },
          ],
        }),
        [revalidating]: [
          json({ message: "Revalidate request submitted.", success: true }),
          failed("Rate limit - 1 request per 5 minutes.", "The method is available for 6 seconds."),
        ],
      });
      yield* supplier.check?.("1146748", "dns") ?? Effect.void;
      const looked = Array.filter(yield* received, (one) => commandOf(one) === revalidating);
      assert.deepStrictEqual(
        Array.map(looked, (one) => parametersOf(one)["domain"]),
        ["example.co.uk", "example.com"],
      );
    }),
  );

  it.effect("has the mail sent again, or the domain asked again whether it lets the authority", () =>
    Effect.gen(function* () {
      const { commands, supplier } = yield* open({
        "GET orders/ssl/resend_validation_email/1146748": json({ message: "Sent", success: true }),
        [at]: order({ status_description: "PRE-SIGN FAILED!!!", dcv_status: 2 }),
        "GET orders/ssl/recheck-caa/1146748": json({ order_id: 1146748, status: "processing", success: true }),
      });
      yield* supplier.check?.("1146748", "mail") ?? Effect.void;
      yield* supplier.check?.("1146748", "file") ?? Effect.void;
      assert.deepStrictEqual(yield* commands, [
        "GET orders/ssl/resend_validation_email/1146748",
        at,
        "GET orders/ssl/recheck-caa/1146748",
      ]);
    }),
  );

  const cancelling = "POST orders/cancel_ssl_order";

  it.effect("cancels an order of which nothing has come", () =>
    Effect.gen(function* () {
      const { commands, supplier, told } = yield* open({
        [at]: order(),
        [cancelling]: json({ message: "Cancell request submitted.", success: true }),
      });
      yield* supplier.cancel("1146748");
      assert.deepStrictEqual(yield* commands, [at, cancelling]);
      assert.strictEqual((yield* told)["order_id"], "1146748");
    }),
  );

  it.effect("leaves an order alone that has a certificate, or that has ended", () =>
    Effect.gen(function* () {
      const states = [issued, { status: "reissue" }, { reissue: 1 }, { status: "cancelled" }];
      for (const changed of states) {
        const { commands, supplier } = yield* open({ [at]: order(changed) });
        yield* supplier.cancel("1146748");
        assert.deepStrictEqual(yield* commands, [at]);
      }
    }),
  );
});
