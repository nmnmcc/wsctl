/** Lists keep their words whole at every width, as tables or as blocks, in languages with longer words as well. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { lena, staffEmail } from "#demo/Sample";

import { Installation, path } from "./installation.ts";
import { asked, brokenWords, browsers, opened, settled, signIn, visitor, wide } from "./person.ts";
import { services } from "./walk.ts";

/** Tablets, and the window of a laptop whose reader has everything twice as large. */
const widths = [1280, 1024, 820, 768, 720, 640];

const own = ["/", "/invoices", "/products", "/renewals", "/orders", "/quotes", "/projects", "/account/members"];
const staff = [
  "/admin/orders",
  "/admin/products",
  "/admin/promotions",
  "/admin/automation",
  "/admin/extensions",
  "/admin/tickets?as=table",
  "/admin/projects",
  "/admin/affiliates",
  "/admin/servers",
  "/admin/downloads",
  "/admin/invoices",
  "/admin/customers",
];

const keepsWords = (side: "customer" | "staff", email: string, pages: ReadonlyArray<string>, locale: string) =>
  Effect.gen(function* () {
    const { url } = yield* Installation;
    const context = yield* visitor(yield* browsers, { baseURL: url, locale, viewport: wide });
    yield* signIn(context, url, side, email);
    const page = yield* opened(context);
    yield* Effect.forEach(pages, (address) =>
      Effect.gen(function* () {
        yield* asked(() => page.goto(`${path}${address}`, { waitUntil: "networkidle" }));
        yield* Effect.forEach(widths, (width) =>
          Effect.gen(function* () {
            yield* asked(() => page.setViewportSize({ width, height: 900 }));
            yield* settled(page);
            const place = `${address} in ${locale} at ${width}`;
            assert.deepStrictEqual(yield* brokenWords(page), [], place);
            const beyond = yield* asked(() =>
              page
                .locator("main :is(.scroll, .records):has(> .list:not(.list-fixed)):visible")
                .evaluateAll((all) => Math.max(0, ...Array.from(all, (one) => one.scrollWidth - one.clientWidth))),
            );
            assert.isAtMost(beyond, 1, place);
          }),
        );
      }),
    );
  }).pipe(Effect.scoped);

/** Those with the most columns, and those that stand beside the menu of the settings. */
const compared = [
  "/admin/customers",
  "/admin/tickets?as=table",
  "/admin/projects",
  "/admin/extensions",
  "/admin/connections",
  "/admin/currencies",
  "/admin/tax-rules",
  "/admin/automation",
];

layer(services, { timeout: "2 minutes", excludeTestServices: true })("Lists", (it) => {
  it.effect(
    "of customers keep their words whole on a tablet, in German",
    () => keepsWords("customer", lena, own, "de"),
    240_000,
  );
  it.effect(
    "of staff have their columns beside each other in the window of a laptop",
    () =>
      Effect.gen(function* () {
        const { url } = yield* Installation;
        const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
        yield* signIn(context, url, "staff", staffEmail);
        const page = yield* opened(context);
        yield* Effect.forEach(compared, (address) =>
          Effect.gen(function* () {
            yield* asked(() => page.goto(`${path}${address}`, { waitUntil: "networkidle" }));
            yield* settled(page);
            assert.isTrue(yield* asked(() => page.locator("main .list thead").first().isVisible()), address);
          }),
        );
      }).pipe(Effect.scoped),
    240_000,
  );
  it.effect(
    "of staff keep their words whole on a tablet, in English",
    () => keepsWords("staff", staffEmail, staff, "en"),
    240_000,
  );
});
