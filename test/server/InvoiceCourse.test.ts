/** What the page of an invoice tells staff of what was done about it and of what comes next. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Struct } from "effect";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, InvoiceId } from "#domain/Ids";
import { Database } from "#server/database/Database";
import * as InvoiceCourse from "#server/InvoiceCourse";
import * as Invoices from "#server/Invoices";
import { auditAccount, inquiry, known } from "#server/Operation";
import * as OwnInvoices from "#server/OwnInvoices";

import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const at = <Step extends string>(step: Step, day: string) => ({ step, on: CalendarDate.make(day) });

const courseOf = (id: InvoiceId) => inquiry(InvoiceCourse.of(id));

/** The invoice for the second month of a service, which nobody has paid on the day after it was due. */
const late = Effect.gen(function* () {
  const { id: customerId } = yield* World.addCustomer();
  yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
  yield* World.liveThrough("2025-02-01");
  const invoice = yield* known(
    Database.use(({ read }) => read.query.invoices.findFirst({ where: { customerId, status: "unpaid" } })),
  );
  return { customerId, invoice };
});

/** An invoice that is due some weeks from now. */
const owe = (id: CustomerId, cents: number) =>
  World.onAccount(
    id,
    Invoices.raise({
      lines: [{ kind: "manual", description: "Work", amount: Amount.make(cents), taxable: false, taxClassId: null }],
      due: CalendarDate.make("2025-03-01"),
    }),
  );

layer(Post.layer, { buildPerTest: true })("The course of an invoice", (test) => {
  test.effect("has what reminded of it, what was tried in vain, and what comes next until it is paid", () =>
    Effect.gen(function* () {
      const { customerId, invoice } = yield* late;
      assert.deepStrictEqual(yield* courseOf(invoice.id), {
        way: null,
        openedOn: null,
        mails: [],
        failures: [],
        unmatched: null,
        others: [],
        next: [at("reminder", "2025-02-08"), at("notice", "2025-02-16"), at("suspension", "2025-02-18")],
      });

      yield* World.liveThrough("2025-02-08");
      yield* World.liveThrough("2025-02-16");
      yield* World.onAccount(
        customerId,
        auditAccount({
          _tag: "ChargeFailed",
          invoiceId: invoice.id,
          invoice: invoice.number ?? "",
          gateway: "stripe",
          method: "4242",
          amount: World.dollars(1000),
          reason: "card_declined",
          cause: "declined",
        }),
      );
      const { failures, mails, next } = yield* courseOf(invoice.id);
      assert.deepStrictEqual(mails, [at("reminder", "2025-02-08"), at("notice", "2025-02-16")]);
      // The next notice comes on the day of the suspension.
      assert.deepStrictEqual(next, [at("notice", "2025-02-18"), at("suspension", "2025-02-18")]);
      assert.lengthOf(failures, 1);
      World.isWith(failures[0], { gateway: "stripe", method: "4242", cause: "declined", said: "card_declined" });

      yield* World.pay(invoice, "bank-1");
      const paid = yield* courseOf(invoice.id);
      assert.deepStrictEqual(Struct.pick(paid, ["way", "next"]), { way: null, next: [] });
      assert.lengthOf(paid.failures, 1, "what was tried stays");
    }),
  );

  test.effect("tells what else its customer has to pay, and when they opened it, as long as it is not paid", () =>
    Effect.gen(function* () {
      const { customerId, invoice } = yield* late;
      const other = yield* owe(customerId, 500);
      const { id: stranger } = yield* World.addCustomer("Charles Babbage");
      yield* owe(stranger, 700);
      const others = Effect.map(courseOf(invoice.id), (course) =>
        Array.map(course.others, ({ balance, id }) => ({ id, amount: balance.amount })),
      );
      assert.deepStrictEqual(yield* others, [{ id: other.id, amount: 500 }]);

      const opened = Effect.map(courseOf(invoice.id), Struct.get("openedOn"));
      const open = World.onAccount(customerId, OwnInvoices.opened(invoice.id));
      yield* open.pipe(Desk.asAdmin(yield* Desk.addAdmin("Ada")));
      assert.isNull(yield* opened, "staff who look at the account are not its customer");
      yield* open.pipe(World.asCustomer(customerId));
      yield* open.pipe(World.asCustomer(customerId));
      assert.isNotNull(yield* opened);
      const logged = yield* Database.use(({ read }) => read.query.activities.findMany({ where: { customerId } }));
      assert.lengthOf(
        Array.filter(logged, ({ activity }) => activity._tag === "InvoiceOpened"),
        1,
        "it is one visit",
      );
      const elsewhere = World.onAccount(stranger, OwnInvoices.opened(invoice.id)).pipe(World.asCustomer(stranger));
      assert.isTrue(yield* Effect.isFailure(elsewhere));

      yield* World.pay(invoice, "bank-1");
      assert.deepStrictEqual(yield* others, []);
    }),
  );
});
