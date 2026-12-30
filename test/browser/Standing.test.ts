/** Whoever does something on a page stays where they are on it: how far it is scrolled, and what has the focus. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";
import type { Page } from "playwright-core";

import { staffEmail } from "#demo/Sample";

import { Installation } from "./installation.ts";
import { asked, browsers, isInSight, narrow, opened, settled, signIn, visitor, wide } from "./person.ts";
import { at, services } from "./walk.ts";

const heightOf = (page: Page) =>
  Effect.andThen(
    settled(page),
    asked(() => page.evaluate(() => window.scrollY)),
  );

/** The row of a list in which the focus is, by its text. */
const rowOf = (page: Page) =>
  asked(() => page.evaluate(() => document.activeElement?.closest("tr")?.querySelector("a")?.textContent ?? null));

layer(services, { timeout: "2 minutes", excludeTestServices: true })("A page", (it) => {
  it.effect("stays where it is while something opens in front of it, and once that is closed", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: narrow }));
      const product = at("/store/web-hosting/business");
      yield* asked(() => page.goto(product, { waitUntil: "networkidle" }));
      const link = page.locator(`main a[href^="${product}?"]`).last();
      yield* asked(() => link.scrollIntoViewIfNeeded());
      const before = yield* heightOf(page);
      assert.isAbove(before, 0);
      yield* asked(() => link.click());
      yield* asked(() => page.locator("dialog[open]").waitFor());
      assert.strictEqual(yield* heightOf(page), before);
      yield* asked(() => page.keyboard.press("Escape"));
      yield* asked(() => page.locator("dialog[open]").waitFor({ state: "detached" }));
      assert.strictEqual(yield* heightOf(page), before);
      // Another page begins at its top all the same.
      yield* asked(() =>
        page
          .locator(`a[href="${at("/store")}"]`)
          .last()
          .click(),
      );
      yield* asked(() => page.waitForURL(`**${at("/store")}`));
      assert.strictEqual(yield* heightOf(page), 0);
    }).pipe(Effect.scoped),
  );

  it.effect("says that the next one did not come while there is no connection, and leads there once there is", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
      yield* signIn(context, url, "staff", staffEmail);
      const page = yield* opened(context);
      yield* asked(() => page.goto(at("/admin/customers"), { waitUntil: "networkidle" }));
      yield* asked(() => context.setOffline(true));
      yield* asked(() => page.locator(`.sidebar .area-link[href="${at("/admin/reports")}"]`).click());
      const again = page.locator("main a[rel=external]");
      yield* asked(() => again.waitFor());
      assert.isTrue(yield* asked(() => page.locator(".sidebar").isVisible()));
      yield* asked(() => context.setOffline(false));
      yield* asked(() => again.click());
      yield* asked(() => page.locator("main h1", { hasText: "Reports" }).waitFor());
    }).pipe(Effect.scoped),
  );

  it.effect("leads staff to every area in the window of a laptop that is enlarged twice", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const viewport = { width: wide.width / 2, height: wide.height / 2 };
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport });
      yield* signIn(context, url, "staff", staffEmail);
      const page = yield* opened(context);
      yield* asked(() => page.goto(at("/admin"), { waitUntil: "networkidle" }));
      assert.isTrue(yield* isInSight(page, page.locator(`.sidebar a[href="${at("/admin/setup")}"]`)));
    }).pipe(Effect.scoped),
  );

  it.effect("has the focus at the next row when one is gone", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
      yield* signIn(context, url, "staff", staffEmail);
      const page = yield* opened(context);
      yield* asked(() => page.goto(at("/admin/todos"), { waitUntil: "networkidle" }));
      const rows = page.locator("main tbody tr");
      const second = yield* asked(() => rows.nth(1).locator("a").first().textContent());
      yield* asked(() => rows.first().locator("input").focus());
      const count = yield* asked(() => rows.count());
      yield* asked(() => page.keyboard.press("Space"));
      yield* asked(() => rows.nth(count - 1).waitFor({ state: "detached" }));
      yield* settled(page);
      assert.strictEqual(yield* rowOf(page), second);
    }).pipe(Effect.scoped),
  );

  it.effect("has the focus at what is left in the cart when something is taken out of it", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide }));
      const cart = page.getByRole("dialog", { name: "Cart" });
      const remove = (name: string) => cart.getByRole("button", { name: new RegExp(`^Remove .*${name}$`, "u") });
      for (const name of ["first.example", "second.example", "third.example"]) {
        yield* asked(() => page.goto(at("/store/web-hosting/starter"), { waitUntil: "networkidle" }));
        yield* asked(() => page.getByRole("radio", { name: "Existing domain" }).check());
        yield* asked(() => page.getByRole("textbox", { name: "Domain name" }).fill(name));
        yield* asked(() => page.getByRole("button", { name: "Add to cart" }).click());
        yield* asked(() => remove(name).waitFor());
      }
      // The first thing in a row is what changes it, so that nobody takes out one more by pressing twice.
      const isAt = (name: string) =>
        asked(() =>
          cart
            .getByRole("link", { name: new RegExp(`^Edit .*${name}$`, "u") })
            .and(page.locator(":focus"))
            .waitFor(),
        );
      yield* asked(() => remove("second.example").press("Enter"));
      yield* isAt("third.example");
      // Its price comes anew, and what has the focus stays.
      yield* settled(page);
      yield* isAt("third.example");
      yield* asked(() => page.keyboard.press("Tab"));
      yield* asked(() => page.keyboard.press("Enter"));
      yield* isAt("first.example");
    }).pipe(Effect.scoped),
  );
});
