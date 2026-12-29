/** What somebody hears of the pages who does not see them. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";
import type { Page } from "playwright-core";

import { lena, staffEmail } from "#demo/Sample";

import { Installation } from "./installation.ts";
import { asked, browsers, heardOn, hears, narrow, opened, signIn, visitor, wide } from "./person.ts";
import { at, services } from "./walk.ts";

/** A page of somebody who has signed in, to which the server takes its time to answer. */
const slowly = Effect.fnUntraced(function* (side: "customer" | "staff", email: string) {
  const { url } = yield* Installation;
  const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
  yield* signIn(context, url, side, email);
  const page = yield* opened(context);
  yield* asked(() => page.route("**/api/**", (route) => page.waitForTimeout(300).then(() => route.fallback())));
  // A page that is closed waits for nothing any more.
  yield* Effect.addFinalizer(() => asked(() => page.unrouteAll({ behavior: "ignoreErrors" })));
  return page;
});

const go = (page: Page, address: string) => asked(() => page.goto(at(address), { waitUntil: "networkidle" }));

layer(services, { timeout: "2 minutes", excludeTestServices: true })("Whoever does not see the pages", (it) => {
  const follows = [
    { side: "customer", email: lena, from: "/invoices", link: "main .records tbody th a" },
    { side: "customer", email: lena, from: "/tickets", link: "main .records tbody th a" },
    { side: "customer", email: lena, from: "/store/web-hosting", link: "main a[href*='/web-hosting/starter']" },
    { side: "staff", email: staffEmail, from: "/admin/customers", link: "main .records tbody th a" },
    { side: "staff", email: staffEmail, from: "/admin/products", link: "main tbody th a" },
  ] as const;
  for (const { email, from, link, side } of follows) {
    it.effect(`hears the name of a page to which a link on ${from} leads, and nothing before`, () =>
      Effect.gen(function* () {
        const page = yield* slowly(side, email);
        yield* go(page, from);
        yield* hears(page);
        const before = yield* asked(() => page.title());
        yield* asked(() => page.locator(link).first().click());
        yield* asked(() => page.locator("body:not(:has(.loading)) h1").first().waitFor());
        const heard = yield* heardOn(page);
        const name = yield* asked(() => page.title());
        assert.notStrictEqual(name, before);
        assert.deepStrictEqual(heard, [name]);
      }).pipe(Effect.scoped),
    );
  }

  it.effect("hears which ticket is open beside the list", () =>
    Effect.gen(function* () {
      const page = yield* slowly("staff", staffEmail);
      yield* go(page, "/admin/tickets?as=split");
      const rows = page.locator("main .records tbody th a");
      // The first one is opened by the page itself.
      yield* asked(() => page.locator("main .records tbody th a[aria-current]").waitFor());
      yield* hears(page);
      yield* asked(() => rows.last().focus());
      yield* asked(() => rows.last().press("Enter"));
      const said = `Opened: ${yield* asked(() => rows.last().innerText())}`;
      yield* asked(() => page.getByText(said, { exact: true }).waitFor({ state: "attached" }));
      assert.deepStrictEqual(yield* heardOn(page), [said]);
    }).pipe(Effect.scoped),
  );

  it.effect("hears in a narrow window what the columns of a list are called, as others see it", () =>
    Effect.gen(function* () {
      const page = yield* slowly("customer", lena);
      yield* asked(() => page.setViewportSize(narrow));
      yield* go(page, "/invoices");
      const said = yield* asked(() => page.locator("main .records tbody tr").first().ariaSnapshot());
      assert.include(said, "Rechnungsdatum");
      assert.include(said, "Fällig am");
    }).pipe(Effect.scoped),
  );
});
