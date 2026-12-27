/** What becomes of the address with which somebody has ordered without an account. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";
import type { Page } from "playwright-core";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, opened, visitor, wide } from "./person.ts";
import { at, checkOut, fillCart, looks, send, services } from "./walk.ts";

/** What the sign-in page says in a browser whose session was ended by a confirmation elsewhere. */
const over = /Session expired, or ended .*email address was confirmed/u;

/** Has somebody order with an address that they have not shown to be theirs. Answers the page of the order. */
const order = Effect.fnUntraced(function* (page: Page, name: string, email: string) {
  yield* asked(() => page.goto(at("/store")));
  yield* fillCart(page);
  yield* checkOut(page);
  yield* asked(() => page.locator('main form [name="account.address.country"]').selectOption("GB"));
  yield* send(page, { "account.name": name, email }, "**/orders/*");
  return new URL(page.url()).pathname;
});

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The link in the first mail", (it) => {
  it.effect(
    "have a newcomer confirm the address on the phone, and tell where they have ordered why it is signed out",
    () =>
      Effect.gen(function* () {
        const { confirmationOf, url } = yield* Installation;
        const browser = yield* browsers;
        const email = "nora@example.com";
        const desk = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB", viewport: wide }));
        const ordered = yield* order(desk, "Nora Hill", email);
        yield* asked(() => desk.getByRole("button", { name: "Send link again" }).waitFor());

        const phone = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB" }));
        const problems = listenTo(phone);
        const link = yield* confirmationOf(email);
        yield* asked(() => phone.goto(link));
        yield* asked(() => phone.getByText("Nora Hill").waitFor());
        yield* asked(() => phone.getByText("Sign-out on other devices").waitFor());
        yield* looks(phone, problems);
        yield* asked(() => phone.getByRole("button", { name: "Confirm", exact: true }).click());
        yield* asked(() => phone.getByText("Address confirmed").waitFor());
        yield* looks(phone, problems);
        // Whoever opens the link once more reads the same.
        yield* asked(() => phone.goto(link));
        yield* asked(() => phone.getByText("Address confirmed").waitFor());

        // The other browser hears of it as soon as somebody looks at it, and leads back to the order.
        yield* asked(() => desk.evaluate(() => window.dispatchEvent(new Event("focus"))));
        yield* asked(() => desk.getByText(over).waitFor());
        assert.strictEqual(new URL(desk.url()).searchParams.get("next"), ordered);
        yield* looks(desk, listenTo(desk));
      }).pipe(Effect.scoped),
  );

  it.effect(
    "leave nobody signed in who has ordered with the address of somebody else, whatever its owner presses",
    () =>
      Effect.gen(function* () {
        const { confirmationOf, url } = yield* Installation;
        const browser = yield* browsers;
        const email = "omar@example.com";
        const stranger = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB", viewport: wide }));
        yield* order(stranger, "Somebody else", email);

        const owner = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB" }));
        const link = yield* confirmationOf(email);
        yield* asked(() => owner.goto(link));
        const buttons = owner.locator("main button");
        yield* asked(() => buttons.first().click());
        yield* asked(() => owner.getByText("Address confirmed").waitFor());

        // What is offered or invited to the address from now on is there, and would be theirs.
        yield* asked(() => stranger.goto(at("/accounts"), { waitUntil: "networkidle" }));
        assert.strictEqual(new URL(stranger.url()).pathname, at("/login"));
        yield* asked(() => stranger.getByText(over).waitFor());
      }).pipe(Effect.scoped),
  );
});
