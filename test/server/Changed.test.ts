/** What the log says of a record that staff have changed: which fields, what they said before, and what they say now. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Redacted, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { agree } from "#domain/Discount";
import type { CustomerId } from "#domain/Ids";
import { Phone } from "#domain/Phone";
import { ServiceEdit } from "#domain/Services";
import * as Accounts from "#server/Accounts";
import { Database } from "#server/database/Database";
import * as Domains from "#server/Domains";
import { inquiry } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as Services from "#server/Services";

import * as World from "../support/world.ts";

/** The last entry of the log about a customer. */
const lastOf = (customerId: CustomerId) =>
  Database.use(({ read }) =>
    Effect.map(
      read.query.activities.findFirst({ where: { customerId }, orderBy: { id: "desc" } }),
      (last) => last?.activity,
    ),
  );

const cost = (cents: number) => ({ _tag: "Money", money: World.dollars(cents) }) as const;

layer(World.layer, { buildPerTest: true })("The log of a change", (test) => {
  test.effect("says of a service what it cost before and costs now, and of a secret only that it is another one", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id } = yield* World.running(customerId, plan);
      const { first, ...view } = yield* inquiry(Services.staffView(id));
      const now = Struct.pick(
        view,
        Struct.keys(Struct.omit(ServiceEdit.fields, ["password", "billing", "firstAmount"])),
      );
      const edit = (values: Partial<ServiceEdit>) =>
        World.onAccount(customerId, Services.edit(id, { ...now, firstAmount: first.amount, ...values }));
      yield* edit({
        billing: {
          _tag: "Recurring",
          cycle: "monthly",
          amount: agree(Amount.make(1200)),
          nextDue: CalendarDate.make("2025-03-01"),
          guaranteedUntil: null,
          completesOn: null,
        },
        password: Redacted.make("another one"),
        notes: "Agreed on the phone",
      });
      World.isWith(yield* lastOf(customerId), {
        _tag: "ServiceEdited",
        changes: [
          { field: "price", from: cost(1000), to: cost(1200) },
          { field: "nextDue", from: { _tag: "Day", day: "2025-02-15" }, to: { _tag: "Day", day: "2025-03-01" } },
          { field: "password", from: null, to: null },
          { field: "notes", from: null, to: null },
        ],
      });
      // Whoever saves it as it is has changed nothing.
      const before = yield* lastOf(customerId);
      yield* edit({ notes: "Agreed on the phone" });
      assert.deepStrictEqual(yield* lastOf(customerId), before);
    }),
  );

  test.effect("says of a domain what its renewal cost before and costs now", () =>
    Effect.gen(function* () {
      const { customer, domain } = yield* World.holding();
      const { agreed: _, ...view } = yield* inquiry(Domains.staffView(domain.id));
      const values = Struct.pick(view, [
        "agreedExtras",
        "expiresOn",
        "gateway",
        "includedIn",
        "language",
        "notes",
        "priceGuaranteedUntil",
        "registrant",
        "registrar",
        "status",
        "years",
      ]);
      yield* World.onAccount(customer.id, Domains.edit(domain.id, { ...values, agreed: agree(Amount.make(1500)) }));
      World.isWith(yield* lastOf(customer.id), {
        _tag: "DomainEdited",
        changes: [{ field: "price", from: cost(1200), to: cost(1500) }],
      });
      const { orderId } = yield* World.domainNow(domain.id);
      assert(orderId !== null);
      const [inOrder] = (yield* inquiry(Orders.staffView(orderId))).domains;
      World.isWith(inOrder ?? {}, {
        recurring: World.dollars(1200),
        now: { years: values.years, recurring: World.dollars(1500) },
      });
    }),
  );

  test.effect("says of a customer which number they had before", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer("Lena Schmidt", { phone: Phone.make("+4930901820") });
      yield* World.onAccount(id, Accounts.edit({ phone: Phone.make("+4930901821"), company: "Schmidt & Co." }));
      const last = yield* lastOf(id);
      assert(last?._tag === "ProfileChanged");
      assert.sameDeepMembers(Array.fromIterable(last.changes ?? []), [
        { field: "phone", from: World.written("+49 30 901820"), to: World.written("+49 30 901821") },
        { field: "company", from: null, to: World.written("Schmidt & Co.") },
      ]);
    }),
  );
});
