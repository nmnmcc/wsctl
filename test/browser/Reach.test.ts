/** What people need who have only a finger, or larger letters than others. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect } from "effect";
import { chromium, type Page } from "playwright-core";

import { lena, staffEmail } from "#demo/Sample";

import { Installation } from "./installation.ts";
import { asked, browsers, narrow, opened, signIn, visitor } from "./person.ts";
import { at, services } from "./walk.ts";

const sides = [
  {
    realm: "customer",
    email: lena,
    first: "/",
    menu: "Menü",
    close: "Schließen",
    pages: ["/", "/invoices", "/products", "/account"],
  },
  {
    realm: "staff",
    email: staffEmail,
    first: "/admin",
    menu: "Menu",
    close: "Close",
    pages: ["/admin", "/admin/tickets", "/admin/orders", "/admin/customers", "/admin/settings"],
  },
] as const;

/** A browser whose reader has made all letters twice as large. */
const magnified = Effect.acquireRelease(
  asked(() => chromium.launch({ args: ["--blink-settings=defaultFontSize=32"] })),
  (browser) => asked(() => browser.close()),
);

const overflows = (page: Page) => asked(() => page.evaluate("document.documentElement.scrollWidth > innerWidth"));

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The pages", (it) => {
  it.effect.each(sides)("have a menu that a finger closes again, for $realm", ({ close, email, first, menu, realm }) =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, viewport: narrow, hasTouch: true });
      yield* signIn(context, url, realm, email);
      const page = yield* opened(context);
      yield* asked(() => page.goto(at(first), { waitUntil: "networkidle" }));
      const entries = page.locator("#menu");
      assert.isFalse(yield* asked(() => entries.isVisible()));
      yield* asked(() => page.locator("header").getByRole("button", { name: menu, exact: true }).tap());
      yield* asked(() => entries.waitFor());
      yield* asked(() => entries.getByRole("button", { name: close, exact: true }).tap());
      yield* asked(() => entries.waitFor({ state: "hidden" }));
      assert.strictEqual(new URL(page.url()).pathname, at(first));
    }).pipe(Effect.scoped),
  );

  it.effect.each(sides)("fit letters of twice the size, for $realm", ({ email, pages, realm }) =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* magnified, { baseURL: url, viewport: { width: 1440, height: 900 } });
      yield* signIn(context, url, realm, email);
      const page = yield* opened(context);
      const wrong = yield* Effect.forEach(pages, (address) =>
        Effect.gen(function* () {
          yield* asked(() => page.goto(at(address), { waitUntil: "networkidle" }));
          assert.strictEqual(yield* asked(() => page.evaluate("getComputedStyle(document.body).fontSize")), "32px");
          const isWider = (yield* overflows(page)) === true;
          const bar = page.locator("header.bar");
          const isSpilt = yield* asked(() => bar.evaluate((own) => own.scrollHeight > own.clientHeight + 1));
          return [...(isWider ? [`${address} is wider than the window`] : []), ...(isSpilt ? [`${address}: bar`] : [])];
        }),
      );
      assert.deepStrictEqual(Array.flatten(wrong), []);
    }).pipe(Effect.scoped),
  );
});
