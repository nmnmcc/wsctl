import { assert, layer } from "@effect/vitest";
import { Domain, Registrar } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, Registrars, type Reply } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, pipe, Record, type Schema, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import { enom } from "../src/Enom.ts";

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

const token = "made-up-token";

const settings = { account: "reseller", sandbox: false, token };

const open = (answers: Readonly<Record<string, Reply>>, changed: Readonly<Record<string, Schema.Json>> = {}) =>
  play(
    {
      kind: enom,
      settings: { ...settings, ...changed },
      commandOf: (request) => String.replace(/^.*\bCommand=(\w+).*$/, "$1")(request.body),
      usual: ["UID", "PW", "Command", "ResponseType"],
    },
    answers,
  );

const answered = (content: string, errors: ReadonlyArray<string> = []): Reply => ({
  body: `<?xml version="1.0" encoding="utf-8"?>
<interface-response>
  ${content}
  <Command>A COMMAND</Command>
  <APIType>API</APIType>
  <Language>eng</Language>
  <ErrCount>${errors.length}</ErrCount>
  <ResponseCount>${errors.length}</ResponseCount>
  ${
    Array.isReadonlyArrayEmpty(errors)
      ? ""
      : `<errors>${Array.join(
          Array.map(errors, (text, index) => `<Err${index + 1}>${text}</Err${index + 1}>`),
          "",
        )}</errors>`
  }
  <MinPeriod>1</MinPeriod>
  <Server>SJL0VWAPI02</Server>
  <IsLockable>True</IsLockable>
  <Done>true</Done>
  <debug><![CDATA[]]></debug>
</interface-response>`,
});

const ok = (content: string) => answered(content);
const obeyed = (content = "") =>
  ok(`${content}<RRPCode>200</RRPCode><RRPText>Command completed successfully</RRPText>`);
const failed = (...errors: ReadonlyArray<string>) => answered("", errors);

const unknown = failed("Domain name not found");
const noOrder = failed("The order number specified does not belong to this account");
const noTransfers = ok("<ordercount>0</ordercount>");
/** The account has nothing of the domain. */
const nothing = { GetDomainInfo: unknown, GetDomainStatus: noOrder, TP_GetDetailsByDomain: noTransfers };

const info = (status: string, expires = "2/28/2027 6:53:00 PM") =>
  ok(`<GetDomainInfo>
  <domainname sld="example" tld="co.uk" domainnameid="152533676">example.co.uk</domainname>
  <status>
    <expiration>${expires}</expiration>
    <registrar>eNom, Inc.</registrar>
    <registrationstatus>${status}</registrationstatus>
    <purchase-status>Paid</purchase-status>
  </status>
  <services>
    <entry name="dnsserver">
      <enomdns value="NO" isdotnameforwarding="False" />
      <service changable="1">1012</service>
      <configuration type="dns"><dns>NS1.EXAMPLE.NET.</dns><dns>ns2.example.net</dns></configuration>
    </entry>
    <entry name="wpps"><service changable="1">1123</service></entry>
  </services>
</GetDomainInfo>`);

const lockedAs = (code: string) => ok(`<reg-lock>${code}</reg-lock><RRPCode>200</RRPCode><RRPText />`);
const ordered = (code: string, status: string) =>
  ok(`<OrderID>157609741</OrderID><OrderStatus>${status}</OrderStatus>
  <RRPCode>${code}</RRPCode><RRPText>Command completed successfully - ${code}</RRPText>`);
const registered = ordered("200", "Success");
const renewed = obeyed(
  "<Extension>successful</Extension><DomainName>example.co.uk</DomainName><OrderID>157609742</OrderID>",
);

const standingAs = (inAccount: number, description: string, isRealTime = false, order = "157609741") =>
  ok(`<DomainStatus><DomainName>example.co.uk</DomainName><InAccount>${inAccount}</InAccount><StatusDesc>${description}</StatusDesc><OrderID>${order}</OrderID></DomainStatus>
  <IsRealTimeTLD>${isRealTime ? "True" : "False"}</IsRealTimeTLD>`);

type Order = readonly [id: number, status: number, description: string];
const transfers = (...orders: ReadonlyArray<Order>) =>
  ok(
    `${Array.join(
      Array.map(
        orders,
        ([id, status, description]) =>
          `<TransferOrder><orderid>${id}</orderid><orderdate>5/21/2026 2:11:04 PM</orderdate><statusid>${status}</statusid><statusdesc>${description}</statusdesc></TransferOrder>`,
      ),
      "",
    )}<ordercount>${orders.length}</ordercount>`,
  );
const transferred = (status: number, description: string) =>
  ok(`<transferorder><transferorderid>175614452</transferorderid><orderdate>5/21/2026 2:11:04 PM</orderdate><statusid>4</statusid>
    <transferorderdetail><transferorderdetailid>77455163</transferorderdetailid><sld>example</sld><tld>co.uk</tld><statusid>${status}</statusid><statusdesc>${description}</statusdesc></transferorderdetail>
  </transferorder><success>True</success>`);

const contact = {
  FirstName: "Ada",
  LastName: "Lovelace",
  OrganizationName: "Analytical Engines Ltd",
  Address1: "12 St James's Square",
  City: "London",
  StateProvince: "London",
  PostalCode: "SW1Y 4JH",
  Country: "GB",
  Phone: "+44.2071234567",
  EmailAddress: "ada@example.org",
};
/** Looks after the domain, and belongs to no organization. */
const technician = {
  ...Struct.omit(contact, ["OrganizationName"]),
  FirstName: "Grace",
  LastName: "Hopper",
  EmailAddress: "grace@example.net",
};
const inRole = (role: string, fields: Readonly<Record<string, string>>) =>
  Record.mapKeys(fields, (field) => `${role}${field}`);
const inTheirRoles = {
  ...inRole("Registrant", contact),
  ...inRole("Tech", technician),
  ...inRole("Admin", contact),
  ...inRole("AuxBilling", contact),
};

const inParts = { SLD: "example", TLD: "co.uk" };
const privacyOf = { ...inParts, Service: "WPPS" };

const bought = {
  ...inParts,
  NumYears: "2",
  NS1: "ns1.example.net",
  NS2: "ns2.example.net",
  UnLockRegistrar: "0",
  RenewName: "0",
  AllowQueuing: "0",
  QueueOrder: "0",
  IgnoreNSFail: "No",
  UseCreditCard: "no",
  EmailNotify: "0",
  ...inTheirRoles,
};

const privacy = (isBought: boolean, isOn: boolean, expires = "", isAllowed = true) =>
  ok(
    `<GetWPPSInfo><WPPSAllowed>${isAllowed ? 1 : 0}</WPPSAllowed><WPPSExists>${isBought ? 1 : 0}</WPPSExists><WPPSEnabled>${isOn ? 1 : 0}</WPPSEnabled><WPPSExpDate>${expires}</WPPSExpDate><WPPSAutoRenew>No</WPPSAutoRenew></GetWPPSInfo>`,
  );
const hidden = privacy(true, true, "3/1/2027 1:00:00 AM");

const delegated = (isOurs: boolean) =>
  ok(
    `<dns>dns1.name-services.com</dns><UseDNS>${isOurs ? "default" : ""}</UseDNS><NSStatus>${isOurs ? "Yes" : "No"}</NSStatus>`,
  );

const hostOf = (host: string, type: string, address: string, priority = "10") =>
  `<host><name><![CDATA[${host}]]></name><type>${type}</type><address><![CDATA[${address}]]></address><mxpref>${priority}</mxpref><hostid>12</hostid></host>`;
const zone = (...hosts: ReadonlyArray<string>) => ok(Array.join(hosts, ""));
const mailOf = (service: string) => obeyed(`<ServiceSelect><current-svc>${service}</current-svc></ServiceSelect>`);
const forwarding = (...forwards: ReadonlyArray<readonly [alias: string, target: string, status: number]>) =>
  ok(
    `${Array.join(
      Array.map(
        forwards,
        ([alias, target, status]) =>
          `<eforward><emailid>1</emailid><alias>${alias}</alias><forward-to>${target}</forward-to><status>${status}</status></eforward>`,
      ),
      "",
    )}<emailcount>${forwards.length}</emailcount>`,
  );

const web = Registrar.ZoneRecord.make({ _tag: "A", host: "@", ttl: 3600, address: Registrar.Ipv4.make("192.0.2.1") });
const mail = Registrar.ZoneRecord.make({
  _tag: "MX",
  host: "@",
  ttl: 3600,
  target: Registrar.HostName.make("mx.example.net"),
  priority: 20,
});
const note = Registrar.ZoneRecord.make({ _tag: "TXT", host: "note", ttl: 3600, text: 'a "b" <c> & d' });
const asWeb = { HostName: "@", RecordType: "A", Address: "192.0.2.1" };
const asMail = { HostName: "@", RecordType: "MX", Address: "mx.example.net.", MXPref: "20" };

const numbered = (...all: ReadonlyArray<Readonly<Record<string, string>>>) =>
  Record.fromEntries(
    Array.flatMap(all, (fields, index) =>
      Array.map(Record.toEntries(fields), ([field, value]) => [`${field}${index + 1}`, value] as const),
    ),
  );

const toAda = Registrar.Forward.make({ mailbox: "info", target: ada.email });
const toGrace = Registrar.Forward.make({ mailbox: "sales", target: grace.email });

const told = (role: string, fields: Readonly<Record<string, string>>) =>
  `<${role}>${Array.join(
    Array.map(Record.toEntries(fields), ([field, value]) => `<${role}${field}>${value}</${role}${field}>`),
    "",
  )}<${role}Address2 /><${role}PhoneExt>123</${role}PhoneExt></${role}>`;

const nameserver = Registrar.HostName.make("ns1.example.co.uk");
const host = (...addresses: Registrar.Host["addresses"]) => ({ name: nameserver, addresses });
const hostTold = (ip: string) =>
  obeyed(
    `<NsCheckSuccess>1</NsCheckSuccess><CheckNsStatus><name>ns1.example.co.uk</name><ipaddress>${ip}</ipaddress></CheckNsStatus>`,
  );
const noHost = answered("<RRPCode>545</RRPCode><RRPText>Entity reference not found</RRPText>", [
  "Error 545 - Name server does not exist",
]);
const hostDone = obeyed("<RegisterNameserver><NsSuccess>1</NsSuccess></RegisterNameserver>");

const key = Registrar.SigningKey.make({
  keyTag: 2371,
  algorithm: 13,
  digestType: 2,
  digest: "1F987CC6583E92DF0890718C42A2C5B2D5F3A7C1E8B04D6F9A1C3E5B7D9F0A2C",
});
const asKey = { Alg: "13", Digest: key.digest, DigestType: "2", KeyTag: "2371" };

/** What is said of one name that is asked for alone. */
const looked = (isPremium: boolean, isEarly: boolean, prices: string) =>
  ok(
    `<Domains><Domain><Name>fancy.io</Name><RRPCode>210</RRPCode><RRPText>Domain available</RRPText><IsPremium>${isPremium}</IsPremium><IsPlatinum>False</IsPlatinum><IsEAP>${isEarly}</IsEAP>${prices}</Domain></Domains>`,
  );

const reactivated = (status: string) =>
  ok(`<ReactivateDomainName><Status>${status}</Status><OrderID>5</OrderID></ReactivateDomainName>`);

const keysOf = (...keys: ReadonlyArray<string>) =>
  ok(
    `<success>true</success><DnsSecDataCount>${keys.length}</DnsSecDataCount><DnsSecData><result><ResponseCode>200</ResponseCode></result>${Array.join(keys, "")}</DnsSecData>`,
  );

const commandsOf = (calls: ReadonlyArray<readonly [string, unknown]>) => Array.map(calls, ([command]) => command);

const failureIn = Effect.fnUntraced(function* (reply: Reply) {
  const { registrar } = yield* open({ SetRegLock: reply });
  const failure = yield* failureOf(registrar.setLock(name, true));
  assert.notInclude(failure.detail, token);
  return failure;
});

/** What is known of a domain whose transfers stand like this. */
const informationWith = (...orders: ReadonlyArray<Order>) =>
  Effect.flatMap(open({ ...nothing, TP_GetDetailsByDomain: transfers(...orders) }), ({ registrar }) =>
    registrar.find(name),
  );

layer(database())("Enom", (it) => {
  it.effect("posts the token to an address without it, over a verified connection", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({ ModifyNS: obeyed() });
      yield* registrar.setNameservers(name, registration.nameservers);
      const [request] = yield* received;
      assert.strictEqual(request?.method, "POST");
      assert.strictEqual(request?.url.href, "https://reseller.enom.com/interface.asp");
      assert.isTrue(request?.isVerified);
      assert.deepStrictEqual(request && parametersOf(request), {
        ...inParts,
        NS1: "ns1.example.net",
        NS2: "ns2.example.net",
        UID: "reseller",
        PW: token,
        Command: "ModifyNS",
        ResponseType: "XML",
      });
    }),
  );

  it.effect("acts in the test environment if it is told to", () =>
    Effect.gen(function* () {
      const { received, registrar } = yield* open({ ModifyNS: obeyed() }, { sandbox: true });
      yield* registrar.setNameservers(name, []);
      const [request] = yield* received;
      assert.strictEqual(request?.url.host, "resellertest.enom.com");
      assert.isTrue(registrar.isTest);
    }),
  );

  it.effect("checks several names with one command and answers in their order", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({
        Check: ok(
          `<Domain>taken.net</Domain><RRPCode>211</RRPCode><RRPText>Domain not available</RRPText>
           <Domain>EXAMPLE.com</Domain><PremiumName><IsPremiumName>False</IsPremiumName><PremiumPrice /></PremiumName><RRPCode>210</RRPCode><RRPText>Domain available</RRPText>
           <Domain>odd.org</Domain><RRPCode>723</RRPCode><RRPText>An error occurred</RRPText>`,
        ),
      });
      const [free, taken, odd, forgotten] = [
        Registrar.HostName.make("example.com"),
        Registrar.HostName.make("taken.net"),
        Registrar.HostName.make("odd.org"),
        Registrar.HostName.make("forgotten.org"),
      ];
      assert.deepStrictEqual(yield* registrar.check([free, taken, odd, forgotten]), [
        { name: free, isAvailable: true, premium: null },
        { name: taken, isAvailable: false, premium: null },
        { name: odd, isAvailable: false, premium: null },
        { name: forgotten, isAvailable: false, premium: null },
      ]);
      assert.deepStrictEqual(yield* calls, [["Check", { DomainList: "example.com,taken.net,odd.org,forgotten.org" }]]);
    }),
  );

  it.effect("checks no more than thirty names at once, and nothing for none", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({ Check: ok("") });
      yield* registrar.check([]);
      yield* registrar.check(Array.makeBy(70, (index) => Registrar.HostName.make(`example${index}.com`)));
      assert.strictEqual((yield* calls).length, 3);
    }),
  );

  it.effect("tells what a premium name costs, and offers none in the days in which names cost a fee", () =>
    Effect.gen(function* () {
      const fancy = Registrar.HostName.make("fancy.io");
      const checked = (reply: Reply) =>
        Effect.flatMap(open({ Check: reply }), ({ registrar }) => registrar.check([fancy]));
      const prices =
        "<Prices><Currency></Currency><Registration>13000.00</Registration><Renewal>45.5</Renewal><ExpectedCustomerSuppliedPrice>13000.10</ExpectedCustomerSuppliedPrice></Prices>";
      assert.deepStrictEqual(yield* checked(looked(true, false, prices)), [
        { name: fancy, isAvailable: true, premium: { register: dollars("13000.10"), renew: dollars("45.5") } },
      ]);
      assert.deepStrictEqual(yield* checked(looked(true, false, "")), [
        { name: fancy, isAvailable: true, premium: { register: null, renew: null } },
      ]);
      assert.deepStrictEqual(yield* checked(looked(false, false, prices)), [
        { name: fancy, isAvailable: true, premium: null },
      ]);
      assert.deepStrictEqual(yield* checked(looked(false, true, prices)), [
        { name: fancy, isAvailable: false, premium: null },
      ]);
    }),
  );

  it.effect("looks again at a name of a list that costs more than usual", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({
        // The same answer does for both commands here.
        Check: ok(
          `<Domain>fancy.io</Domain><PremiumName><IsPremiumName>True</IsPremiumName><PremiumPrice>13000.00</PremiumPrice></PremiumName><RRPCode>210</RRPCode>
           <Domain>example.com</Domain><RRPCode>210</RRPCode>
           <Domains><Domain><Name>fancy.io</Name><RRPCode>210</RRPCode><IsPremium>True</IsPremium><Prices><Currency>USD</Currency><Registration>13000</Registration><Renewal>45</Renewal></Prices></Domain></Domains>`,
        ),
      });
      const fancy = Registrar.HostName.make("fancy.io");
      const plain = Registrar.HostName.make("example.com");
      assert.deepStrictEqual(yield* registrar.check([fancy, plain]), [
        { name: fancy, isAvailable: true, premium: { register: dollars("13000"), renew: dollars("45") } },
        { name: plain, isAvailable: true, premium: null },
      ]);
      assert.deepStrictEqual(yield* calls, [
        ["Check", { DomainList: "fancy.io,example.com" }],
        ["Check", { SLD: "fancy", TLD: "io", Version: "2", IncludePrice: "1", IncludeEAP: "1" }],
      ]);
    }),
  );

  it.effect("registers a domain with a contact in each role", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({ ...nothing, Purchase: registered });
      assert.strictEqual(yield* registrar.register({ ...registration, idProtection: false }), "active");
      assert.deepStrictEqual(yield* calls, [
        ["GetDomainInfo", inParts],
        ["GetDomainStatus", inParts],
        ["TP_GetDetailsByDomain", inParts],
        ["Purchase", bought],
      ]);
    }),
  );

  it.effect("tells contacts as they are, whatever they are called", () =>
    Effect.gen(function* () {
      const { lastCall, registrar } = yield* open({ ...nothing, Purchase: registered });
      const nameless = placed({ ...ada, givenName: "Madonna", familyName: "", organization: `A & B <"C">` });
      yield* registrar.register({ ...registration, idProtection: false, contacts: everyRole(nameless) });
      const [, parameters] = yield* lastCall;
      assert.strictEqual(parameters["RegistrantFirstName"], "Madonna");
      assert.strictEqual(parameters["RegistrantLastName"], "Madonna");
      assert.strictEqual(parameters["RegistrantOrganizationName"], `A & B <"C">`);
      const japanese = { ...ada, givenName: "太郎", familyName: "山田" };
      yield* registrar.register({ ...registration, idProtection: false, contacts: everyRole(japanese) });
      assert.strictEqual((yield* lastCall)[1]["AdminLastName"], "山田");
    }),
  );

  it.effect("tells a registry what it asks beside the contacts, in the words of Enom", () =>
    Effect.gen(function* () {
      const toldFor = Effect.fnUntraced(function* (
        domain: string,
        values: Readonly<Record<string, string | boolean>>,
        parameters: Readonly<Record<string, string>> = {},
      ) {
        const { lastCall, registrar } = yield* open({ ...nothing, Purchase: registered });
        yield* registrar.register({
          ...registration,
          idProtection: false,
          name: Registrar.HostName.make(domain),
          fields: valuesOf(values),
          parameters,
        });
        return Record.filter((yield* lastCall)[1], (_, parameter) => !Array.contains(Record.keys(bought), parameter));
      });
      assert.deepStrictEqual(
        yield* toldFor("example.us", { us_nexus: "C31", us_nexus_country: "DE", us_purpose: "P1" }),
        { us_nexus: "C31", global_cc_us: "DE", us_purpose: "P1" },
      );
      assert.deepStrictEqual(
        yield* toldFor("example.ca", { ca_legal_type: "RES", ca_language: "fr", ca_agreement: true }),
        {
          cira_legal_type: "res",
          cira_language: "fr",
          cira_agreement_version: "2.3",
          cira_agreement_value: "Y",
        },
      );
      const british = { uk_legal_type: "LTD", uk_company_number: "01234567", uk_registered_for: "Engines Ltd" };
      assert.deepStrictEqual(yield* toldFor("example.org.uk", british), {
        uk_legal_type: "LTD",
        uk_reg_co_no: "01234567",
        registered_for: "Engines Ltd",
      });
      assert.deepStrictEqual(yield* toldFor("example.com", british), {});
      // What stands for itself goes through, and changes nothing that is told anyway, whatever capitals it is written with.
      const own = {
        eu_whoispolicy: "I AGREE",
        NumYears: "9",
        numyears: "9",
        registrantemailaddress: "eve@example.com",
      };
      assert.deepStrictEqual(yield* toldFor("example.eu", {}, { ...own, uid: "eve", COMMAND: "DeleteRegistration" }), {
        eu_whoispolicy: "I AGREE",
      });
      assert.deepStrictEqual(yield* toldFor("example.us", { us_purpose: "P1" }, { US_Purpose: "P3" }), {
        us_purpose: "P1",
      });
    }),
  );

  it.effect("tells of a registration that the registry finishes later, and knows it when it asks again", () =>
    Effect.gen(function* () {
      yield* Effect.forEach([ordered("1300", "Success"), ordered("200", "Order Pending")], (later) =>
        Effect.gen(function* () {
          const { registrar } = yield* open({ ...nothing, Purchase: later });
          assert.strictEqual(yield* registrar.register(registration), "pending_registration");
        }),
      );
      const { calls, registrar } = yield* open({
        ...nothing,
        GetDomainStatus: standingAs(0, "Awaiting Registry Response"),
      });
      assert.strictEqual((yield* registrar.find(name)).status, "pending_registration");
      yield* registrar.register({ ...registration, idProtection: false });
      assert.notInclude(commandsOf(yield* calls), "Purchase");
    }),
  );

  it.effect("leaves the name servers to Enom if there are none", () =>
    Effect.gen(function* () {
      const { lastCall, registrar } = yield* open({ ...nothing, Purchase: registered });
      yield* registrar.register({ ...registration, idProtection: false, nameservers: [] });
      const [, parameters] = yield* lastCall;
      assert.strictEqual(parameters["UseDNS"], "default");
      assert.notProperty(parameters, "NS1");
    }),
  );

  it.effect("registers a premium name for a year at the price that was accepted, and no other name at one", () =>
    Effect.gen(function* () {
      const { lastCall, registrar } = yield* open({ ...nothing, Purchase: registered });
      const fancy = { ...registration, idProtection: false, years: 1, premium: dollars("206.70") };
      yield* registrar.register(fancy);
      assert.strictEqual((yield* lastCall)[1]["CustomerSuppliedPrice"], "206.7");
      yield* registrar.register({ ...fancy, premium: null });
      assert.notProperty((yield* lastCall)[1], "CustomerSuppliedPrice");
      const euros = { ...dollars("206.70"), currency: Domain.CurrencyCode.make("EUR") };
      assert.strictEqual((yield* failureOf(registrar.register({ ...fancy, premium: euros }))).reason, "Refused");
      assert.strictEqual((yield* failureOf(registrar.register({ ...fancy, years: 2 }))).reason, "Refused");
    }),
  );

  it.effect("registers no name whose language it would have to tell", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({ ...nothing, Purchase: registered });
      const international = { ...registration, name: Registrar.HostName.make("xn--bcher-kva.com") };
      assert.strictEqual((yield* failureOf(registrar.register(international))).reason, "Unsupported");
      assert.isEmpty(yield* calls);
    }),
  );

  it.effect("orders nothing twice, also if the answer to an order was lost", () =>
    Effect.gen(function* () {
      const lost = yield* open({ ...nothing, Purchase: { status: 502, body: "Bad Gateway" } });
      assert.strictEqual((yield* failureOf(lost.registrar.register(registration))).reason, "Unreachable");

      const { calls, registrar } = yield* open({
        GetDomainInfo: info("Registered"),
        GetRegLock: lockedAs("1"),
        GetWPPSInfo: hidden,
      });
      assert.strictEqual(yield* registrar.register(registration), "active");
      yield* registrar.transfer(transfer);
      assert.notIncludeMembers(commandsOf(yield* calls), ["Purchase", "PurchaseServices", "TP_CreateOrder"]);
    }),
  );

  it.effect("orders nothing as long as it cannot tell what became of the last order", () =>
    Effect.gen(function* () {
      const doubts = [
        { GetDomainInfo: info("Undecided") },
        { GetDomainInfo: { status: 503, body: "" } },
        { GetDomainStatus: standingAs(0, "Under review") },
        { GetDomainStatus: standingAs(1, "Registered") },
        { TP_GetDetailsByDomain: transfers([9, 77, "Something new"]) },
      ];
      yield* Effect.forEach(doubts, (doubt) =>
        Effect.gen(function* () {
          const { calls, registrar } = yield* open({ ...nothing, ...doubt, Purchase: registered });
          assert.strictEqual((yield* failureOf(registrar.register(registration))).reason, "Unreachable");
          assert.notInclude(commandsOf(yield* calls), "Purchase");
        }),
      );
      // An order that failed at once stands there as well, and a domain may be with somebody else.
      yield* Effect.forEach([standingAs(0, "Failed", true), standingAs(2, "Not in this account")], (over) =>
        Effect.gen(function* () {
          const { registrar } = yield* open({ ...nothing, GetDomainStatus: over, Purchase: registered });
          assert.strictEqual(yield* registrar.register({ ...registration, idProtection: false }), "active");
        }),
      );
    }),
  );

  it.effect("says why a domain was not registered", () =>
    Effect.gen(function* () {
      const taken = yield* open({ ...nothing, Purchase: failed("Domain name not available", " Second &amp; last ") });
      assert.deepStrictEqual(yield* failureOf(taken.registrar.register(registration)), {
        reason: "Refused",
        detail: "Domain name not available; Second & last",
      });
      const refused = yield* open({
        ...nothing,
        Purchase: ok(
          "<OrderStatus>Failed</OrderStatus><RRPCode>540</RRPCode><RRPText>Attribute value is not unique</RRPText>",
        ),
      });
      assert.deepStrictEqual(yield* failureOf(refused.registrar.register(registration)), {
        reason: "Refused",
        detail: "Attribute value is not unique",
      });
    }),
  );

  it.effect("buys what hides the registrant for as long as the domain is there", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(Date.UTC(2026, 2, 1, 12));
      const { calls, registrar } = yield* open({
        GetDomainInfo: info("Registered", "2/28/2028 6:53:00 PM"),
        GetRegLock: lockedAs("1"),
        GetWPPSInfo: privacy(false, false),
        PurchaseServices: obeyed("<OrderID>1</OrderID>"),
        EnableServices: obeyed("<ServiceStatus>Enabled</ServiceStatus>"),
      });
      assert.strictEqual(yield* registrar.register(registration), "active");
      assert.deepStrictEqual(Array.takeRight(yield* calls, 2), [
        ["PurchaseServices", { ...privacyOf, NumYears: "2", RenewName: "0", EmailNotify: "0" }],
        ["EnableServices", privacyOf],
      ]);
    }),
  );

  it.effect("keeps a domain that is registered although nothing can hide its registrant", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        ...nothing,
        Purchase: registered,
        GetWPPSInfo: privacy(false, false, "", false),
      });
      assert.strictEqual(yield* registrar.register(registration), "active");
      const silent = yield* open({
        ...nothing,
        Purchase: registered,
        GetWPPSInfo: { status: 503, body: "" },
      });
      assert.strictEqual((yield* failureOf(silent.registrar.register(registration))).reason, "Unreachable");
    }),
  );

  it.effect("transfers a domain with the contacts that it has", () =>
    Effect.gen(function* () {
      const { lastCall, registrar } = yield* open({
        ...nothing,
        TP_CreateOrder: transferred(9, "Awaiting auto verification of transfer request"),
      });
      yield* registrar.transfer(transfer);
      const asTransfer = {
        OrderType: "Autoverification",
        DomainCount: "1",
        SLD1: "example",
        TLD1: "co.uk",
        PreConfig: "0",
        Lock: "1",
        Renew: "0",
        UseCreditCard: "no",
        IncludeIDP: "1",
        UseContacts: "1",
      };
      assert.deepStrictEqual(yield* lastCall, ["TP_CreateOrder", { ...asTransfer, AuthInfo1: "a&b=c+d" }]);
      yield* registrar.transfer({ ...transfer, authCode: null, idProtection: false });
      assert.deepStrictEqual(yield* lastCall, ["TP_CreateOrder", { ...asTransfer, IncludeIDP: "0" }]);
    }),
  );

  it.effect("tells a registry with a transfer what it asks, and then the contacts as well", () =>
    Effect.gen(function* () {
      const { lastCall, registrar } = yield* open({ ...nothing, TP_CreateOrder: transferred(9, "Awaiting") });
      yield* registrar.transfer({
        ...transfer,
        name: Registrar.HostName.make("example.us"),
        fields: valuesOf({ us_nexus: "C11", us_purpose: "P3" }),
        parameters: { authinfo1: "other", Us_Nexus: "C12" },
      });
      const [, parameters] = yield* lastCall;
      assert.deepInclude(parameters, { ...inTheirRoles, UseContacts: "0", us_nexus: "C11", us_purpose: "P3" });
      assert.notProperty(parameters, "authinfo1");
      assert.notProperty(parameters, "Us_Nexus");
    }),
  );

  it.effect("says why a domain was not transferred", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        ...nothing,
        TP_CreateOrder: transferred(15, "Canceled due to domain status such as Registrar Lock"),
      });
      assert.deepStrictEqual(yield* failureOf(registrar.transfer(transfer)), {
        reason: "Refused",
        detail: "Canceled due to domain status such as Registrar Lock",
      });
    }),
  );

  it.effect("tells how far a transfer is, and orders none that is on its way", () =>
    Effect.gen(function* () {
      const steps = [
        [10, "checks"],
        [11, "consent"],
        [14, "release"],
      ] as const;
      yield* Effect.forEach(steps, ([id, step]) =>
        Effect.map(informationWith([1, id, "Told"]), ({ progress, status }) =>
          assert.deepStrictEqual([status, progress], ["pending_transfer", { step, since: null }]),
        ),
      );
      const { calls, registrar } = yield* open({ ...nothing, TP_GetDetailsByDomain: transfers([1, 14, "Told"]) });
      yield* registrar.transfer(transfer);
      assert.notInclude(commandsOf(yield* calls), "TP_CreateOrder");
    }),
  );

  it.effect("knows why the latest transfer came to nothing, and orders it again", () =>
    Effect.gen(function* () {
      const over = yield* informationWith([1, 14, "Told"], [2, 18, "Canceled, invalid code"]);
      assert.deepStrictEqual([over.status, over.reason], ["cancelled", "Canceled, invalid code"]);
      assert.strictEqual((yield* informationWith([2, 14, "Told"], [1, 18, "Canceled"])).status, "pending_transfer");
      // One that has come, and is not there any more, has left since.
      const left = yield* open({ ...nothing, TP_GetDetailsByDomain: transfers([1, 5, "Completed"]) });
      assert.strictEqual((yield* failureOf(left.registrar.find(name))).reason, "Refused");
      const again = yield* open({
        ...nothing,
        TP_GetDetailsByDomain: transfers([1, 18, "Canceled"]),
        TP_CreateOrder: transferred(9, "Awaiting"),
      });
      yield* again.registrar.transfer(transfer);
      assert.strictEqual((yield* again.lastCall)[0], "TP_CreateOrder");
    }),
  );

  it.effect("calls a transfer off once", () =>
    Effect.gen(function* () {
      const { lastCall, registrar } = yield* open({
        TP_GetDetailsByDomain: transfers([1, 18, "Canceled"], [7, 11, "Told"]),
        TP_CancelOrder: ok("<success>True</success>"),
      });
      yield* extra(registrar.recall)(name);
      assert.deepStrictEqual(yield* lastCall, ["TP_CancelOrder", { TransferOrderID: "7" }]);
      const over = yield* open({ TP_GetDetailsByDomain: transfers([7, 27, "Canceled by customer"]) });
      yield* extra(over.registrar.recall)(name);
      assert.strictEqual((yield* over.calls).length, 1);
      const none = yield* open({ TP_GetDetailsByDomain: noTransfers });
      assert.strictEqual((yield* failureOf(extra(none.registrar.recall)(name))).reason, "Refused");
      const late = yield* open({
        TP_GetDetailsByDomain: transfers([7, 14, "Told"]),
        TP_CancelOrder: ok("<success>False</success>"),
      });
      assert.strictEqual((yield* failureOf(extra(late.registrar.recall)(name))).reason, "Refused");
    }),
  );

  it.effect("renews a domain once, and first what hides its registrant", () =>
    Effect.gen(function* () {
      const before = yield* open({
        GetDomainInfo: info("Registered"),
        GetWPPSInfo: hidden,
        RenewServices: obeyed("<OrderID>1</OrderID>"),
        Extend: renewed,
      });
      yield* before.registrar.renew({ name, years: 2, expiresOn, premium: null });
      assert.deepStrictEqual(Array.drop(yield* before.calls, 2), [
        ["RenewServices", { ...privacyOf, NumYears: "2" }],
        ["Extend", { ...inParts, NumYears: "2" }],
      ]);
      const after = yield* open({ GetDomainInfo: info("Registered", "3/1/2029 6:53:00 AM") });
      yield* after.registrar.renew({ name, years: 2, expiresOn, premium: null });
      assert.strictEqual((yield* after.calls).length, 1);
    }),
  );

  it.effect("renews a domain whose registrant is shown, or hidden for long enough, or cannot stay hidden", () =>
    Effect.gen(function* () {
      const renewedWith = Effect.fnUntraced(function* (answers: Readonly<Record<string, Reply>>) {
        const { calls, registrar } = yield* open({ GetDomainInfo: info("Registered"), Extend: renewed, ...answers });
        yield* registrar.renew({ name, years: 1, expiresOn, premium: dollars("45.50") });
        assert.deepStrictEqual(Array.takeRight(yield* calls, 1), [
          ["Extend", { ...inParts, NumYears: "1", CustomerSuppliedPrice: "45.5" }],
        ]);
        return Array.contains(commandsOf(yield* calls), "RenewServices");
      });
      assert.isFalse(yield* renewedWith({ GetWPPSInfo: privacy(false, false) }));
      assert.isFalse(yield* renewedWith({ GetWPPSInfo: privacy(true, true, "Mar 1, 2028") }));
      assert.isTrue(yield* renewedWith({ GetWPPSInfo: hidden, RenewServices: failed("No money") }));
      assert.isFalse(yield* renewedWith({ GetWPPSInfo: failed("Not below this extension") }));
    }),
  );

  it.effect("renews an expired domain with the command for those", () =>
    Effect.gen(function* () {
      const { lastCall, registrar } = yield* open({
        GetDomainInfo: info("Expired"),
        GetWPPSInfo: privacy(false, false),
        UpdateExpiredDomains: reactivated("True"),
      });
      const renewal = { name, years: 1, expiresOn, premium: null };
      yield* registrar.renew(renewal);
      assert.deepStrictEqual(yield* lastCall, ["UpdateExpiredDomains", { DomainName: name, NumYears: "1" }]);
      assert.strictEqual(
        (yield* failureOf(registrar.renew({ ...renewal, premium: dollars("45.50") }))).reason,
        "Refused",
      );
      const late = yield* open({
        GetDomainInfo: info("RGP"),
        GetWPPSInfo: privacy(false, false),
        UpdateExpiredDomains: reactivated("False"),
      });
      assert.strictEqual((yield* failureOf(late.registrar.renew(renewal))).reason, "Refused");
    }),
  );

  it.effect("tells what it knows of a domain, on the day that the registry counts", () =>
    Effect.gen(function* () {
      const known = { expiresOn, nameservers: registration.nameservers };
      const active = yield* open({ GetDomainInfo: info("Registered"), GetRegLock: lockedAs("1") });
      assert.deepStrictEqual(yield* active.registrar.find(name), { ...known, status: "active", isLocked: true });
      const expired = yield* open({ GetDomainInfo: info("RGP"), GetRegLock: failed("Not lockable") });
      assert.deepStrictEqual(yield* expired.registrar.find(name), { ...known, status: "expired", isLocked: null });
      const small = yield* open({
        GetDomainInfo: ok(
          "<getdomaininfo><status><expiration>3/1/2027</expiration><registrationstatus>Expired</registrationstatus></status></getdomaininfo>",
        ),
        GetRegLock: lockedAs("0"),
      });
      assert.deepInclude(yield* small.registrar.find(name), { expiresOn, status: "expired" });
      const undated = yield* open({ GetDomainInfo: info("Registered", ""), GetRegLock: lockedAs("0") });
      assert.deepStrictEqual(yield* undated.registrar.find(name), {
        ...known,
        expiresOn: null,
        status: "active",
        isLocked: false,
      });
    }),
  );

  it.effect("does not know the domains of others, nor those of which Enom only keeps the records", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open(nothing);
      assert.deepStrictEqual(yield* failureOf(registrar.find(name)), {
        reason: "Refused",
        detail: "Domain name not found",
      });
      const hosted = yield* open({ ...nothing, GetDomainInfo: info("Hosted") });
      assert.strictEqual((yield* failureOf(hosted.registrar.find(name))).reason, "Refused");
    }),
  );

  it.effect("changes name servers and the lock, and has the code mailed", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({
        ModifyNS: obeyed(),
        SetRegLock: ok("<RegistrarLock>x</RegistrarLock><RRPCodeSR>200</RRPCodeSR>"),
        SynchAuthInfo: ok("<InfoSynched>True</InfoSynched><EPPEmailMessage>Email has been sent.</EPPEmailMessage>"),
      });
      yield* registrar.setNameservers(name, []);
      yield* registrar.setLock(name, true);
      yield* registrar.setLock(name, false);
      assert.isNull(yield* extra(registrar.authCode)(name));
      assert.deepStrictEqual(yield* calls, [
        ["ModifyNS", { ...inParts, UseDNS: "default" }],
        ["SetRegLock", { ...inParts, UnlockRegistrar: "0" }],
        ["SetRegLock", { ...inParts, UnlockRegistrar: "1" }],
        ["SynchAuthInfo", { ...inParts, EmailEPP: "True", RunSynchAutoInfo: "True" }],
      ]);
    }),
  );

  it.effect("tells the contacts in each role, and those of the account where there are none", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        GetContacts: ok(
          `<GetContacts>${told("Registrant", { ...contact, OrganizationName: "A &amp; B &lt;&quot;C&quot;&gt;" })}${told("Tech", technician)}<Admin>None</Admin>
           ${told("AuxBilling", { ContactMatch: "NotCollected" })}${told("Billing", contact)}</GetContacts>`,
        ),
      });
      const { admin, billing, registrant, tech } = yield* extra(registrar.contacts).get(name);
      assert.deepStrictEqual(registrant, { ...ada, organization: `A & B <"C">` });
      assert.deepStrictEqual(tech, grace);
      assert.deepStrictEqual([admin, billing], [ada, ada]);
      const silent = yield* open({ GetContacts: ok("<GetContacts />") });
      assert.strictEqual((yield* failureOf(extra(silent.registrar.contacts).get(name))).reason, "Unreachable");
    }),
  );

  it.effect("changes all contacts together, and refuses the lock after it if that is wanted", () =>
    Effect.gen(function* () {
      const { lastCall, registrar } = yield* open({ Contacts: obeyed() });
      yield* extra(registrar.contacts).set(name, registration.contacts, noAnswers, false);
      assert.deepStrictEqual(yield* lastCall, ["Contacts", { ...inParts, ...inTheirRoles }]);
      const american = Registrar.HostName.make("example.us");
      const fields = valuesOf({ us_nexus: "C12", us_purpose: "P3" });
      yield* extra(registrar.contacts).set(american, registration.contacts, { ...noAnswers, fields }, true);
      assert.deepStrictEqual(yield* lastCall, [
        "Contacts",
        { SLD: "example", TLD: "us", us_nexus: "C12", us_purpose: "P3", IRTPOptOut: "True", ...inTheirRoles },
      ]);
    }),
  );

  it.effect("tells the records, and in a line those that it does not know", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        GetDNS: delegated(true),
        GetHosts: zone(
          hostOf("@", "A", "192.0.2.1"),
          hostOf("@", "MX", "mx.example.net.", "20"),
          hostOf("note", "TXT", 'a "b" <c> & d'),
          hostOf("shop", "CNAME", "www"),
          hostOf("old", "URL", "https://example.org/a?b=c&d"),
          hostOf("unsure", "CNAME", "www.example.net"),
          hostOf("@", "MXE", "192.0.2.9"),
        ),
      });
      assert.deepStrictEqual(yield* extra(registrar.records).get(name), {
        isServed: true,
        records: [
          web,
          mail,
          note,
          Registrar.ZoneRecord.make({
            _tag: "CNAME",
            host: "shop",
            ttl: 3600,
            target: Registrar.HostName.make("www.example.co.uk"),
          }),
          Registrar.ZoneRecord.make({
            _tag: "Redirect",
            host: "old",
            ttl: 3600,
            url: new URL("https://example.org/a?b=c&d"),
            isPermanent: false,
          }),
        ],
        others: ["unsure CNAME www.example.net", "@ MXE 192.0.2.9"],
      });
    }),
  );

  it.effect("has no records or forwards of a domain that is served elsewhere", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({ GetDNS: delegated(false) });
      assert.deepStrictEqual(yield* extra(registrar.records).get(name), { isServed: false, records: null, others: [] });
      assert.deepStrictEqual(yield* extra(registrar.forwards).get(name), { isServed: false, forwards: null });
      assert.strictEqual((yield* failureOf(extra(registrar.records).set(name, [web]))).reason, "Refused");
      assert.strictEqual((yield* failureOf(extra(registrar.forwards).set(name, [toAda]))).reason, "Refused");
      yield* extra(registrar.forwards).set(name, []);
    }),
  );

  it.effect("replaces the records, sends back those that it does not know, and has mail go where they say", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({
        GetDNS: delegated(true),
        GetHosts: zone(hostOf("old", "A", "192.0.2.7"), hostOf("unsure", "CNAME", "www.example.net")),
        SetHosts: obeyed(),
        ServiceSelect: mailOf("1054"),
      });
      yield* extra(registrar.records).set(name, [web, mail, note]);
      assert.deepStrictEqual(Array.drop(yield* calls, 2), [
        [
          "SetHosts",
          {
            ...inParts,
            ...numbered(
              asWeb,
              asMail,
              { HostName: "note", RecordType: "TXT", Address: 'a "b" <c> & d' },
              { HostName: "unsure", RecordType: "CNAME", Address: "www.example.net" },
            ),
          },
        ],
        ["ServiceSelect", { ...inParts, Service: "EmailSet" }],
      ]);
      const unled = yield* open({
        GetDNS: delegated(true),
        GetHosts: zone(hostOf("@", "MX", "mx.example.net.", "20")),
        ServiceSelect: mailOf("1048"),
      });
      // The played service does not change, so the confirmation that is wanted does not come.
      assert.strictEqual((yield* failureOf(extra(unled.registrar.records).set(name, [mail]))).reason, "Refused");
      assert.deepStrictEqual(yield* unled.lastCall, [
        "ServiceSelect",
        { ...inParts, Service: "EmailSet", NewOptionID: "1054", Update: "True" },
      ]);
    }),
  );

  it.effect("leads on in the one way that it has, for good or not", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({
        GetDNS: delegated(true),
        GetHosts: zone(hostOf("old", "URL", "https://example.org/")),
      });
      yield* Effect.forEach([true, false], (isPermanent) =>
        extra(registrar.records).set(name, [
          Registrar.ZoneRecord.make({
            _tag: "Redirect",
            host: "old",
            ttl: 3600,
            url: new URL("https://example.org/"),
            isPermanent,
          }),
        ]),
      );
      assert.notInclude(commandsOf(yield* calls), "SetHosts");
    }),
  );

  it.effect("leaves records alone that are there already, in any order", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({
        GetDNS: delegated(true),
        GetHosts: zone(hostOf("note", "TXT", 'a "b" <c> & d'), hostOf("@", "A", "192.0.2.1")),
      });
      yield* extra(registrar.records).set(name, [web, note]);
      assert.deepStrictEqual(commandsOf(yield* calls), ["GetDNS", "GetHosts"]);
    }),
  );

  it.effect("changes no records that it cannot read, tell or keep", () =>
    Effect.gen(function* () {
      const odd = yield* open({ GetDNS: delegated(true), GetHosts: zone("<host><name>@</name></host>") });
      assert.strictEqual((yield* failureOf(extra(odd.registrar.records).set(name, [web]))).reason, "Unreachable");
      const { calls, registrar } = yield* open({ GetDNS: delegated(true), GetHosts: zone() });
      const { set } = extra(registrar.records);
      const delegation = Registrar.ZoneRecord.make({
        _tag: "NS",
        host: "sub",
        ttl: 3600,
        target: Registrar.HostName.make("ns1.example.org"),
      });
      assert.strictEqual((yield* failureOf(set(name, [delegation]))).reason, "Unsupported");
      const many = Array.makeBy(51, (index) => ({ ...web, host: `h${index}` }));
      assert.strictEqual((yield* failureOf(set(name, many))).reason, "Refused");
      assert.notInclude(commandsOf(yield* calls), "SetHosts");
    }),
  );

  it.effect("tells the forwards that are on", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        GetDNS: delegated(true),
        GetForwarding: forwarding(
          ["info", "ada@example.org", 0],
          ["off", "ada@example.org", 1],
          ["odd", "no address", 0],
        ),
      });
      assert.deepStrictEqual(yield* extra(registrar.forwards).get(name), { isServed: true, forwards: [toAda] });
    }),
  );

  it.effect("replaces the forwards, once nothing else looks after the mail", () =>
    Effect.gen(function* () {
      const answers = {
        GetDNS: delegated(true),
        GetHosts: zone(hostOf("@", "A", "192.0.2.1")),
        GetForwarding: forwarding(["info", "ada@example.org", 0]),
        ServiceSelect: mailOf("1051"),
        Forwarding: obeyed("<MailCount>2</MailCount>"),
      };
      const { calls, lastCall, registrar } = yield* open(answers);
      yield* extra(registrar.forwards).set(name, [toAda, toGrace]);
      assert.deepStrictEqual(yield* lastCall, [
        "Forwarding",
        {
          ...inParts,
          ...numbered(
            { Address: "info", ForwardTo: "ada@example.org" },
            { Address: "sales", ForwardTo: "grace@example.net" },
          ),
        },
      ]);
      const count = (yield* calls).length;
      yield* extra(registrar.forwards).set(name, [toAda]);
      assert.notInclude(commandsOf(Array.drop(yield* calls, count)), "Forwarding");

      const refusals = [
        { Forwarding: obeyed("<MailCount>1</MailCount>") },
        { GetHosts: zone(hostOf("@", "MX", "mx.example.net.")) },
        { ServiceSelect: mailOf("1106") },
      ];
      yield* Effect.forEach(refusals, (refusal) =>
        Effect.gen(function* () {
          const other = yield* open({ ...answers, ...refusal });
          const { reason } = yield* failureOf(extra(other.registrar.forwards).set(name, [toAda, toGrace]));
          assert.strictEqual(reason, "Refused");
        }),
      );
      const everything = Registrar.Forward.make({ mailbox: "*", target: ada.email });
      assert.strictEqual((yield* failureOf(extra(registrar.forwards).set(name, [everything]))).reason, "Unsupported");
    }),
  );

  it.effect("removes the last forwards one by one", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({
        GetDNS: delegated(true),
        GetHosts: zone(),
        GetForwarding: forwarding(["info", "ada@example.org", 0], ["off", "grace@example.net", 1]),
        SetPOPForwarding: ok("<success>1</success>"),
      });
      yield* extra(registrar.forwards).set(name, []);
      const removal = { ...inParts, EMail: name, Enable: "0" };
      assert.deepStrictEqual(Array.takeRight(yield* calls, 2), [
        ["SetPOPForwarding", { ...removal, UserName: "info", ForwardTo: "ada@example.org" }],
        ["SetPOPForwarding", { ...removal, UserName: "off", ForwardTo: "grace@example.net" }],
      ]);
    }),
  );

  it.effect("hides the registrant, and shows them", () =>
    Effect.gen(function* () {
      const shown = yield* open({ GetWPPSInfo: privacy(true, false), EnableServices: obeyed() });
      yield* extra(shown.registrar.idProtection)(name, false);
      assert.strictEqual((yield* shown.calls).length, 1);
      yield* extra(shown.registrar.idProtection)(name, true);
      assert.deepStrictEqual(yield* shown.lastCall, ["EnableServices", privacyOf]);

      const on = yield* open({ GetWPPSInfo: hidden, DisableServices: obeyed() });
      yield* extra(on.registrar.idProtection)(name, true);
      assert.strictEqual((yield* on.calls).length, 1);
      yield* extra(on.registrar.idProtection)(name, false);
      assert.deepStrictEqual(yield* on.lastCall, ["DisableServices", privacyOf]);

      const never = yield* open({ GetWPPSInfo: privacy(false, false, "", false) });
      assert.strictEqual((yield* failureOf(extra(never.registrar.idProtection)(name, true))).reason, "Refused");
      const unwilling = yield* open({ GetWPPSInfo: privacy(true, false), EnableServices: failed("Not now") });
      assert.strictEqual((yield* failureOf(extra(unwilling.registrar.idProtection)(name, true))).detail, "Not now");
    }),
  );

  it.effect("registers a name server below a domain, and changes its address once", () =>
    Effect.gen(function* () {
      const IP = "192.0.2.53";
      const put = (reply: Reply) =>
        Effect.gen(function* () {
          const { calls, registrar } = yield* open({
            CheckNSStatus: reply,
            RegisterNameServer: hostDone,
            UpdateNameServer: hostDone,
          });
          yield* extra(registrar.hosts).put(name, host(Registrar.Ipv4.make(IP)));
          return Array.drop(yield* calls, 1);
        });
      assert.deepStrictEqual(yield* put(noHost), [["RegisterNameServer", { Add: "true", NSName: nameserver, IP }]]);
      assert.deepStrictEqual(yield* put(hostTold("192.0.2.1")), [
        ["UpdateNameServer", { NS: nameserver, OldIP: "192.0.2.1", NewIP: IP }],
      ]);
      assert.isEmpty(yield* put(hostTold(IP)));
    }),
  );

  it.effect("takes one IPv4 address for a name server, and has no list of them", () =>
    Effect.gen(function* () {
      const { calls, registrar } = yield* open({});
      const wanted = [
        host(Registrar.Ipv6.make("2001:db8::53")),
        host(Registrar.Ipv4.make("192.0.2.53"), Registrar.Ipv4.make("192.0.2.54")),
      ];
      yield* Effect.forEach(wanted, (one) =>
        Effect.map(failureOf(extra(registrar.hosts).put(name, one)), ({ reason }) =>
          assert.strictEqual(reason, "Unsupported"),
        ),
      );
      assert.isNull(yield* extra(registrar.hosts).list(name));
      assert.isEmpty(yield* calls);
    }),
  );

  it.effect("removes a name server, and is content if there is none", () =>
    Effect.gen(function* () {
      const there = yield* open({ DeleteNameServer: hostDone });
      yield* extra(there.registrar.hosts).remove(name, nameserver);
      assert.deepStrictEqual(yield* there.calls, [["DeleteNameServer", { NS: nameserver }]]);
      const used = failed("Name server is in use");
      const gone = yield* open({ DeleteNameServer: used, GetDomainInfo: info("Registered"), CheckNSStatus: noHost });
      yield* extra(gone.registrar.hosts).remove(name, nameserver);
      const busy = { DeleteNameServer: used, GetDomainInfo: info("Registered"), CheckNSStatus: hostTold("192.0.2.1") };
      yield* Effect.forEach([busy, { ...busy, GetDomainInfo: unknown }], (answers) =>
        Effect.gen(function* () {
          const { registrar } = yield* open(answers);
          assert.strictEqual((yield* failureOf(extra(registrar.hosts).remove(name, nameserver))).reason, "Refused");
        }),
      );
    }),
  );

  it.effect("tells the keys with which a domain is signed, and adds and removes them", () =>
    Effect.gen(function* () {
      const asTold = `<KeyData><algorithm>13</algorithm><digest>${String.toLowerCase(key.digest)}</digest><digesttype>2</digesttype><keytag>2371</keytag></KeyData>`;
      const { calls, registrar } = yield* open({
        GetDnsSec: keysOf(asTold),
        AddDnsSec: obeyed(),
        DeleteDnsSec: obeyed(),
      });
      const signing = extra(registrar.signing);
      assert.deepStrictEqual(yield* signing.list(name), [key]);
      yield* signing.add(name, key);
      yield* signing.remove(name, key);
      assert.deepStrictEqual(Array.drop(yield* calls, 1), [
        ["AddDnsSec", { ...inParts, ...asKey }],
        ["DeleteDnsSec", { ...inParts, ...asKey }],
      ]);
      const unsigned = yield* open({ GetDnsSec: keysOf() });
      assert.isEmpty(yield* extra(unsigned.registrar.signing).list(name));
      const odd = yield* open({ GetDnsSec: keysOf("<KeyData><keytag>x</keytag></KeyData>") });
      assert.strictEqual((yield* failureOf(extra(odd.registrar.signing).list(name))).reason, "Unreachable");
    }),
  );

  it.effect("tells which domains the account has, also those that were not renewed in time", () =>
    Effect.gen(function* () {
      const owned = pipe(
        ["example", "not a name"],
        Array.map(
          (label) =>
            `<domain><DomainNameID>1</DomainNameID><sld>${label}</sld><tld>com</tld><expiration-date>3/1/2027</expiration-date></domain>`,
        ),
        Array.join(""),
      );
      const { calls, registrar } = yield* open({
        GetDomains: ok(
          `<GetDomains><TotalDomainCount>101</TotalDomainCount><domain-list>${owned}</domain-list></GetDomains>`,
        ),
        GetExpiredDomains: ok(
          "<DomainDetail><DomainName>late.net</DomainName><status>Expired</status><expiration-date /><lockstatus>Locked</lockstatus></DomainDetail><domaincount>1</domaincount>",
        ),
      });
      assert.deepStrictEqual(yield* extra(registrar.inventory), [
        { name: Registrar.HostName.make("example.com"), expiresOn, isLocked: null },
        { name: Registrar.HostName.make("late.net"), expiresOn: null, isLocked: null },
      ]);
      assert.deepStrictEqual(yield* calls, [
        ["GetDomains", { Tab: "IOwn", Display: "100", Start: "1" }],
        ["GetDomains", { Tab: "IOwn", Display: "100", Start: "101" }],
        ["GetExpiredDomains", {}],
      ]);
    }),
  );

  it.effect("tells what is left of what was paid in", () =>
    Effect.gen(function* () {
      const { registrar } = yield* open({
        GetBalance: ok(
          "<Reseller>1</Reseller><Balance>13,000.00</Balance><AvailableBalance>12,345.67</AvailableBalance>",
        ),
      });
      assert.deepStrictEqual(yield* extra(registrar.balance), dollars("12345.67"));
      const odd = yield* open({ GetBalance: ok("<AvailableBalance>plenty</AvailableBalance>") });
      assert.strictEqual((yield* failureOf(extra(odd.registrar.balance))).reason, "Unreachable");
    }),
  );

  it.effect("tells errors that may pass from those that stay", () =>
    Effect.gen(function* () {
      const reasonOf = (reply: Reply) => Effect.map(failureIn(reply), Struct.get("reason"));
      assert.strictEqual(yield* reasonOf({ status: 503, body: "Service Unavailable" }), "Unreachable");
      assert.strictEqual(yield* reasonOf({ body: "<html>Are you a robot?</html>" }), "Unreachable");
      assert.strictEqual(yield* reasonOf({ body: "<interface-response />" }), "Unreachable");
      assert.strictEqual(yield* reasonOf(ok("<RRPCode>421</RRPCode><RRPText>Try later</RRPText>")), "Unreachable");
      assert.strictEqual(yield* reasonOf(answered("<RRPCode>521</RRPCode>", ["Too many sessions"])), "Unreachable");
      assert.deepStrictEqual(yield* failureIn(failed("Bad User name or Password")), {
        reason: "Refused",
        detail: "Bad User name or Password",
      });
    }),
  );

  it.effect("refuses settings that are incomplete", () =>
    Effect.gen(function* () {
      const { detail, reason } = yield* failureOf(open({}, { account: "" }));
      assert.strictEqual(reason, "Refused");
      assert.notInclude(detail, token);
    }),
  );
});
