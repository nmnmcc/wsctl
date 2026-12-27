import { assert, it } from "@effect/vitest";

import { marked, marksIn } from "#domain/OwnWords";

it("A text can have its key behind it, which nobody sees and which is found among others", () => {
  const order = marked("pages.store.order", "Order");
  const days = marked("pages.home.days#one", "1 day");
  assert.match(order, /^Order\P{L}+$/u);
  assert.deepStrictEqual(marksIn(`${order} · ${days}, and more`), ["pages.store.order", "pages.home.days#one"]);
  assert.deepStrictEqual(marksIn("Order"), []);
});
