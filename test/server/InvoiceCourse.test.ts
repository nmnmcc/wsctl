/** What the page of an invoice tells staff of what was done about it and of what comes next. */
import { assert, layer } from "@effect/vitest";
import { Effect, Struct } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import type { InvoiceId } from "#domain/Ids";
import { Database } from "#server/database/Database";
import * as InvoiceCourse from "#server/InvoiceCourse";
import { auditAccount, inquiry, known } from "#server/Operation";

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

layer(Post.layer, { buildPerTest: true })("The course of an invoice", (test) => {
  test.effect("has what reminded of it, what was tried in vain, and what comes next until it is paid", () =>
    Effect.gen(function* () {
      const { customerId, invoice } = yield* late;
      assert.deepStrictEqual(yield* courseOf(invoice.id), {
        way: null,
        mails: [],
        failures: [],
        unmatched: null,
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
      World.isWith(failures[0], { gateway: "stripe", method: "4242", cause: "declined" });

      yield* World.pay(invoice, "bank-1");
      const paid = yield* courseOf(invoice.id);
      assert.deepStrictEqual(Struct.pick(paid, ["way", "next"]), { way: null, next: [] });
      assert.lengthOf(paid.failures, 1, "what was tried stays");
    }),
  );
});
