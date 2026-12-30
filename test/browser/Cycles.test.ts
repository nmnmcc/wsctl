/** How staff have several services of a customer billed in another cycle. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect } from "effect";

import { given } from "#demo/Browser";
import * as CalendarDate from "#domain/CalendarDate";
import { NewService } from "#domain/Services";

import { owing } from "./owing.ts";
import { asked, cutOff, listenTo, narrow, obstacles, opened, settled, wide } from "./person.ts";
import { at, Office, services } from "./walk.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("Another billing cycle", (it) => {
  it.effect("shows what the catalogue asks for each service, takes another price, and says what follows", () =>
    Effect.gen(function* () {
      const { id, staff, today } = yield* owing({ name: "Mira Falk", email: "mira@example.com" }, []);
      const starter = yield* Effect.orDie(
        Effect.flatMap(staff.catalog.products(), (all) =>
          Effect.fromOption(Array.findFirst(all, ({ name }) => name.en === "Starter")),
        ),
      );
      yield* Effect.forEach(["falk.example", "falk.test"], (domain) =>
        Effect.gen(function* () {
          yield* staff.selling.enterService({
            params: { id },
            payload: yield* given(NewService, {
              item: { _tag: "Product", productId: starter.id },
              quantity: 1,
              serverId: null,
              status: "active",
              domain,
              username: "",
              ip: "",
              billing: {
                _tag: "Recurring",
                cycle: "monthly",
                amount: 500,
                nextDue: CalendarDate.addDays(today, 40),
                guaranteedUntil: null,
                completesOn: null,
              },
              firstAmount: 0,
              endsOn: null,
              overdueExempt: false,
              spareUntil: null,
              subscription: "",
              gateway: null,
              notes: "",
              parentId: null,
              choices: [],
              registeredOn: today,
              isInvoiced: false,
            }),
          });
        }),
      );
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const form = page.locator("dialog[open]");
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at(`/admin/customers/${id}/products`), { waitUntil: "networkidle" }));
      yield* settled(page);
      yield* asked(() => page.getByRole("checkbox", { name: "Select all" }).click());
      const bar = page.getByRole("group", { name: "Selection" });
      yield* asked(() => bar.getByText("2 selected", { exact: true }).waitFor());
      yield* asked(() => bar.getByRole("button", { name: "More" }).click());
      yield* asked(() => page.getByRole("link", { name: "Billing cycle" }).click());

      const prices = form.getByLabel("New price");
      yield* asked(() => prices.nth(1).waitFor());
      assert.strictEqual(yield* asked(() => prices.nth(0).inputValue()), "50.00");
      yield* asked(() => form.getByText("€120.00", { exact: true }).waitFor());
      yield* asked(() => prices.nth(1).fill("44"));
      yield* asked(() => form.getByText("€94.00", { exact: true }).first().waitFor());
      yield* asked(() => form.locator(".effects").getByText("mira@example.com").waitFor());
      yield* asked(() =>
        form
          .locator(".effects")
          .getByText(/^Invoice on /u)
          .waitFor(),
      );
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      yield* asked(() => page.setViewportSize(wide));

      yield* asked(() => form.getByRole("button", { name: "Save" }).click());
      yield* asked(() => form.waitFor({ state: "detached" }));
      const { entries } = yield* staff.staffServices.list({ query: { customerId: id } });
      assert.sameDeepMembers(
        Array.map(entries, ({ cycle, recurring }) => [cycle, recurring.amount]),
        [
          ["annually", 5000],
          ["annually", 4400],
        ],
      );
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
