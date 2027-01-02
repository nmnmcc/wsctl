/** Whoever works with the keyboard stays in the field in which they choose, also where the choice draws the form anew. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { asked, listenTo, opened } from "./person.ts";
import { at, Office, services } from "./walk.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The focus", (it) => {
  it.effect("stays in a choice that brings other fields with it", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const has = (name: string) =>
        asked(() => page.waitForFunction((own) => document.activeElement?.getAttribute("name") === own, name));
      const press = (key: string) => asked(() => page.keyboard.press(key));
      for (const [address, name] of [
        ["/admin/customers/new", "receiving.format"],
        ["/admin/ticket-rules/new", "shown.0"],
      ] as const) {
        yield* asked(() => page.goto(at(address), { waitUntil: "networkidle" }));
        const choice = page.locator(`select[name="${name}"]`);
        const before = yield* asked(() => choice.inputValue());
        yield* asked(() => choice.focus());
        yield* press("ArrowDown");
        yield* has(name);
        yield* press("ArrowDown");
        yield* has(name);
        assert.notStrictEqual(yield* asked(() => choice.inputValue()), before);
      }
      assert.deepStrictEqual(problems, []);
    }),
  );

  it.effect("stays where a customer was chosen, and the next key leads on", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const press = (key: string) => asked(() => page.keyboard.press(key));
      const isIn = (part: string) => asked(() => page.locator(`${part}:focus`).waitFor());
      for (const address of ["/admin/invoices/new", "/admin/quotes/new", "/admin/tickets/new"]) {
        yield* asked(() => page.goto(at(address), { waitUntil: "networkidle" }));
        const customer = page.getByRole("combobox", { name: /^(Customer|Recipient|Customer or email address)/u });
        yield* asked(() => customer.pressSequentially("camille"));
        yield* asked(() => page.getByRole("option", { name: /Camille/u }).waitFor());
        yield* press("ArrowDown");
        yield* press("Enter");
        yield* asked(() => page.getByRole("option").waitFor({ state: "detached" }));
        yield* asked(() => page.waitForLoadState("networkidle"));
        yield* isIn("[role=combobox]");
      }
      assert.deepStrictEqual(problems, []);
    }),
  );
});
