/** How a private customer reads of the right to withdraw from a contract, and makes use of it. */
import { assert, layer } from "@effect/vitest";
import { Effect, String } from "effect";

import { joao, staffEmail } from "#demo/Sample";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, opened, settled, signIn, visitor, wide } from "./person.ts";
import { at, checkOut, fillCart, firstOf, looks, Office, send, services } from "./walk.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The right to withdraw from a contract", (it) => {
  it.effect("is told of before the order, lets it wait, and is used with two buttons", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const page = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB" }));
      const problems = listenTo(page);
      const main = page.locator("main");
      yield* asked(() => page.goto(at("/store")));
      yield* fillCart(page);
      yield* checkOut(page);
      const country = main.locator('form [name="account.address.country"]');
      const box = main.getByRole("checkbox", { name: /^I request that performance begin/u });
      yield* asked(() => country.selectOption("DE"));
      yield* asked(() => box.waitFor());
      assert.isFalse(yield* asked(() => box.isChecked()));
      yield* asked(() => main.getByRole("link", { name: "Right of withdrawal: 14 days" }).waitFor());
      // Where the operator grants no such right, nobody is asked.
      yield* asked(() => country.selectOption("GB"));
      yield* asked(() => box.waitFor({ state: "detached" }));
      yield* asked(() => country.selectOption("DE"));
      yield* asked(() => box.waitFor());
      yield* looks(page, problems);

      yield* send(
        page,
        {
          "account.name": "Jule Brandt",
          email: "jule@example.com",
          "account.address.lines": "Invalidenstraße 116",
          "account.address.postcode": "10115",
          "account.address.locality": "Berlin",
        },
        "**/orders/*",
      );
      const order = page.url();
      yield* asked(() => main.getByText("Starts after the withdrawal period").waitFor());
      yield* asked(() => main.getByRole("button", { name: "Start now" }).waitFor());

      // The way there is on every page, and not only beside what was ordered.
      yield* asked(() => page.goto(at("/")));
      yield* asked(() =>
        page.getByRole("contentinfo").getByRole("link", { name: "Withdraw from contract", exact: true }).click(),
      );
      yield* asked(() => page.waitForURL(`**${at("/withdrawals")}`));
      yield* asked(() =>
        main.getByText(/^You have the right to withdraw from this contract within 14 days/u).waitFor(),
      );
      yield* looks(page, problems);
      yield* asked(() => main.getByRole("link", { name: /^Withdraw from contract/u }).click());
      yield* asked(() => page.waitForURL("**/orders/*/withdrawal"));
      yield* asked(() => main.getByText("jule@example.com").first().waitFor());
      yield* looks(page, problems);

      yield* asked(() => main.getByRole("button", { name: "Confirm withdrawal" }).click());
      yield* asked(() => page.waitForURL(`**${at("/withdrawals")}`));
      yield* asked(() => main.getByRole("heading", { name: "Withdrawals" }).waitFor());
      yield* asked(() => main.getByText("No contract to withdraw from").waitFor());
      yield* looks(page, problems);

      const desk = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en" }));
      yield* signIn(desk.context(), url, "staff", staffEmail);
      yield* asked(() => desk.setViewportSize(wide));
      yield* asked(() => desk.goto(String.replace("/orders/", "/admin/orders/")(order), { waitUntil: "networkidle" }));
      yield* settled(desk);
      yield* asked(() => desk.getByRole("heading", { name: "Right of withdrawal" }).waitFor());
      yield* asked(() => desk.getByText("Cancelled").first().waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("is set up by staff, who write down what comes by letter", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const { id } = yield* firstOf(office, "orders?search=souza.example");
      const page = yield* opened(office);
      const problems = listenTo(page);
      const main = page.locator("main");
      const front = page.getByRole("dialog");
      yield* asked(() => page.goto(at("/admin/settings/withdrawal"), { waitUntil: "networkidle" }));
      yield* settled(page);
      const days = main.getByLabel("Withdrawal period in days");
      yield* asked(() => days.first().waitFor());
      assert.deepStrictEqual(
        yield* asked(() => days.evaluateAll((all) => Array.from(all, (one) => "value" in one && one.value))),
        ["14", "7"],
      );
      yield* looks(page, problems);

      yield* asked(() => page.goto(at(`/admin/orders/${id}?form=withdrawal`), { waitUntil: "networkidle" }));
      yield* settled(page);
      yield* asked(() => front.getByLabel("Sent on").waitFor());
      yield* asked(() => front.getByText(joao).waitFor());
      yield* looks(page, problems);
      yield* asked(() => front.getByRole("button", { name: "Record withdrawal" }).click());
      yield* asked(() => front.waitFor({ state: "detached" }));
      yield* asked(() => main.getByText("Withdrawal from").waitFor());
      yield* asked(() => main.getByText("Cancelled").first().waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
