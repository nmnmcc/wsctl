/** How staff change what customers agree to, in some languages and not in others. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, opened, visitor, wide } from "./person.ts";
import { at, looks, Office, services } from "./walk.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The terms of service", (it) => {
  it.effect("say before they are published which languages keep what they had, whose readers go on with that", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const looksRight = looks(page, problems);
      const main = page.getByRole("main");
      const inFront = page.locator("dialog[open]");
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/pages"), { waitUntil: "networkidle" }));
      yield* asked(() => main.getByRole("link", { name: "Terms of service", exact: true }).first().click());
      yield* asked(() => page.waitForURL(/pages\/[0-9a-f-]{36}$/u));
      const text = main.getByRole("textbox", { name: "Text", exact: true }).first();
      yield* asked(() => text.fill("Invoices are due within 30 days."));
      yield* asked(() => main.getByRole("button", { name: "Save", exact: true }).click());

      // Each language says whether readers find something new in it.
      for (const name of ["English Unpublished changes", "Deutsch Written"])
        yield* asked(() => main.getByRole("link", { name, exact: true }).waitFor());
      yield* looksRight;
      yield* asked(() => main.getByRole("button", { name: "Publish", exact: true }).click());
      yield* asked(() => inFront.getByText(/^Changed: English\. Unchanged, still .*Deutsch/u).waitFor());
      yield* looksRight;
      yield* asked(() => inFront.getByRole("button", { name: /^Publish/u }).click());
      yield* asked(() => main.getByRole("row", { name: /^2\b.*English/u }).waitFor());
      yield* looksRight;

      const { url } = yield* Installation;
      const reads = Effect.fnUntraced(function* (locale: string, address: string) {
        const guest = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale }));
        yield* asked(() => guest.goto(at(address), { waitUntil: "networkidle" }));
        return yield* asked(() => guest.getByRole("main").innerText());
      });
      const inEnglish = yield* reads("en", "/pages/terms-of-service");
      assert.include(inEnglish, "within 30 days");
      assert.include(inEnglish, "Version 2");
      for (const address of ["/pages/terms-of-service", "/pages/terms-of-service?version=2"])
        assert.notInclude(yield* reads("de", address), "Version 2");
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
