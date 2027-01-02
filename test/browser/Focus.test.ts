/** Whoever works with the keyboard stays in the field in which they choose, also where the choice draws the form anew. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { asked, listenTo, opened, ready, settled } from "./person.ts";
import { at, Office, services } from "./walk.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The focus", (it) => {
  it.effect("stays in a choice that brings other fields with it, or takes them away", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      for (const [address, name, key] of [
        ["/admin/customers/new", "receiving.format", "ArrowDown"],
        ["/admin/ticket-rules/new", "shown.0", "ArrowDown"],
        ["/admin/network-issues/new", "update", "Space"],
      ] as const) {
        const page = yield* opened(office);
        const problems = listenTo(page);
        const isIn = asked(() =>
          page.waitForFunction((own) => document.activeElement?.getAttribute("name") === own, name),
        );
        yield* asked(() => page.goto(at(address), { waitUntil: "networkidle" }));
        yield* asked(() => page.locator(`[name="${name}"]`).focus());
        // What follows from a choice is drawn by then, and once more when it is taken back or another one is made.
        for (let times = 0; times < 2; times += 1) {
          yield* asked(() => page.keyboard.press(key));
          yield* settled(page);
          yield* isIn;
        }
        assert.deepStrictEqual(problems, []);
      }
    }),
  );

  it.effect("gets to a table that is wider than the window, which says what it is, and stops at none that is not", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      // oxlint-disable effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
      const moved = asked(() =>
        page.locator(".scroll").evaluateAll((places) =>
          places
            .filter((place) => place.scrollWidth > place.clientWidth + 1)
            .map(({ ariaLabel, ariaLabelledByElements, role, tabIndex }) => ({
              isNamed: (ariaLabel ?? ariaLabelledByElements?.[0]?.textContent ?? "") !== "",
              role,
              tabIndex,
            })),
        ),
      );
      // oxlint-enable effecttsgo/prefer-effect-array
      const reached = asked(() => page.locator(".scroll[tabindex]").count());
      yield* asked(() => page.setViewportSize({ width: 300, height: 800 }));
      yield* asked(() => page.goto(at("/admin/roles"), { waitUntil: "networkidle" }));
      yield* ready(page);
      const found = yield* moved;
      assert.isNotEmpty(found);
      for (const one of found) assert.deepStrictEqual(one, { isNamed: true, role: "group", tabIndex: 0 });
      yield* asked(() => page.setViewportSize({ width: 1600, height: 900 }));
      yield* asked(() => page.waitForLoadState("networkidle"));
      assert.deepStrictEqual(yield* moved, []);
      assert.strictEqual(yield* reached, 0);
      assert.deepStrictEqual(problems, []);
    }),
  );

  it.effect("stays where a customer was chosen, and the next key leads on", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      for (const address of ["/admin/invoices/new", "/admin/quotes/new", "/admin/tickets/new"]) {
        const page = yield* opened(office);
        const problems = listenTo(page);
        const press = (key: string) => asked(() => page.keyboard.press(key));
        yield* asked(() => page.goto(at(address), { waitUntil: "networkidle" }));
        const customer = page.getByRole("combobox", { name: /^Customer/u });
        yield* asked(() => customer.pressSequentially("schmidt"));
        yield* asked(() => page.getByRole("option", { name: /Schmidt/u }).waitFor());
        yield* press("ArrowDown");
        yield* press("Enter");
        yield* asked(() => page.getByRole("option", { name: /Schmidt/u }).waitFor({ state: "detached" }));
        yield* asked(() => page.waitForLoadState("networkidle"));
        yield* asked(() => page.locator("[role=combobox]:focus").waitFor());
        assert.deepStrictEqual(problems, []);
      }
    }),
  );
});
