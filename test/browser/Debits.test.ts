/** How a customer lets the operator take money from their bank account, and what staff do with the debits of it. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { asking, awaited } from "./debited.ts";
import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, opened, signIn, visitor } from "./person.ts";
import { at, look, looks, Office, services } from "./walk.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("A debit through the own bank", (it) => {
  it.effect("is allowed by the customer on a page of wsctl", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const { email, invoiceId } = yield* asking("Greta");
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", email);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const main = page.locator("main");
      yield* asked(() => page.goto(at(`/invoices/${invoiceId}?form=pay`), { waitUntil: "networkidle" }));
      const form = page.locator("dialog[open]");
      yield* asked(() => form.getByRole("radio", { name: /SEPA/ }).check());
      yield* asked(() => form.locator(".button-main").click());
      yield* asked(() => page.waitForURL("**/mandate/*"));
      yield* asked(() => main.getByText("Aoi Hosting").first().waitFor());
      yield* asked(() => main.getByText("€49.00", { exact: false }).first().waitFor());
      yield* looks(page, problems);
      const mandate = page.url();
      yield* asked(() => main.getByRole("link", { name: "Cancel" }).click());
      yield* asked(() => page.waitForURL(`**/invoices/${invoiceId}*`));
      yield* asked(() => page.goto(mandate, { waitUntil: "networkidle" }));

      const number = main.getByRole("textbox", { name: "IBAN" });
      const give = main.locator(".button-main");
      yield* asked(() => number.fill("DE02 1203 0000 0000 2020 52"));
      yield* asked(() => give.click());
      yield* asked(() => main.locator("input[aria-invalid=true]").waitFor());
      // A bank outside the European Economic Area wants to know where the holder lives.
      yield* asked(() => number.fill("CH93 0076 2011 6238 5295 7"));
      yield* asked(() => main.locator('[name="address.postcode"]').waitFor());
      yield* looks(page, problems);
      yield* asked(() => number.fill("DE02 1203 0000 0000 2020 51"));
      yield* asked(() => main.locator('[name="address.postcode"]').waitFor({ state: "detached" }));
      yield* asked(() => give.click());
      yield* asked(() => page.waitForURL(`**/invoices/${invoiceId}*`));
      yield* asked(() => main.locator(".notice, .head .status").first().waitFor());
      yield* looks(page, problems);
      // Whoever goes back does not give a second one.
      yield* asked(() => page.goto(mandate, { waitUntil: "networkidle" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("is collected by staff with a file, and noted when it comes back", () =>
    Effect.gen(function* () {
      const { invoiceId, staff: api } = yield* awaited("Clara");
      const staff = yield* Office;
      const desk = yield* opened(staff);
      const wrong = listenTo(desk);
      const list = desk.locator("main");
      yield* asked(() => desk.goto(at("/admin/transactions"), { waitUntil: "networkidle" }));
      yield* asked(() => list.getByRole("link", { name: "Direct debits" }).click());
      yield* asked(() => list.getByRole("button", { name: "Leave out" }).first().waitFor());
      yield* looks(desk, wrong);
      yield* asked(() => list.getByRole("button", { name: "Create file" }).click());
      yield* asked(() => desk.waitForURL("**/admin/debits/files/*"));
      const made = desk.url();
      const file = desk.waitForEvent("download");
      yield* asked(() => list.getByRole("link", { name: "Download file" }).click());
      assert.match((yield* asked(() => file)).suggestedFilename(), /^DD-\d{8}-[A-Z0-9]{4}\.xml$/);
      yield* asked(() => list.getByRole("button", { name: "Mark as handed in" }).click());
      yield* asked(() => list.locator(".head .status").filter({ hasText: "At the bank" }).waitFor());
      yield* looks(desk, wrong);
      const debit = list.getByRole("row").filter({ hasText: "Clara" });
      yield* asked(() => debit.getByRole("link", { name: "Record return" }).click());
      const inFront = desk.getByRole("dialog");
      yield* asked(() => inFront.getByRole("radio", { name: "Not enough money" }).waitFor());
      yield* looks(desk, wrong);
      yield* asked(() => inFront.getByRole("button", { name: "Record return" }).click());
      yield* asked(() => inFront.waitFor({ state: "detached" }));
      yield* asked(() => list.locator("tbody .status").filter({ hasText: "Returned" }).waitFor());

      const { problems: seen } = yield* look(staff, made);
      assert.deepStrictEqual([...wrong, ...seen], []);
      assert.strictEqual((yield* api.staffBilling.invoice({ params: { id: invoiceId } })).status, "unpaid");
    }).pipe(Effect.scoped),
  );
});
