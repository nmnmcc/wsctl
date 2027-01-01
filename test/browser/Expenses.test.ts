/** How staff enter what the operator has paid, and the same again a month later. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { asked, cutOff, listenTo, narrow, obstacles, opened, settled, wide } from "./person.ts";
import { at, Office, services } from "./walk.ts";

const bill = { name: "RE-1.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") };

layer(services, { timeout: "2 minutes", excludeTestServices: true })("Expenses", (it) => {
  it.effect("are entered with their bill, and again with the same facts", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const main = page.locator("main");
      const field = (name: string) => main.getByRole("textbox", { name });
      const save = asked(() => main.getByRole("button", { name: "Save" }).click());
      yield* asked(() => page.setViewportSize(wide));

      yield* asked(() => page.goto(at("/admin/expenses"), { waitUntil: "networkidle" }));
      yield* settled(page);
      yield* asked(() => main.getByRole("link", { name: "New expense" }).click());
      yield* asked(() => main.getByRole("heading", { level: 1, name: "New expense" }).waitFor());
      yield* asked(() => field("Supplier").fill("Rack & Power Ltd"));
      yield* asked(() => field("Purpose").fill("Racks and power"));
      yield* asked(() => field("Amount with tax").fill("119"));
      yield* asked(() => field("Deductible tax in it").fill("190"));
      yield* asked(() => main.locator("input[type=file]").setInputFiles(bill));
      yield* save;
      yield* asked(() => main.getByText("Tax at most as high as the amount that it is in").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => field("Deductible tax in it").fill("19"));
      yield* save;

      yield* asked(() => main.getByRole("heading", { level: 1, name: "Racks and power" }).waitFor());
      yield* asked(() => main.getByRole("link", { name: "RE-1.pdf" }).waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => main.getByRole("link", { name: "Enter again" }).click());
      yield* asked(() => main.getByRole("heading", { level: 1, name: "New expense" }).waitFor());
      yield* settled(page);
      assert.strictEqual(yield* asked(() => field("Supplier").inputValue()), "Rack & Power Ltd");
      assert.strictEqual(yield* asked(() => field("Deductible tax in it").inputValue()), "19.00");
      yield* save;
      yield* asked(() => main.getByText("No files", { exact: true }).waitFor());

      yield* asked(() => page.goto(at("/admin/expenses?search=rack"), { waitUntil: "networkidle" }));
      yield* settled(page);
      yield* asked(() => main.getByText("1–2 of 2").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.deepStrictEqual(problems, []);
    }),
  );
});
