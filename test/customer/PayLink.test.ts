import { assert, describe, it } from "@effect/vitest";
import { Array } from "effect";

import { payLink } from "#customer/pages/billing/PayLink";
import { HoldKind } from "#domain/Hold";
import { InvoiceId } from "#domain/Ids";

const id = InvoiceId.make("0198f000-0000-7000-8000-000000000001");

describe("The link to pay an invoice", () => {
  it("is there until a payment is under way, and also where only a reminder waits", () => {
    const payable = Array.filter([null, ...HoldKind.literals], (hold) => payLink({ id, hold }) !== null);
    assert.deepStrictEqual(payable, [null, "Promise", "Postponed", "Objection", "Collections"]);
    assert.strictEqual(payLink({ id, hold: null }), `/invoices/${id}?form=pay`);
  });
});
