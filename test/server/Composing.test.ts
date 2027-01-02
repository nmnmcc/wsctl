import { assert, layer } from "@effect/vitest";
import { Array, Effect, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { PlanInput } from "#domain/Billables";
import { CalendarDate } from "#domain/CalendarDate";
import type { Composition } from "#domain/Composing";
import type { CustomerId, InvoiceId } from "#domain/Ids";
import * as Rate from "#domain/Rate";
import * as Billables from "#server/Billables";
import * as Billing from "#server/Billing";
import * as Charging from "#server/Charging";
import * as Composing from "#server/Composing";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Ledger from "#server/Ledger";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as Renewals from "#server/Renewals";
import * as Services from "#server/Services";

import { answerOf, telling } from "../support/desk.ts";
import * as World from "../support/world.ts";

const nothing: Composition = {
  services: [],
  domains: [],
  billables: [],
  lines: [],
  due: CalendarDate.make("2025-02-01"),
  notes: "",
  isDraft: false,
  notify: true,
};

const compose = (customerId: CustomerId, chosen: Partial<Composition>) =>
  World.onAccount(customerId, Composing.compose({ ...nothing, ...chosen }));

const upcomingOf = (customerId: CustomerId) => inquiry(ofAccount(customerId)(Renewals.upcoming));

const linesOf = (id: InvoiceId) =>
  Effect.map(World.invoiceNow(id), ({ items }) => Array.map(items, ({ amount, kind }) => [kind, amount]));

/** A customer with a service and a domain for a year, and two things that wait to be invoiced. */
const begin = Effect.fnUntraced(function* () {
  const { id } = yield* World.addCustomer();
  const product = yield* World.addProduct({ prices: { annually: 10_000 } });
  const service = yield* World.running(id, product, { domains: [World.cartDomain("example.com")] }, "annually");
  const note = (description: string, plan: PlanInput) =>
    World.onAccount(
      id,
      Billables.add({
        description,
        doneOn: null,
        worth: { _tag: "Hours", hours: 1.5, rate: Amount.Price.make(6000) },
        taxable: false,
        taxClassId: null,
        plan,
        note: "",
      }),
    );
  const held = yield* note("Archive of old mails", { _tag: "Held" });
  const next = yield* note("Security check", { _tag: "NextInvoice" });
  const domain = yield* World.onlyDomain;
  return { id, service, domain, held, next };
});

layer(World.layer, { buildPerTest: true })("An invoice that staff put together", (test) => {
  test.effect("has what waits, what is renewed early and lines of its own, and is mailed if they want it so", () =>
    Effect.gen(function* () {
      const { domain, held, id, service } = yield* begin();
      const chosen = {
        services: [service.id],
        domains: [domain.id],
        billables: [held],
        lines: [{ description: "Contract by post", amount: Amount.Amount.make(450), taxable: false, taxClassId: null }],
        notes: "Thank you",
      };
      const mails = yield* telling(compose(id, chosen));
      assert.deepStrictEqual(mails, ["InvoiceCreated to Customer"]);
      const [invoice, ...more] = yield* World.unpaid(id);
      assert(invoice !== undefined);
      assert.lengthOf(more, 0);
      World.isWith(invoice, { dueOn: "2025-02-01", notes: "Thank you", total: 10_000 + 1200 + 9000 + 450 });
      assert.deepStrictEqual<unknown>(yield* linesOf(invoice.id), [
        ["service", 10_000],
        ["domain_renew", 1200],
        ["manual", 9000],
        ["manual", 450],
      ]);
      // What nobody chose waits on, also what goes with the next invoice that wsctl issues.
      const { billables, domains, services } = yield* upcomingOf(id);
      assert.deepStrictEqual(Array.map(billables, Struct.get("description")), ["Security check"]);
      assert.deepStrictEqual(
        Array.map([...services, ...domains], ({ unpaid }) => unpaid?.id),
        [invoice.id, invoice.id],
      );
      assert.deepStrictEqual(yield* telling(compose(id, { lines: chosen.lines, notify: false })), []);
    }),
  );

  test.effect("is refused if nothing is on it, or something of somebody else", () =>
    Effect.gen(function* () {
      const { domain, held, id, service } = yield* begin();
      const other = yield* World.addCustomer("Lena");
      assert.deepStrictEqual(
        yield* Effect.forEach(
          [{}, { services: [service.id] }, { domains: [domain.id] }, { billables: [held] }],
          (chosen) => answerOf(compose(other.id, chosen)),
        ),
        ["nothing_to_invoice", "NotFound", "NotFound", "NotFound"],
      );
      // Nobody writes one that is overdue as it comes, and nobody finds another day on it than they have written.
      const late = { services: [service.id], due: CalendarDate.make("2020-01-31") };
      assert.strictEqual(yield* answerOf(compose(id, late)), "due_too_early");
      assert.strictEqual(yield* answerOf(compose(id, { ...late, isDraft: true })), "due_too_early");
    }),
  );

  test.effect("is shown as it would be, without anything of it being done", () =>
    Effect.gen(function* () {
      const { held, id, service } = yield* begin();
      const before = yield* upcomingOf(id);
      const seen = yield* Composing.preview(id, {
        ...nothing,
        services: [service.id],
        billables: [held],
        isDraft: true,
      });
      World.isWith(seen, { status: "unpaid", number: "INV-2", dueOn: "2025-02-01" });
      assert.strictEqual(seen.total.amount, 19_000);
      assert.lengthOf(yield* World.unpaid(id), 0);
      assert.deepStrictEqual(yield* upcomingOf(id), before);
    }),
  );

  test.effect("bills nothing twice while it is a draft, and everything again once that is deleted", () =>
    Effect.gen(function* () {
      const { domain, held, id, service } = yield* begin();
      const before = yield* upcomingOf(id);
      const chosen = { services: [service.id], domains: [domain.id], billables: [held], isDraft: true };
      const draft = yield* compose(id, chosen);
      World.isWith(yield* World.invoiceNow(draft), { status: "draft", total: 20_200 });
      const during = yield* upcomingOf(id);
      assert.deepStrictEqual(
        Array.map([...during.services, ...during.domains], ({ unpaid }) => unpaid?.id),
        [draft, draft],
      );
      assert.deepStrictEqual(
        yield* Effect.forEach([{ services: [service.id] }, { domains: [domain.id] }, { billables: [held] }], (again) =>
          answerOf(compose(id, again)),
        ),
        ["invoice_renewal_exists", "invoice_renewal_exists", "nothing_to_invoice"],
      );

      yield* operation(Billing.withOwnerOf(draft)(Billing.removeDraft(draft)));
      assert.deepStrictEqual(yield* upcomingOf(id), before);
    }),
  );

  test.effect("loses what it renews while it is a draft, if that ends", () =>
    Effect.gen(function* () {
      const { held, id, service } = yield* begin();
      const draft = yield* compose(id, { services: [service.id], billables: [held], isDraft: true });
      yield* World.onAccount(
        id,
        Effect.flatMap(Services.serviceOf(service.id), (one) => Services.unbill([one])),
      );
      assert.deepStrictEqual<unknown>(yield* linesOf(draft), [["manual", 9000]]);
    }),
  );

  const work = {
    description: "Move of a website",
    amount: Amount.Amount.make(4900),
    taxable: true,
    taxClassId: null,
  };
  const edit = { due: nothing.due, notes: "Moved on Monday", lines: [work] };

  test.effect(
    "goes to another customer while it is a draft, with their taxes, unless something on it is of the first",
    () =>
      Effect.gen(function* () {
        const { held, id } = yield* begin();
        const other = yield* World.addCustomer("Lena", { taxExempt: true });
        yield* World.setRules({ taxes: true });
        yield* operation(
          Writer.use((writer) =>
            writer.insert(tables.taxRules).values({ name: { en: "VAT" }, level: 1, rate: Rate.Rate.make(20_000) }),
          ),
        );
        const give = (draft: InvoiceId, customer: CustomerId) =>
          operation(Composing.rewrite(draft, { ...edit, customer }));

        const draft = yield* compose(id, { lines: [{ ...work, amount: Amount.Amount.make(100) }], isDraft: true });
        assert.strictEqual(yield* give(draft, id), draft);
        World.isWith(yield* World.invoiceNow(draft), { customerId: id, subtotal: 4900, total: 5880 });
        const moved = yield* give(draft, other.id);
        assert.notStrictEqual(moved, draft);
        World.isWith(yield* World.invoiceNow(moved), {
          customerId: other.id,
          status: "draft",
          notes: "Moved on Monday",
          subtotal: 4900,
          total: 4900,
        });
        assert.strictEqual(yield* answerOf(give(draft, id)), "NotFound");

        const owned = yield* compose(id, { lines: [work], billables: [held], isDraft: true });
        const { items } = yield* World.invoiceNow(owned);
        const all = Array.map(items, Struct.pick(["id", "description", "amount", "taxable", "taxClassId"]));
        const giveAll = operation(Composing.rewrite(owned, { ...edit, lines: all, customer: other.id }));
        assert.strictEqual(yield* answerOf(giveAll), "draft_not_for_others");
        assert.isFalse((yield* inquiry(Billing.staffView(owned))).draft?.isForOthers);

        const issued = yield* operation(Composing.issue(moved, { announce: false }));
        assert.strictEqual(yield* answerOf(give(issued, id)), "invoices_final");
      }),
  );

  test.effect("is issued as it is written last, and paid from the credit if whoever issues it wants that", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      yield* World.onAccount(id, Ledger.grant(Amount.Amount.make(2000), { _tag: "Adjusted", note: "" }));
      const drafted = compose(id, { lines: [{ ...work, taxable: false }], isDraft: true });
      const issue = (usesCredit?: boolean) =>
        Effect.gen(function* () {
          const draft = yield* drafted;
          const written = { ...edit, lines: [{ ...work, amount: Amount.Amount.make(500), taxable: false }] };
          const issuance = { announce: true, edit: written, ...(usesCredit === undefined ? {} : { usesCredit }) };
          const mails = yield* telling(operation(Composing.issue(draft, issuance)));
          const { credit, notes, status } = yield* World.invoiceNow(draft);
          assert.strictEqual(notes, "Moved on Monday");
          return [status, credit, mails] as const;
        });
      assert.deepStrictEqual<unknown>(yield* issue(false), ["unpaid", 0, ["InvoiceCreated to Customer"]]);
      const { draft } = yield* inquiry(Billing.staffView(yield* drafted));
      assert.deepStrictEqual(draft && Struct.omit(draft, ["writtenAt"]), {
        credit: World.dollars(2000),
        usesCredit: true,
        isForOthers: true,
      });
      assert.deepStrictEqual<unknown>((yield* issue(true)).slice(0, 2), ["paid", 500]);
      assert.deepStrictEqual<unknown>((yield* issue()).slice(0, 2), ["paid", 500]);
      yield* World.onAccount(
        id,
        Effect.flatMap(Charging.view, (now) => Charging.choose({ ...now, usesCredit: false })),
      );
      assert.deepStrictEqual<unknown>((yield* issue()).slice(0, 2), ["unpaid", 0]);
      assert.deepStrictEqual<unknown>((yield* issue(true)).slice(0, 2), ["paid", 500]);
    }),
  );
});
