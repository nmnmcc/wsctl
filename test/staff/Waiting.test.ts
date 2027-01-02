import { assert, describe, it } from "@effect/vitest";

import { problemsIn } from "#domain/Health";
import { waitingOf } from "#staff/Waiting";

describe("The numbers of the menu", () => {
  it("are what the queue has below each page, so that they come to its own", () => {
    const { Health, Orders, Queue, Services, Tickets } = waitingOf(
      { failures: 2 },
      [
        { kind: "Order", count: 3, entries: 3 },
        { kind: "Service", count: 1, entries: 1 },
        { kind: "Ticket", count: 2, entries: 2 },
        // Nobody but the customer has to do something about these. They are in the queue alone.
        { kind: "Invoice", count: 7, entries: 1 },
      ],
      undefined,
    );
    assert.deepStrictEqual([Orders, Services, Tickets, Queue], [3, 1, 2, 7]);
    assert.strictEqual(Health, 2);
  });

  it("have everything that is not well with the installation, and each job that has failed once", () => {
    const problems = problemsIn([
      { _tag: "BackupLate", isPlanned: false, madeAt: null },
      { _tag: "WorkFailed", jobs: 2 },
      { _tag: "VariableUnknown", names: ["WSCTL_PROT"] },
    ]);
    assert.strictEqual(problems, 4);
    const { Health } = waitingOf({ failures: 2 }, [], problems);
    assert.strictEqual(Health, 4);
  });
});
