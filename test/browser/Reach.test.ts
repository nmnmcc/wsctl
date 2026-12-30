/** What people need who have only a finger, larger letters than others, or hands that hit keys which they did not mean. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, String } from "effect";
import { chromium, type Page } from "playwright-core";

import { lena, staffEmail } from "#demo/Sample";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, narrow, opened, settled, signIn, thereAre, visitor, wide } from "./person.ts";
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
    pages: ["/admin", "/admin/tickets", "/admin/orders", "/admin/customers", "/admin/setup"],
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

  it.effect("show what each theme looks like, also to whoever has their system draw them in a few colours", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, viewport: wide, forcedColors: "active" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      yield* asked(() => page.goto(at("/"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("header button:has(.account)").click());
      const pictures = page.locator(".modes-picture:visible");
      yield* thereAre(pictures, 3);
      const drawn = yield* asked(() =>
        // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
        pictures.evaluateAll((all) => all.map((each) => getComputedStyle(each).backgroundImage)),
      );
      assert.lengthOf(Array.dedupe(drawn), 3);
      assert.notInclude(drawn, "none");
    }).pipe(Effect.scoped),
  );

  it.effect("do nothing at a single key for staff who have switched that off", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
      yield* signIn(context, url, "staff", staffEmail);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const press = (key: string) => asked(() => page.keyboard.press(key));
      const go = Effect.fnUntraced(function* (address: string) {
        yield* asked(() => page.goto(at(address), { waitUntil: "networkidle" }));
        yield* settled(page);
      });
      const inFront = page.locator("dialog[open]");
      const list = page.getByRole("dialog", { name: "Keyboard shortcuts" });
      const single = page.getByRole("checkbox", { name: "Single-key shortcuts" });
      const choose = Effect.fnUntraced(function* (isOn: boolean) {
        yield* go("/admin/profile");
        yield* asked(() => single.setChecked(isOn));
        const save = page.getByRole("button", { name: "Save", exact: true });
        // The whole page comes anew with what somebody says about themselves.
        yield* asked(() => Promise.all([page.waitForEvent("load"), save.click()]));
      });
      /** How often a page says that it hears a single key. */
      const named = asked(() =>
        page.locator('[aria-keyshortcuts]:not([aria-keyshortcuts*="+"]), [aria-keyshortcuts$=" /"]').count(),
      );
      const sent = new Set<string>();
      page.on("request", (request) => {
        // Whoever looks at a ticket tells the others so, without a key.
        if (request.method() !== "GET" && !String.endsWith("/presence")(request.url())) sent.add(request.url());
      });

      yield* go("/admin/orders");
      yield* asked(() => page.waitForURL(/[?&]open=/u));
      assert.isAbove(yield* named, 0);
      yield* press("?");
      yield* asked(() => list.getByText("J", { exact: true }).waitFor());
      yield* press("Escape");

      yield* choose(false);
      sent.clear();
      yield* Effect.forEach(["/admin/orders", "/admin/tickets", "/admin/customers"], (address) =>
        Effect.gen(function* () {
          yield* go(address);
          yield* settled(page);
          const before = page.url();
          assert.strictEqual(yield* named, 0);
          yield* Effect.forEach(["j", "k", "x", "a", "r", "w", "p", "m", "b", "z", ".", "/", "?", "g", "h"], press);
          yield* settled(page);
          assert.strictEqual(page.url(), before);
          assert.strictEqual(yield* asked(() => inFront.count()), 0);
        }),
      );
      assert.deepStrictEqual([...sent], []);
      // What takes a second key is meant, and what is typed is text.
      yield* press("Control+/");
      yield* asked(() => list.waitFor());
      assert.strictEqual(yield* asked(() => list.getByText("J", { exact: true }).count()), 0);
      yield* press("Escape");
      yield* asked(() => list.waitFor({ state: "hidden" }));
      yield* press("Control+k");
      yield* asked(() => page.keyboard.type("lena"));
      yield* asked(() => inFront.getByRole("option").filter({ hasText: "Lena Schmidt" }).first().waitFor());

      yield* choose(true);
      yield* go("/admin/orders");
      assert.isAbove(yield* named, 0);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
