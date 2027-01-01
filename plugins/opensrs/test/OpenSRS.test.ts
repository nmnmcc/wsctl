import { assert, layer } from "@effect/vitest";
import { Domain, Registrar } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, type Received, Registrars, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import {
  Array,
  DateTime,
  Effect,
  Layer,
  Option,
  pipe,
  Predicate,
  Record,
  Redacted,
  Result,
  type Schema,
  String,
  Struct,
} from "effect";
import { Digest } from "effect/crypto";
import { Xml } from "effect/encoding";
import { TestClock } from "effect/testing";

import { opensrs } from "../src/OpenSRS.ts";

const {
  ada,
  dollars,
  everyRole,
  expiresOn,
  extra,
  grace,
  name,
  noAnswers,
  placed,
  play,
  registration,
  transfer,
  valuesOf,
} = Registrars;

const key = "not-a-key";
const host = (text: string) => Domain.HostName.make(text);

type Data = string | ReadonlyArray<Data> | Things;
interface Things {
  readonly [name: string]: Data;
}

const entriesIn = (parent: Xml.Element): ReadonlyArray<readonly [string, Data]> =>
  Array.map(Xml.children("item")(parent), (child) => [child.attributes["key"] ?? "", dataIn(child)] as const);

/** What an item of a document says, as plain data. */
const dataIn = (item: Xml.Element): Data => {
  const things = Option.map(Xml.child("dt_assoc")(item), (one): Data => Record.fromEntries(entriesIn(one)));
  const list = Option.map(Xml.child("dt_array")(item), (one): Data => Array.map(entriesIn(one), ([, data]) => data));
  return Option.getOrElse(
    Option.orElse(things, () => list),
    () => Xml.text(item),
  );
};

const isThings = (data: Data | undefined): data is Things => Predicate.isObject(data);
const thingsIn = (data: Data | undefined): Things => (isThings(data) ? data : {});
const textIn = (data: Data | undefined): string => (Predicate.isString(data) ? data : "");

const md5 = (text: string) =>
  Effect.flatMap(Digest.Digest, (digest) => digest.digestHex(Digest.md5, new TextEncoder().encode(text)));

/** What a request asks for. */
const askedIn = ({ body }: Pick<Received, "body">): Things =>
  pipe(
    Result.getOrThrow(Xml.parse(body)),
    Xml.child("body"),
    Option.flatMap(Xml.child("data_block")),
    Option.getOrThrow,
    dataIn,
    thingsIn,
  );

const attributesOf = (received: Pick<Received, "body">): Things => thingsIn(askedIn(received)["attributes"]);

/** The name of a request: its action, with what it is about where there are several. */
const commandOf = (received: Received): string => {
  const { action, object } = askedIn(received);
  const { data, domain, type } = attributesOf(received);
  const about =
    action === "LOOKUP" ? domain : object === "NAMESERVER" && action !== "REGISTRY_ADD_NS" ? object : (data ?? type);
  return Array.join(Array.filter([textIn(action), textIn(about)], String.isNonEmpty), " ");
};

const open = (answers: Readonly<Record<string, Reply>>, changed: { readonly sandbox?: boolean } = {}) =>
  Effect.map(
    play(
      { kind: opensrs, settings: { username: "acme", apiKey: key, sandbox: false, ...changed }, commandOf, usual: [] },
      answers,
    ),
    (played) => ({
      ...played,
      calls: Effect.map(
        played.received,
        Array.map((request) => [commandOf(request), attributesOf(request)] as const),
      ),
      commands: Effect.map(played.received, Array.map(commandOf)),
      /** The last request, which is often the one that matters. */
      last: Effect.map(played.received, (all) => {
        const request = Option.getOrThrow(Array.last(all));
        return [commandOf(request), attributesOf(request)];
      }),
    }),
  );

const escaped = (text: string) => pipe(text, String.replaceAll("&", "&amp;"), String.replaceAll("<", "&lt;"));

const itemOf = (place: string | number, data: Schema.Json): string => `<item key="${place}">${written(data)}</item>`;

const written = (data: Schema.Json): string => {
  if (data === null) return "";
  if (Predicate.isString(data)) return escaped(data);
  if (isList(data)) {
    return `<dt_array>${Array.join(
      Array.map(data, (one, index) => itemOf(index, one)),
      "\n",
    )}</dt_array>`;
  }
  return typeof data === "object"
    ? `<dt_assoc>${Array.join(
        Array.map(Record.toEntries(data), ([field, one]) => itemOf(field, one)),
        "\n",
      )}</dt_assoc>`
    : `${data}`;
};
const isList = (data: Schema.Json): data is ReadonlyArray<Schema.Json> => Array.isArray(data);

const told = (code: number, text: string, attributes?: Schema.Json, isSuccess = code < 300): Reply => ({
  body: `<?xml version='1.0' encoding="UTF-8" standalone="no" ?>
<!DOCTYPE OPS_envelope SYSTEM "ops.dtd">
<OPS_envelope>
 <header><version>0.9</version></header>
 <body><data_block>
  ${written({
    protocol: "XCP",
    object: "DOMAIN",
    action: "REPLY",
    is_success: isSuccess ? 1 : 0,
    response_code: code,
    response_text: text,
    ...(attributes === undefined ? {} : { attributes }),
  })}
 </data_block></body>
</OPS_envelope>`,
});
const ok = (attributes?: Schema.Json) => told(200, "Command Successful", attributes);

const owner = {
  first_name: "Ada",
  last_name: "Lovelace",
  org_name: "Analytical Engines Ltd",
  email: "ada@example.org",
  phone: "+44.2071234567",
  address1: "12 St James's Square",
  address2: "",
  city: "London",
  state: "London",
  postal_code: "SW1Y 4JH",
  country: "GB",
};
const other = {
  ...owner,
  first_name: "Grace",
  last_name: "Hopper",
  org_name: "Grace Hopper",
  email: "grace@example.net",
};
const people = { owner, admin: owner, tech: other, billing: owner };

const known = {
  expiredate: "2027-03-01 06:48:18",
  registry_expiredate: "2027-03-01 11:48:18",
  sponsoring_rsp: 1,
  auto_renew: 0,
  nameserver_list: [
    { name: "NS2.EXAMPLE.NET", sortorder: 2, ipaddress: "" },
    { name: "ns1.example.net", sortorder: 1, ipaddress: "" },
  ],
  contact_set: people,
};

/** The account has the domain. */
const there = {
  "GET all_info": ok(known),
  "GET status": ok({ lock_state: 1, domain_supports: 1, can_modify: 1 }),
};
/** The account has never had it. */
const nothing = {
  "GET all_info": told(480, "Domain not owned by user", undefined),
  BELONGS_TO_RSP: ok({ belongs_to_rsp: 0 }),
  CHECK_TRANSFER: ok({ transferrable: 0, noservice: 0, reason: "Domain not registered" }),
  GET_ORDERS_BY_DOMAIN: ok({ page_size: 100, orders: [] }),
  GET_TRANSFERS_AWAY: ok({ total: 0 }),
  GET_DELETED_DOMAINS: ok({ total: 0, del_domains: [] }),
};
const looks = ["GET all_info", "BELONGS_TO_RSP", "CHECK_TRANSFER", "GET_ORDERS_BY_DOMAIN"];

const registered = told(200, "Domain registration successfully completed", { id: 3735281, registration_code: 200 });
const orderOf = (id: number, type: string, status: string, date = "16-OCT-2026 15:21:26") => ({
  id,
  type,
  status,
  order_date: date,
});

const withOrders = (...orders: ReadonlyArray<Schema.Json>) =>
  open({ ...nothing, GET_ORDERS_BY_DOMAIN: ok({ orders }) });

const at = (day: string) => DateTime.toEpochMillis(DateTime.makeUnsafe(`${day}T00:00:00Z`)) / 1000;

const failing = (reply: Reply) =>
  Effect.flatMap(open({ GET_BALANCE: reply }), ({ registrar }) => failureOf(extra(registrar.balance)));

/** What an order said, without the profile that is new each time. */
const ordered = (calls: ReadonlyArray<readonly [string, Things]>) =>
  Struct.omit(Option.getOrThrow(Array.findFirst(calls, ([command]) => command === "SW_REGISTER"))[1], [
    "reg_username",
    "reg_password",
  ]);

const alone = { ...registration, name: host("example.com"), fields: {} };

layer(Layer.merge(database(), Digest.layerWebCrypto))("OpenSRS", (it) => {
  const now = TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe("2027-01-10T12:00:00Z")));

  it.effect("signs what it posts, over a verified connection", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({ GET_BALANCE: ok({ balance: "1,500.10", hold_balance: "100.05" }) });
      assert.deepStrictEqual(yield* extra(registrar.balance), dollars("1400.05"));
      const [request] = yield* received;
      const body = request?.body ?? "";
      const signature = yield* Effect.flatMap(md5(`${body}${key}`), (once) => md5(`${once}${key}`));
      assert.strictEqual(request?.method, "POST");
      assert.strictEqual(request?.url.href, "https://rr-n1-tor.opensrs.net:55443/");
      assert.isTrue(request?.isVerified);
      assert.strictEqual(request?.headers["content-type"], "text/xml");
      assert.strictEqual(request?.headers["x-username"], "acme");
      assert.strictEqual(request?.headers["x-signature"], signature);
      assert.notInclude(body, key);
      assert.match(
        body,
        /^<\?xml version="1.0" encoding="UTF-8" standalone="no"\?><!DOCTYPE OPS_envelope SYSTEM "ops.dtd">/,
      );
      assert.include(body, "<header><version>0.9</version></header>");
      assert.deepStrictEqual(askedIn({ body }), {
        protocol: "XCP",
        action: "GET_BALANCE",
        object: "DOMAIN",
        attributes: {},
      });
    }),
  );

  it.effect("goes to the test environment if it is told to", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open(
        { GET_BALANCE: ok({ balance: "1", hold_balance: "0" }) },
        { sandbox: true },
      );
      yield* extra(registrar.balance);
      assert.strictEqual((yield* received)[0]?.url.host, "horizon.opensrs.net:55443");
      assert.isTrue(registrar.isTest);
    }),
  );

  it.effect("looks each name up once, and tells no price of one that costs more", () =>
    Effect.gen(function* () {
      const replies: Readonly<Record<string, Reply>> = {
        "example.com": told(210, "Domain available", { status: "available", email_available: "undef" }),
        "taken.net": told(211, "Domain taken", { status: "taken" }),
        "fancy.bike": told(210, "Domain available", { status: "available", reason: "Premium Name" }),
        "silent.io": told(720, "Supplier Unavailable", { noservice: 1 }, false),
      };
      const names = Array.map(["example.com", "taken.net", "fancy.bike", "silent.io"], (one) => host(one));
      const { received, registrar } = yield* open(Record.mapKeys(replies, (one) => `LOOKUP ${one}`));
      assert.deepStrictEqual(yield* registrar.check([...names, ...names]), [
        { name: host("example.com"), isAvailable: true, premium: null },
        { name: host("taken.net"), isAvailable: false, premium: null },
        { name: host("fancy.bike"), isAvailable: true, premium: { register: null, renew: null } },
      ]);
      assert.strictEqual((yield* received).length, 4);
    }),
  );

  it.effect("does not take a refusal for a name that is taken", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({ [`LOOKUP ${name}`]: told(410, "Authentication Error.") });
      assert.deepStrictEqual(yield* failureOf(registrar.check([name])), {
        reason: "Refused",
        detail: "Authentication Error. (410)",
      });
    }),
  );

  it.effect("registers a domain with a profile of its own", () =>
    Effect.gen(function* () {
      const { calls, commands, received, registrar } = yield* open({ ...nothing, SW_REGISTER: registered });
      assert.strictEqual(yield* registrar.register(alone), "active");
      assert.deepStrictEqual(yield* commands, [...looks, "SW_REGISTER"]);
      const attributes = attributesOf(Option.getOrThrow(Array.last(yield* received)));
      assert.match(textIn(attributes["reg_username"]), /^[a-z0-9]{16}$/);
      assert.match(textIn(attributes["reg_password"]), /^[A-Za-z0-9]{20}$/);
      assert.deepStrictEqual(ordered(yield* calls), {
        domain: "example.com",
        reg_type: "new",
        handle: "process",
        auto_renew: "0",
        link_domains: "0",
        f_lock_domain: "1",
        f_whois_privacy: "1",
        period: "2",
        custom_tech_contact: "1",
        custom_nameservers: "1",
        nameserver_list: [
          { name: "ns1.example.net", sortorder: "1" },
          { name: "ns2.example.net", sortorder: "2" },
        ],
        contact_set: people,
      });
    }),
  );

  it.effect("keeps records for a domain that leads nowhere else", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({ ...nothing, SW_REGISTER: registered });
      yield* registrar.register({ ...alone, nameservers: [] });
      const { custom_nameservers, dns_template, nameserver_list } = ordered(yield* calls);
      assert.strictEqual(custom_nameservers, "1");
      assert.strictEqual(dns_template, "*blank*");
      assert.deepStrictEqual(nameserver_list, [
        { name: "ns1.systemdns.com", sortorder: "1" },
        { name: "ns2.systemdns.com", sortorder: "2" },
        { name: "ns3.systemdns.com", sortorder: "3" },
      ]);
    }),
  );

  it.effect("names the language of a name in other letters", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({ ...nothing, SW_REGISTER: registered });
      yield* registrar.register({ ...alone, name: host("xn--bcher-kva.com"), language: "de" });
      const { domain, encoding_type } = ordered(yield* calls);
      assert.deepStrictEqual([domain, encoding_type], ["xn--bcher-kva.com", "GER"]);
    }),
  );

  it.effect("fills in what nobody has to have, and writes all signs and scripts", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({ ...nothing, SW_REGISTER: registered });
      const suharto = placed({
        ...ada,
        givenName: "Suharto",
        familyName: "",
        organization: `<"Söhne" & 株式会社's>`,
      });
      const single = { ...suharto, organization: "" };
      yield* registrar.register({ ...alone, contacts: { ...everyRole(single), registrant: suharto } });
      const { contact_set } = ordered(yield* calls);
      const filled = { ...owner, first_name: "Suharto", last_name: "Suharto", org_name: "Suharto" };
      assert.deepStrictEqual(contact_set, {
        owner: { ...filled, org_name: `<"Söhne" & 株式会社's>` },
        admin: filled,
        tech: filled,
        billing: filled,
      });
    }),
  );

  it.effect("says that a registration takes time", () =>
    Effect.gen(function* () {
      for (const reply of [
        told(250, "Submitted", { id: 1, async_reason: "general" }),
        told(260, "Registration is pending registrant review", { id: 1, async_reason: "has_claim" }),
        told(300, "Registration is pending contact agreeing", { id: 1, async_reason: "is_gdpr_async" }, true),
        told(200, "Queued", { queue_request_id: 17 }),
      ]) {
        const { registrar } = yield* open({ ...nothing, SW_REGISTER: reply });
        assert.strictEqual(yield* registrar.register(alone), "pending_registration");
      }
    }),
  );

  it.effect("orders nothing that it has or awaits already, as an answer may get lost", () =>
    Effect.gen(function* () {
      yield* now;
      const has = yield* open(there);
      assert.strictEqual(yield* has.registrar.register(alone), "active");
      const awaits = yield* open({ ...nothing, GET_ORDERS_BY_DOMAIN: ok({ orders: [orderOf(2, "new", "waiting")] }) });
      assert.strictEqual(yield* awaits.registrar.register(alone), "pending_registration");
      const comes = yield* open({
        ...nothing,
        CHECK_TRANSFER: ok({ status: "pending_owner", unixtime: 1_799_000_000 }),
      });
      yield* comes.registrar.transfer(transfer);
      for (const { commands } of [has, awaits, comes]) assert.notInclude(yield* commands, "SW_REGISTER");
    }),
  );

  it.effect("orders nothing if it is not certain that the domain is not there", () =>
    Effect.gen(function* () {
      for (const answers of [
        { ...nothing, "GET all_info": told(705, "Timed out, resubmit request.") },
        { ...nothing, BELONGS_TO_RSP: ok({ belongs_to_rsp: 1 }) },
        { ...nothing, BELONGS_TO_RSP: told(300, "Max command rate exceeded.") },
        { ...nothing, CHECK_TRANSFER: ok({ status: "pending_miracle" }) },
        { ...nothing, GET_ORDERS_BY_DOMAIN: ok({ orders: [orderOf(1, "new", "parked")] }) },
        { ...nothing, GET_ORDERS_BY_DOMAIN: { status: 502, body: "" } },
      ]) {
        const { commands, registrar } = yield* open({ ...answers, SW_REGISTER: registered });
        assert.strictEqual((yield* failureOf(registrar.register(alone))).reason, "Unreachable");
        assert.notInclude(yield* commands, "SW_REGISTER");
      }
    }),
  );

  it.effect("cancels an order that OpenSRS holds back, though it is called a success", () =>
    Effect.gen(function* () {
      const { last, registrar } = yield* open({
        ...nothing,
        SW_REGISTER: told(200, "Registration successful", { id: 77, forced_pending: 77 }),
        PROCESS_PENDING: ok(),
      });
      assert.deepStrictEqual(yield* failureOf(registrar.register(alone)), {
        reason: "Refused",
        detail:
          "OpenSRS holds the order back, as if the name is taken or too little is paid in: Registration successful (200)",
      });
      assert.deepStrictEqual(yield* last, ["PROCESS_PENDING", { order_id: "77", command: "cancel" }]);
    }),
  );

  it.effect("tells why an order was refused, and whether it may work later", () =>
    Effect.gen(function* () {
      const refused = yield* open({ ...nothing, SW_REGISTER: told(485, "Domain taken") });
      assert.deepStrictEqual(yield* failureOf(refused.registrar.register(alone)), {
        reason: "Refused",
        detail: "Domain taken (485)",
      });
      const passing = yield* open({
        ...nothing,
        SW_REGISTER: told(400, "Unable to complete registration. Please retry."),
      });
      assert.strictEqual((yield* failureOf(passing.registrar.register(alone))).reason, "Unreachable");
    }),
  );

  it.effect("orders no name that costs more, whatever was agreed to", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({});
      const premium = dollars("100");
      for (const attempt of [
        registrar.register({ ...alone, premium }),
        registrar.renew({ name, years: 1, expiresOn, premium }),
        extra(registrar.restore)(name, premium),
      ]) {
        assert.strictEqual((yield* failureOf(attempt)).reason, "Refused");
      }
      assert.deepStrictEqual(yield* received, []);
    }),
  );

  it.effect("transfers a domain with a code of any signs", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({ ...nothing, SW_REGISTER: registered });
      yield* registrar.transfer({
        ...transfer,
        name: host("example.com"),
        nameservers: [],
        authCode: Redacted.make(`a<b>&"c'`),
      });
      assert.deepStrictEqual(ordered(yield* calls), {
        domain: "example.com",
        reg_type: "transfer",
        handle: "process",
        auto_renew: "0",
        link_domains: "0",
        f_lock_domain: "1",
        f_whois_privacy: "1",
        period: "1",
        auth_info: `a<b>&"c'`,
        change_contact: "1",
        custom_tech_contact: "1",
        custom_nameservers: "0",
        custom_transfer_nameservers: "0",
        contact_set: people,
      });
    }),
  );

  it.effect("leaves a domain of .eu with name servers, and says whom its registrar asks", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({ ...nothing, SW_REGISTER: registered });
      yield* registrar.transfer({ ...transfer, name: host("example.eu"), nameservers: [], authCode: null });
      const sent = ordered(yield* calls);
      assert.strictEqual(sent["custom_transfer_nameservers"], "1");
      assert.strictEqual(sent["dns_template"], "*blank*");
      assert.strictEqual(sent["owner_confirm_address"], "ada@example.org");
      assert.notProperty(sent, "auth_info");
    }),
  );

  it.effect("tells each registry what it asks, in the place that OpenSRS has for it", () =>
    Effect.gen(function* () {
      const toldOf = Effect.fnUntraced(function* (
        domain: string,
        fields: Readonly<Record<string, string | boolean>>,
        parameters: Readonly<Record<string, string>> = {},
      ) {
        const { calls, registrar } = yield* open({ ...nothing, SW_REGISTER: registered });
        const contacts = { ...everyRole(grace), registrant: ada };
        yield* registrar.register({ ...alone, name: host(domain), contacts, fields: valuesOf(fields), parameters });
        return ordered(yield* calls);
      });
      const us = yield* toldOf(
        "example.us",
        { us_nexus: "C31", us_nexus_country: "GB", us_purpose: "P1" },
        { category: "C11", note: "x" },
      );
      assert.deepStrictEqual(us["tld_data"], {
        nexus: { category: "C31", validator: "GB", app_purpose: "P1", note: "x" },
      });
      const ca = yield* toldOf("example.ca", { ca_legal_type: "CCO", ca_language: "fr" });
      assert.deepStrictEqual(ca["tld_data"], { registrant_extra_info: { legal_type: "CCO" } });
      assert.strictEqual(ca["legal_type"], "CCO");
      const individual = { ...other, org_name: "" };
      const canadian = { ...individual, lang: "EN" };
      assert.deepStrictEqual(ca["contact_set"], {
        owner: { ...owner, lang: "FR" },
        admin: canadian,
        tech: canadian,
        billing: canadian,
      });
      const uk = yield* toldOf("example.co.uk", {
        uk_legal_type: "LTD",
        uk_company_number: "01234567",
        uk_registered_for: "Analytical Engines Ltd",
      });
      assert.deepStrictEqual(uk["tld_data"], {
        registrant_extra_info: {
          registrant_type: "LTD",
          registration_number: "01234567",
          trading_name: "Analytical Engines Ltd",
        },
      });
      const eu = yield* toldOf("example.eu", { eu_language: "DS", eu_citizenship: "FR" });
      assert.notProperty(eu, "tld_data");
      const european = { ...individual, lang: "en" };
      assert.deepStrictEqual(eu["contact_set"], {
        owner: { ...owner, lang: "da", country_of_citizenship: "FR" },
        admin: european,
        tech: european,
        billing: european,
      });
      const italian = yield* toldOf("example.it", { it_entity_type: "7", it_nationality: "FR", it_tax_code: "FR123" });
      assert.deepStrictEqual(italian["tld_data"], {
        it_registrant_info: { entity_type: "7", nationality_code: "FR", reg_code: "FR123" },
      });
      const fr = yield* toldOf("example.fr", { fr_legal_type: "Company", fr_legal_id: "123456789" });
      assert.deepStrictEqual(fr["tld_data"], {
        registrant_extra_info: { registrant_type: "organization", siren_siret: "123456789" },
      });
      const br = yield* toldOf("example.com.br", {}, { br_register_number: "12.345.678/0001-95" });
      assert.deepStrictEqual(br["tld_data"], { br_register_number: "12.345.678/0001-95" });
      assert.notProperty(yield* toldOf("example.com", {}), "tld_data");
    }),
  );

  it.effect("tells the registry of .es who everybody is, of whom only the registrant is an organization", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({ ...nothing, SW_REGISTER: registered });
      yield* registrar.register({
        ...alone,
        name: host("example.es"),
        contacts: { ...everyRole(ada), admin: { ...grace, organization: "Navy" } },
        fields: valuesOf({
          es_id_type: "VATID",
          es_id: "B12345674",
          es_admin_id_type: "NATIONALIDENTITY",
          es_admin_id: "12345678Z",
        }),
      });
      const { contact_set, tld_data } = ordered(yield* calls);
      const admin = { ...other, org_name: "", es_id_type: "nif", es_id_number: "12345678Z" };
      assert.deepStrictEqual(contact_set, {
        owner: { ...owner, es_id_type: "nif", es_id_number: "B12345674" },
        admin,
        tech: admin,
        billing: admin,
      });
      assert.deepStrictEqual(tld_data, {
        registrant_extra_info: { es_id_type: "nif", es_id_number: "B12345674" },
      });
    }),
  );

  it.effect("renews a domain once", () =>
    Effect.gen(function* () {
      const renewal = { name, years: 2, expiresOn, premium: null };
      const first = yield* open({ ...there, RENEW: ok({ order_id: 23732463 }) });
      yield* first.registrar.renew(renewal);
      assert.deepStrictEqual(yield* first.last, [
        "RENEW",
        {
          domain: name,
          period: "2",
          currentexpirationyear: "2027",
          handle: "process",
          auto_renew: "0",
        },
      ]);
      const again = yield* open({ "GET all_info": ok({ ...known, expiredate: "2029-03-01 06:48:18" }) });
      yield* again.registrar.renew(renewal);
      assert.deepStrictEqual(yield* again.commands, ["GET all_info"]);
      for (const reply of [
        told(555, "Domain has already been successfully renewed"),
        told(465, "Domain already renewed"),
        told(400, "Fatal Server Error Domain already renewed; another renewal cannot be applied"),
      ]) {
        yield* (yield* open({ ...there, RENEW: reply })).registrar.renew(renewal);
      }
      const poor = yield* open({ ...there, RENEW: told(440, "Registration Failed: over quota.") });
      assert.strictEqual((yield* failureOf(poor.registrar.renew(renewal))).reason, "Refused");
      const held = yield* open({
        ...there,
        RENEW: told(200, "Command completed successfully", { order_id: 5, id: 5, forced_pending: 5 }),
        PROCESS_PENDING: ok(),
      });
      assert.strictEqual((yield* failureOf(held.registrar.renew(renewal))).reason, "Refused");
      assert.deepStrictEqual(yield* held.last, ["PROCESS_PENDING", { order_id: "5", command: "cancel" }]);
    }),
  );

  it.effect("tells what it knows of a domain", () =>
    Effect.gen(function* () {
      yield* now;
      const { registrar } = yield* open(there);
      assert.deepStrictEqual(yield* registrar.find(name), {
        status: "active",
        expiresOn,
        nameservers: [host("ns1.example.net"), host("ns2.example.net")],
        isLocked: true,
      });
      const over = yield* open({
        "GET all_info": ok({ ...known, expiredate: "2027-01-09 06:48:18" }),
        "GET status": ok({ lock_state: 0, domain_supports: 0 }),
      });
      const { isLocked, status } = yield* over.registrar.find(name);
      assert.deepStrictEqual([status, isLocked], ["expired", null]);
    }),
  );

  it.effect("tells how far a domain is that is not there yet", () =>
    Effect.gen(function* () {
      const since = Domain.CalendarDate.make("2027-01-02");
      const unixtime = DateTime.toEpochMillis(DateTime.makeUnsafe("2027-01-02T10:00:00Z")) / 1000;
      for (const [status, step] of [
        ["pending_owner", "consent"],
        ["pending_admin", "checks"],
        ["pending_registry", "release"],
      ] as const) {
        const { registrar } = yield* open({ ...nothing, CHECK_TRANSFER: ok({ status, unixtime }) });
        assert.deepStrictEqual(yield* registrar.find(name), Registrar.waitingFor(step, since));
      }
      const waits = yield* withOrders(orderOf(3, "new", "declined"), orderOf(2, "new", "ca_owner_approval"));
      assert.deepStrictEqual(yield* waits.registrar.find(name), Registrar.beingRegistered);
      const held = yield* withOrders(orderOf(2, "transfer", "pending"));
      assert.deepStrictEqual(yield* held.registrar.find(name), Registrar.onItsWay);
    }),
  );

  it.effect("tells how a domain ended last", () =>
    Effect.gen(function* () {
      const away = ok({
        total: 1,
        transfers: [{ domain: name, status: "completed", request_date_epoch: at("2024-05-01") }],
      });
      const deleted = (reason: string, day = "2026-12-01") =>
        ok({
          del_domains: [{ name, reason, delete_date_epoch: at(day), expiredate_epoch: at("2026-10-20") }],
        });
      const ends = (answers: Readonly<Record<string, Reply>>) =>
        Effect.flatMap(open({ ...nothing, ...answers }), ({ registrar }) => registrar.find(name));

      assert.strictEqual((yield* ends({ GET_TRANSFERS_AWAY: away })).status, "transferred_away");
      assert.deepInclude(yield* ends({ GET_TRANSFERS_AWAY: away, GET_DELETED_DOMAINS: deleted("Expired") }), {
        status: "expired",
        expiresOn: Domain.CalendarDate.make("2026-10-20"),
      });
      assert.deepInclude(yield* ends({ GET_DELETED_DOMAINS: deleted("By-Request") }), {
        status: "cancelled",
        reason: "By-Request",
      });
      assert.strictEqual((yield* ends({ GET_DELETED_DOMAINS: deleted("Transfered") })).status, "transferred_away");
      assert.deepStrictEqual(
        yield* ends({
          GET_TRANSFERS_AWAY: away,
          CHECK_TRANSFER: ok({ status: "cancelled", reason: "Declined by owner", unixtime: at("2027-01-05") }),
        }),
        Registrar.didNotCome("Declined by owner"),
      );
      assert.deepStrictEqual(
        yield* ends({
          GET_TRANSFERS_AWAY: away,
          GET_ORDERS_BY_DOMAIN: ok({ orders: [orderOf(9, "new", "declined")] }),
        }),
        Registrar.didNotCome("Order 9: declined"),
      );
    }),
  );

  it.effect("does not know the domains of others, nor why one is gone if that is not said", () =>
    Effect.gen(function* () {
      const unknown = yield* open(nothing);
      assert.deepStrictEqual(yield* failureOf(unknown.registrar.find(name)), {
        reason: "Refused",
        detail: "Domain not owned by user (480)",
      });
      const elsewhere = yield* open({ ...nothing, "GET all_info": ok({ ...known, sponsoring_rsp: 0 }) });
      assert.strictEqual((yield* failureOf(elsewhere.registrar.find(name))).reason, "Refused");
      const historical = yield* open({
        ...nothing,
        GET_DELETED_DOMAINS: ok({ del_domains: [{ name, reason: "Historical" }] }),
      });
      assert.strictEqual((yield* failureOf(historical.registrar.find(name))).reason, "Refused");
    }),
  );

  it.effect("gets a domain back from redemption once", () =>
    Effect.gen(function* () {
      const deleted = { name, reason: "Expired", delete_date_epoch: 1_790_000_000, expiredate_epoch: 1_788_000_000 };
      const first = yield* open({
        ...nothing,
        GET_DELETED_DOMAINS: ok({ del_domains: [deleted] }),
        REDEEM: ok(),
      });
      yield* extra(first.registrar.restore)(name, null);
      assert.deepStrictEqual(yield* first.last, ["REDEEM", { domain: name }]);
      yield* now;
      const again = yield* open(there);
      yield* extra(again.registrar.restore)(name, null);
      assert.notInclude(yield* again.commands, "REDEEM");
    }),
  );

  it.effect("changes name servers, and has a registry know them first if it has to", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({
        GET_DNS_ZONE: told(480, "No zone"),
        CREATE_DNS_ZONE: ok(),
        ADVANCED_UPDATE_NAMESERVERS: ok(),
      });
      yield* registrar.setNameservers(name, registration.nameservers);
      yield* registrar.setNameservers(name, []);
      const sent = yield* received;
      assert.deepStrictEqual(Array.map(sent, askedIn)[0], {
        protocol: "XCP",
        action: "ADVANCED_UPDATE_NAMESERVERS",
        object: "DOMAIN",
        domain: name,
        attributes: { domain: name, op_type: "assign", assign_ns: ["ns1.example.net", "ns2.example.net"] },
      });
      assert.deepStrictEqual(Array.map(Array.drop(sent, 1), commandOf), [
        "GET_DNS_ZONE",
        "CREATE_DNS_ZONE",
        "ADVANCED_UPDATE_NAMESERVERS",
      ]);
      assert.deepStrictEqual(Array.map(sent, attributesOf)[3]?.["assign_ns"], [
        "ns1.systemdns.com",
        "ns2.systemdns.com",
        "ns3.systemdns.com",
      ]);

      const strict = yield* open({
        ADVANCED_UPDATE_NAMESERVERS: told(435, "Name server 'ns1.example.net' is not found at the registry."),
        REGISTRY_ADD_NS: ok(),
      });
      yield* failureOf(strict.registrar.setNameservers(name, registration.nameservers));
      assert.deepStrictEqual(Array.drop(yield* strict.calls, 1).slice(0, 2), [
        ["REGISTRY_ADD_NS", { fqdn: "ns1.example.net", tld: ".co.uk", all: "0" }],
        ["REGISTRY_ADD_NS", { fqdn: "ns2.example.net", tld: ".co.uk", all: "0" }],
      ]);
      assert.strictEqual((yield* strict.calls).length, 4);
    }),
  );

  it.effect("locks a domain that is not locked yet, and hides its registrant", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({
        ...there,
        "MODIFY status": ok(),
        "MODIFY whois_privacy_state": told(220, "Nothing to do", undefined, false),
      });
      yield* registrar.setLock(name, true);
      yield* registrar.setLock(name, false);
      yield* extra(registrar.idProtection)(name, true);
      assert.deepStrictEqual(
        Array.filter(yield* calls, ([command]) => String.startsWith("MODIFY")(command)),
        [
          ["MODIFY status", { domain: name, affect_domains: "0", data: "status", lock_state: "0" }],
          [
            "MODIFY whois_privacy_state",
            { domain: name, affect_domains: "0", data: "whois_privacy_state", state: "enable" },
          ],
        ],
      );
    }),
  );

  it.effect("tells the code for a transfer", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({ "GET domain_auth_info": ok({ domain_auth_info: "a&b<c" }) });
      assert.deepStrictEqual(yield* extra(registrar.authCode)(name), Redacted.make("a&b<c"));
      const without = yield* open({ "GET domain_auth_info": ok({ domain_auth_info: "" }) });
      assert.strictEqual((yield* failureOf(extra(without.registrar.authCode)(name))).reason, "Refused");
    }),
  );

  it.effect("tells the contacts without what was filled in, and the registrant where there is no other", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({
        "GET all_info": ok({
          ...known,
          contact_set: { owner: { ...owner, phone: "+44.2071234567x1902", status: "active" }, tech: other },
        }),
      });
      const contacts = yield* extra(registrar.contacts).get(name);
      assert.strictEqual(contacts.registrant.organization, "Analytical Engines Ltd");
      assert.strictEqual(contacts.registrant.phone, "+442071234567");
      assert.strictEqual(contacts.tech.organization, "");
      assert.deepStrictEqual(contacts.admin, contacts.registrant);
      assert.deepStrictEqual(yield* calls, [
        ["GET all_info", { domain: name, type: "all_info", active_contacts_only: "1" }],
      ]);
    }),
  );

  it.effect("changes only the contacts that are others", () =>
    Effect.gen(function* () {
      const { calls, last, registrar } = yield* open({
        ...there,
        UPDATE_CONTACTS: ok({ details: { [name]: { is_success: 1, response_code: 250, response_text: "Submitted" } } }),
      });
      const { set } = extra(registrar.contacts);
      yield* set(name, { ...everyRole(ada), tech: grace }, noAnswers, false);
      assert.deepStrictEqual(
        Array.map(yield* calls, ([command]) => command),
        ["GET all_info"],
      );
      yield* set(name, { ...everyRole(ada), registrant: grace, tech: grace }, noAnswers, false);
      assert.deepStrictEqual(yield* last, [
        "UPDATE_CONTACTS",
        { domain: name, types: ["owner"], contact_set: { owner: other } },
      ]);
    }),
  );

  it.effect("does not take a change for done that failed for the domain", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        ...there,
        UPDATE_CONTACTS: ok({
          details: { [name]: { is_success: 0, response_code: 465, response_text: "Invalid data" } },
        }),
      });
      assert.deepStrictEqual(
        yield* failureOf(extra(registrar.contacts).set(name, everyRole(grace), noAnswers, false)),
        { reason: "Refused", detail: "Invalid data (465)" },
      );
    }),
  );

  it.effect("changes what a registry was told where that is possible", () =>
    Effect.gen(function* () {
      const answers = { fields: valuesOf({ us_nexus: "C11", us_purpose: "P3" }), parameters: {} };
      const domain = host("example.us");
      const contacts = { ...everyRole(ada), tech: grace };
      const changed = yield* open({
        "GET all_info": ok({ ...known, tld_data: { nexus: { category: "C11", app_purpose: "P1" } } }),
        "MODIFY tld_data": ok(),
      });
      yield* extra(changed.registrar.contacts).set(domain, contacts, answers, false);
      assert.deepStrictEqual(yield* changed.last, [
        "MODIFY tld_data",
        {
          domain,
          affect_domains: "0",
          data: "tld_data",
          tld_data: { nexus: { category: "C11", app_purpose: "P3" } },
        },
      ]);
      const same = yield* open({
        "GET all_info": ok({ ...known, tld_data: { nexus: { category: "C11", app_purpose: "P3" } } }),
      });
      yield* extra(same.registrar.contacts).set(domain, contacts, answers, false);
      assert.strictEqual((yield* same.calls).length, 1);
    }),
  );

  it.effect("trades a domain whose registry calls another registrant so, once", () =>
    Effect.gen(function* () {
      const domain = host("example.fr");
      const contacts = { ...everyRole(ada), registrant: grace, tech: grace };
      const answers = { fields: valuesOf({ fr_legal_type: "Individual" }), parameters: {} };
      const first = yield* open({ ...there, TRADE_DOMAIN: ok() });
      yield* extra(first.registrar.contacts).set(domain, contacts, answers, false);
      assert.deepStrictEqual(yield* first.commands, ["GET all_info", "TRADE_DOMAIN"]);
      assert.deepStrictEqual(yield* first.last, [
        "TRADE_DOMAIN",
        { domain, ...other, tld_data: { registrant_extra_info: { registrant_type: "individual" } } },
      ]);
      const again = yield* open({ "GET all_info": ok({ ...known, contact_set: { ...people, owner: other } }) });
      yield* extra(again.registrar.contacts).set(domain, contacts, answers, false);
      assert.deepStrictEqual(yield* again.commands, ["GET all_info"]);
      // The same person with another address is none.
      const moved = yield* open({
        "GET all_info": ok({ ...known, contact_set: { ...people, owner: { ...other, city: "Leeds" } } }),
        UPDATE_CONTACTS: ok(),
      });
      yield* extra(moved.registrar.contacts).set(domain, contacts, answers, false);
      assert.deepStrictEqual(yield* moved.commands, ["GET all_info", "UPDATE_CONTACTS"]);
    }),
  );

  it.effect("gives a domain of .ca another registrant in the way of its registry", () =>
    Effect.gen(function* () {
      const domain = host("example.ca");
      const canadian = { ...owner, lang: "EN" };
      const { calls, registrar } = yield* open({
        "GET all_info": ok({
          ...known,
          legal_type: "CCO",
          contact_set: { owner: canadian, admin: canadian, tech: canadian, billing: canadian },
        }),
        "MODIFY cira_registrant": ok(),
      });
      yield* extra(registrar.contacts).set(
        domain,
        { ...everyRole(ada), registrant: grace },
        { fields: valuesOf({ ca_legal_type: "CCT" }), parameters: {} },
        false,
      );
      assert.deepStrictEqual(Array.drop(yield* calls, 1), [
        [
          "MODIFY cira_registrant",
          {
            domain,
            affect_domains: "0",
            data: "cira_registrant",
            ...other,
            org_name: "",
            lang: "EN",
            legal_type: "CCT",
          },
        ],
      ]);
    }),
  );

  it.effect("tells whether the registrant has confirmed the address, and who has to agree", () =>
    Effect.gen(function* () {
      const asked = (verification: string, contact: string) =>
        Effect.flatMap(
          open({
            GET_REGISTRANT_VERIFICATION_STATUS: ok({ registrant_verification_status: verification }),
            "GET owner": ok({ contact_set: { owner: { ...owner, status: contact } } }),
          }),
          ({ registrar }) => extra(registrar.verification).get(name),
        );
      assert.deepStrictEqual(yield* asked("verified", "active"), { isVerified: true, change: null });
      assert.deepStrictEqual(yield* asked("unverified", "active"), { isVerified: null, change: null });
      assert.deepStrictEqual(yield* asked("suspended", "pending_current_registrant"), {
        isVerified: false,
        change: { until: null, waitsFor: ["former"] },
      });
      assert.deepStrictEqual(yield* asked("verifying", "pending_new_registrant"), {
        isVerified: false,
        change: { until: null, waitsFor: ["next"] },
      });
      assert.strictEqual((yield* failureOf(asked("enlightened", "active"))).reason, "Unreachable");
      const { calls, registrar } = yield* open({ SEND_REGISTRANT_VERIFICATION_EMAIL: ok() });
      yield* extra(registrar.verification).resend(name);
      assert.deepStrictEqual(yield* calls, [["SEND_REGISTRANT_VERIFICATION_EMAIL", { domain: name }]]);
    }),
  );

  const zone = {
    nameservers_ok: 1,
    records: {
      A: [{ subdomain: "", ip_address: "192.0.2.1" }],
      AAAA: [{ subdomain: "www", ipv6_address: "2001:0db8:0000:0000:0000:0000:0000:0001" }],
      MX: [{ subdomain: "", hostname: "mx.example.net", priority: 10 }],
      SRV: [{ subdomain: "_sip._tcp", hostname: "sip.example.net", priority: 1, weight: 3, port: 5060 }],
      TXT: [
        { subdomain: "", text: "v=spf1 include:example.net -all" },
        { subdomain: "bad host", text: "x" },
      ],
      CNAME: "",
    },
  };

  it.effect("tells the records, and keeps those apart that it does not know", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({ GET_DNS_ZONE: ok(zone) });
      const { isServed, others, records } = yield* extra(registrar.records).get(name);
      assert.isTrue(isServed);
      assert.deepStrictEqual(others, ["bad host TXT x"]);
      const ttl = 3600;
      assert.deepStrictEqual(records, [
        { _tag: "A", host: "@", ttl, address: Registrar.Ipv4.make("192.0.2.1") },
        { _tag: "AAAA", host: "www", ttl, address: Registrar.Ipv6.make("2001:db8::1") },
        { _tag: "MX", host: "@", ttl, target: host("mx.example.net"), priority: 10 },
        { _tag: "SRV", host: "_sip._tcp", ttl, target: host("sip.example.net"), priority: 1, weight: 3, port: 5060 },
        { _tag: "TXT", host: "@", ttl, text: "v=spf1 include:example.net -all" },
      ]);
    }),
  );

  it.effect("writes all records at once, with those that it does not know", () =>
    Effect.gen(function* () {
      const { calls, last, registrar } = yield* open({ GET_DNS_ZONE: ok(zone), SET_DNS_ZONE: ok() });
      const ttl = 300;
      yield* extra(registrar.records).set(name, [
        { _tag: "CNAME", host: "www", ttl, target: host("example.net") },
        { _tag: "TXT", host: "@", ttl, text: `a "b" & <c>` },
      ]);
      assert.deepStrictEqual(yield* last, [
        "SET_DNS_ZONE",
        {
          domain: name,
          records: {
            CNAME: [{ subdomain: "www", hostname: "example.net" }],
            TXT: [
              { subdomain: "", text: `a "b" & <c>` },
              { subdomain: "bad host", text: "x" },
            ],
          },
        },
      ]);
      const failure = yield* failureOf(
        extra(registrar.records).set(name, [{ _tag: "NS", host: "sub", ttl, target: host("ns1.example.net") }]),
      );
      assert.strictEqual(failure.reason, "Refused");
      assert.strictEqual((yield* calls).length, 3);
    }),
  );

  it.effect("makes a zone for the first records", () =>
    Effect.gen(function* () {
      const { commands, registrar } = yield* open({
        ...there,
        GET_DNS_ZONE: told(480, "No zone"),
        CREATE_DNS_ZONE: ok(),
        SET_DNS_ZONE: ok(),
      });
      const { get, set } = extra(registrar.records);
      assert.deepStrictEqual(yield* get(name), { isServed: false, records: [], others: [] });
      yield* set(name, [{ _tag: "TXT", host: "@", ttl: 300, text: "x" }]);
      assert.deepStrictEqual(Array.drop(yield* commands, 2), ["GET_DNS_ZONE", "CREATE_DNS_ZONE", "SET_DNS_ZONE"]);
    }),
  );

  it.effect("registers name servers below the domain, changes them and removes them", () =>
    Effect.gen(function* () {
      const own = host(`ns1.${name}`);
      const four = Registrar.Ipv4.make("192.0.2.1");
      const six = Registrar.Ipv6.make("2001:db8::1");
      const { calls, registrar } = yield* open({
        "GET NAMESERVER": ok({
          nameserver_list: [
            { name: own, can_delete: 1, ipaddress: four, ipv6: "2001:0db8:0:0:0:0:0:1" },
            { name: "ns1.example.net", can_delete: 0, ipaddress: "192.0.2.9" },
          ],
        }),
        "CREATE NAMESERVER": ok(),
        "MODIFY NAMESERVER": ok(),
        "DELETE NAMESERVER": ok(),
      });
      const { list, put, remove } = extra(registrar.hosts);
      assert.deepStrictEqual(yield* list(name), [{ name: own, addresses: [four, six] }]);
      yield* put(name, { name: own, addresses: [six, four] });
      yield* put(name, { name: own, addresses: [four] });
      yield* put(name, { name: host(`ns2.${name}`), addresses: [six] });
      yield* remove(name, own);
      yield* remove(name, host(`ns9.${name}`));
      assert.deepStrictEqual(
        Array.filter(yield* calls, ([command]) => command !== "GET NAMESERVER"),
        [
          ["MODIFY NAMESERVER", { domain: name, name: own, ipaddress: four }],
          ["CREATE NAMESERVER", { domain: name, name: `ns2.${name}`, ipv6: six }],
          ["DELETE NAMESERVER", { domain: name, name: own, ipaddress: four, ipv6: six }],
        ],
      );
      const twice = put(name, { name: own, addresses: [four, Registrar.Ipv4.make("192.0.2.2")] });
      assert.strictEqual((yield* failureOf(twice)).reason, "Refused");
    }),
  );

  it.effect("hands a domain over, stops a transfer and deletes a domain", () =>
    Effect.gen(function* () {
      const { calls, received, registrar } = yield* open({
        "MODIFY change_ips_tag": ok(),
        CHECK_TRANSFER: ok({ status: "pending_owner" }),
        CANCEL_TRANSFER: ok(),
        REVOKE: ok({ charge: 0 }),
      });
      yield* extra(registrar.release)(name, "OTHER-TAG");
      yield* extra(registrar.recall)(name);
      yield* extra(registrar.removal)(name);
      assert.deepStrictEqual(yield* calls, [
        [
          "MODIFY change_ips_tag",
          {
            domain: name,
            affect_domains: "0",
            data: "change_ips_tag",
            gaining_registrar_tag: "OTHER-TAG",
            change_tag_all: "0",
            rsp_override: "1",
          },
        ],
        ["CHECK_TRANSFER", { domain: name, check_status: "1" }],
        ["CANCEL_TRANSFER", { domain: name, reseller: "acme" }],
        ["REVOKE", { domain: name }],
      ]);
      assert.strictEqual(askedIn(Option.getOrThrow(Array.get(yield* received, 2)))["object"], "TRANSFER");

      const again = yield* open({
        ...nothing,
        CHECK_TRANSFER: ok({ status: "cancelled" }),
        GET_DELETED_DOMAINS: ok({ del_domains: [{ name, reason: "By-Request", delete_date_epoch: 1_799_000_000 }] }),
        REVOKE: told(461, "Domain not found."),
      });
      yield* extra(again.registrar.recall)(name);
      yield* extra(again.registrar.removal)(name);
      const never = yield* open({ ...nothing, REVOKE: told(461, "Domain not found.") });
      assert.deepStrictEqual(yield* failureOf(extra(never.registrar.removal)(name)), {
        reason: "Refused",
        detail: "Domain not found. (461)",
      });
    }),
  );

  it.effect("tells which domains the account has, and when they end", () =>
    Effect.gen(function* () {
      yield* now;
      const { calls, registrar } = yield* open({
        GET_DOMAINS_BY_EXPIREDATE: ok({
          page: 1,
          total: 2,
          remainder: 0,
          exp_domains: [
            { name: "example.com", expiredate: "2027-09-25 00:03:39", f_let_expire: "N", f_auto_renew: "N" },
            { name: "EXAMPLE.co.uk", expiredate: "2028-09-25", f_let_expire: "N", f_auto_renew: "N" },
          ],
        }),
      });
      assert.deepStrictEqual(yield* extra(registrar.inventory), [
        { name: host("example.com"), expiresOn: Domain.CalendarDate.make("2027-09-25"), isLocked: null },
        { name, expiresOn: Domain.CalendarDate.make("2028-09-25"), isLocked: null },
      ]);
      assert.deepStrictEqual(yield* calls, [
        ["GET_DOMAINS_BY_EXPIREDATE", { exp_from: "2026-01-10", exp_to: "2038-01-10", limit: "1000", page: "1" }],
      ]);
    }),
  );

  it.effect("proposes free names that cost what others do", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({
        NAME_SUGGEST: ok({
          is_search_completed: 1,
          suggestion: {
            count: 3,
            is_success: 1,
            items: [
              { domain: "find-tea.com", status: "available" },
              { domain: "fine-tea.com", status: "taken" },
              { domain: "tea.com", status: "available", reason: "Premium Name" },
            ],
          },
        }),
      });
      const suggestions = extra(registrar.suggestions);
      const [com, es] = [Registrar.Extension.make(".com"), Registrar.Extension.make(".es")];
      assert.deepStrictEqual(yield* suggestions("tea & milk", [com, es], 20), [host("find-tea.com")]);
      assert.deepStrictEqual(yield* suggestions("tea", [es], 20), []);
      assert.deepStrictEqual(yield* calls, [
        [
          "NAME_SUGGEST",
          {
            searchstring: "tea & milk",
            services: ["suggestion"],
            service_override: { suggestion: { tlds: [".com"], maximum: "20" } },
          },
        ],
      ]);
    }),
  );

  it.effect("tells errors that may pass from those that stay, and no secret with any", () =>
    Effect.gen(function* () {
      for (const code of [300, 310, 350, 404, 436, 437, 486, 702, 705, 720]) {
        assert.strictEqual((yield* failing(told(code, "Later", undefined, false))).reason, "Unreachable");
      }
      assert.strictEqual((yield* failing(told(400, "Internal server error."))).reason, "Unreachable");
      assert.deepStrictEqual(yield* failing(told(400, "Access denied: invalid IP address.")), {
        reason: "Refused",
        detail: "Access denied: invalid IP address. (400)",
      });
      assert.strictEqual((yield* failing(ok({ balance: "much" }))).reason, "Unreachable");
      assert.strictEqual((yield* failing({ body: "<html>Sign in</html>" })).reason, "Unreachable");
      assert.strictEqual((yield* failing({ body: "<OPS_envelope><body>" })).reason, "Unreachable");
    }),
  );
});
