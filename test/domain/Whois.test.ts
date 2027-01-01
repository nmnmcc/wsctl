import { assert, describe, it } from "@effect/vitest";
import { Array, DateTime } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import { HostName } from "#domain/Text";
import { type DomainRecord, movableOn, transferChecks } from "#domain/Whois";

type Registered = Extract<DomainRecord, { readonly _tag: "Registered" }>;

const today = CalendarDate.make("2025-06-30");

const checksOf = (name: string, values: Partial<Registered>) =>
  transferChecks(
    {
      _tag: "Registered",
      name: HostName.make(name),
      answer: "",
      askedAt: DateTime.makeUnsafe("2025-06-30T12:00:00Z"),
      registrar: null,
      abuseContact: null,
      registrant: null,
      registeredOn: CalendarDate.make("2019-01-06"),
      changedOn: null,
      transferredOn: null,
      expiresOn: CalendarDate.make("2026-01-06"),
      statuses: ["client delete prohibited"],
      nameservers: [],
      isSigned: false,
      ...values,
    },
    today,
  );

/** What keeps a name where it is. */
const kept = (name: string, values: Partial<Registered>) =>
  Array.flatMap(checksOf(name, values), ({ check, isPassed }) => (isPassed ? [] : [check]));

/** From when on nothing of that does that ends by itself. */
const freeFrom = (name: string, values: Partial<Registered>) => movableOn(checksOf(name, values));

describe("What a registry says of a name before it goes to another registrar", () => {
  it("keeps one that is locked, on its way, or about to be deleted", () => {
    assert.deepStrictEqual(kept("example.com", {}), []);
    assert.deepStrictEqual(kept("example.com", { statuses: ["client transfer prohibited"] }), ["lock"]);
    assert.deepStrictEqual(kept("example.com", { statuses: ["pending transfer"] }), ["lock"]);
    assert.deepStrictEqual(kept("example.de", { statuses: ["redemption period"] }), ["expiry"]);
  });

  it("keeps one for sixty days after it was registered or moved, unless it is that of a country", () => {
    const registeredOn = CalendarDate.make("2025-05-02");
    const transferredOn = CalendarDate.make("2025-05-01");
    assert.deepStrictEqual(kept("example.com", { registeredOn, transferredOn }), ["registered"]);
    assert.deepStrictEqual(kept("example.com", { transferredOn: registeredOn }), ["transferred"]);
    assert.deepStrictEqual(kept("example.de", { registeredOn, transferredOn: registeredOn }), []);
    assert.deepStrictEqual(kept("xn--e1afmkfd.xn--p1ai", { registeredOn }), []);
    assert.strictEqual(freeFrom("example.com", { registeredOn, transferredOn }), "2025-07-01");
    assert.strictEqual(
      freeFrom("example.com", { registeredOn: transferredOn, transferredOn: registeredOn }),
      "2025-07-01",
    );
    assert.isNull(freeFrom("example.de", { registeredOn }));
    assert.isNull(freeFrom("example.com", { statuses: ["client transfer prohibited"] }));
  });
});
