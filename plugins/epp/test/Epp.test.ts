import { assert, layer } from "@effect/vitest";
import { Domain, Registrar } from "@nmnmcc/wsctl/plugin";
import { database, failureOf, open, problemsOf, Registrars } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect, Option, Record, Redacted, String } from "effect";

import plugin from "../src/index.ts";
import { epp } from "../src/Registry.ts";
import {
  framed,
  greeting,
  type Nature,
  password,
  registry,
  response,
  rgp,
  secDNS,
  shown,
  them,
  us,
} from "./registry.ts";

const { ada, dollars, everyRole, expiresOn, extra, grace, name, placed, registration, transfer } = Registrars;

const settings = {
  host: "epp.example.net",
  port: 700,
  user: us,
  password,
  registrarId: "",
  nameservers: "objects",
  addresses: "loc",
  admin: true,
  tech: true,
  billing: false,
  hasCertificate: false,
  hasAuthority: false,
  test: false,
};

const host = (text: string) => Registrar.HostName.make(text);
const four = (text: string) => Registrar.Ipv4.make(text);
const six = (text: string) => Registrar.Ipv6.make(text);
const [ns1, ns2, ns3] = [host("ns1.example.net"), host("ns2.example.net"), host("ns3.example.net")];
const below = host(`ns1.${name}`);

/** The registry, and wsctl as a registrar there. */
const opened = Effect.fnUntraced(function* (
  nature: Nature = {},
  changed: Partial<typeof settings> & Readonly<Record<string, unknown>> = {},
) {
  const played = yield* registry(nature);
  const { opened: registrar } = yield* open(epp, { ...settings, ...changed }, undefined, undefined, played.wires);
  /** The documents that were sent with a command, without the prefixes of their elements. */
  const sent = (command: string) =>
    Effect.map(played.asked, (all) =>
      Array.map(
        Array.filter(all, (one) => one.command === command),
        ({ extension, verb }) => `${shown(verb)}${Option.match(extension, { onNone: () => "", onSome: shown })}`,
      ),
    );
  return { ...played, registrar, sent };
});

const refused = (detail: string) => ({ reason: "Refused" as const, detail });
const unreachable = (detail: string) => ({ reason: "Unreachable" as const, detail });
const undocumented = unreachable(
  "The API did not answer as it is documented to. Check whether the version of the system is one that wsctl supports.",
);

const contact = { owner: us, parts: "" };

/** Something in the form of PEM, which is none. */
const block = (kind: string) => `-----BEGIN ${kind}-----\nmade up\n-----END ${kind}-----`;

/** Answers in this way whoever wants to be let in. */
const atLogin = (answer: string): Nature => ({ says: (command) => (command === "login" ? framed(answer) : null) });

layer(database())("EPP", (it) => {
  it("loads", () => {
    assert.deepStrictEqual(problemsOf(plugin), []);
  });

  it.effect("logs in with what both sides know, and leaves", () =>
    Effect.gen(function* () {
      const { asked, listeners, registrar, sent } = yield* opened({
        domains: { [name]: {} },
        extensions: ["urn:example:params:xml:ns:trade-1.0", secDNS],
        password,
      });
      yield* registrar.find(name);
      assert.deepStrictEqual(yield* listeners, [
        { hostname: "epp.example.net", port: 700, identity: null, authority: null },
      ]);
      assert.deepStrictEqual(
        Array.map(yield* asked, ({ command }) => command),
        ["login", "info domain", "logout"],
      );
      assert.deepStrictEqual(yield* sent("login"), [
        `<login><clID>ClientX</clID><pw>a&lt;b&amp;c&gt;"d'</pw><options><version>1.0</version><lang>en</lang></options><svcs><objURI>urn:ietf:params:xml:ns:domain-1.0</objURI><objURI>urn:ietf:params:xml:ns:contact-1.0</objURI><objURI>urn:ietf:params:xml:ns:host-1.0</objURI><svcExtension><extURI>${secDNS}</extURI></svcExtension></svcs></login>`,
      ]);
      const transactions = Array.map(yield* asked, ({ transaction }) => transaction);
      assert.lengthOf(Array.dedupe(transactions), 3);
    }),
  );

  it.effect("shows a certificate, and trusts an authority, if the settings say so", () =>
    Effect.gen(function* () {
      const nature = { domains: { [name]: {} } };
      const identified = {
        hasCertificate: true,
        certificate: `${block("PRIVATE KEY")}\n${block("CERTIFICATE")}\n`,
        hasAuthority: true,
        authority: block("CERTIFICATE"),
      };
      const { listeners, registrar } = yield* opened(nature, identified);
      yield* registrar.find(name);
      const [listener] = yield* listeners;
      assert.strictEqual(listener?.identity?.certificate, block("CERTIFICATE"));
      assert.strictEqual(
        Option.getOrNull(Option.map(Option.fromNullishOr(listener?.identity?.key), Redacted.value)),
        block("PRIVATE KEY"),
      );
      assert.strictEqual(listener?.authority, block("CERTIFICATE"));
      assert.deepStrictEqual(
        yield* failureOf(opened(nature, { ...identified, certificate: block("CERTIFICATE") })),
        refused("The settings lack a certificate with its private key, both in PEM."),
      );
      assert.deepStrictEqual(
        yield* failureOf(opened(nature, { hasAuthority: true })),
        refused("The settings lack the certificate of the authority of the registry."),
      );
    }),
  );

  it.effect("asks for many names in few questions, and what the special ones cost", () =>
    Effect.gen(function* () {
      const free = Array.map(Array.range(1, 11), (number) => host(`free${number}.example`));
      const special = host("gold.example");
      const { commands, registrar } = yield* opened({
        domains: { [name]: { owner: them } },
        premium: { [special]: "1000.50" },
      });
      assert.deepStrictEqual(yield* registrar.check([name, special, ...free]), [
        { name, isAvailable: false, premium: null },
        {
          name: special,
          isAvailable: true,
          premium: { register: dollars("1000.50"), renew: dollars("1000.50") },
        },
        ...Array.map(free, (one) => ({ name: one, isAvailable: true, premium: null })),
      ]);
      assert.deepStrictEqual(yield* commands, ["check domain", "check domain"]);

      const silent = yield* opened({ premium: { [special]: "1000.50" }, extensions: [] });
      assert.deepStrictEqual(yield* silent.registrar.check([special]), [
        { name: special, isAvailable: false, premium: null },
      ]);
    }),
  );

  it.effect("registers a domain with its people and its name servers, each of them once", () =>
    Effect.gen(function* () {
      const { commands, registrar, sent, state } = yield* opened({ hosts: { [ns1]: [] } });
      assert.strictEqual(yield* registrar.register(registration), "active");
      assert.deepStrictEqual(yield* commands, [
        "info domain",
        "check host",
        "create host",
        "create contact",
        "create contact",
        "create domain",
      ]);
      const { contacts } = yield* state;
      const [one, two] = Record.keys(contacts);
      assert.strictEqual(
        contacts[one ?? ""]?.parts,
        `<postalInfo type="loc"><name>Ada Lovelace</name><org>Analytical Engines Ltd</org><addr><street>12 St James's Square</street><city>London</city><pc>SW1Y 4JH</pc><cc>GB</cc></addr></postalInfo><voice>+44.2071234567</voice><email>ada@example.org</email>`,
      );
      assert.match(one ?? "", /^W[0-9A-F]{15}$/);
      const [document] = yield* sent("create domain");
      assert.match(
        document ?? "",
        new RegExp(
          `^<create><create><name>${name}</name><period unit="y">2</period><ns><hostObj>${ns1}</hostObj><hostObj>${ns2}</hostObj></ns><registrant>${one}</registrant><contact type="admin">${one}</contact><contact type="tech">${two}</contact><authInfo><pw>[a-z]{6}[A-Z]{5}-[2-9]{4}</pw></authInfo></create></create>$`,
        ),
      );

      // Asked once more, it is there, and another one is for the same people.
      assert.strictEqual(yield* registrar.register(registration), "active");
      assert.deepStrictEqual(yield* commands, ["info domain"]);
      yield* registrar.register({ ...registration, name: host("other.example") });
      assert.lengthOf(Record.keys((yield* state).contacts), 2);

      assert.deepStrictEqual(yield* registrar.find(name), {
        status: "active",
        expiresOn: Domain.CalendarDate.make("2029-01-01"),
        nameservers: [ns1, ns2],
        isLocked: false,
      });
    }),
  );

  it.effect("finds what it had ordered when the answer got lost", () =>
    Effect.gen(function* () {
      for (const command of ["create contact", "create host", "create domain"]) {
        const { asked, registrar, sent, state } = yield* opened({ loses: [command] });
        const broken = unreachable("The answer broke off.");
        assert.deepStrictEqual(yield* failureOf(registrar.register(registration)), broken);
        assert.strictEqual(yield* registrar.register(registration), "active");
        assert.lengthOf(Record.keys((yield* state).contacts), 2);
        assert.lengthOf(yield* sent("create domain"), 1);
        assert.isAbove((yield* asked).length, 0);
      }
    }),
  );

  it.effect("waits for a registry that takes its time, and notices when that comes to nothing", () =>
    Effect.gen(function* () {
      const { commands, registrar } = yield* opened({ isSlow: true });
      assert.strictEqual(yield* registrar.register(registration), "pending_registration");
      yield* commands;
      yield* registrar.register(registration);
      assert.deepStrictEqual(yield* commands, ["info domain"]);
      assert.strictEqual((yield* registrar.find(name)).status, "pending_registration");

      const other = yield* registrar.find(host("denied.example"));
      assert.deepStrictEqual([other.status, other.reason], ["cancelled", "The registry has no such domain."]);
    }),
  );

  it.effect("says in the words of the registry what it refuses", () =>
    Effect.gen(function* () {
      const { registrar } = yield* opened({ domains: { [name]: { owner: them } } });
      assert.deepStrictEqual(yield* failureOf(registrar.register(registration)), refused("Object exists (2302)"));
      assert.deepStrictEqual(
        yield* failureOf(registrar.setLock(name, true)),
        refused("Another registrar has the domain."),
      );
      assert.deepStrictEqual(
        yield* failureOf(registrar.setLock(host("nobody.example"), true)),
        refused("The registry has no such domain."),
      );
    }),
  );

  it.effect("pays no more for a name than was accepted", () =>
    Effect.gen(function* () {
      const nature = { premium: { [name]: "1000.50" } };
      const { registrar, sent } = yield* opened(nature);
      const notSold = refused("The registry does not sell the name at this price.");
      const at = (premium: Registrar.Cost | null) => registrar.register({ ...registration, years: 1, premium });
      assert.strictEqual((yield* failureOf(at(null))).detail, "Parameter value policy error (2306)");
      assert.deepStrictEqual(yield* failureOf(at(dollars("1000.49"))), notSold);
      assert.deepStrictEqual(
        yield* failureOf(at({ ...dollars("1000.50"), currency: Domain.CurrencyCode.make("EUR") })),
        notSold,
      );
      assert.strictEqual(yield* at(dollars("1200")), "active");
      assert.include(
        (yield* sent("create domain"))[1] ?? "",
        "<extension><create><currency>USD</currency><fee>1000.5</fee></create></extension>",
      );
      const silent = yield* opened({ ...nature, extensions: [] });
      assert.deepStrictEqual(
        yield* failureOf(silent.registrar.register({ ...registration, premium: dollars("1200") })),
        refused("The registry does not say what the name costs."),
      );
    }),
  );

  it.effect("writes people as the registry wants them, whatever their names are", () =>
    Effect.gen(function* () {
      const people = {
        strange: placed({ ...ada, givenName: `</contact:name><b>&`, familyName: "", organization: `"R & D" <'1'>` }),
        german: placed({ ...ada, givenName: "Jörg", familyName: "Groß-Łoś", organization: "Æther ‘GmbH’" }),
        chinese: placed({
          ...ada,
          givenName: "小明",
          familyName: "王",
          organization: "",
          address: { ...ada.address, lines: ["长安街 1 号"] },
        }),
      };
      const partsOf = Effect.fnUntraced(function* (person: typeof ada, addresses: string) {
        const { registrar, state } = yield* opened({}, { addresses });
        yield* registrar.register({ ...registration, contacts: everyRole(person) });
        const all = Record.values((yield* state).contacts);
        assert.lengthOf(all, 1);
        return Array.join(
          Array.map(all, ({ parts }) => parts),
          "",
        );
      });
      const strange = yield* partsOf(people.strange, "loc");
      assert.include(strange, `<name>&lt;/contact:name&gt;&lt;b&gt;&amp;</name><org>"R &amp; D" &lt;'1'&gt;</org>`);
      assert.include(
        yield* partsOf(people.german, "int"),
        `<postalInfo type="int"><name>Jorg Gross-Los</name><org>AEther 'GmbH'</org>`,
      );
      const both = yield* partsOf(people.german, "both");
      assert.include(both, `type="int"><name>Jorg Gross-Los</name>`);
      assert.include(both, `type="loc"><name>Jörg Groß-Łoś</name>`);
      assert.include(yield* partsOf(people.chinese, "loc"), "<name>王小明</name>");
      const { asked, registrar } = yield* opened({}, { addresses: "int" });
      assert.strictEqual(
        (yield* failureOf(registrar.register({ ...registration, contacts: everyRole(people.chinese) }))).reason,
        "Refused",
      );
      assert.notInclude(
        Array.map(yield* asked, ({ command }) => command),
        "create domain",
      );
    }),
  );

  it.effect("takes no contact of somebody else for one of its own", () =>
    Effect.gen(function* () {
      const { registrar, state } = yield* opened();
      yield* registrar.register(registration);
      const taken = Record.map((yield* state).contacts, (one) => ({ ...one, owner: them }));
      const other = yield* opened({ contacts: taken });
      const { detail, reason } = yield* failureOf(other.registrar.register(registration));
      assert.strictEqual(reason, "Refused");
      assert.match(detail, /^The contact W[0-9A-F]{15} belongs to another registrar\.$/);
    }),
  );

  it.effect("does without the objects that a registry does not have", () =>
    Effect.gen(function* () {
      const objects = ["urn:ietf:params:xml:ns:domain-1.0"];
      const { commands, registrar } = yield* opened({ objects, extensions: [] }, { nameservers: "attributes" });
      yield* registrar.register(registration);
      assert.deepStrictEqual(yield* commands, ["info domain", "create domain"]);
      assert.deepStrictEqual((yield* registrar.find(name)).nameservers, [ns1, ns2]);
      const { contacts, restore, signing } = registrar;
      assert.deepStrictEqual(yield* failureOf(extra(contacts).get(name)), refused("The registry has no contacts."));
      assert.deepStrictEqual(
        yield* failureOf(extra(signing).list(name)),
        refused("The registry takes no keys of domains over EPP."),
      );
      yield* extra(restore)(name, null);

      const wrong = yield* opened({ objects });
      assert.deepStrictEqual(
        yield* failureOf(wrong.registrar.register(registration)),
        refused("The registry has no name servers of their own. Choose so in the settings."),
      );
    }),
  );

  it.effect("knows every status", () =>
    Effect.gen(function* () {
      const { change, registrar } = yield* opened({ domains: { [name]: {} } });
      const cases = [
        [["ok"], [], "active", false],
        [["inactive"], ["addPeriod"], "active", false],
        [["clientHold", "clientTransferProhibited"], ["autoRenewPeriod"], "active", true],
        [["serverTransferProhibited", "serverDeleteProhibited"], ["renewPeriod"], "active", true],
        // Another registrar asks for it, and it is still here.
        [["pendingTransfer"], [], "active", false],
        [["pendingUpdate"], ["transferPeriod"], "active", false],
        [["pendingDelete"], ["redemptionPeriod"], "expired", false],
        [["pendingDelete"], ["pendingRestore"], "expired", false],
        [["pendingDelete"], [], "expired", false],
        [["pendingDelete"], ["pendingDelete"], "cancelled", false],
      ] as const;
      for (const [statuses, phases, status, isLocked] of cases) {
        yield* change(name, { statuses, phases });
        const found = yield* registrar.find(name);
        assert.deepStrictEqual(
          { status: found.status, isLocked: found.isLocked, expiresOn: found.expiresOn },
          { status, isLocked, expiresOn },
        );
      }
      yield* change(name, { statuses: ["askLater"] });
      assert.deepStrictEqual(yield* failureOf(registrar.find(name)), undocumented);
    }),
  );

  it.effect("knows an ID of the operator that is not its username", () =>
    Effect.gen(function* () {
      const { registrar } = yield* opened({ domains: { [name]: { owner: "REG-0042" } } }, { registrarId: "reg-0042" });
      assert.strictEqual((yield* registrar.find(name)).status, "active");
      const other = yield* opened({ domains: { [name]: { owner: "REG-0042" } } });
      assert.strictEqual((yield* other.registrar.find(name)).status, "transferred_away");
    }),
  );

  it.effect("asks for a domain at another registrar once, and says how that goes", () =>
    Effect.gen(function* () {
      const code = Redacted.value(extra(transfer.authCode ?? undefined));
      const { change, commands, registrar, sent } = yield* opened({
        domains: { [name]: { owner: them, code } },
        loses: ["transfer request domain"],
      });
      assert.strictEqual((yield* registrar.find(name)).status, "transferred_away");
      yield* failureOf(registrar.transfer(transfer));
      yield* registrar.transfer(transfer);
      assert.deepStrictEqual(yield* sent("transfer request domain"), [
        `<transfer op="request"><transfer><name>${name}</name><period unit="y">2</period><authInfo><pw>a&amp;b=c+d</pw></authInfo></transfer></transfer>`,
      ]);
      yield* commands;
      assert.deepStrictEqual(yield* registrar.find(name), {
        status: "pending_transfer",
        expiresOn: null,
        nameservers: [],
        isLocked: null,
        progress: { step: "release", since: Domain.CalendarDate.make("2026-12-30") },
      });

      const how = Effect.fnUntraced(function* (status: string, by = us) {
        yield* change(name, { statuses: ["ok"], request: { by, status } });
        const found = yield* registrar.find(name);
        return [found.status, found.reason];
      });
      assert.deepStrictEqual(yield* how("clientRejected"), [
        "cancelled",
        "The registrar that has the domain has rejected the transfer.",
      ]);
      assert.deepStrictEqual(yield* how("serverCancelled"), ["cancelled", "The registry has cancelled the transfer."]);
      assert.deepStrictEqual(yield* how("pending", "ClientZ"), ["transferred_away", undefined]);
      assert.deepStrictEqual(yield* how("serverApproved"), ["transferred_away", undefined]);
      yield* change(name, { owner: us, statuses: ["ok"] });
      assert.strictEqual((yield* registrar.find(name)).status, "active");
    }),
  );

  it.effect("repeats no code in what it says", () =>
    Effect.gen(function* () {
      const { registrar } = yield* opened({
        domains: { [name]: { owner: them, code: "right" } },
        says: (command) =>
          command === "transfer request domain"
            ? framed(response(2202, `The code a&amp;b=c+d of a&lt;b&amp;c&gt;"d' is wrong`))
            : null,
      });
      assert.deepStrictEqual(
        yield* failureOf(registrar.transfer(transfer)),
        refused("The code … of … is wrong (2202)"),
      );
    }),
  );

  it.effect("stops a transfer as long as it is under way", () =>
    Effect.gen(function* () {
      const request = { by: us, status: "pending" };
      const { change, registrar } = yield* opened({ domains: { [name]: { owner: them, request } } });
      const recall = extra(registrar.recall);
      yield* recall(name);
      yield* recall(name);
      assert.strictEqual((yield* registrar.find(name)).status, "cancelled");
      yield* change(name, { owner: us });
      assert.deepStrictEqual(yield* failureOf(recall(name)), refused("Object not pending transfer (2301)"));
      yield* change(name, { owner: them, request: { by: us, status: "clientRejected" } });
      assert.deepStrictEqual(yield* failureOf(extra(registrar.removal)(name)), refused("Authorization error (2201)"));
    }),
  );

  it.effect("renews a domain once, for the day that the registry has", () =>
    Effect.gen(function* () {
      const renewal = { name, years: 1, expiresOn, premium: null };
      const { change, registrar, sent } = yield* opened({
        domains: { [name]: {} },
        loses: ["renew domain"],
      });
      yield* failureOf(registrar.renew(renewal));
      yield* registrar.renew(renewal);
      assert.deepStrictEqual(yield* sent("renew domain"), [
        `<renew><renew><name>${name}</name><curExpDate>2027-03-01</curExpDate><period unit="y">1</period></renew></renew>`,
      ]);
      assert.strictEqual((yield* registrar.find(name)).expiresOn, "2028-03-01");

      yield* change(name, { expiresAt: "2027-03-01T22:00:00.0Z", statuses: ["pendingRenew"] });
      yield* registrar.renew(renewal);
      assert.lengthOf(yield* sent("renew domain"), 1);

      const special = yield* opened({ domains: { [name]: {} }, premium: { [name]: "80.00" } });
      assert.strictEqual((yield* failureOf(special.registrar.renew(renewal))).reason, "Refused");
      yield* special.registrar.renew({ ...renewal, premium: dollars("80") });
      assert.strictEqual((yield* special.registrar.find(name)).expiresOn, "2028-03-01");
    }),
  );

  it.effect("leads a domain elsewhere, and has the registry know where", () =>
    Effect.gen(function* () {
      const nameservers = [`<hostObj>${ns1}</hostObj>`, `<hostObj>${ns2}</hostObj>`];
      const { commands, registrar } = yield* opened({
        domains: { [name]: { nameservers } },
        hosts: { [ns1]: [], [ns2]: [] },
      });
      yield* registrar.setNameservers(name, [ns2, ns3]);
      assert.deepStrictEqual(yield* commands, ["info domain", "check host", "create host", "update domain"]);
      assert.deepStrictEqual((yield* registrar.find(name)).nameservers, [ns2, ns3]);
      yield* commands;
      yield* registrar.setNameservers(name, [ns3, ns2]);
      assert.deepStrictEqual(yield* commands, ["info domain"]);
      assert.strictEqual((yield* failureOf(registrar.setNameservers(name, []))).reason, "Refused");
    }),
  );

  it.effect("locks a domain, and says so if only the registry can end that", () =>
    Effect.gen(function* () {
      const { change, commands, registrar } = yield* opened({ domains: { [name]: {} } });
      yield* registrar.setLock(name, true);
      assert.isTrue((yield* registrar.find(name)).isLocked);
      yield* commands;
      yield* registrar.setLock(name, true);
      assert.deepStrictEqual(yield* commands, ["info domain"]);
      yield* registrar.setLock(name, false);
      assert.isFalse((yield* registrar.find(name)).isLocked);
      yield* change(name, { statuses: ["serverTransferProhibited"] });
      assert.deepStrictEqual(
        yield* failureOf(registrar.setLock(name, false)),
        refused("The registry has locked the domain itself, and only it can end that."),
      );
    }),
  );

  it.effect("tells the code of a domain, and makes one where the registry keeps it to itself", () =>
    Effect.gen(function* () {
      const { change, registrar, state } = yield* opened({ domains: { [name]: { code: "x<&>y" } } });
      const codeOf = Effect.map(extra(registrar.authCode)(name), (code) => code && Redacted.value(code));
      assert.strictEqual(yield* codeOf, "x<&>y");
      yield* change(name, { code: null });
      const made = yield* codeOf;
      assert.strictEqual(made?.length, 16);
      assert.strictEqual((yield* state).domains[name]?.code, made);
    }),
  );

  it.effect("gives a domain other people, and has those forgotten that nobody needs", () =>
    Effect.gen(function* () {
      const { commands, registrar, state } = yield* opened({ contacts: { HANDMADE: contact } });
      const contacts = extra(registrar.contacts);
      const other = host("other.example");
      yield* registrar.register(registration);
      yield* registrar.register({ ...registration, name: other, contacts: everyRole(ada) });
      const before = yield* contacts.get(name);
      assert.deepStrictEqual(before, {
        registrant: ada,
        admin: ada,
        tech: grace,
        // The registry has nobody in this role.
        billing: ada,
      });
      yield* commands;

      yield* contacts.set(name, everyRole(grace), Registrars.noAnswers, false);
      assert.deepStrictEqual(yield* commands, [
        "info domain",
        "create contact",
        "info contact",
        "update domain",
        // The other domain is hers, too, and the registry keeps her.
        "delete contact",
      ]);
      assert.deepStrictEqual((yield* contacts.get(name)).registrant, grace);
      assert.lengthOf(Record.keys((yield* state).contacts), 3);

      yield* contacts.set(other, everyRole(grace), Registrars.noAnswers, false);
      assert.lengthOf(Record.keys((yield* state).contacts), 2);
      yield* commands;
      yield* contacts.set(other, everyRole(grace), Registrars.noAnswers, false);
      assert.notInclude(yield* commands, "update domain");
    }),
  );

  it.effect("leaves contacts that it has not made, and reads those that lack something", () =>
    Effect.gen(function* () {
      const parts = `<postalInfo type="int"><name>Madonna</name><addr><city>London</city><cc>gb</cc></addr></postalInfo><voice x="12">+44.2071234567</voice><email>m@example.org</email>`;
      const { registrar, state } = yield* opened({
        domains: { [name]: { registrant: "HANDMADE", contacts: [`<contact type="admin">HANDMADE</contact>`] } },
        contacts: { HANDMADE: { owner: us, parts } },
      });
      const contacts = extra(registrar.contacts);
      const { registrant } = yield* contacts.get(name);
      assert.deepStrictEqual(registrant, {
        givenName: "Madonna",
        familyName: "",
        organization: "",
        email: "m@example.org",
        phone: "+442071234567",
        address: {
          country: "GB",
          area: "",
          locality: "London",
          district: "",
          postcode: "",
          sortingCode: "",
          lines: [],
        },
      });
      yield* contacts.set(name, everyRole(ada), Registrars.noAnswers, false);
      assert.isTrue(Record.has((yield* state).contacts, "HANDMADE"));
    }),
  );

  it.effect("gives people to a domain whose contacts another registrar keeps to itself", () =>
    Effect.gen(function* () {
      const { registrar, state } = yield* opened({
        domains: {
          [name]: {
            registrant: "THEIRS",
            contacts: [`<contact type="admin">THEIRS</contact>`, `<contact type="billing">THEIRS</contact>`],
          },
        },
        contacts: { THEIRS: { owner: "nobody", parts: "" } },
      });
      const contacts = extra(registrar.contacts);
      const { registrant, tech } = yield* contacts.get(name);
      assert.deepStrictEqual([registrant.givenName, registrant.email, tech.email], ["", "", ""]);
      yield* contacts.set(name, everyRole(ada), Registrars.noAnswers, false);
      assert.deepStrictEqual((yield* contacts.get(name)).tech, ada);
      // The settings say of this role that there is none.
      assert.include((yield* state).domains[name]?.contacts ?? [], `<contact type="billing">THEIRS</contact>`);

      yield* registrar.setNameservers(name, [ns1, ns2]);
      const bare = yield* opened({ domains: { [name]: {} } });
      assert.strictEqual((yield* extra(bare.registrar.contacts).get(name)).registrant.email, "");
    }),
  );

  it.effect("calls contacts what the registry calls them", () =>
    Effect.gen(function* () {
      const { registrar, state } = yield* opened({ numbersContacts: true });
      yield* registrar.register(registration);
      assert.strictEqual((yield* state).domains[name]?.registrant, "C0-EX");
      assert.deepStrictEqual((yield* extra(registrar.contacts).get(name)).tech, grace);
    }),
  );

  it.effect("registers name servers below a domain", () =>
    Effect.gen(function* () {
      const { commands, registrar } = yield* opened({
        domains: { [name]: {} },
        hosts: { [below]: [`<addr ip="v4">192.0.2.1</addr>`, `<addr ip="v6">1080::8:800:200c:417a</addr>`] },
      });
      const hosts = extra(registrar.hosts);
      assert.deepStrictEqual(yield* hosts.list(name), [
        { name: below, addresses: [four("192.0.2.1"), six("1080::8:800:200c:417a")] },
      ]);
      yield* commands;
      yield* hosts.put(name, { name: below, addresses: [six("1080:0::8:800:200c:417a"), four("192.0.2.1")] });
      assert.deepStrictEqual(yield* commands, ["info domain", "info host"]);
      const second = host(`ns2.${name}`);
      yield* hosts.put(name, { name: below, addresses: [four("192.0.2.9")] });
      yield* hosts.put(name, { name: second, addresses: [four("192.0.2.2")] });
      assert.deepStrictEqual(yield* hosts.list(name), [
        { name: below, addresses: [four("192.0.2.9")] },
        { name: second, addresses: [four("192.0.2.2")] },
      ]);

      yield* registrar.setNameservers(name, [second, ns1]);
      assert.deepStrictEqual(
        yield* failureOf(hosts.remove(name, second)),
        refused("Object association prohibits operation (2305)"),
      );
      yield* hosts.remove(name, below);
      yield* hosts.remove(name, below);
      assert.lengthOf(extra((yield* hosts.list(name)) ?? undefined), 1);
    }),
  );

  it.effect("keeps addresses with the domain where name servers are no objects", () =>
    Effect.gen(function* () {
      const server = (address: string) =>
        `<hostAttr><hostName>${below}</hostName><hostAddr ip="v4">${address}</hostAddr></hostAttr>`;
      const { commands, registrar, state } = yield* opened(
        { domains: { [name]: { nameservers: [server("192.0.2.1")] } } },
        { nameservers: "attributes" },
      );
      const hosts = extra(registrar.hosts);
      const addresses = [Registrar.Ipv4.make("192.0.2.2")];
      yield* hosts.put(name, { name: below, addresses });
      assert.deepStrictEqual((yield* state).domains[name]?.nameservers, [server("192.0.2.2")]);
      assert.deepStrictEqual(yield* hosts.list(name), [{ name: below, addresses }]);
      assert.strictEqual((yield* failureOf(hosts.put(name, { name: ns1, addresses }))).reason, "Refused");
      assert.strictEqual((yield* failureOf(hosts.remove(name, below))).reason, "Refused");
      yield* registrar.setNameservers(name, [below, ns1]);
      assert.lengthOf((yield* state).domains[name]?.nameservers ?? [], 2);
      yield* registrar.setNameservers(name, [ns1, ns2]);
      assert.deepStrictEqual((yield* registrar.find(name)).nameservers, [ns1, ns2]);
      assert.notInclude(yield* commands, "check host");
    }),
  );

  it.effect("has the registry know the keys of a domain", () =>
    Effect.gen(function* () {
      const key = { keyTag: 12345, algorithm: 13, digestType: 2, digest: String.repeat(32)("AB") };
      const { commands, registrar, sent } = yield* opened({ domains: { [name]: {} } });
      const signing = extra(registrar.signing);
      assert.deepStrictEqual(yield* signing.list(name), []);
      yield* signing.add(name, key);
      yield* signing.add(name, key);
      assert.deepStrictEqual(yield* sent("update domain"), [
        `<update><update><name>${name}</name></update></update><extension><update><add><dsData><keyTag>12345</keyTag><alg>13</alg><digestType>2</digestType><digest>${key.digest}</digest></dsData></add></update></extension>`,
      ]);
      assert.deepStrictEqual(yield* signing.list(name), [key]);
      yield* signing.remove(name, key);
      yield* commands;
      yield* signing.remove(name, key);
      assert.deepStrictEqual(yield* commands, ["info domain"]);
    }),
  );

  it.effect("has a domain deleted, and gets it back", () =>
    Effect.gen(function* () {
      const { commands, registrar, sent } = yield* opened({ domains: { [name]: {} } });
      const removal = extra(registrar.removal);
      const restore = extra(registrar.restore);
      yield* removal(name);
      yield* commands;
      yield* removal(name);
      assert.deepStrictEqual(yield* commands, ["info domain"]);
      assert.strictEqual((yield* registrar.find(name)).status, "expired");
      yield* restore(name, null);
      yield* restore(name, null);
      assert.deepStrictEqual(yield* sent("update domain"), [
        `<update><update><name>${name}</name><chg></chg></update></update><extension><update><restore op="request"></restore></update></extension>`,
      ]);
      assert.strictEqual((yield* registrar.find(name)).status, "active");
    }),
  );

  it.effect("reports on a restored domain what it knows, and nothing else", () =>
    Effect.gen(function* () {
      const deleted = {
        statuses: ["pendingDelete"],
        phases: ["redemptionPeriod"],
        registrant: "W1",
        updatedAt: "2026-12-20T22:00:00.0Z",
      };
      const nature = { domains: { [name]: deleted }, wantsReport: true };
      const { registrar, sent } = yield* opened(nature);
      yield* extra(registrar.restore)(name, null);
      const [, report] = yield* sent("update domain");
      const data = `Domain: ${name}; Registrant: W1; Expires: 2027-03-01`;
      assert.include(
        report ?? "",
        `<restore op="report"><report><preData>${data}</preData><postData>${data}</postData><delTime>2026-12-20T22:00:00.000Z</delTime><resTime>1970-01-01T00:00:00.000Z</resTime><resReason>`,
      );
      assert.strictEqual((yield* registrar.find(name)).status, "active");

      const unsaid = yield* opened({ ...nature, domains: { [name]: { ...deleted, updatedAt: null } } });
      assert.include((yield* failureOf(extra(unsaid.registrar.restore)(name, null))).detail, "when it was deleted");
      assert.include((yield* failureOf(extra(unsaid.registrar.restore)(name, null))).detail, "waits for a report");

      const never = yield* opened({ ...nature, extensions: [] });
      assert.deepStrictEqual(
        yield* failureOf(extra(never.registrar.restore)(name, null)),
        refused("The registry gives no domain back over EPP."),
      );

      const special = yield* opened({ domains: { [name]: deleted }, premium: { [name]: "80.00" } });
      assert.strictEqual((yield* failureOf(extra(special.registrar.restore)(name, null))).reason, "Refused");
      yield* extra(special.registrar.restore)(name, dollars("80.00"));
      assert.strictEqual((yield* special.registrar.find(name)).status, "active");
    }),
  );

  it.effect("tells what only the operator asks in the extension that they name", () =>
    Effect.gen(function* () {
      const idn = "urn:ietf:params:xml:ns:idn-1.0";
      const trade = "http://registry.example/xml/trade-2.1";
      const { registrar, sent } = yield* opened({ extensions: [idn, trade, rgp] });
      const parameters = {
        "idn-1.0[create][table]": "es",
        "trade-2.1[create][owner][kind]": `</own:kind><evil a="1">&`,
        "trade-2.1[create][owner][number]": "42",
        "trade-2.1[update][note]": "later",
        "contact.trade-2.1[create][form]": "company",
      };
      yield* registrar.register({ ...registration, parameters });
      const [login] = yield* sent("login");
      assert.include(login ?? "", `<extURI>${rgp}</extURI><extURI>${idn}</extURI><extURI>${trade}</extURI>`);
      const [ordered] = yield* sent("create domain");
      assert.include(
        ordered ?? "",
        `<extension><create><table>es</table></create><create><owner><kind>&lt;/own:kind&gt;&lt;evil a="1"&gt;&amp;</kind><number>42</number></owner></create></extension>`,
      );
      const people = yield* sent("create contact");
      assert.deepStrictEqual(
        Array.map(people, String.endsWith("<extension><create><form>company</form></create></extension>")),
        [true, false],
      );
      yield* extra(registrar.contacts).set(name, registration.contacts, { fields: {}, parameters }, false);
      const [changed] = yield* sent("update domain");
      assert.include(changed ?? "", "<extension><update><note>later</note></update></extension>");

      const other = host("other.example");
      assert.deepStrictEqual(
        yield* failureOf(
          registrar.register({ ...registration, name: other, parameters: { "nl-1.0[create][a]": "1" } }),
        ),
        refused("The registry does not offer the extension nl-1.0."),
      );
      assert.strictEqual(
        (yield* failureOf(registrar.register({ ...registration, name: other, parameters: { owner: "1" } }))).reason,
        "Refused",
      );
    }),
  );

  it.effect("believes no answer that is not as it should be", () =>
    Effect.gen(function* () {
      const broken = unreachable("The answer broke off.");
      const good = response(2303, "Object does not exist");
      const answers = [
        [new Uint8Array(), broken],
        [framed(good).slice(0, 2), broken],
        [framed(good).slice(0, 100), broken],
        // A length that is too long, one that is too short, and some that cannot be.
        [framed(good, good.length + 400), broken],
        [framed(good, 200), undocumented],
        [framed(good, 4), undocumented],
        [framed(good, 0), undocumented],
        [framed(good, 0xff_ff_ff_ff), unreachable("The answer is too long.")],
        [framed("It works!"), undocumented],
        [framed(String.replace("<e:epp", `<!DOCTYPE e:epp [<!ENTITY x "y">]><e:epp`)(good)), undocumented],
        [framed(String.replace("Object does not exist", "&x;")(good)), undocumented],
        [framed(String.replace("epp-1.0", "epp-9.0")(good)), undocumented],
        [framed(String.replace(`code="2303"`, `code="soon"`)(good)), undocumented],
        [framed(response(2303, "Gone", { transaction: "SOMEBODY-ELSE" })), undocumented],
        [framed(response(1000, "Done")), undocumented],
        [framed(response(2400, "Command failed")), unreachable("Command failed (2400)")],
      ] as const;
      for (const [answer, failure] of answers) {
        const { registrar } = yield* opened({ says: (command) => (command === "info domain" ? answer : null) });
        assert.deepStrictEqual(yield* failureOf(registrar.setLock(name, true)), failure);
      }
    }),
  );

  it.effect("says why it was not let in, and keeps the password to itself", () =>
    Effect.gen(function* () {
      const wrong = yield* opened({ password: "another one" });
      assert.deepStrictEqual(yield* failureOf(wrong.registrar.find(name)), refused("Authentication error (2200)"));

      const busy = yield* opened(atLogin(response(2502, "Session limit exceeded; server closing connection")));
      assert.deepStrictEqual(
        yield* failureOf(busy.registrar.find(name)),
        unreachable("Session limit exceeded; server closing connection (2502)"),
      );
      const strange = yield* opened({ greets: framed(String.replace(">1.0<", ">2.0<")(greeting())) });
      assert.strictEqual((yield* failureOf(strange.registrar.find(name))).reason, "Refused");
      const other = yield* opened({ objects: [] });
      assert.deepStrictEqual(yield* failureOf(other.registrar.find(name)), refused("The server has no domains."));
      const garbled = yield* opened({ greets: framed(response(1000, "Hello")) });
      assert.deepStrictEqual(yield* failureOf(garbled.registrar.find(name)), undocumented);
    }),
  );
});
