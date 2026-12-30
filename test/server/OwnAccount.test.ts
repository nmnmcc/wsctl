import { assert, layer } from "@effect/vitest";
import { Array, Effect } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, InvoiceId } from "#domain/Ids";
import type { GatewayName } from "#domain/Modules";
import { CurrencyCode } from "#domain/Text";
import * as Billing from "#server/Billing";
import * as Currencies from "#server/Currencies";
import { correctionPdf, invoicePdf } from "#server/documents/Documents";
import * as EinvoiceFormats from "#server/EinvoiceFormats";
import * as Invoices from "#server/Invoices";
import { inquiry, operation } from "#server/Operation";
import * as Payments from "#server/Payments";

import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const iban = "DE02 1203 0000 0000 2020 51";

/** The account is named once, where bank transfers are set up. */
const offered = Payments.saveGateway({ name: "banktransfer", enabled: true, settings: World.bankAccount });

const billed = (
  customerId: CustomerId,
  { gateway, owed = false }: { readonly gateway?: GatewayName; readonly owed?: boolean } = {},
) =>
  World.onAccount(
    customerId,
    Invoices.raise({
      lines: [
        { kind: "manual", description: "Work", amount: Amount.Amount.make(1489), taxable: false, taxClassId: null },
      ],
      due: CalendarDate.make("2025-02-01"),
      ...(gateway === undefined ? {} : { gateway }),
      owed,
    }),
  );

/** All that is on a document. */
const printed = <E, R>(pdf: Effect.Effect<{ readonly content: Uint8Array }, E, R>) =>
  Effect.map(inquiry(pdf), ({ content }) => new TextDecoder().decode(content));

/** What the mail about an invoice says. */
const written = (customerId: CustomerId, id: InvoiceId) =>
  Effect.gen(function* () {
    yield* Post.clear;
    yield* Post.deliver({ _tag: "Customer", id: customerId }, { _tag: "InvoiceCreated", invoiceId: id });
    return (yield* Post.onlyLetter).text;
  });

layer(Post.layer, { buildPerTest: true })("The bank account of the operator", (test) => {
  test.effect("is on the invoice and in its mail, with all that a transfer needs", () =>
    Effect.gen(function* () {
      yield* offered;
      const { id: customerId } = yield* World.addCustomer();
      const { id, number } = yield* billed(customerId);
      for (const text of [yield* printed(invoicePdf(id)), yield* written(customerId, id)]) {
        for (const part of [iban, "Example Hosting", number ?? "", "One transfer for each invoice."]) {
          assert.include(text, part);
        }
      }
    }),
  );

  test.effect("is read from an invoice in euros by the apps of banks, and stands on what is added to it", () =>
    Effect.gen(function* () {
      yield* offered;
      const euro = CurrencyCode.make("EUR");
      yield* operation(Currencies.add({ code: euro, decimals: 2, rate: 1 }));
      const { id: customerId } = yield* World.addCustomer("Ada", { currency: euro });
      const { id, number } = yield* billed(customerId);
      assert.include(yield* printed(invoicePdf(id)), `EUR14.89\\n\\n\\n${number}`);

      const added = { description: "Travel", amount: Amount.Positive.make(500), taxable: false, taxClassId: null };
      yield* operation(
        Billing.withOwnerOf(id)(
          Billing.debit(id, {
            lines: [added],
            reason: "Forgotten",
            due: CalendarDate.make("2025-02-01"),
            notify: false,
          }),
        ),
      );
      const { corrections } = yield* inquiry(Billing.staffView(id));
      const [note] = yield* Effect.forEach(corrections, (each) => printed(correctionPdf(each.id)));
      assert.include(note, iban);
    }),
  );

  test.effect("is not named to whoever pays in another way", () =>
    Effect.gen(function* () {
      yield* offered;
      const { id: customerId } = yield* World.addCustomer();
      const { id } = yield* billed(customerId, { gateway: "stripe" });
      for (const text of [yield* printed(invoicePdf(id)), yield* written(customerId, id)])
        assert.notInclude(text, iban);
    }),
  );

  test.effect("is not named to whoever is charged by itself, as they would pay twice", () =>
    Effect.gen(function* () {
      yield* offered;
      const { id: customerId } = yield* World.addCustomer();
      yield* World.addPayMethod(customerId);
      const { id } = yield* billed(customerId, { owed: true });
      assert.include(yield* written(customerId, id), "Charged automatically on");
      for (const text of [yield* printed(invoicePdf(id)), yield* written(customerId, id)])
        assert.notInclude(text, iban);
    }),
  );

  test.effect("is all that an XRechnung wants to know of a bank", () =>
    Effect.gen(function* () {
      const lacking = Effect.map(
        inquiry(EinvoiceFormats.list),
        Array.flatMap(({ format, lacking: each }) => (format === "xrechnung" ? each : [])),
      );
      assert.include(yield* lacking, "bankAccount");
      yield* offered;
      assert.notInclude(yield* lacking, "bankAccount");
    }),
  );
});
