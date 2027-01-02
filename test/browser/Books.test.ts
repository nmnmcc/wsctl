/** What staff do with the books of a month that is over. */
import { assert, layer } from "@effect/vitest";
import { Array, Clock, DateTime, Effect } from "effect";

import { open, signIn } from "#demo/Browser";
import { lena, staffEmail } from "#demo/Sample";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";

import { Installation } from "./installation.ts";
import { asked, browsers, entryIn, listenTo, obstacles, opened, signIn as enter, visitor, wide } from "./person.ts";
import { answerTo, at, Office, services } from "./walk.ts";

layer(services, {
  timeout: "2 minutes",
  excludeTestServices: true,
})("The books", (it) => {
  it.effect("of a month are handed over, and later entries of it by themselves", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      const inFront = page.locator("dialog[open]");
      const today = CalendarDate.fromMidnight(DateTime.makeUnsafe(yield* Clock.currentTimeMillis));
      // No other test has money so long ago.
      const paidOn = CalendarDate.addMonths(today, -5, 15);
      const month = CalendarDate.monthOf(paidOn);
      const { url } = yield* Installation;
      const { staff } = yield* open(url).pipe(Effect.tap((api) => signIn(api, "staff", staffEmail)));
      const [customer] = yield* staff.customers.cards({ query: { search: lena } });
      const { id } = yield* Effect.fromNullishOr(customer);
      const receive = (reference: string) =>
        staff.staffBilling.receiveMoney({
          params: { id },
          payload: {
            paidOn,
            gateway: { other: "Bank" },
            reference,
            fee: Amount.zero,
            note: "",
            amount: Amount.Positive.make(700),
            invoices: [],
            asCredit: false,
            notify: false,
          },
        });
      const file = (name: string) => page.locator("main tr", { hasText: name }).getByRole("link", { name: "Journal" });

      yield* receive("transfer-one");
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at(`/admin/books?month=${month}`), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("button", { name: "Mark 1 entry as handed over" }).click());
      yield* asked(() => page.getByRole("button", { name: /^Mark/u }).waitFor({ state: "detached" }));
      yield* asked(() => file("Handed over").waitFor());

      yield* receive("transfer-two");
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      yield* asked(() => page.getByText("Later entries").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      const address = yield* asked(() => file("Not handed over").getAttribute("href"));
      const answer = yield* answerTo(office, address ?? "");
      const text = yield* asked(() => answer.text());
      assert.include(text, "transfer-two");
      assert.notInclude(text, "transfer-one");
      yield* asked(() => page.getByRole("link", { name: /^Not handed over/u }).click());
      yield* asked(() => page.getByText("transfer-one").waitFor({ state: "detached" }));
      yield* asked(() => page.getByText("transfer-two").waitFor());

      yield* asked(() => page.locator("main tr", { hasText: "Handed over ·" }).getByRole("button").click());
      yield* asked(() => entryIn(page, "Undo handover").click());
      yield* asked(() => inFront.getByRole("button", { name: "Undo handover" }).click());
      yield* asked(() => page.getByRole("button", { name: "Mark 2 entries as handed over" }).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("get an account for the revenue of a country where a month lacks one", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const inFront = page.locator("dialog[open]");
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/books?do=account&rate=20000&country=FR"), { waitUntil: "networkidle" }));
      yield* asked(() => inFront.getByText("No account for revenue from France at 20%").waitFor());
      yield* asked(() => inFront.getByLabel("Account for revenue").fill("41"));
      yield* asked(() => inFront.getByRole("button", { name: "Save" }).click());
      yield* asked(() => inFront.locator(".field-problem").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => inFront.getByLabel("Account for revenue").fill("4130"));
      yield* asked(() => inFront.getByRole("button", { name: "Save" }).click());
      yield* asked(() => inFront.waitFor({ state: "detached" }));

      yield* asked(() => page.goto(at("/admin/setup/books"), { waitUntil: "networkidle" }));
      const country = page.getByLabel("Country or region").last();
      assert.strictEqual(yield* asked(() => country.inputValue()), "FR");
      yield* asked(() => country.selectOption({ label: "Everywhere" }));
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.notStrictEqual(yield* asked(() => page.getByLabel("Country or region").last().inputValue()), "FR");
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("offer the files that say who customers are only to those who may see them", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const { staff } = yield* open(url).pipe(Effect.tap((api) => signIn(api, "staff", staffEmail)));
      const roleId = yield* staff.admins.addRole({
        payload: { name: "Bookkeeping", permissions: ["billing", "reports.income"], leavesOut: [] },
      });
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* enter(context, url, "staff", staffEmail);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      const debtors = page.getByRole("link", { name: /^DATEV debtors/u });
      const batch = page.getByRole("link", { name: /^DATEV \(CSV\)/u });
      const filesAt = (address: string) =>
        Effect.gen(function* () {
          yield* asked(() => page.goto(at(address), { waitUntil: "networkidle" }));
          yield* asked(() => batch.first().waitFor());
          return yield* asked(() => debtors.count());
        });
      const addresses = ["/admin/books", "/admin/books?do=days"];

      const all = yield* Effect.forEach(addresses, filesAt);
      assert.isTrue(Array.every(all, (count) => count > 0));
      yield* asked(() => page.goto(at(`/admin/roles/${roleId}`), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("button", { name: "View as this role" }).click());
      yield* asked(() => page.getByText("Bookkeeping").first().waitFor());
      assert.deepStrictEqual(yield* Effect.forEach(addresses, filesAt), [0, 0]);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
