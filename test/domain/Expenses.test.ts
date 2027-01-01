import { assert, describe, test } from "@effect/vitest";
import { Option, Schema } from "effect";

import { ExpenseInput } from "#domain/Expenses";

const rent: typeof ExpenseInput.Encoded = {
  paidOn: "2025-01-10",
  supplier: "Rack & Power Ltd",
  description: "Servers in January",
  reference: "RE-1",
  currency: "EUR",
  amount: 119_00,
  tax: 19_00,
  account: null,
  gateway: { other: "Bank" },
  note: "",
  supplierInvoiceId: null,
};

const isTaken = (values: Partial<typeof ExpenseInput.Encoded>) =>
  Option.isSome(Schema.decodeOption(ExpenseInput)({ ...rent, ...values }));

describe("An expense", () => {
  test("has a tax that is a part of its amount, and nothing else", () => {
    assert.isTrue(isTaken({}));
    assert.isTrue(isTaken({ tax: 0 }));
    // The customs charge nothing but tax.
    assert.isTrue(isTaken({ amount: 19_00 }));
    assert.isFalse(isTaken({ amount: 18_99 }));
    assert.isFalse(isTaken({ tax: -1 }));
  });

  test("is below zero for what came back, with its tax", () => {
    assert.isTrue(isTaken({ amount: -119_00, tax: -19_00 }));
    assert.isFalse(isTaken({ amount: -119_00 }));
    assert.isFalse(isTaken({ amount: 0, tax: 0 }));
  });
});
