/** What is to be filed with tax authorities, by when, and what was. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, HashSet, Ref, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarEntry } from "#domain/Calendar";
import { CalendarDate } from "#domain/CalendarDate";
import { receivesAsUsual } from "#domain/Electronic";
import type { CustomerId } from "#domain/Ids";
import { stateOf, type TaxPeriod, type TaxReturnInput } from "#domain/TaxReturns";
import { CountryCode } from "#domain/Text";
import * as Accounts from "#server/Accounts";
import * as Calendar from "#server/Calendar";
import * as Invoices from "#server/Invoices";
import * as Modules from "#server/Modules";
import { inquiry, operation } from "#server/Operation";
import * as TaxReturns from "#server/TaxReturns";
import * as Transactions from "#server/Transactions";
import * as Workbench from "#server/Workbench";

import * as Desk from "../support/desk.ts";
import { addressIn } from "../support/places.ts";
import * as World from "../support/world.ts";

const day = (text: string) => CalendarDate.make(text);
const germany = CountryCode.make("DE");

const returnOf = (values: Partial<TaxReturnInput> = {}): TaxReturnInput => ({
  name: "VAT",
  every: "quarter",
  scope: { _tag: "Within", countries: [germany] },
  startsOn: World.begin,
  endsOn: null,
  dueMonths: 1,
  dueDay: 10,
  ...values,
});
const abroad = returnOf({ name: "One-stop shop", scope: { _tag: "Outside", countries: [germany] }, dueDay: 31 });

const listed = Effect.map(inquiry(TaxReturns.list), Struct.get("returns"));

const billed = (id: CustomerId, value: number) =>
  World.onAccount(
    id,
    Invoices.raise({
      lines: [
        { kind: "manual", description: "Work", amount: Amount.Amount.make(value), taxable: true, taxClassId: null },
      ],
      due: World.begin,
    }),
  );

/** Somebody in a country pays an invoice today. */
const sold = Effect.fnUntraced(function* (country: string, value: number) {
  const { id } = yield* World.addCustomer(country, { address: addressIn(country) });
  yield* World.pay(yield* billed(id, value), `pi_${country}_${value}`);
});

const taxed = Effect.gen(function* () {
  yield* World.setRules({ companyAddress: addressIn("DE"), companyTaxId: "DE 111 111 111", taxes: true });
  yield* World.addTax("DE", 19_000);
  yield* World.addTax("AT", 20_000);
  return yield* Desk.addAdmin("Ada");
});

/** What was charged, by country and rate. */
const charged = (figures: TaxPeriod["figures"]) =>
  Array.map(
    figures,
    ({ base, charged: tax, country, documents, rate }) =>
      `${country} ${rate === null ? "" : rate / 1000}% ${documents} ${base.amount} ${tax.amount}`,
  );

layer(World.layer, { buildPerTest: true })("Tax returns", (test) => {
  test.effect("have the taxes of their countries in each period, and the day by which they are due", () =>
    Effect.gen(function* () {
      yield* taxed;
      yield* operation(TaxReturns.add(returnOf()));
      yield* operation(TaxReturns.add(abroad));
      yield* sold("DE", 1000);
      yield* sold("AT", 500);
      yield* World.setDay("2025-02-20");
      yield* sold("DE", 2000);
      yield* World.setDay("2025-04-01");
      yield* sold("DE", 4000);

      const [elsewhere, home] = yield* listed;
      assert(elsewhere !== undefined && home !== undefined);
      assert.deepStrictEqual(
        Array.map(home.periods, (period): ReadonlyArray<unknown> => [
          period.from,
          period.until,
          period.dueOn,
          charged(period.figures),
        ]),
        [
          ["2025-04-01", "2025-06-30", "2025-07-10", ["DE 19% 1 4000 760"]],
          ["2025-01-01", "2025-03-31", "2025-04-10", ["DE 19% 2 3000 570"]],
        ],
      );
      // The last day of a month that has only 30.
      assert.deepStrictEqual(
        Array.map(elsewhere.periods, (period): ReadonlyArray<unknown> => [period.dueOn, charged(period.figures)]),
        [
          ["2025-07-31", []],
          ["2025-04-30", ["AT 20% 1 500 100"]],
        ],
      );
    }),
  );

  test.effect("are noted as filed with the figures of that day, once the period is over", () =>
    Effect.gen(function* () {
      const ada = yield* taxed;
      const id = yield* operation(TaxReturns.add(returnOf({ every: "month" })));
      yield* sold("DE", 1000);
      const january = day("2025-01-01");
      const file = operation(TaxReturns.file(id, january, { note: "Ref. 7" })).pipe(Desk.asAdmin(ada));
      const first = Effect.map(listed, ([one]) => {
        const period = Array.findLast(one?.periods ?? [], () => true);
        assert(period._tag === "Some");
        return period.value;
      });
      const stateOn = (on: string) => Effect.map(first, (period) => stateOf(period, day(on)));

      assert.strictEqual(yield* stateOn("2025-01-31"), "running");
      World.isWith(yield* Effect.flip(file), { rule: "tax_period_running" });
      assert.strictEqual(yield* stateOn("2025-02-10"), "due");
      assert.strictEqual(yield* stateOn("2025-02-11"), "overdue");

      yield* World.setDay("2025-02-03");
      yield* file;
      assert.strictEqual(yield* stateOn("2025-02-11"), "filed");
      World.isWith((yield* first).filing ?? undefined, { by: "Ada", note: "Ref. 7" });

      // A period that began on no such day is none.
      const none = yield* Effect.flip(operation(TaxReturns.file(id, day("2025-01-02"), { note: "" })));
      assert.strictEqual(none._tag, "NotFound");

      yield* operation(TaxReturns.takeBack(id, january)).pipe(Desk.asAdmin(ada));
      assert.strictEqual((yield* first).filing, null);
      const twice = yield* Effect.flip(operation(TaxReturns.takeBack(id, january)));
      assert.strictEqual(twice._tag, "NotFound");
    }),
  );

  test.effect("say that a period has other figures by now than those that were filed", () =>
    Effect.gen(function* () {
      const ada = yield* taxed;
      const id = yield* operation(TaxReturns.add(returnOf({ every: "month" })));
      yield* sold("DE", 1000);
      const { id: late } = yield* World.addCustomer("Late", { address: addressIn("DE") });
      const invoice = yield* billed(late, 2000);
      yield* World.setDay("2025-02-03");
      const file = operation(TaxReturns.file(id, day("2025-01-01"), { note: "" })).pipe(Desk.asAdmin(ada));
      yield* file;
      const january = Effect.gen(function* () {
        const [one] = yield* listed;
        return yield* Effect.fromOption(Array.last(one?.periods ?? []));
      });
      World.isWith(yield* january, { hasChanged: false });

      // A transfer of January is found on the account in February.
      yield* World.onAccount(
        late,
        Transactions.receive({
          paidOn: day("2025-01-31"),
          gateway: { other: "Bank" },
          reference: "late",
          amount: Amount.Positive.make(2380),
          fee: Amount.zero,
          note: "",
          invoices: World.sharing([invoice.id]),
          asCredit: false,
          notify: false,
        }),
      ).pipe(Desk.asAdmin(ada));
      const changed = yield* january;
      assert.strictEqual(stateOf(changed, day("2025-02-03")), "changed");
      assert.deepStrictEqual(charged(changed.figures), ["DE 19% 2 3000 570"]);
      assert.deepStrictEqual(charged(changed.filing?.figures ?? []), ["DE 19% 1 1000 190"]);

      yield* file;
      World.isWith(yield* january, { hasChanged: false });
    }),
  );

  test.effect("keep what they are about once something was filed", () =>
    Effect.gen(function* () {
      const ada = yield* taxed;
      const id = yield* operation(TaxReturns.add(returnOf({ every: "month" })));
      yield* World.setDay("2025-03-20");
      const edit = (values: Partial<TaxReturnInput>) =>
        operation(TaxReturns.edit(id, returnOf({ every: "month", ...values })));
      yield* edit({ every: "quarter" });
      yield* edit({});
      yield* operation(TaxReturns.file(id, day("2025-02-01"), { note: "" })).pipe(Desk.asAdmin(ada));

      const filed = { rule: "tax_return_filed" };
      World.isWith(yield* Effect.flip(edit({ every: "quarter" })), filed);
      World.isWith(yield* Effect.flip(edit({ scope: { _tag: "ReverseCharge" } })), filed);
      World.isWith(yield* Effect.flip(edit({ startsOn: day("2025-02-01") })), filed);
      World.isWith(yield* Effect.flip(operation(TaxReturns.remove(id))), filed);

      yield* edit({ name: "Monthly VAT", dueDay: 20, endsOn: day("2025-02-28") });
      const [one] = yield* listed;
      World.isWith(one, { name: "Monthly VAT" });
      assert.deepStrictEqual(Array.map(one?.periods ?? [], Struct.get("dueOn")), ["2025-03-20", "2025-02-20"]);

      yield* operation(TaxReturns.takeBack(id, day("2025-02-01")));
      yield* operation(TaxReturns.remove(id));
      assert.deepStrictEqual(yield* listed, []);
    }),
  );

  test.effect("tell apart who owes the tax themselves", () =>
    Effect.gen(function* () {
      yield* taxed;
      yield* Modules.save("authority", { name: "vies", enabled: true, settings: {} });
      yield* World.Outside.use(({ taxIds }) => Ref.set(taxIds, HashSet.make("ATU12345678")));
      yield* operation(TaxReturns.add(returnOf({ name: "Reversed", scope: { _tag: "ReverseCharge" } })));
      yield* operation(TaxReturns.add(returnOf({ name: "Taxed", scope: { _tag: "Outside", countries: [] } })));
      const { id } = yield* World.addCustomer("Atelier", { address: addressIn("AT") });
      yield* World.onAccount(
        id,
        Accounts.changeProfile({
          name: "Ada",
          reading: "",
          company: "Atelier",
          address: addressIn("AT"),
          phone: null,
          taxId: "ATU12345678",
          language: "en",
          timeZone: null,
          marketing: "none",
          receiving: receivesAsUsual,
        }),
      );
      yield* World.work;
      yield* World.pay(yield* billed(id, 700), "pi_reversed");
      yield* sold("AT", 500);
      assert.deepStrictEqual(
        Array.map(yield* listed, ({ name, periods }) => [
          name,
          Array.flatMap(periods, ({ figures }) => charged(figures)),
        ]),
        [
          ["Reversed", ["AT 0% 1 700 0"]],
          ["Taxed", ["AT 20% 1 500 100"]],
        ],
      );
    }),
  );

  test.effect("wait for whoever may see billing once a period is over, and are in the calendar before", () =>
    Effect.gen(function* () {
      const ada = Desk.asAdmin(yield* taxed);
      const clerk = Desk.asAdmin(yield* Desk.addClerk("Clara", ["support"]));
      const id = yield* operation(TaxReturns.add(returnOf({ every: "month" })));
      const waiting = Effect.map(inquiry(Workbench.list({ kind: "TaxReturn" })), ({ entries }) =>
        Array.map(entries, ({ due, what }): ReadonlyArray<unknown> => [what, due]),
      );
      const days = Effect.map(inquiry(Calendar.days({ from: day("2025-02-01"), to: day("2025-03-14") })), (all) =>
        Array.flatMap(all, ({ count, day: on, entries }) =>
          Array.map(Array.filter(entries, CalendarEntry.guards.TaxReturn), ({ span }) => [on, count, span.from]),
        ),
      );
      // Nothing is to be done while January runs, but everybody can see when.
      assert.deepStrictEqual(yield* ada(waiting), []);
      assert.deepStrictEqual(yield* ada(days), [
        ["2025-02-10", 1, "2025-01-01"],
        ["2025-03-10", 1, "2025-02-01"],
      ]);
      assert.deepStrictEqual(yield* clerk(days), []);

      yield* World.setDay("2025-03-03");
      const january = { from: day("2025-01-01"), until: day("2025-01-31") };
      const february = { from: day("2025-02-01"), until: day("2025-02-28") };
      assert.deepStrictEqual(yield* ada(waiting), [
        [
          { _tag: "TaxReturn", name: "VAT", span: january },
          { _tag: "Day", day: "2025-02-10" },
        ],
      ]);
      assert.deepStrictEqual(yield* clerk(waiting), []);

      // Another day that staff have set is not that of the next period.
      const entries = [{ kind: "TaxReturn", id }] as const;
      yield* ada(Workbench.schedule({ entries, dueOn: day("2025-03-20") }));
      assert.deepStrictEqual(
        Array.map(yield* ada(waiting), ([, due]) => due),
        [{ _tag: "Day", day: "2025-03-20" }],
      );
      yield* ada(operation(TaxReturns.file(id, january.from, { note: "" })));
      assert.deepStrictEqual(yield* ada(waiting), [
        [
          { _tag: "TaxReturn", name: "VAT", span: february },
          { _tag: "Day", day: "2025-03-10" },
        ],
      ]);
      yield* ada(operation(TaxReturns.file(id, february.from, { note: "" })));
      assert.deepStrictEqual(yield* ada(waiting), []);
      assert.deepStrictEqual(yield* ada(days), []);
    }),
  );
});
