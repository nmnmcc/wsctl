/** What becomes of the address with which somebody has ordered without an account. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, opened, visitor, wide } from "./person.ts";
import { at, checkOut, fillCart, looks, send, services } from "./walk.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The link in the first mail", (it) => {
  it.effect("have a newcomer confirm the address on the phone, and go on where they have ordered", () =>
    Effect.gen(function* () {
      const { confirmationOf, url } = yield* Installation;
      const browser = yield* browsers;
      const email = "nora@example.com";
      const desk = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB", viewport: wide }));
      yield* asked(() => desk.goto(at("/store")));
      yield* fillCart(desk);
      yield* checkOut(desk);
      yield* asked(() => desk.locator('main form [name="account.address.country"]').selectOption("GB"));
      yield* send(desk, { "account.name": "Nora Hill", email }, "**/orders/*");
      const unconfirmed = desk.getByRole("button", { name: "Send link again" });
      yield* asked(() => unconfirmed.waitFor());
      const order = desk.url();

      const phone = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB" }));
      const problems = listenTo(phone);
      const link = yield* confirmationOf(email);
      yield* asked(() => phone.goto(link));
      yield* asked(() => phone.getByText("Nora Hill").waitFor());
      yield* asked(() => phone.getByText("Devices", { exact: true }).waitFor());
      yield* looks(phone, problems);
      yield* asked(() => phone.getByRole("button", { name: "Confirm, stay signed in" }).click());
      yield* asked(() => phone.getByText("Address confirmed").waitFor());
      yield* looks(phone, problems);
      // Whoever opens the link once more reads the same.
      yield* asked(() => phone.goto(link));
      yield* asked(() => phone.getByText("Address confirmed").waitFor());

      // The other browser hears of it as soon as somebody looks at it, and is still where it was.
      yield* asked(() => desk.evaluate(() => window.dispatchEvent(new Event("focus"))));
      yield* asked(() => unconfirmed.waitFor({ state: "detached" }));
      yield* asked(() => desk.reload({ waitUntil: "networkidle" }));
      assert.strictEqual(desk.url(), order);
      yield* asked(() => desk.locator("main .payee").waitFor());
    }).pipe(Effect.scoped),
  );

  it.effect(
    "tell whoever has ordered why they are signed out once somebody else has shown that the address is theirs",
    () =>
      Effect.gen(function* () {
        const { confirmationOf, url } = yield* Installation;
        const browser = yield* browsers;
        const email = "omar@example.com";
        const desk = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB", viewport: wide }));
        yield* asked(() => desk.goto(at("/store")));
        yield* fillCart(desk);
        yield* checkOut(desk);
        yield* asked(() => desk.locator('main form [name="account.address.country"]').selectOption("GB"));
        yield* send(desk, { "account.name": "Somebody else", email }, "**/orders/*");

        const phone = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB" }));
        const link = yield* confirmationOf(email);
        yield* asked(() => phone.goto(link));
        yield* asked(() => phone.getByRole("button", { name: "Confirm, sign out all devices" }).click());
        yield* asked(() => phone.getByText("Address confirmed").waitFor());

        yield* asked(() => desk.reload({ waitUntil: "networkidle" }));
        yield* asked(() => desk.getByText("Session expired or ended on another device").waitFor());
        yield* looks(desk, listenTo(desk));
      }).pipe(Effect.scoped),
  );
});
