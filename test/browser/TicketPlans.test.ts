/** What staff plan for a ticket: how they say when it is due, what is asked then and what happens, and take it back. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Schema, Struct } from "effect";

import { StaffTicketEntry, StaffTicketView } from "#domain/Support";

import { asked, cutOff, listenTo, narrow, obstacles, opened, wide } from "./person.ts";
import { at, Office, services } from "./walk.ts";

const Tickets = Schema.Struct({ entries: Schema.Array(StaffTicketEntry) });

layer(services, { timeout: "2 minutes", excludeTestServices: true })("What is planned for a ticket", (it) => {
  it.effect("is said in one form, stands in the ticket and is taken back there", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      const read = Effect.fnUntraced(function* <A, I>(schema: Schema.Codec<A, I>, path: string) {
        const response = yield* asked(() => office.request.get(at(path)));
        return yield* Schema.decodeUnknownEffect(Schema.toCodecJson(schema))(yield* asked(() => response.json()));
      });
      const { entries } = yield* read(Tickets, "/api/staff/tickets");
      const { id } = yield* Effect.fromOption(Array.head(entries));
      const plans = Effect.map(read(StaffTicketView, `/api/staff/tickets/${id}`), Struct.get("plans"));
      const before = yield* plans;

      yield* asked(() => page.goto(at(`/admin/tickets/${id}`), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main").getByRole("link", { name: "Schedule action", exact: true }).click());
      const form = page.getByRole("dialog");
      const press = (name: string) => asked(() => form.getByRole("button", { name, exact: true }).click());
      const pick = (label: string, option: string) =>
        asked(() => form.getByLabel(label, { exact: true }).last().selectOption({ label: option }));
      yield* asked(() => form.getByLabel("Execution time").waitFor());
      // At first it happens unless the customer replies before.
      assert.strictEqual(
        yield* asked(() => form.getByLabel("Field", { exact: true }).locator("option:checked").textContent()),
        "Customer replied",
      );
      yield* press("New condition");
      yield* pick("Field", "Not assigned");
      assert.strictEqual(yield* asked(() => form.getByRole("heading", { name: "Effects" }).count()), 0);
      yield* press("New action");
      yield* pick("Actions", "Canned reply");
      yield* pick("Canned reply", "Ask for the address");
      yield* asked(() => form.locator(".effects", { hasText: "Ask for the address" }).getByText(/\S@\S/u).waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      yield* asked(() => page.setViewportSize(wide));

      yield* press("Schedule");
      yield* asked(() => form.waitFor({ state: "detached" }));
      yield* asked(() => page.locator(".rule-lines", { hasText: "Customer replied" }).first().waitFor());
      const planned = yield* Effect.fromOption(
        Array.findFirst(yield* plans, (plan) => !Array.some(before, (old) => old.id === plan.id)),
      );
      assert.strictEqual(planned.state, "planned");
      assert.isNotNull(planned.does.cannedId);
      assert.deepStrictEqual(planned.conditions, {
        needs: "all",
        of: [
          { _tag: "Replied", isNot: true },
          { _tag: "Unassigned", isNot: false },
        ],
      });

      yield* asked(() =>
        page
          .locator("main")
          .getByRole("button", { name: /^Cancel: /u })
          .last()
          .click(),
      );
      yield* asked(() => page.locator("main").getByText("Cancelled", { exact: true }).first().waitFor());
      const after = Array.findFirst(yield* plans, (plan) => plan.id === planned.id);
      assert.deepStrictEqual(yield* Effect.fromOption(after), { ...planned, state: "dropped" });
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
