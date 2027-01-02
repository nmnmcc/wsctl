import { assert, describe, it } from "@effect/vitest";
import { DateTime } from "effect";

import { heldBy, nothingCounts, signalsIn } from "#domain/OrderSignals";
import { CountryCode } from "#domain/Text";

const country = (code: string) => CountryCode.make(code);
const calm = {
  country: { customer: country("FR"), card: country("FR"), network: null },
  email: null,
  account: { openedAt: DateTime.makeUnsafe("2024-01-01"), isNew: false },
  earlier: { count: 0, refunded: 0 },
  failedPayments: 2,
  sameAddress: null,
  frauds: [],
  hosted: [],
} as const;

describe("The signals of an order", () => {
  it("are what was found, and never what nobody knows", () => {
    assert.deepStrictEqual(signalsIn(calm), []);
    assert.deepStrictEqual(signalsIn({ ...calm, country: { customer: null, card: country("US"), network: null } }), []);
    assert.deepStrictEqual(
      signalsIn({
        ...calm,
        country: { ...calm.country, network: country("US") },
        account: { ...calm.account, isNew: true },
        failedPayments: 3,
      }),
      ["network_country", "account_new", "payments_failed"],
    );
  });

  it("hold an order together from 100 points on, and say how much each of them counted", () => {
    const some = { ...nothingCounts, account_new: 40, email_free: 60, card_country: 100 };
    assert.isNull(heldBy(["account_new"], some));
    assert.isNull(heldBy(["account_new", "fraud_before"], some));
    assert.deepStrictEqual(heldBy(["account_new", "email_free", "fraud_before"], some), [
      { signal: "account_new", points: 40 },
      { signal: "email_free", points: 60 },
    ]);
    assert.deepStrictEqual(heldBy(["card_country"], some), [{ signal: "card_country", points: 100 }]);
  });
});
