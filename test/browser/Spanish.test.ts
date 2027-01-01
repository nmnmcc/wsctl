/** A language that a plugin brings, where its texts come from files that no build of wsctl has seen. */
import { assert, layer } from "@effect/vitest";
import { Effect, Layer } from "effect";

import { lena } from "#demo/Sample";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, opened, signIn, visitor, wide } from "./person.ts";
import { at, looks, Office, services } from "./walk.ts";

const spoken = (language: string) => `html[lang=${language}]`;

/** The operator offers Spanish beside the languages of wsctl, as on the page with the details of the company. */
const offered = Effect.gen(function* () {
  const page = yield* opened(yield* Office);
  const problems = listenTo(page);
  yield* asked(() => page.setViewportSize(wide));
  yield* asked(() => page.goto(at("/admin/setup/company"), { waitUntil: "networkidle" }));
  yield* asked(() => page.getByRole("checkbox", { name: "español" }).check());
  yield* asked(() => page.getByRole("button", { name: "Save and publish", exact: true }).click());
  yield* asked(() => page.getByText("Saved, in use now", { exact: true }).waitFor());
  assert.deepStrictEqual(problems, []);
}).pipe(Effect.scoped, Layer.effectDiscard, Layer.provideMerge(services));

layer(offered, { timeout: "2 minutes", excludeTestServices: true })("Spanish from a plugin", (it) => {
  it.effect("is spoken on every page for a visitor, who can choose another language and come back to it", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "es-MX", viewport: wide }));
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator(spoken("es")).waitFor());
      // The next page comes without loading anew, so the browser says it in the texts that it has loaded.
      yield* asked(() => page.evaluate(() => Object.assign(document.documentElement.dataset, { seen: "" })));
      yield* asked(() => page.locator("header").getByRole("link", { name: "Tienda" }).first().click());
      yield* asked(() => page.waitForURL("**/store**"));
      yield* asked(() => page.getByRole("heading", { level: 1 }).waitFor());
      assert.strictEqual(yield* asked(() => page.locator("html[data-seen]").count()), 1);
      yield* looks(page, problems);

      yield* asked(() => page.locator("footer").getByRole("link", { name: "Deutsch" }).click());
      yield* asked(() => page.locator(spoken("de")).waitFor());
      yield* asked(() => page.locator("footer").getByRole("link", { name: "español" }).click());
      yield* asked(() => page.locator(spoken("es")).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("is what a customer reads in their account once they have chosen it", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "de", viewport: wide });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/account"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("footer").getByRole("button", { name: "español" }).click());
      yield* asked(() => page.locator(spoken("es")).waitFor());
      for (const path of ["/", "/invoices", "/services", "/domains", "/tickets", "/account/security"]) {
        yield* asked(() => page.goto(at(path), { waitUntil: "networkidle" }));
        yield* asked(() => page.locator(spoken("es")).waitFor());
        yield* looks(page, problems);
      }
    }).pipe(Effect.scoped),
  );

  it.effect("has the store in it beside the texts of a product that staff write", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/products?search=starter"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Starter", exact: true }).click());
      yield* asked(() => page.getByRole("link", { name: "Content", exact: true }).click());
      yield* asked(() =>
        page
          .locator("main")
          .getByRole("link", { name: /^español/iu })
          .click(),
      );
      const preview = page.locator("section", { has: page.getByRole("heading", { name: "Preview", exact: true }) });
      yield* asked(() => preview.locator("[inert][lang=es]").waitFor());
      yield* asked(() => page.locator("[name='name.es']").fill("Inicio"));
      yield* asked(() => preview.getByText("Inicio", { exact: true }).first().waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
