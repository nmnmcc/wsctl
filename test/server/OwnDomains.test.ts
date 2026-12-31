import { assert, layer } from "@effect/vitest";
import { Array, Effect, Schema, Stream, String, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { OwnDomainView } from "#domain/OwnDomains";
import { HostName } from "#domain/Text";
import type { ContactPermission } from "#domain/Vocabulary";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import type { Domain } from "#server/Domains";
import { noticesFile } from "#server/http/NoticesFile";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as OwnDomains from "#server/OwnDomains";

import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const name = HostName.make("example.com");

/** What the page of a domain tells a contact with these rights. */
const page = ({ customerId }: Domain, ...permissions: ReadonlyArray<ContactPermission>) =>
  Effect.gen(function* () {
    const session = World.contactOf(customerId, ["domains", ...permissions]);
    const view = yield* inquiry(ofAccount(customerId)(OwnDomains.named(session, name)));
    // Nothing is in it that its schema does not tell.
    return yield* Schema.decodeEffect(Schema.toType(OwnDomainView), { onExcessProperty: "error" })(view);
  });

layer(World.layer, { buildPerTest: true })("A domain on the pages of its customer", (test) => {
  test.effect("says what is due for it next, and what its renewal costs in each stage after the expiry", () =>
    Effect.gen(function* () {
      yield* World.charge({ grace: Amount.make(500), redemption: Amount.make(8000), idProtection: Amount.make(100) });
      const { domain } = yield* World.holding({ extras: ["idProtection"] }, { graceDays: 10, redemptionDays: 10 });
      const { late, outlook } = yield* page(domain);
      World.isWith(outlook ?? undefined, { day: "2026-01-15", price: World.dollars(1300), isAutomatic: true });
      const renewal = World.dollars(1300);
      assert.deepStrictEqual<unknown>(late, [
        {
          stage: "grace",
          from: "2026-01-15",
          until: "2026-01-25",
          renewal,
          fee: World.dollars(500),
          total: World.dollars(1800),
        },
        {
          stage: "redemption",
          from: "2026-01-26",
          until: "2026-02-04",
          renewal,
          fee: World.dollars(8000),
          total: World.dollars(9300),
        },
      ]);

      // The stages are those that the domain comes to, and their prices those that are billed.
      yield* World.liveThrough("2026-01-02");
      yield* World.liveThrough("2026-01-25");
      World.isWith(yield* page(domain), { status: "grace", late });
      World.isWith(yield* inquiry(OwnDomains.staffView(domain.id)), { status: "grace", late });
      yield* World.liveThrough("2026-01-26");
      const now = yield* page(domain);
      World.isWith(now, { status: "redemption", late });
      World.isWith(now.outlook ?? undefined, { price: World.dollars(9300), isAutomatic: false });
      yield* World.liveThrough("2026-02-05");
      World.isWith(yield* page(domain), { status: "expired", late: [], outlook: null });
    }),
  );

  test.effect("says to staff which notice and which invoice come next, and which website it has", () =>
    Effect.gen(function* () {
      const { customer, domain } = yield* World.holding();
      const seen = inquiry(OwnDomains.staffView(domain.id));
      World.isWith(yield* seen, {
        expiresOn: "2026-01-15",
        noticesAhead: [
          { message: "DomainExpiring", on: "2025-12-16" },
          { message: "DomainExpiring", on: "2026-01-08" },
          { message: "DomainExpired", on: "2026-01-18" },
          { message: "DomainEnded", on: "2026-02-15" },
        ],
        coming: { on: "2026-01-01", amount: World.dollars(1200) },
        website: null,
      });
      yield* World.liveThrough("2025-12-16");
      assert.strictEqual((yield* seen).noticesAhead[0]?.on, "2026-01-08");

      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id } = yield* World.running(customer.id, product, {
        products: [{ ...World.cartProduct(product), domain: name }],
      });
      World.isWith((yield* seen).website ?? undefined, { id, domain: name });
      yield* operation(Writer.use((writer) => writer.update(tables.domains).set({ autoRenew: false })));
      assert.isNull((yield* seen).coming);
      yield* operation(Writer.use((writer) => writer.update(tables.domains).set({ autoRenew: true })));
      yield* World.liveThrough("2026-01-02");
      assert.isNull((yield* seen).coming, "its invoice is there");
      yield* World.liveThrough("2026-01-15");
      assert.strictEqual((yield* seen).noticesAhead[0]?.on, "2026-01-18");
    }),
  );

  test.effect("tells staff what its renewal comes to with taxes, and which extras it could still have", () =>
    Effect.gen(function* () {
      yield* World.setRules({ taxes: true, taxDomains: true });
      yield* World.addTax(null, 19_000);
      yield* World.charge({ idProtection: Amount.make(200), forwards: Amount.make(100) });
      const { domain } = yield* World.holding({ extras: ["idProtection"] });
      const { extrasLeft, renewal } = yield* inquiry(OwnDomains.staffView(domain.id));
      assert.deepStrictEqual(extrasLeft, [{ extra: "forwards", yearly: World.dollars(119) }]);
      World.isWith(renewal, { subtotal: World.dollars(1400), due: World.dollars(1666), taxInclusive: false });
    }),
  );

  test.effect("names the invoice for its renewal and what is charged for it only to whoever sees the invoices", () =>
    Effect.gen(function* () {
      const { customer, domain } = yield* World.holding();
      yield* World.addPayMethod(customer.id);
      yield* World.liveThrough("2026-01-02");
      const [invoice] = yield* World.unpaid(customer.id);
      const told = yield* page(domain, "billing");
      World.isWith(told.outlook?.invoice ?? undefined, { id: invoice?.id });
      World.isWith(told.outlook?.method ?? undefined, { label: "4242" });
      const { outlook } = yield* page(domain);
      World.isWith(outlook ?? undefined, {
        price: told.outlook?.price,
        day: told.outlook?.day,
        method: null,
        invoice: null,
      });
    }),
  );

  test.effect("shows its website to those who may see services", () =>
    Effect.gen(function* () {
      const { customer, domain } = yield* World.holding();
      World.isWith(yield* page(domain, "services"), { website: null });
      const { id } = yield* World.running(customer.id, yield* World.addProduct({ prices: { monthly: 1000 } }));
      World.isWith((yield* page(domain, "services")).website ?? undefined, { id, site: name });
      World.isWith(yield* page(domain), { website: null });
    }),
  );

  test.effect("is found by its name, first the one that goes on", () =>
    Effect.gen(function* () {
      const { customer, domain } = yield* World.holding();
      const { id: _, extras: __, ...values } = domain;
      yield* operation(
        Writer.use((writer) => writer.insert(tables.domains).values({ ...values, status: "transferred_away" })),
      );
      World.isWith(yield* page(domain), { id: domain.id, status: "active" });
      const other = yield* World.addCustomer("Grace Hopper");
      const theirs = OwnDomains.named(World.contactOf(other.id, ["domains"]), name);
      World.isWith(yield* Effect.flip(inquiry(ofAccount(other.id)(theirs))), { _tag: "NotFound" });
      assert.notStrictEqual(customer.id, other.id);
    }),
  );
});

layer(Post.layer, { buildPerTest: true })("The notices about the expiry of a domain", (test) => {
  test.effect("are proven by a file, and what staff have switched off is not to come", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding();
      const seen = inquiry(OwnDomains.staffView(domain.id));
      yield* World.liveThrough("2025-12-16");
      yield* World.liveThrough("2026-01-08");
      yield* World.liveThrough("2026-01-19");
      yield* World.work;
      const { name: file, text } = yield* inquiry(
        Effect.gen(function* () {
          const { content, ...rest } = yield* noticesFile(yield* OwnDomains.staffView(domain.id), {
            language: "en",
            timeZone: "UTC",
          });
          return { ...rest, text: yield* content.pipe(Stream.decodeText, Stream.mkString) };
        }),
      );
      assert.strictEqual(file, "notices example.com 2026-01-19.csv");
      const [, ...told] = Array.filter(String.split(text, "\r\n"), String.isNonEmpty);
      assert.deepStrictEqual(
        Array.map(told, (line) => {
          const [host, notice, expiry, days, reader, , result] = String.split(line, ",");
          return [host, notice, expiry, days, reader, result];
        }),
        // The customer and the registrant are told, each with a mail of their own.
        Array.flatMap(
          [
            ["Expired", "3"],
            ["Expires soon", "-7"],
            ["Expires soon", "-30"],
          ],
          ([notice, days]) => [
            ["example.com", notice, "2026-01-15", days, "customer0@example.com", "Sent"],
            ["example.com", notice, "2026-01-15", days, "ada@example.com", "Sent"],
          ],
        ),
      );

      assert.deepStrictEqual(Array.map((yield* seen).noticesAhead, Struct.get("message")), ["DomainEnded"]);
      yield* operation(
        Writer.use((writer) => writer.insert(tables.mailTemplates).values({ message: "DomainEnded", disabled: true })),
      );
      assert.deepStrictEqual((yield* seen).noticesAhead, []);
    }),
  );
});
