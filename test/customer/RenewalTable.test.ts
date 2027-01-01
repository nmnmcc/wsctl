import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";

import { nextPrice } from "#customer/pages/renewals/RenewalTable";
import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Money } from "#domain/Money";
import { type Installment, sumOfPayments } from "#domain/Renewals";
import { CurrencyCode } from "#domain/Text";

const currency: Money["currency"] = { code: CurrencyCode.make("EUR"), decimals: 2 };
const due = (day: string, amount: number): Installment => ({
  day: CalendarDate.make(day),
  price: { amount: Amount.make(amount), currency },
});

/** From when something costs how much that is due next on 15 January for €8.57. */
const later = (...payments: ReadonlyArray<Installment>) =>
  Option.getOrNull(
    Option.map(nextPrice({ ...due("2027-01-15", 857), payments }), ({ day, price }) => [day, price.amount]),
  );

describe("What renews itself", () => {
  it("says from which day on another price holds", () => {
    const january = due("2027-01-15", 857);
    assert.deepStrictEqual<unknown>(later(january, due("2027-02-15", 910), due("2027-03-15", 910)), [
      "2027-02-15",
      910,
    ]);
    assert.isNull(later(january, due("2027-02-15", 857)));
    // What is late already may have cost something else, which is over.
    assert.isNull(later(due("2026-12-15", 700), january, due("2027-02-15", 857)));
    assert.isNull(later());
  });

  it("says that a sum is about what it says as soon as one of its payments is", () => {
    const [january, february] = [due("2027-01-15", 857), due("2027-02-15", 910)];
    const foreseen: Installment = { ...february, price: { ...february.price, isEstimate: true } };
    assert.deepStrictEqual(sumOfPayments([january, february]), Option.some(due("2027-02-15", 1767).price));
    assert.deepStrictEqual(
      sumOfPayments([january, foreseen]),
      Option.some<Money>({ amount: Amount.make(1767), currency, isEstimate: true }),
    );
    assert.deepStrictEqual(sumOfPayments([]), Option.none());
  });
});
