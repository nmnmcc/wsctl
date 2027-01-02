import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, HashMap, Option, Redacted, Ref, Schema, Stream, String } from "effect";
import { TestClock } from "effect/testing";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Recurring } from "#domain/Cycle";
import type { CustomerId, ServiceId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import { CertificateName, CertificateOrder, renewalOf } from "#domain/SiteCertificates";
import { Email } from "#domain/Text";
import * as CertificateRequests from "#server/CertificateRequests";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Management from "#server/Management";
import * as Modules from "#server/Modules";
import type { CertificateState } from "#server/modules/CertificateSupplier";
import { ModuleError } from "#server/modules/ModuleError";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as SiteCertificates from "#server/SiteCertificates";

import { chainFor, isKeyOf, offer } from "../support/certificates.ts";
import * as World from "../support/world.ts";

const supplier = ModuleName.make("gogetssl");

// oxlint-disable-next-line effecttsgo/schema-sync -- What tests write here are names.
const names = Schema.decodeSync(Schema.Array(CertificateName));
const both = names(["example.com", "www.example.com"]);

const forNames = (wanted: ReadonlyArray<CertificateName> = both, values: Partial<CertificateOrder> = {}) =>
  CertificateOrder.make({
    matter: { _tag: "Names", names: wanted },
    proof: "dns",
    approver: null,
    applicant: null,
    placeId: null,
    ...values,
  });

const outside = <A, E, R>(how: (outside: World.Outside["Service"]) => Effect.Effect<A, E, R>) =>
  Effect.flatMap(World.Outside, how);

/** What the supplier was asked that costs money or changes something, and what the panel was told of certificates. */
const orders = Effect.map(
  outside(({ calls }) => Ref.get(calls)),
  Array.filter((call) => /^(order|reissue|renew|check|cancel|certificate|release) /.test(call)),
);

/** What the log says of certificates, the latest first. */
const noted = Effect.map(
  Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "desc" }, limit: 30 })),
  (all) =>
    Array.filter(
      Array.map(all, ({ activity }) => activity._tag),
      String.startsWith("Certificate"),
    ),
);

/** A product for which a customer has a certificate for up to two names, or more if they buy more. */
const product = (values: Partial<typeof offer> = {}) =>
  World.addProduct({
    prices: { monthly: 1000, annually: 10_000 },
    values: {
      kind: "other",
      module: null,
      moduleSettings: {},
      needsNothing: true,
      certificate: { supplier, offer: { ...offer, ...values } },
    },
  });

interface Subject {
  readonly customerId: CustomerId;
  readonly id: ServiceId;
}

const ordered = Effect.fnUntraced(function* (
  customerId: CustomerId,
  values: Partial<typeof offer> = {},
  cycle: Recurring = "annually",
) {
  const { id } = yield* World.running(customerId, yield* product(values), {}, cycle);
  return { customerId, id } satisfies Subject;
});

/** The supplier is connected from now on. */
const connected = Modules.save("certificateSupplier", {
  name: supplier,
  enabled: true,
  settings: { username: "desk", password: Redacted.make("made-up") },
});

const setting = Effect.gen(function* () {
  yield* World.setDay("2025-01-15");
  yield* connected;
  const { address, phone } = World.registrant;
  const { id: customerId } = yield* World.addCustomer("Ada Lovelace", { address, phone });
  return { customerId, subject: yield* ordered(customerId) };
});

const request = (subject: Subject, order = forNames()) =>
  World.asCustomer(subject.customerId)(SiteCertificates.request(subject, order));
const view = ({ customerId, id }: Subject) =>
  World.asCustomer(customerId)(inquiry(ofAccount(customerId)(SiteCertificates.view(id))));

/** What the supplier says of its last order from now on. */
const say = (stateOf: (bought: { readonly request: string; readonly names: typeof both }) => CertificateState) =>
  outside(({ certificates }) =>
    Ref.update(certificates, (all) =>
      HashMap.modify(all, `order-${HashMap.size(all)}`, ({ wanted }) => ({ wanted, state: stateOf(wanted) })),
    ),
  );

/** The authority issues what was asked for last, for some days, within an order that lasts longer. */
const issue = (days = 200, orderDays = 365) =>
  Effect.flatMap(DateTime.now, (now) =>
    say((wanted) => ({
      _tag: "Issued",
      chain: chainFor(wanted.request, wanted.names, now, DateTime.add(now, { days })),
      orderUntil: DateTime.add(now, { days: orderDays }),
    })),
  );

/** Lets some time go by, and has done what is due then. */
const wait = (time: Parameters<typeof TestClock.adjust>[0]) =>
  Effect.gen(function* () {
    yield* TestClock.adjust(time);
    yield* SiteCertificates.orderDue;
    yield* World.work;
  });

const trouble = (error: ModuleError | undefined) => outside((all) => Ref.set(all.trouble, error));

const staffView = ({ customerId, id }: Subject) => inquiry(ofAccount(customerId)(SiteCertificates.staffView(id)));

const unreadable = "-----BEGIN CERTIFICATE REQUEST-----\nAAAA\n-----END CERTIFICATE REQUEST-----";

const refusal = (rule: string) => ({ _tag: "Refused", rule });
const proof = { _tag: "Record", host: "_proof.example.com", type: "CNAME", value: "one.authority.example" } as const;

layer(World.layer, { buildPerTest: true })("A certificate that is sold", (test) => {
  test.effect("is ordered for the names that its customer gives, and proven by them", () =>
    Effect.gen(function* () {
      const { subject } = yield* setting;
      assert.deepStrictEqual(
        [yield* World.mailsOf("CertificateWanted"), yield* World.mailsOf("ServiceWelcome")],
        [1, 0],
        "nobody can use it before they say for what it is",
      );
      World.isWith(yield* view(subject), {
        offer,
        names: 2,
        domain: "example.com",
        current: null,
        run: null,
        way: "order",
        places: [],
        renewsAt: null,
      });

      yield* request(subject);
      World.isWith((yield* view(subject)).run ?? {}, { names: both, step: "ordering" });
      World.isWith(yield* Effect.flip(request(subject)), refusal("action_in_progress"));
      yield* World.work;
      assert.deepStrictEqual(yield* orders, ["order simple 12 example.com www.example.com"]);
      World.isWith((yield* view(subject)).run ?? {}, {
        step: "proving",
        isEntered: false,
        proofs: [
          { ...proof, name: "example.com" },
          { ...proof, name: "www.example.com", host: "_proof.www.example.com" },
        ],
      });
      assert.strictEqual(yield* World.mailsOf("CertificateProof"), 1);
      // It is looked for again and again, and said once.
      yield* wait("2 minutes");
      yield* wait("2 minutes");
      assert.strictEqual(yield* World.mailsOf("CertificateProof"), 1);

      yield* issue();
      yield* wait("2 minutes");
      const { current, run, way } = yield* view(subject);
      assert.isNull(run);
      assert.strictEqual(way, "reissue");
      World.isWith(current ?? {}, { names: both, issuer: "Played Authority", hasKey: true, installedAt: null });
      assert.strictEqual(yield* World.mailsOf("CertificateIssued"), 1);
      assert.deepStrictEqual(yield* noted, ["CertificateIssued", "CertificateOrdered"]);
      assert.deepStrictEqual(yield* World.failures, []);
    }),
  );

  test.effect("is given to its customer as a file, with the key that was made for it", () =>
    Effect.gen(function* () {
      const { customerId, subject } = yield* setting;
      const as = World.asCustomer(customerId);
      World.isWith(yield* Effect.flip(as(SiteCertificates.file(subject))), { _tag: "NotFound" });
      yield* request(subject);
      yield* World.work;
      yield* issue();
      yield* wait("2 minutes");
      const file = yield* as(SiteCertificates.file(subject));
      assert.strictEqual(file.name, "example.com.pem");
      const text = yield* file.content.pipe(Stream.decodeText(), Stream.mkString);
      const [leaf = "", above] = CertificateRequests.parts(text);
      assert.isDefined(above);
      const { key } = yield* as(SiteCertificates.showKey(subject));
      assert.isTrue(isKeyOf(leaf, key));
      assert.deepStrictEqual((yield* noted)[0], "CertificateKeyShown");
    }),
  );

  test.effect("is proven by wsctl where it keeps the records of the domain, and nobody has to do anything", () =>
    Effect.gen(function* () {
      yield* World.setDay("2025-01-15");
      yield* connected;
      yield* World.charge({ records: Amount.make(100) });
      const { customer, domain } = yield* World.holding({ extras: ["records"] });
      const subject = yield* ordered(customer.id);
      World.isWith(yield* Effect.flip(request(subject)), refusal("certificate_applicant"));
      yield* request(subject, forNames(both, { applicant: World.registrant }));
      yield* World.work;
      World.isWith((yield* view(subject)).run ?? {}, { step: "proving", isEntered: true });
      const { records } = yield* Management.records(domain);
      assert.deepStrictEqual(
        Array.map(records ?? [], ({ host }) => host),
        ["_proof", "_proof.www"],
      );
      assert.strictEqual(yield* World.mailsOf("CertificateProof"), 0);
      // What has come to nothing after half a day, somebody has to look at.
      yield* wait("13 hours");
      assert.strictEqual(yield* World.mailsOf("CertificateProof"), 1);
    }),
  );

  test.effect("is installed at the panel of the website, as is each that follows it", () =>
    Effect.gen(function* () {
      const { customerId, subject } = yield* setting;
      const { id: placeId } = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      assert.deepStrictEqual((yield* view(subject)).places, [{ id: placeId, domain: "example.com" }]);
      World.isWith(
        yield* Effect.flip(request(subject, forNames(names(["example.net"]), { placeId }))),
        refusal("certificate_place"),
      );
      yield* request(subject, forNames(both, { placeId }));
      yield* World.work;
      yield* issue();
      yield* wait("2 minutes");
      const installed = Effect.map(
        outside(({ installed: all }) => Ref.get(all)),
        (all) => Option.getOrThrow(HashMap.get(all, "example.com")),
      );
      const first = yield* installed;
      assert.isTrue(isKeyOf(first.certificate, first.key));
      assert.lengthOf(CertificateRequests.parts(first.above), 1);
      World.isWith((yield* view(subject)).current ?? {}, { installedAt: "example.com" });
      assert.deepStrictEqual(yield* noted, ["CertificateInstalled", "CertificateIssued", "CertificateOrdered"]);
      assert.strictEqual(yield* World.mailsOf("CertificateIssued"), 1);

      // A month before its end comes the next one, within the same order and for the same names, with a key of its own.
      const { renewsAt } = yield* view(subject);
      assert.deepStrictEqual(renewsAt, DateTime.makeUnsafe("2025-07-04T12:00:00Z"));
      yield* wait("169 days");
      assert.lengthOf(yield* orders, 2);
      yield* wait("1 day");
      assert.deepStrictEqual(yield* orders, [
        "order simple 12 example.com www.example.com",
        "certificate example.com",
        "reissue order-1 simple 12 example.com www.example.com",
      ]);
      World.isWith((yield* view(subject)).current ?? {}, { installedAt: "example.com" });
      // The supplier shows the one before until the next is there.
      yield* outside(({ certificates }) =>
        Ref.update(certificates, (all) => {
          const { state } = Option.getOrThrow(HashMap.get(all, "order-1"));
          return HashMap.modify(all, "order-2", ({ wanted }) => ({ wanted, state }));
        }),
      );
      yield* wait("2 minutes");
      World.isWith((yield* view(subject)).run ?? {}, { step: "proving", proofs: [] });
      yield* issue(200, 195);
      yield* wait("2 minutes");
      const second = yield* installed;
      assert.notStrictEqual(Redacted.value(second.key), Redacted.value(first.key));
      assert.isTrue(isKeyOf(second.certificate, second.key));
      assert.strictEqual(yield* World.mailsOf("CertificateIssued"), 1, "what goes on by itself is no news");
      assert.deepStrictEqual(yield* World.failures, []);
    }),
  );

  test.effect("leaves the website to its panel again once none follows there", () =>
    Effect.gen(function* () {
      const { customerId, subject } = yield* setting;
      const as = World.asCustomer(customerId);
      const { id: placeId } = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      yield* request(subject, forNames(both, { placeId }));
      yield* World.work;
      yield* issue();
      yield* wait("2 minutes");
      yield* as(SiteCertificates.install(subject, null));
      World.isWith((yield* view(subject)).current ?? {}, { installedAt: null });
      yield* as(SiteCertificates.install(subject, placeId));
      yield* World.work;
      assert.deepStrictEqual(Array.drop(yield* orders, 1), [
        "certificate example.com",
        "release example.com",
        "certificate example.com",
      ]);
      yield* operation(
        Writer.use((writer) =>
          writer.update(tables.services).set({ status: "terminated" }).where(eq(tables.services.id, subject.id)),
        ),
      );
      yield* wait("171 days");
      yield* wait("1 day");
      assert.deepStrictEqual(Array.drop(yield* orders, 4), ["release example.com"]);
    }),
  );

  test.effect("that is issued anew can be given up, while the order and its certificate stay", () =>
    Effect.gen(function* () {
      const { customerId, subject } = yield* setting;
      yield* request(subject);
      yield* World.work;
      yield* issue();
      yield* wait("2 minutes");
      yield* request(subject);
      yield* World.work;
      yield* World.asCustomer(customerId)(SiteCertificates.giveUp(subject));
      assert.deepStrictEqual(yield* orders, [
        "order simple 12 example.com www.example.com",
        "reissue order-1 simple 12 example.com www.example.com",
      ]);
      const { current, run } = yield* view(subject);
      assert.isNotNull(current);
      assert.strictEqual(run?.step, "refused");
    }),
  );

  test.effect("is made of a request that somebody has made where the key is", () =>
    Effect.gen(function* () {
      const { customerId, subject } = yield* setting;
      const { id: placeId } = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      const { request: made } = yield* CertificateRequests.make(both);
      const text = String.trim(made);
      yield* request(subject, forNames(both, { matter: { _tag: "Request", request: text }, placeId }));
      yield* World.work;
      const bought = yield* outside(({ certificates }) => Ref.get(certificates));
      World.isWith(Option.getOrThrow(HashMap.get(bought, "order-1")).wanted, { names: both, request: text });
      yield* issue();
      yield* wait("2 minutes");
      World.isWith((yield* view(subject)).current ?? {}, { names: both, hasKey: false, installedAt: null });
      World.isWith(yield* Effect.flip(World.asCustomer(customerId)(SiteCertificates.showKey(subject))), {
        _tag: "NotFound",
      });
      assert.deepStrictEqual(yield* orders, ["order simple 12 example.com www.example.com"]);
      World.isWith(
        yield* Effect.flip(request(subject, forNames(both, { matter: { _tag: "Request", request: unreadable } }))),
        refusal("certificate_request"),
      );
    }),
  );

  test.effect("is refused for names and proofs that it cannot have", () =>
    Effect.gen(function* () {
      const { customerId, subject } = yield* setting;
      const trying = (...order: Parameters<typeof forNames>) => Effect.flip(request(subject, forNames(...order)));
      World.isWith(
        yield* trying(names(["example.com", "www.example.com", "shop.example.com"])),
        refusal("certificate_names_most"),
      );
      const wildcard = names(["*.example.com"]);
      World.isWith(yield* trying(wildcard, { proof: "file" }), refusal("certificate_proof"));
      const approver = Email.make("admin@example.com");
      World.isWith(
        yield* trying(names(["example.net"]), { proof: "dns", applicant: World.registrant, placeId: subject.id }),
        { _tag: "NotFound" },
      );
      yield* request(subject, forNames(wildcard, { proof: "mail", approver }));
      yield* World.work;
      assert.deepStrictEqual((yield* view(subject)).run?.proofs, [
        { _tag: "Mail", name: CertificateName.make("*.example.com"), address: "admin@example.com" },
      ]);

      const plain = yield* ordered(customerId, { wildcards: "none", proofs: ["dns"] });
      World.isWith(yield* Effect.flip(request(plain, forNames(wildcard))), refusal("certificate_wildcard"));
      const wild = yield* ordered(customerId, { wildcards: "only" });
      World.isWith(yield* Effect.flip(request(wild)), refusal("certificate_wildcard_only"));
      World.isWith(
        yield* Effect.flip(request(plain, forNames(both, { proof: "mail", approver }))),
        refusal("certificate_proof"),
      );
      const ofCompany = yield* ordered(customerId, { validation: "organization" });
      const applicant = { ...World.registrant, organization: "" };
      World.isWith(
        yield* Effect.flip(request(ofCompany, forNames(both, { applicant }))),
        refusal("certificate_organization"),
      );
    }),
  );

  test.effect("is bought once, also if the answer of the supplier is lost", () =>
    Effect.gen(function* () {
      const { subject } = yield* setting;
      const unheard = (isUnheard: boolean) => outside((all) => Ref.set(all.isUnheard, isUnheard));
      yield* unheard(true);
      yield* request(subject);
      yield* World.work;
      World.isWith((yield* view(subject)).run ?? {}, { step: "ordering" });
      World.isWith(
        yield* Effect.flip(World.asCustomer(subject.customerId)(SiteCertificates.giveUp(subject))),
        refusal("action_in_progress"),
      );
      yield* unheard(false);
      yield* wait("1 day");
      assert.strictEqual(HashMap.size(yield* outside(({ certificates }) => Ref.get(certificates))), 1);
      World.isWith((yield* view(subject)).run ?? {}, { step: "proving" });
    }),
  );

  test.effect("that the supplier does not sell can be given up, and is left to staff until then", () =>
    Effect.gen(function* () {
      const { customerId, subject } = yield* setting;
      yield* trouble(new ModuleError({ reason: "Refused", detail: "Not enough credit." }));
      yield* request(subject);
      yield* World.work;
      assert.lengthOf(yield* World.failures, 1);
      World.isWith((yield* staffView(subject)) ?? {}, {
        supplier: "gogetssl",
        reference: null,
        trouble: "Not enough credit.",
      });
      yield* trouble(undefined);
      yield* World.asCustomer(customerId)(SiteCertificates.giveUp(subject));
      World.isWith((yield* view(subject)).run ?? {}, { step: "refused" });
      assert.deepStrictEqual(yield* orders, [], "there is nothing to give up at the supplier");
      yield* request(subject);
      yield* World.work;
      World.isWith((yield* view(subject)).run ?? {}, { step: "proving" });
      yield* World.asCustomer(customerId)(SiteCertificates.check(subject));
      yield* World.asCustomer(customerId)(SiteCertificates.giveUp(subject));
      assert.deepStrictEqual(Array.drop(yield* orders, 1), ["check order-1 dns", "cancel order-1"]);
      World.isWith(
        yield* Effect.flip(World.asCustomer(customerId)(SiteCertificates.check(subject))),
        refusal("certificate_not_under_way"),
      );
    }),
  );

  test.effect("that the authority refuses can be asked for again", () =>
    Effect.gen(function* () {
      const { subject } = yield* setting;
      yield* request(subject);
      yield* World.work;
      yield* say(() => ({ _tag: "Refused", reason: "The name is on a list." }));
      yield* wait("2 minutes");
      const { run, way } = yield* view(subject);
      assert.deepStrictEqual([run?.step, way], ["refused", "order"]);
      assert.strictEqual(yield* World.mailsOf("CertificateRefused"), 1);
      World.isWith((yield* staffView(subject)) ?? {}, {
        trouble: "The name is on a list.",
      });
      yield* request(subject, forNames(names(["example.org"])));
      yield* World.work;
      assert.lengthOf(yield* orders, 2);
    }),
  );

  test.effect("is bought again after its order only once the service is paid beyond it", () =>
    Effect.gen(function* () {
      const { subject } = yield* setting;
      yield* request(subject);
      yield* World.work;
      yield* issue(365, 365);
      yield* wait("2 minutes");
      const end = DateTime.makeUnsafe("2026-01-15T12:00:00Z");
      assert.deepStrictEqual((yield* view(subject)).renewsAt, renewalOf(DateTime.subtract(end, { days: 365 }), end));
      assert.strictEqual((yield* view(subject)).way, "reissue", "it can be had anew until then");
      yield* wait("336 days");
      assert.lengthOf(yield* orders, 1);
      assert.isNull((yield* view(subject)).way, "nobody has paid for another year");
      World.isWith(
        yield* Effect.flip(request(subject, forNames(names(["example.org"])))),
        refusal("certificate_unpaid"),
      );

      const nextDue = CalendarDate.make("2027-01-15");
      yield* operation(Writer.use((writer) => writer.update(tables.services).set({ nextDue })));
      yield* wait("1 day");
      assert.deepStrictEqual(Array.drop(yield* orders, 1), ["renew order-1 simple 12 example.com www.example.com"]);
      yield* issue(200, 365);
      yield* wait("2 minutes");
      assert.deepStrictEqual(yield* World.failures, []);
      assert.strictEqual((yield* view(subject)).way, "reissue");
    }),
  );

  test.effect(
    "is bought again in time for a service that is paid month by month, and never for one that is paid once",
    () =>
      Effect.gen(function* () {
        const { customerId } = yield* setting;
        const monthly = yield* ordered(customerId, {}, "monthly");
        yield* request(monthly);
        yield* World.work;
        yield* issue(200, 365);
        yield* wait("2 minutes");
        yield* wait("170 days");
        yield* issue(195, 195);
        yield* wait("2 minutes");
        yield* wait("165 days");
        assert.deepStrictEqual(yield* orders, [
          "order simple 12 example.com www.example.com",
          "reissue order-1 simple 12 example.com www.example.com",
          "renew order-2 simple 12 example.com www.example.com",
        ]);

        yield* World.setDay("2025-01-15");
        const once = yield* World.addProduct({
          prices: { onetime: 1000 },
          values: {
            kind: "other",
            module: null,
            moduleSettings: {},
            needsNothing: true,
            payType: "onetime",
            certificate: { supplier, offer },
          },
        });
        const { id } = yield* World.running(customerId, once, {
          products: [{ ...World.cartProduct(once), cycle: "onetime" }],
        });
        const single = { customerId, id };
        yield* request(single);
        yield* World.work;
        yield* issue(365, 365);
        yield* wait("2 minutes");
        yield* wait("340 days");
        assert.lengthOf(yield* orders, 4);
        assert.isNull((yield* view(single)).way);
      }),
  );

  test.effect("is nobody else's, and comes to an end with its service", () =>
    Effect.gen(function* () {
      const { customerId, subject } = yield* setting;
      const { id: other } = yield* World.addCustomer();
      World.isWith(yield* Effect.flip(view({ ...subject, customerId: other })), { _tag: "NotFound" });
      // However often others try, they learn nothing, and take none of the tries of whoever has it.
      yield* Effect.forEach(Array.range(1, 21), () =>
        Effect.map(Effect.flip(request({ ...subject, customerId: other })), (error) =>
          World.isWith(error, { _tag: "NotFound" }),
        ),
      );
      const website = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      World.isWith(yield* Effect.flip(view({ customerId, id: website.id })), { _tag: "NotFound" });
      assert.isNull(yield* staffView({ customerId, id: website.id }));

      yield* request(subject);
      yield* World.work;
      yield* operation(Writer.use((writer) => writer.update(tables.services).set({ status: "terminated" })));
      yield* wait("2 minutes");
      assert.deepStrictEqual(Array.drop(yield* orders, 1), ["cancel order-1"]);
      assert.deepStrictEqual((yield* noted)[0], "CertificateGivenUp");
    }),
  );

  test.effect("is offered by its supplier to whoever makes a product of it", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* SiteCertificates.offers, []);
      yield* connected;
      assert.deepStrictEqual(yield* SiteCertificates.offers, [{ supplier: "gogetssl", offers: [offer] }]);
    }),
  );
});
