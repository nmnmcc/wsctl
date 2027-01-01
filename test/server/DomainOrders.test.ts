import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Redacted, Ref, String } from "effect";
import { TestClock } from "effect/testing";

import { CalendarDate } from "#domain/CalendarDate";
import { Email, HostName } from "#domain/Text";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as DomainOrders from "#server/DomainOrders";
import * as Domains from "#server/Domains";
import * as Failures from "#server/Failures";
import { inquiry, operation } from "#server/Operation";
import * as Registration from "#server/Registration";

import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const recipient = Email.make("desk@registry.example");

/** From now on somebody outside does what is to be done for domains. */
const elsewhere = operation(
  Writer.use((writer) => writer.update(tables.tlds).set({ registrar: null, ordersTo: recipient })),
);

/** The links of the orders that were mailed, the first before the others. */
const links = World.Outside.use(({ mails }) =>
  Effect.map(
    Ref.get(mails),
    Array.flatMap((mail) =>
      mail._tag === "DomainOrdered" ? [Redacted.make(String.replace(/^.*\//u, "")(Redacted.value(mail.link)))] : [],
    ),
  ),
);
const latest = Effect.map(links, (all) => all.at(-1) ?? Redacted.make(""));
const view = (token: Redacted.Redacted) => inquiry(DomainOrders.view(token));
const settle = (...order: Parameters<typeof DomainOrders.settle>) => operation(DomainOrders.settle(...order));
const over = { _tag: "Refused", rule: "link_expired" };
const until = CalendarDate.make("2026-02-03");

/** A domain that is paid, and whose order was mailed. */
const ordered = (values: Parameters<typeof World.cartDomain>[1] = {}) =>
  Effect.gen(function* () {
    yield* elsewhere;
    const { id } = yield* World.addCustomer();
    const { invoice } = yield* World.order(id, { domains: [World.cartDomain("example.com", values)] });
    yield* World.pay(invoice, "paid");
    yield* World.work;
    return yield* World.onlyDomain;
  });

/** Who has read the code of a transfer. */
const readings = Database.use(({ read: { query } }) =>
  Effect.map(
    query.activities.findMany(),
    Array.flatMap(({ activity }) => (activity._tag === "DomainOrderCodeShown" ? [activity.to] : [])),
  ),
);

/** What the staff are left with and when it is due. */
const open = Effect.gen(function* () {
  const { read } = yield* Database;
  const found = yield* read.query.todos.findMany({ where: { doneAt: { isNull: true } } });
  return Array.map(found, ({ dueOn, work }) => [work, dueOn]);
});

layer(World.layer, { buildPerTest: true })("Orders of domains by mail", (test) => {
  test.effect("go to whoever carries them out, whose word is taken for it", () =>
    Effect.gen(function* () {
      const domain = yield* ordered();
      assert.deepStrictEqual(
        [yield* World.mailsOf("DomainOrdered"), yield* World.mailsOf("StaffTodo")],
        [1, 0],
        "the staff have nothing to do",
      );
      assert.deepStrictEqual(yield* open, [["register", CalendarDate.make("2025-01-18")]]);
      World.isWith(yield* inquiry(Domains.staffView(domain.id)), {
        left: "register",
        ordered: { recipient, sentAt: yield* DateTime.now, isOpen: true },
      });

      const token = yield* latest;
      const order = yield* view(token);
      World.isWith(order ?? {}, { work: "register", name: "example.com", years: 1, hasCode: false });

      yield* settle(token, { _tag: "Done", expiresOn: until });
      yield* World.work;
      World.isWith(yield* World.domainNow(domain.id), { status: "active", expiresOn: until });
      assert.strictEqual(yield* World.mailsOf("DomainRegistered"), 1);
      assert.deepStrictEqual(yield* open, []);
      assert.isNull(yield* view(token));
      World.isWith(yield* Effect.flip(settle(token, { _tag: "Done", expiresOn: until })), over);
    }),
  );

  test.effect("tell the code of a transfer only to whoever asks for it", () =>
    Effect.gen(function* () {
      yield* ordered({ kind: "transfer", authCode: "made-up code" });
      const token = yield* latest;
      World.isWith((yield* view(token)) ?? {}, { work: "transfer", hasCode: true });
      const code = yield* operation(DomainOrders.code(token));
      assert.strictEqual(code === null ? null : Redacted.value(code), "made-up code");
      assert.deepStrictEqual(yield* readings, [recipient]);
      World.isWith(yield* Effect.flip(operation(DomainOrders.code(Redacted.make("another")))), over);
      assert.lengthOf(yield* readings, 1);
    }),
  );

  test.effect("say nothing of whom a domain is for, but in the mail", () =>
    Effect.gen(function* () {
      yield* ordered();
      assert.hasAllKeys(yield* view(yield* latest), ["work", "name", "years", "expiresOn", "expiresThen", "hasCode"]);
    }),
  );

  for (const [name, ends] of [
    ["some time", TestClock.adjust("15 days")],
    [
      "somebody else gets those of the extension",
      operation(
        Writer.use((writer) => writer.update(tables.tlds).set({ ordersTo: Email.make("new@registry.example") })),
      ),
    ],
    [
      "nobody gets those of the extension any more",
      operation(Writer.use((writer) => writer.update(tables.tlds).set({ ordersTo: null }))),
    ],
  ] as const) {
    test.effect(`are good no more after ${name}`, () =>
      Effect.gen(function* () {
        const domain = yield* ordered({ kind: "transfer", authCode: "made-up code" });
        const token = yield* latest;
        const sentAt = yield* DateTime.now;
        assert.isNotNull(yield* view(token));
        yield* ends;
        assert.isNull(yield* view(token));
        World.isWith(yield* Effect.flip(operation(DomainOrders.code(token))), over);
        World.isWith(yield* Effect.flip(settle(token, { _tag: "Done", expiresOn: until })), over);
        World.isWith(yield* World.domainNow(domain.id), { status: "pending" });
        World.isWith(yield* inquiry(Domains.staffView(domain.id)), {
          left: "transfer",
          ordered: { recipient, sentAt, isOpen: false },
        });
      }),
    );
  }

  test.effect("are taken at their word only for about the time that was ordered", () =>
    Effect.gen(function* () {
      const domain = yield* ordered();
      const token = yield* latest;
      const through = (day: string) => settle(token, { _tag: "Done", expiresOn: CalendarDate.make(day) });
      World.isWith(yield* Effect.flip(through("2025-01-15")), { _tag: "Refused", rule: "day_not_ahead" });
      World.isWith(yield* Effect.flip(through("2027-01-15")), { _tag: "Refused", rule: "domain_order_day" });
      World.isWith(yield* World.domainNow(domain.id), { status: "pending" });
      yield* through("2026-02-01");
      World.isWith(yield* World.domainNow(domain.id), { status: "active" });
    }),
  );

  test.effect("may bring along what was left of a domain that is transferred", () =>
    Effect.gen(function* () {
      const domain = yield* ordered({ kind: "transfer", authCode: "made-up code" });
      const token = yield* latest;
      const through = (day: string) => settle(token, { _tag: "Done", expiresOn: CalendarDate.make(day) });
      World.isWith(yield* Effect.flip(through("2029-01-15")), { _tag: "Refused", rule: "domain_order_day" });
      yield* through("2026-12-20");
      World.isWith(yield* World.domainNow(domain.id), { status: "active", expiresOn: "2026-12-20" });
    }),
  );

  test.effect("leave it to the staff if it cannot be done, who can order it again", () =>
    Effect.gen(function* () {
      const domain = yield* ordered();
      const first = yield* latest;
      yield* settle(first, { _tag: "Declined", reason: "The name is reserved." });
      yield* World.work;
      World.isWith(yield* World.domainNow(domain.id), { status: "pending" });
      assert.lengthOf(yield* open, 1);
      World.isWith(yield* inquiry(Domains.staffView(domain.id)), { left: "register", ordered: null });
      const [failure] = (yield* inquiry(Failures.list({}))).entries;
      assert(failure !== undefined);
      World.isWith(failure, { trouble: { _tag: "Elsewhere", detail: "The name is reserved." } });

      yield* operation(Failures.retry(failure.id));
      yield* World.work;
      const second = yield* latest;
      assert.isNull(yield* view(first));
      assert.isNotNull(yield* view(second));
      yield* settle(second, { _tag: "Done", expiresOn: until });
      assert.deepStrictEqual(yield* World.failures, []);
    }),
  );

  test.effect("are over once the staff have done it themselves, or ordered it again", () =>
    Effect.gen(function* () {
      const domain = yield* ordered();
      const first = yield* latest;
      yield* World.onAccount(domain.customerId, DomainOrders.again(domain.id));
      yield* World.work;
      const second = yield* latest;
      assert.isNull(yield* view(first));
      assert.isNotNull(yield* view(second));

      yield* World.onAccount(
        domain.customerId,
        Registration.recordWork(domain.id, { work: "register", expiresOn: until }),
      );
      assert.isNull(yield* view(second));
      World.isWith(yield* Effect.flip(World.onAccount(domain.customerId, DomainOrders.again(domain.id))), {
        rule: "domain_not_in_state",
      });
      const { read } = yield* Database;
      assert.isEmpty(yield* read.query.domainOrders.findMany());
    }),
  );
});

layer(Post.layer, { buildPerTest: true })("The mail with an order", (test) => {
  test.effect("has all that is needed but the code", () =>
    Effect.gen(function* () {
      const nameservers = [HostName.make("ns1.example.net"), HostName.make("ns2.example.net")];
      const domain = yield* ordered({ kind: "transfer", authCode: "made-up code", nameservers });
      yield* Post.clear;
      yield* World.onAccount(domain.customerId, DomainOrders.again(domain.id));
      yield* Post.send;
      const { subject, text } = yield* Post.letterTo(recipient);
      assert.strictEqual(subject, "Order: Transfer example.com");
      const { email, givenName, phone } = domain.registrant;
      for (const part of [email, givenName, phone, ...nameservers, "/domain-order/", "Link valid until: 29 Jan 2025"]) {
        assert.include(text, part);
      }
      assert.notInclude(text, "made-up code");
    }),
  );
});
