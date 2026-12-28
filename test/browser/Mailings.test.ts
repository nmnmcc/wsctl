/** How staff send a mail to many, and what holds one back that is not as they mean it. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { asked, entryIn, listenTo, obstacles, opened, wide } from "./person.ts";
import { at, Office, services } from "./walk.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("A campaign", (it) => {
  it.effect("goes out as it is saved, to those who are not left out, and can be taken back until it begins", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const inFront = page.locator("dialog[open]");
      const send = page.locator(".head").getByRole("link", { name: /^Send \d+ email/u });
      const figure = (name: string) => page.locator(".figures > div").filter({ hasText: name }).getByRole("link");
      const isGone = asked(() => inFront.waitFor({ state: "detached" }));
      yield* asked(() => page.setViewportSize(wide));

      yield* asked(() => page.goto(at("/admin/mailing"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "New data centre" }).click());
      yield* asked(() => send.waitFor());

      // The old text would go out, so nothing does until the new one has saved itself.
      yield* asked(() => page.getByLabel("Internal name").fill("Works in January"));
      yield* asked(() => send.waitFor({ state: "detached" }));
      yield* asked(() => page.getByRole("heading", { name: "Works in January", level: 1 }).waitFor());
      yield* asked(() => send.waitFor());

      // What it brings is told by the code of the promotion that it is about.
      yield* asked(() => page.getByLabel("Promotion").selectOption({ label: "WELCOME" }));
      yield* asked(() => send.waitFor({ state: "detached" }));
      yield* asked(() => send.waitFor());

      // The only one whom the conditions mean is left out by hand, and taken in again.
      yield* asked(() => figure("Recipients").click());
      yield* asked(() => inFront.getByRole("button", { name: "Exclude" }).click());
      yield* asked(() => inFront.getByRole("link", { name: "Excluded 1" }).click());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      assert.strictEqual(yield* asked(() => send.count()), 0);
      yield* asked(() => inFront.getByRole("button", { name: "Include again" }).click());
      yield* asked(() => inFront.getByRole("link", { name: "Excluded 0" }).waitFor());
      yield* asked(() => page.keyboard.press("Escape"));
      yield* isGone;

      yield* asked(() => send.click());
      yield* asked(() => inFront.getByText("Your site moves to a faster data centre").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => inFront.getByRole("button", { name: "Send 1 email" }).click());
      yield* asked(() => page.getByRole("button", { name: "Back to draft" }).click());
      yield* asked(() => send.waitFor());
      yield* asked(() => page.getByLabel("Internal name").waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("begins with the words of a template, if somebody wants that", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/mailing/new"), { waitUntil: "networkidle" }));
      const subject = page.getByLabel("Subject", { exact: true });
      yield* asked(() => page.getByText("Begin with a template", { exact: true }).click());
      yield* asked(() =>
        page
          .getByRole("button", { name: /\(wsctl\)$/u })
          .first()
          .click(),
      );
      assert.notStrictEqual(yield* asked(() => subject.inputValue()), "");
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("is found by its category, which says whether its readers have to agree", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const entry = (name: string) => page.locator("main").getByRole("link", { name });
      const hint = page.getByText("Only to those who agreed, with a link to unsubscribe");
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/mailing"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByLabel("Category").selectOption({ label: "Offer" }));
      yield* asked(() => entry("Starter is renewed soon").waitFor());
      yield* asked(() => entry("New data centre").waitFor({ state: "detached" }));
      yield* asked(() => page.getByLabel("Author").selectOption({ label: "Ada" }));
      yield* asked(() => page.waitForURL(/author=/u));
      yield* asked(() => entry("Starter is renewed soon").click());
      yield* asked(() => page.getByText("Follow-up · Offer · Ada").waitFor());
      yield* asked(() => page.getByText("Agreed to receive").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);

      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/mailing/new"), { waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => hint.count()), 0);
      yield* asked(() => page.getByLabel("Category").selectOption({ label: "News" }));
      yield* asked(() => hint.waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("can mean whom staff have meant before, by conditions that they keep under a name", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const summary = (name: string) => page.locator("summary", { hasText: name }).first();
      const active = page.locator("main").getByLabel("Active", { exact: true }).first();
      const kept = page.getByText("Without services", { exact: true });
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/mailing/new"), { waitUntil: "networkidle" }));
      yield* asked(() => summary("Status").click());
      yield* asked(() => active.check());
      yield* asked(() => page.getByRole("button", { name: "Add service condition" }).click());
      yield* asked(() => page.getByLabel("Customers without them").check());
      yield* asked(() => summary("Save conditions").click());
      yield* asked(() => page.getByLabel("Name of the conditions").fill("Without services"));
      // The mailing itself is not sent by that.
      yield* asked(() => page.keyboard.press("Enter"));
      yield* asked(() => page.locator("details[open]").getByRole("button", { name: "Save conditions" }).click());
      yield* asked(() => page.getByText("Saved conditions · 1").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);

      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => active.uncheck());
      yield* asked(() => page.getByLabel("Customers without them").uncheck());
      yield* asked(() => summary("Saved conditions").click());
      yield* asked(() => kept.click());
      assert.isTrue(yield* asked(() => page.getByLabel("Customers without them").isChecked()));
      assert.isTrue(yield* asked(() => active.isChecked()));
      yield* asked(() =>
        page.locator("details[open] li").getByRole("button", { name: "Without services" }).last().click(),
      );
      yield* asked(() => entryIn(page, "Delete").click());
      yield* asked(() => page.locator("dialog[open]").getByRole("button", { name: "Delete" }).click());
      yield* asked(() => kept.waitFor({ state: "detached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
