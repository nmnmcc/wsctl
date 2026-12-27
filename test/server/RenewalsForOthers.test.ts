import { assert, layer } from "@effect/vitest";
import { Array, Effect, Ref, String, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { agree } from "#domain/Discount";
import type { CustomerId, DomainId, OrderId } from "#domain/Ids";
import { CountryCode, Email, HostName } from "#domain/Text";
import * as Acceptance from "#server/Acceptance";
import { Actor } from "#server/Actor";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Domains from "#server/Domains";
import * as FirstOrders from "#server/FirstOrders";
import { inquiry, operation } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as RenewalsForOthers from "#server/RenewalsForOthers";
import * as Store from "#server/Store";

import * as World from "../support/world.ts";

const here = Effect.provideService(Actor, { _tag: "Guest", ip: "198.51.100.7" } as const);
const cents = (amount: number) => Amount.make(amount);

const cartOf = (...names: ReadonlyArray<string>) => ({
  products: [],
  domains: [],
  renewals: [],
  renewedServices: [],
  renewedNames: Array.map(names, (name) => ({ name: HostName.make(name), years: 1 })),
  promotion: null,
});

const quoted = (cart: ReturnType<typeof cartOf>, customerId: CustomerId | null = null) =>
  inquiry(Store.quote(cart, { customerId, language: "en", currency: World.usd })).pipe(here);

const refusals = (asked: ReturnType<typeof quoted>) =>
  Effect.map(asked, ({ renewedNames }) => Array.map(renewedNames, ({ refusal }) => refusal?.rule));

/** Has somebody who has no account yet renew a domain of whoever has it. */
const orderAsVisitor = (cart = cartOf("example.com")) =>
  FirstOrders.place({
    account: {
      name: "Eva Example",
      reading: "",
      company: "",
      address: { country: CountryCode.make("DE"), area: "" },
      phone: null,
      taxId: "",
      language: "en",
      timeZone: null,
      marketing: "none",
      email: Email.make("eva@example.com"),
      currency: World.usd,
    },
    order: { cart, registrant: null, gateway: null, notes: "", referrer: null },
  }).pipe(here);

const paidUntil = (id: DomainId) => Effect.map(World.domainNow(id), ({ nextDue }): string => nextDue);
const renewed = World.Outside.use(({ calls }) => Effect.map(Ref.get(calls), Array.filter(String.startsWith("renew"))));
const owedBy = (id: CustomerId) =>
  Effect.map(
    World.unpaid(id),
    Array.map(({ items }) => Array.map(items, ({ amount, kind }) => `${kind} ${amount}`)),
  );
const ordered = (customerId: CustomerId, id: OrderId) => World.onAccount(customerId, Orders.view(id));

layer(World.layer, { buildPerTest: true })("A domain that somebody else renews", (test) => {
  test.effect("costs what the list says, and tells nothing but until when it is paid", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding();
      const { renewals, renewedNames, total } = yield* quoted(cartOf("example.com"));
      assert.strictEqual(total, 1200);
      assert.deepStrictEqual(renewals, []);
      assert.deepStrictEqual(renewedNames, [
        {
          name: domain.name,
          refusal: null,
          lines: [{ name: "Renewal of example.com for 1 year", details: [], amount: cents(1200) }],
          period: { start: CalendarDate.make("2026-01-15"), end: CalendarDate.make("2027-01-15") },
          years: [1],
        },
      ]);

      // What was agreed with whoever has it is no price for others, not even where the list has none.
      yield* World.onAccount(domain.customerId, Domains.update(domain.id, { recurringAmount: agree(cents(700)) }));
      assert.strictEqual((yield* quoted(cartOf("example.com"))).total, 1200);
      yield* operation(Writer.use((writer) => writer.update(tables.tldPrices).set({ renew: null })));
      assert.deepStrictEqual(yield* refusals(quoted(cartOf("example.com"))), ["name_not_renewable"]);
      assert.strictEqual((yield* quoted(cartOf("example.com"), domain.customerId)).total, 700);
    }),
  );

  test.effect("is not told apart from one that nobody has here if it cannot be renewed", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding({}, { renewDaysBefore: 30 });
      const { renewedNames, total } = yield* quoted(cartOf("example.com", "nobody.com"));
      assert.strictEqual(total, 0);
      const [there, nowhere] = Array.map(renewedNames, Struct.omit(["name"]));
      assert.deepStrictEqual(
        { ...there, refusal: there?.refusal?.rule },
        { ...nowhere, refusal: "name_not_renewable" },
      );
      World.isWith(yield* Effect.flip(orderAsVisitor()), {
        _tag: "Refused",
        rule: "name_not_renewable",
        part: "renewedNames.0",
      });
      assert.strictEqual(yield* paidUntil(domain.id), "2026-01-15");
    }),
  );

  test.effect("gets its years once they are paid, and whoever has it owes nothing for them", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding();
      yield* World.liveThrough("2026-01-02");
      assert.deepStrictEqual(yield* owedBy(domain.customerId), [["domain_renew 1200"]]);

      const { invoice, order } = yield* orderAsVisitor();
      yield* World.work;
      assert.notStrictEqual(invoice.customerId, domain.customerId);
      assert.isFalse(invoice.owed);
      assert.deepStrictEqual(yield* owedBy(invoice.customerId), [["domain_renew_other 1200"]]);
      // Nobody makes anything of somebody else's account by an order that they may never pay.
      assert.deepStrictEqual(yield* owedBy(domain.customerId), [["domain_renew 1200"]]);
      assert.strictEqual(yield* paidUntil(domain.id), "2026-01-15");
      World.isWith((yield* ordered(invoice.customerId, order.id)).renewalsForOthers[0], {
        name: domain.name,
        years: 1,
        isMade: false,
      });

      yield* World.pay(invoice, "for a friend");
      yield* World.work;
      assert.strictEqual(yield* paidUntil(domain.id), "2027-01-15");
      assert.deepStrictEqual(yield* renewed, ["renew 1 example.com"]);
      assert.deepStrictEqual(yield* owedBy(domain.customerId), []);
      const { renewals, renewalsForOthers, status } = yield* ordered(invoice.customerId, order.id);
      assert.strictEqual(status, "active");
      assert.deepStrictEqual(renewals, []);
      World.isWith(renewalsForOthers[0], { isMade: true });
      assert.deepStrictEqual(renewalsForOthers[0]?.billed?.price, World.dollars(1200));

      // The log of whoever has it says that, and not who it was.
      const [activity] = yield* Database.use(({ read }) =>
        read.query.activities.findMany({ where: { customerId: domain.customerId }, orderBy: { id: "desc" } }),
      ).pipe(Effect.map(Array.filter(({ activity: { _tag } }) => _tag === "DomainRenewedByOther")));
      assert.deepStrictEqual(activity?.activity, {
        _tag: "DomainRenewedByOther",
        ...Domains.reference(domain),
        years: 1,
        until: CalendarDate.make("2027-01-15"),
      });
      yield* World.liveThrough("2026-02-01");
      assert.deepStrictEqual(yield* owedBy(domain.customerId), []);
      yield* World.liveThrough("2027-01-02");
      assert.deepStrictEqual(yield* owedBy(domain.customerId), [["domain_renew 1200"]]);
    }),
  );

  test.effect("is renewed once, whatever happens to the payment", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding();
      const { invoice } = yield* orderAsVisitor();
      yield* World.pay(invoice, "paid");
      yield* World.work;
      const { read } = yield* Database;
      const [renewal] = yield* read.query.renewalsForOthers.findMany();
      assert(renewal !== undefined);
      const work = { renewalId: renewal.id, invoiceId: invoice.id };
      yield* RenewalsForOthers.make(work);
      assert.strictEqual(yield* paidUntil(domain.id), "2027-01-15");
    }),
  );

  test.effect("is paid for with what is renewed together with it, and with the fee for being late", () =>
    Effect.gen(function* () {
      yield* World.charge({ idProtection: cents(365), grace: cents(500) });
      const { domain } = yield* World.holding({ extras: ["idProtection"] }, { graceDays: 10 });
      assert.strictEqual((yield* quoted(cartOf("example.com"))).total, 1565);
      yield* World.onAccount(domain.customerId, Domains.setAutoRenew(domain.id, false));
      yield* World.liveThrough("2026-01-16");
      const { renewedNames, total } = yield* quoted(cartOf("example.com"));
      assert.strictEqual(total, 2065);
      assert.deepStrictEqual(
        Array.map(renewedNames[0]?.lines ?? [], ({ amount, name }) => `${name}: ${amount}`),
        ["Renewal of example.com for 1 year: 1565", "Late renewal fee for example.com: 500"],
      );
      const { invoice, order } = yield* orderAsVisitor();
      yield* World.pay(invoice, "back");
      yield* World.work;
      assert.strictEqual(yield* paidUntil(domain.id), "2027-01-15");
      assert.strictEqual((yield* World.domainNow(domain.id)).status, "active");
      const { renewalsForOthers } = yield* ordered(invoice.customerId, order.id);
      assert.deepStrictEqual(
        Array.map(renewalsForOthers, ({ billed }) => billed?.price),
        [World.dollars(2065)],
      );
      // Nothing is left for whoever has it to pay, now or with the next renewal.
      yield* World.onAccount(domain.customerId, Domains.setAutoRenew(domain.id, true));
      yield* World.liveThrough("2026-12-20");
      assert.deepStrictEqual(yield* owedBy(domain.customerId), []);
      yield* World.liveThrough("2027-01-02");
      assert.deepStrictEqual(yield* owedBy(domain.customerId), [["domain_renew 1200", "domain_extra 365"]]);
    }),
  );

  test.effect("is renewed as usual if it is the customer's own", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding();
      const { invoice } = yield* World.order(domain.customerId, cartOf("example.com"));
      assert.deepStrictEqual(yield* owedBy(domain.customerId), [["domain_renew 1200"]]);
      yield* World.pay(invoice, "own");
      yield* World.work;
      assert.strictEqual(yield* paidUntil(domain.id), "2027-01-15");
      const twice = { ...cartOf("example.com"), renewals: [{ domainId: domain.id, years: 1 }] };
      World.isWith(yield* Effect.flip(World.order(domain.customerId, twice)), {
        _tag: "Refused",
        rule: "name_not_renewable",
      });
    }),
  );

  test.effect("waits for staff if they look at the orders of new customers", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding();
      yield* World.setRules({ checkNewCustomers: true });
      const { invoice, order } = yield* orderAsVisitor();
      yield* World.pay(invoice, "with a card of somebody");
      yield* World.work;
      assert.strictEqual(yield* paidUntil(domain.id), "2026-01-15");
      assert.strictEqual((yield* ordered(invoice.customerId, order.id)).status, "pending");
      yield* operation(Orders.withOwnerOf(order.id)(Acceptance.accept(order.id)));
      yield* World.work;
      assert.strictEqual(yield* paidUntil(domain.id), "2027-01-15");
      World.isWith((yield* ordered(invoice.customerId, order.id)).renewalsForOthers[0], { isMade: true });
    }),
  );

  test.effect("is told to staff if it is gone by the time that it is paid", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding();
      const { invoice } = yield* orderAsVisitor();
      yield* World.onAccount(domain.customerId, Domains.update(domain.id, { status: "transferred_away" }));
      yield* World.pay(invoice, "too late");
      yield* World.work;
      assert.strictEqual(yield* paidUntil(domain.id), "2026-01-15");
      const [failure] = yield* World.failures;
      World.isWith(failure, {
        subject: "example.com",
        trouble: { _tag: "Rule", rule: "name_not_renewable", detail: null },
      });
      World.isWith(failure?.job, { _tag: "RenewForOther", invoiceId: invoice.id });
    }),
  );

  test.effect("is asked for only so often, by the number of names", () =>
    Effect.gen(function* () {
      const names = Array.makeBy(50, (index) => `name${index}.com`);
      yield* Effect.replicateEffect(quoted(cartOf(...names)), 6);
      World.isWith(yield* Effect.flip(quoted(cartOf("example.com"))), { _tag: "TooMany", policy: "renewed names" });
    }),
  );
});
