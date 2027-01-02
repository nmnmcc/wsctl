/** What was offered, brought and taxed in another system. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option } from "effect";

import * as Affiliates from "#server/Affiliates";
import { Database } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { inquiry, known } from "#server/Operation";
import * as Quotes from "#server/Quotes";

import { outcomes, partly, problems, run } from "../../support/imports.ts";
import * as World from "../../support/world.ts";

const grace = { id: "7", email: "grace@navy.example", name: "Grace Hopper", currency: "USD" };
const ken = { id: "8", email: "ken@bell.example", name: "Ken", currency: "USD" };

layer(World.layer, { buildPerTest: true })("The taxes of another system", (it) => {
  it.effect("come for countries and their areas, and leave what is charged here as it is", () =>
    Effect.gen(function* () {
      const taxes = [
        { id: "1", name: "VAT", taxRate: "20", country: "GB" },
        { id: "2", name: "GST", taxRate: "5", country: "CA" },
        { id: "3", name: "QST", taxRate: "9.975", country: "CA", area: "Quebec", second: "yes" },
        { id: "4", name: "VAT again", taxRate: "19", country: "GB" },
        { id: "5", name: "Somewhere", taxRate: "3", country: "CA", area: "Atlantis" },
        { id: "6", name: "Everywhere", taxRate: "1", area: "QC" },
      ];
      const report = yield* run({ taxes }, partly);
      assert.deepEqual(problems(report), [
        ["taxes:5 name", "Twice"],
        ["taxes:6 area", "Unassigned"],
        ["taxes:7 country", "Field"],
      ]);
      const { read } = yield* Database;
      const rules = yield* read.query.taxRules.findMany({ orderBy: { rate: "asc" } });
      assert.deepEqual(
        Array.map(rules, ({ area, country, level, name, rate }) => `${name["en"]} ${country} ${area} ${level} ${rate}`),
        ["GST CA null 1 5000", "QST CA QC 2 9975", "VAT GB null 1 20000"],
      );

      // The same of another system is there already.
      const again = yield* run({ taxes: [{ id: "a", name: "Goods", taxRate: "7", country: "CA" }] }, partly, {
        source: "older",
      });
      assert.deepEqual(
        Array.map(again.entries, ({ outcome, remarks }) => [outcome, remarks]),
        [["added", [{ _tag: "Present" }]]],
      );
      assert.strictEqual(yield* read.$count(tables.taxRules), 3);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("The quotes of another system", (it) => {
  it.effect("come for customers and others, and can be accepted here", () =>
    Effect.gen(function* () {
      yield* World.addCustomer("Ada");
      const quote = { subject: "A new website", stage: "delivered", sentOn: "2023-12-20", validUntil: "2024-02-01" };
      const report = yield* run(
        {
          customers: [grace],
          quotes: [
            { ...quote, id: "1", customer: "7", number: "Q-17", introduction: "As discussed:" },
            {
              ...quote,
              id: "2",
              guestName: "Alan",
              guestEmail: "alan@bletchley.example",
              country: "GB",
              currency: "USD",
            },
            { ...quote, id: "3", stage: "draft", customer: "7" },
            { ...quote, id: "4", customer: "7", currency: "EUR" },
            { ...quote, id: "5" },
            { ...quote, id: "6", customer: "7", stage: "accepted" },
          ],
          items: [
            { quote: "1", description: "Design", quantity: "2", price: "400.00", discount: "5", taxed: "yes" },
            { quote: "1", description: "Hosting", price: "10.00" },
            { quote: "2", description: "Advice", price: "100.00" },
            { quote: "3", description: "Later", price: "1.00" },
            { quote: "9", description: "Lost", price: "1.00" },
          ],
        },
        partly,
      );
      assert.deepEqual(problems(report), [
        ["quotes:5 currency", "Unassigned"],
        ["quotes:6 country", "Field"],
        ["quotes:6 guestEmail", "Field"],
        ["quotes:6 guestName", "Field"],
        ["quotes:7 stage", "Field"],
        ["items:6 quote", "NoRecord"],
      ]);

      const { read } = yield* Database;
      const all = yield* read.query.quotes.findMany({ with: { items: true }, orderBy: { subject: "asc" } });
      assert.lengthOf(all, 3);
      const one = yield* Effect.orDie(Effect.fromOption(Array.findFirst(all, ({ number }) => number === "Q-17")));
      World.isWith(one, { stage: "delivered", introduction: "As discussed:", currency: null, prospect: null });
      assert.isNotNull(one.sentAt);
      const other = yield* Effect.orDie(
        Effect.fromOption(Array.findFirst(all, ({ customerId }) => customerId === null)),
      );
      World.isWith(other, { currency: "USD" });
      assert.match(other.number, /^\d{10}$/);

      const shown = yield* inquiry(Quotes.staffView(one.id));
      assert.strictEqual(shown.total, 77_000);
      assert.strictEqual(outcomes(report)["quotes 1"], "added");
    }),
  );
});

layer(World.layer, { buildPerTest: true })("The affiliates of another system", (it) => {
  it.effect("keep their code, their commission, what they have earned and whom they brought", () =>
    Effect.gen(function* () {
      yield* World.setRules({ affiliates: true, minimumPayout: 50 });
      yield* World.addProduct({ prices: { monthly: 1000 } });
      const affiliate = { code: "gracehosts", joinedOn: "2022-01-10" };
      const service = {
        customer: "8",
        product: "Plan 1",
        status: "active",
        cycle: "monthly",
        recurringAmount: "10.00",
        registeredOn: "2023-06-01",
        affiliate: "3",
      };
      const report = yield* run({
        customers: [grace, ken],
        affiliates: [{ ...affiliate, id: "3", customer: "7", commissionRate: "25", recurring: "yes", earned: "12.50" }],
        services: [
          { ...service, id: "100", paidUntil: "2024-02-01" },
          { ...service, id: "101", affiliate: "", paidUntil: "2024-02-01" },
        ],
      });
      assert.deepEqual(problems(report), []);
      const { read } = yield* Database;
      const { code, id } = yield* known(read.query.affiliates.findFirst());
      assert.strictEqual(code, "gracehosts");
      const view = yield* inquiry(Affiliates.staffView(id));
      assert.deepEqual([view.carried.amount, view.payable.amount], [1250, 1250]);
      World.isWith(view, {
        commission: { _tag: "Share", rate: 25_000 },
        isAgreed: true,
      });
      const brought = yield* read.query.referrals.findMany();
      assert.lengthOf(brought, 1);
      World.isWith(Option.getOrUndefined(Array.head(brought)), { affiliateId: id, renews: true });
    }),
  );

  it.effect("are one for each customer, and get another code if theirs is taken", () =>
    Effect.gen(function* () {
      const report = yield* run(
        {
          customers: [grace, ken],
          affiliates: [
            { id: "3", customer: "7", code: "navy" },
            { id: "4", customer: "8", code: "navy" },
            { id: "5", customer: "99", code: "other" },
            { id: "6", customer: "8", code: "bell", commissionRate: "10", commissionAmount: "5.00" },
          ],
        },
        partly,
      );
      assert.deepEqual(problems(report), [
        ["affiliates:4 customer", "NoRecord"],
        ["affiliates:5 commissionAmount", "Field"],
        ["affiliates:5 customer", "Twice"],
      ]);
      const entry = Array.findFirst(report.entries, ({ id, kind }) => kind === "affiliates" && id === "4");
      assert.deepEqual(Option.getOrThrow(entry).remarks, [{ _tag: "LeftOut", column: "code" }]);
      const { read } = yield* Database;
      const codes = Array.map(yield* read.query.affiliates.findMany(), ({ code }) => code);
      assert.lengthOf(codes, 2);
      assert.isTrue(Array.every(codes, (code) => code === "navy" || /^[a-z0-9]{10}$/.test(code)));
    }),
  );
});
