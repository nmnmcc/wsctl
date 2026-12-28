/** What the pages of the settings say of how much there is of what their rules are about. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";
import { TestClock } from "effect/testing";

import { Amount } from "#domain/Amount";
import { CurrencyCode } from "#domain/Text";
import * as Ledger from "#server/Ledger";
import { inquiry } from "#server/Operation";
import * as SettingsScope from "#server/SettingsScope";

import { addAdmin, addDepartment, addStatus, answer, open } from "../support/desk.ts";
import * as World from "../support/world.ts";

const seen = inquiry(SettingsScope.view);

const grant = (amount: number) => Ledger.grant(Amount.make(amount), { _tag: "Adjusted", note: "Sorry" });

layer(World.layer, { buildPerTest: true })("What the settings are about", (test) => {
  test.effect("is how many customers have or get something", () =>
    Effect.gen(function* () {
      World.isWith((yield* seen).invoices, { holders: 0, payers: 0 });
      const { id: ada } = yield* World.addCustomer("Ada Lovelace", { marketing: "all" });
      const { id: grace } = yield* World.addCustomer("Grace Hopper", {
        marketing: "quarterly",
        currency: CurrencyCode.make("JPY"),
      });
      yield* World.addCustomer("Lena Schmidt");
      yield* World.onAccount(ada, grant(500));
      yield* World.onAccount(grace, grant(300));
      yield* World.addPayMethod(ada, "card");
      yield* World.addPayMethod(ada, "another card");
      const { accounts, invoices } = yield* seen;
      assert.deepStrictEqual(accounts, { readers: 2 });
      World.isWith(invoices, { holders: 2, payers: 1 });
      // 300 yen are two dollars.
      assert.strictEqual(invoices.credit.amount, 700);
    }),
  );

  test.effect("is how many tickets wait, and which of them close soon", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const desk = yield* addDepartment("Help");
      const patient = yield* addDepartment("Patient", { closesAfter: 200 });
      const admin = yield* addAdmin("Ann");
      yield* World.setRules({ closeTicketsAfter: 72 });
      const asked = yield* addStatus("We have asked", "resting");
      yield* open(id, desk);
      yield* answer(admin, (yield* open(id, desk)).id, { status: asked });
      yield* answer(admin, (yield* open(id, patient)).id, { status: asked });
      World.isWith((yield* seen).support, { open: 3, waiting: 1, closing: 0 });
      yield* TestClock.adjust("50 hours");
      World.isWith((yield* seen).support, { open: 3, waiting: 1, closing: 1 });
    }),
  );

  test.effect("is which number the next ticket gets", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const desk = yield* addDepartment("Help");
      yield* World.setRules({ ticketNumbers: "HELP-{{number}}" });
      const { support } = yield* seen;
      const { number } = yield* open(id, desk);
      assert.strictEqual<string>(number, `HELP-${support.next}`);
      assert.strictEqual((yield* seen).support.next, support.next + 1);
    }),
  );
});
