import { assert, describe, it } from "@effect/vitest";

import { waitingOf } from "#staff/Waiting";

describe("The numbers of the menu", () => {
  it("are what the queue has below each page, so that they come to its own", () => {
    const { Health, Orders, Queue, Services, Tickets } = waitingOf({ failures: 2 }, [
      { kind: "Order", count: 3, entries: 3 },
      { kind: "Service", count: 1, entries: 1 },
      { kind: "Ticket", count: 2, entries: 2 },
      // Nobody but the customer has to do something about these. They are in the queue alone.
      { kind: "Invoice", count: 7, entries: 1 },
    ]);
    assert.deepStrictEqual([Orders, Services, Tickets, Queue], [3, 1, 2, 7]);
    assert.strictEqual(Health, 2);
  });
});
