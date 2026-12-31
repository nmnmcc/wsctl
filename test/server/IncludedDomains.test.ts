import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, Schema, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Cycle, Recurring } from "#domain/Cycle";
import { DomainEdit } from "#domain/Domains";
import type { CustomerId, DomainId, ServiceId } from "#domain/Ids";
import type { IncludedDomain } from "#domain/IncludedDomains";
import { PriceChangeOrder } from "#domain/PriceChanges";
import { Extension } from "#domain/Text";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Domains from "#server/Domains";
import * as Endings from "#server/Endings";
import { inquiry, known, operation } from "#server/Operation";
import * as PriceChanges from "#server/PriceChanges";
import * as Provisioning from "#server/Provisioning";
import * as Renewals from "#server/Renewals";
import * as Services from "#server/Services";
import * as Store from "#server/Store";
import * as Upgrades from "#server/Upgrades";

import * as World from "../support/world.ts";

/** A .com domain comes with it, for the first year unless something else is said. */
const bringing = (values: Partial<IncludedDomain> = {}): IncludedDomain => ({
  extensions: [Extension.make(".com")],
  kinds: ["register"],
  cycles: [],
  lasts: "first",
  ...values,
});

/** A plan by the month or the year with which a domain comes. */
const plan = (includedDomain: IncludedDomain | null, monthly = 1000) =>
  World.addProduct({
    prices: { monthly, annually: 10 * monthly },
    values: { requireDomain: true, includedDomain },
  });

/** Somebody who has ordered a plan together with example.com, and has both. */
const both = Effect.fnUntraced(function* (includedDomain: IncludedDomain, cycle: Recurring = "annually") {
  const productId = yield* plan(includedDomain);
  const { id } = yield* World.addCustomer();
  const service = yield* World.running(id, productId, { domains: [World.cartDomain("example.com")] }, cycle);
  return { customerId: id, productId, service, domain: yield* World.onlyDomain };
});

/** What a year of a domain costs its customer, and what it cost them if no service included it. */
const seen = (customerId: CustomerId, id: DomainId) =>
  Effect.map(World.onAccount(customerId, Domains.view(id)), ({ inclusion, recurring }) => ({
    costs: Number(recurring.amount),
    otherwise: inclusion === null ? null : Number(inclusion.usual.amount),
  }));

/** The lines of what a customer has to pay. */
const owed = (id: CustomerId) =>
  Effect.map(
    World.unpaid(id),
    Array.flatMap(({ items }) => Array.map(items, ({ amount, kind }) => `${kind} ${amount}`)),
  );

const invoiced = Database.use(({ read }) =>
  Effect.map(
    read.query.invoiceItems.findMany({ where: { kind: "domain_renew" }, orderBy: { id: "asc" } }),
    Array.map(({ amount, description }) => ({ amount: Number(amount), description })),
  ),
);

const change = Effect.fnUntraced(function* (
  customerId: CustomerId,
  id: ServiceId,
  values: Partial<{ productId: Services.Service["productId"]; cycle: Cycle }>,
) {
  const { productId, cycle, quantity, choices } = yield* World.serviceNow(id);
  const wanted = { productId, cycle, quantity, choices, ...values };
  assert(wanted.productId !== null);
  const wish = { ...wanted, productId: wanted.productId };
  const { domains } = yield* World.onAccount(customerId, Upgrades.quote(id, wish));
  const invoice = yield* World.onAccount(customerId, Upgrades.order(id, wish));
  if (invoice !== undefined) yield* World.pay(invoice, `change ${invoice.id}`);
  yield* World.work;
  return Array.map(domains, ({ isIncluded, name, usual }) => `${name} ${isIncluded ? "included" : usual.amount}`);
});

layer(World.layer, { buildPerTest: true })("A domain that comes with a product", (test) => {
  test.effect("costs nothing for its first year, and what others pay from then on", () =>
    Effect.gen(function* () {
      const { customerId, domain } = yield* both(bringing());
      World.isWith(domain, { firstAmount: 0, recurringAmount: 1200, includedIn: null });
      assert.deepStrictEqual(yield* seen(customerId, domain.id), { costs: 1200, otherwise: null });
      yield* World.liveThrough("2026-01-10");
      assert.deepStrictEqual(yield* owed(customerId), ["service 10000", "domain_renew 1200"]);
    }),
  );

  test.effect("is named with its product on the invoice of the order, and its extras cost what they do", () =>
    Effect.gen(function* () {
      yield* World.charge({ idProtection: Amount.make(300) });
      const productId = yield* plan(bringing());
      const { id } = yield* World.addCustomer();
      const { invoice } = yield* World.order(id, {
        products: [World.cartProduct(productId)],
        domains: [World.cartDomain("example.com", { extras: ["idProtection"] })],
      });
      const { items } = yield* World.invoiceNow(invoice.id);
      const [, registration, protection] = items;
      World.isWith(registration, {
        amount: 0,
        description: "Registration of example.com for 1 year\n· Included with Plan 1",
      });
      World.isWith(protection, { amount: 300 });
    }),
  );

  test.effect("is only the one that the product is ordered for, as staff have said it", () =>
    Effect.gen(function* () {
      yield* operation(
        Effect.gen(function* () {
          yield* World.addExtension(".net", { registrar: "namesilo" });
          yield* Writer.use((writer) =>
            writer.insert(tables.tldPrices).values({
              tld: Extension.make(".com"),
              currency: World.usd,
              years: 2,
              register: Amount.make(2200),
              transfer: null,
              renew: Amount.make(2200),
            }),
          );
        }),
      );
      const productId = yield* plan(bringing({ cycles: ["annually"] }));
      const asked = Effect.fnUntraced(function* (cycle: Recurring, ...domain: Parameters<typeof World.cartDomain>) {
        const { domains } = yield* inquiry(
          Store.quote(
            {
              products: [World.cartProduct(productId, cycle)],
              domains: [World.cartDomain(...domain)],
              renewals: [],
              renewedServices: [],
              renewedNames: [],
              promotion: null,
            },
            { customerId: null, language: "en" },
          ),
        );
        return Array.flatMap(domains, ({ includedYears, lines }) => [
          ...Array.map(lines, ({ amount }): number => amount),
          includedYears,
        ]);
      });
      assert.deepStrictEqual(yield* asked("annually", "example.com"), [0, 1]);
      assert.deepStrictEqual(yield* asked("monthly", "example.com"), [1200, null], "not with this billing cycle");
      assert.deepStrictEqual(yield* asked("annually", "example.com", { years: 2 }), [2200, 1], "not for longer");
      assert.deepStrictEqual(
        yield* asked("annually", "example.com", { kind: "transfer" }),
        [1200, null],
        "not from elsewhere",
      );
      assert.deepStrictEqual(yield* asked("annually", "example.net"), [1200, null], "not with this extension");
      assert.deepStrictEqual(yield* asked("annually", "another.com"), [1200, null], "not a second one");
    }),
  );

  test.effect("costs nothing for as long as its service runs, and is renewed all the same", () =>
    Effect.gen(function* () {
      const { customerId, domain, service } = yield* both(bringing({ lasts: "always" }), "monthly");
      World.isWith(domain, { firstAmount: 0, recurringAmount: 1200, includedIn: service.id });
      assert.deepStrictEqual(yield* seen(customerId, domain.id), { costs: 0, otherwise: 1200 });
      assert.deepStrictEqual((yield* World.onAccount(customerId, Renewals.renewable({}))).entries, []);

      // Its service is paid for, so that nothing else is due.
      const paidUntil = CalendarDate.make("2027-01-15");
      yield* operation(
        Writer.use((writer) => writer.update(tables.services).set({ nextDue: paidUntil, nextInvoice: paidUntil })),
      );
      yield* World.liveThrough("2026-01-10");
      yield* World.work;
      // An invoice of nothing is paid as it is written, so the registrar has been told.
      assert.deepStrictEqual(yield* owed(customerId), []);
      assert.deepStrictEqual(yield* invoiced, [
        { amount: 0, description: "Renewal of example.com for 1 year\n· Included with Plan 1" },
      ]);
      World.isWith(yield* World.domainNow(domain.id), { nextDue: "2027-01-15", recurringAmount: 1200 });
    }),
  );

  test.effect("has extras that cost what they always do, with the domain and without what includes it", () =>
    Effect.gen(function* () {
      yield* World.charge({ idProtection: Amount.make(365) });
      const productId = yield* plan(bringing({ lasts: "always" }));
      const { id } = yield* World.addCustomer();
      yield* World.running(
        id,
        productId,
        { domains: [World.cartDomain("example.com", { extras: ["idProtection"] })] },
        "annually",
      );
      const domain = yield* World.onlyDomain;
      assert.deepStrictEqual(yield* seen(id, domain.id), { costs: 365, otherwise: 1565 });
    }),
  );

  test.effect("costs what others pay from the day on which its service ends", () =>
    Effect.gen(function* () {
      const { customerId, domain, service } = yield* both(bringing({ lasts: "always" }));
      yield* World.onAccount(
        customerId,
        Endings.request(service.id, { kind: "end_of_period", reason: "", stopDomain: false }),
      );
      assert.deepStrictEqual(yield* seen(customerId, domain.id), { costs: 1200, otherwise: null });
      const { includedDomains } = yield* World.onAccount(customerId, Services.view(service.id));
      World.isWith(includedDomains[0], { isIncluded: false, usual: World.dollars(1200) });
      yield* World.liveThrough("2026-01-10");
      assert.deepStrictEqual(yield* owed(customerId), ["domain_renew 1200"]);
    }),
  );

  test.effect("costs what others pay while its service is suspended", () =>
    Effect.gen(function* () {
      const { customerId, domain, service } = yield* both(bringing({ lasts: "always" }));
      yield* Provisioning.suspend(service, { _tag: "Staff", note: "" });
      World.isWith(yield* seen(customerId, domain.id), { costs: 1200 });
      yield* Provisioning.unsuspend(service, "any");
      World.isWith(yield* seen(customerId, domain.id), { costs: 0 });
    }),
  );

  test.effect("follows its service to another plan, which says so before", () =>
    Effect.gen(function* () {
      const { customerId, domain, productId, service } = yield* both(bringing({ lasts: "always" }), "monthly");
      const plain = yield* plan(null, 2000);
      yield* World.makeExchangeable(productId, plain);
      assert.deepStrictEqual(yield* change(customerId, service.id, { productId: plain }), ["example.com 1200"]);
      World.isWith(yield* World.domainNow(domain.id), { includedIn: null });
      World.isWith(yield* seen(customerId, domain.id), { costs: 1200 });
      assert.deepStrictEqual(yield* change(customerId, service.id, { productId }), ["example.com included"]);
      World.isWith(yield* World.domainNow(domain.id), { includedIn: service.id });
      const log = yield* Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "asc" } }));
      const name = { _tag: "Name", name: { en: "Plan 1" } };
      const [lost, gained] = Array.filter(log, ({ activity }) => activity._tag === "DomainEdited");
      World.isWith(lost?.activity, { changes: [{ field: "includedIn", from: name, to: null }] });
      World.isWith(gained?.activity, { changes: [{ field: "includedIn", from: null, to: name }] });
    }),
  );

  test.effect("follows another billing cycle too", () =>
    Effect.gen(function* () {
      const { customerId, domain, service } = yield* both(bringing({ lasts: "always", cycles: ["annually"] }));
      World.isWith(yield* World.domainNow(domain.id), { includedIn: service.id });
      yield* World.setRules({ creditDowngrades: true });
      assert.deepStrictEqual(yield* change(customerId, service.id, { cycle: "monthly" }), ["example.com 1200"]);
      World.isWith(yield* World.domainNow(domain.id), { includedIn: null });
    }),
  );

  test.effect("is what staff make of it, with a service of the same customer that is no add-on", () =>
    Effect.gen(function* () {
      const { customerId, domain, productId, service } = yield* both(bringing(), "monthly");
      const backups = yield* World.addAddon(productId, 100, 0);
      yield* World.order(customerId, {
        products: [{ ...World.cartProduct(backups), parentId: service.id, domain: null }],
      });
      const addon = yield* known(
        Database.use(({ read }) => read.query.services.findFirst({ where: { parentId: service.id } })),
      );
      const stranger = yield* World.addCustomer("Eve");
      const foreign = yield* World.running(stranger.id, yield* plan(null));
      const now = Struct.pick(
        yield* inquiry(Domains.staffView(domain.id)),
        Struct.keys(Struct.omit(DomainEdit.fields, ["agreed", "premiumRenewal"])),
      );
      const edit = (includedIn: ServiceId | null) =>
        World.onAccount(customerId, Domains.edit(domain.id, { ...now, includedIn, agreed: domain.recurringAmount }));
      World.isWith(yield* Effect.flip(edit(foreign.id)), { _tag: "NotFound" });
      World.isWith(yield* Effect.flip(edit(addon.id)), { _tag: "NotFound" });
      yield* edit(service.id);
      World.isWith(yield* seen(customerId, domain.id), { costs: 0, otherwise: 1200 });
      yield* edit(null);
      World.isWith(yield* seen(customerId, domain.id), { costs: 1200 });
    }),
  );

  test.effect("is renewed by somebody else at the price of everybody", () =>
    Effect.gen(function* () {
      const { domain } = yield* both(bringing({ lasts: "always" }));
      const { renewedNames } = yield* inquiry(
        Store.quote(
          {
            products: [],
            domains: [],
            renewals: [],
            renewedServices: [],
            renewedNames: [{ name: domain.name, years: 1 }],
            promotion: null,
          },
          { customerId: null, language: "en" },
        ),
      );
      assert.deepStrictEqual(
        Array.flatMap(renewedNames, ({ lines }) => Array.map(lines, ({ amount, name }) => `${amount} ${name}`)),
        ["1200 Renewal of example.com for 1 year"],
      );
    }),
  );

  test.effect("keeps its price out of a change of prices", () =>
    Effect.gen(function* () {
      yield* both(bringing({ lasts: "always" }));
      const terms = yield* Schema.decodeEffect(PriceChangeOrder)({
        change: {
          _tag: "Held",
          of: { _tag: "Domains", extensions: [], years: [], statuses: [] },
          currency: "USD",
          present: null,
          price: { _tag: "Raised", amount: 100, ending: null },
        },
        count: 0,
        day: World.begin,
        sparesUnlisted: false,
        sparesPromoted: false,
        notice: null,
      });
      World.isWith(yield* inquiry(PriceChanges.preview(terms)), {
        count: 0,
        unmoved: [{ reason: "included", count: 1 }],
      });
    }),
  );

  test.effect("can be renewed for the fee of its registry alone once it is late", () =>
    Effect.gen(function* () {
      yield* World.charge({ grace: Amount.make(500) });
      const { customerId, domain } = yield* both(bringing({ lasts: "always" }));
      yield* operation(
        Effect.gen(function* () {
          const writer = yield* Writer;
          yield* writer.update(tables.tlds).set({ graceDays: 30 });
          yield* writer
            .update(tables.domains)
            .set({ status: "grace", autoRenew: false })
            .where(eq(tables.domains.id, domain.id));
        }),
      );
      yield* World.setDay("2026-01-20");
      const [offer] = (yield* World.onAccount(customerId, Renewals.renewable({}))).entries;
      assert(offer !== undefined);
      assert.deepStrictEqual(Array.map(offer.offers, Struct.get("years")), [1]);
      assert.strictEqual(offer.offers[0]?.price.amount, offer.fee.amount);
    }),
  );
});
