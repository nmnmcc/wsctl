/** How staff enter what a server has and no record here knows, in one table with whatever they add. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Redacted, String } from "effect";

import { owing } from "./owing.ts";
import { asked, cutOff, listenTo, narrow, obstacles, opened, settled, wide } from "./person.ts";
import { at, Office, services } from "./walk.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("What nobody has entered yet", (it) => {
  it.effect("is added by hand, hidden, shown again, and becomes a service of a customer", () =>
    Effect.gen(function* () {
      const { id, staff } = yield* owing({ name: "Chorverein Harmonie", email: "choir@example.com" }, []);
      // Another server that leads to the same machine, whose account nobody has entered there.
      const first = yield* Effect.orDie(
        Effect.flatMap(staff.setup.servers(), (all) => Effect.fromOption(Array.head(all))),
      );
      const added = yield* staff.setup.addServer({
        payload: { ...first, name: "Tokyo 2", secret: Redacted.make("a token") },
      });
      const { trouble } = yield* staff.setup.serverConnection({ params: { id: added } });
      if (trouble?.certificate !== undefined && trouble.certificate !== null) {
        yield* staff.setup.trustCertificate({ params: { id: added }, payload: { certificate: trouble.certificate } });
      }
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const main = page.locator("main");
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/services"), { waitUntil: "networkidle" }));
      yield* asked(() => main.getByRole("link", { name: "Add services and domains" }).click());
      yield* asked(() => main.getByRole("heading", { level: 1, name: "Add services and domains" }).waitFor());
      yield* settled(page);
      const { found } = yield* staff.unentered.find();
      assert.isNotEmpty(found);

      const form = main.locator("form");
      const enter = form.getByRole("button", { name: /^Add \d/ });
      const last = form.locator("tbody tr").last();
      const products = last.getByLabel("Product");
      const monthly = products.locator("option", { hasText: "Monthly" }).first();
      const price = last.getByLabel("Price");
      /** Says of the last row whose it is, and what it is. */
      const whatIs = Effect.gen(function* () {
        yield* asked(() => last.getByRole("combobox", { name: "Customer" }).fill("Chorverein"));
        yield* asked(() => page.getByRole("option", { name: /Chorverein/ }).click());
        const product = yield* asked(() => monthly.getAttribute("value"));
        yield* asked(() => products.selectOption(product));
      });
      assert.isTrue(yield* asked(() => enter.isDisabled()));
      yield* asked(() => form.getByRole("button", { name: "Add row" }).click());
      // What it usually costs comes a moment later, when somebody is in the field already.
      yield* asked(() =>
        page.route("**/unentered/usual", (route) => page.waitForTimeout(400).then(() => route.continue())),
      );
      const usual = page.waitForResponse((answer) => String.endsWith("/unentered/usual")(answer.url()));
      yield* whatIs;
      yield* asked(() => price.click());
      yield* asked(() => usual);
      yield* asked(() => page.waitForTimeout(200));
      yield* asked(() => price.pressSequentially("5"));
      yield* asked(() => page.unrouteAll({ behavior: "wait" }));
      yield* asked(() => last.getByLabel("Domain").fill("chor.example"));
      // What is read anew, as the page does by itself for whoever comes back to it, takes nothing away that is written.
      const read = page.waitForResponse((answer) => String.endsWith("/unentered")(answer.url()));
      yield* asked(() => form.getByRole("button", { name: "Read again" }).click());
      yield* asked(() => read);
      yield* settled(page);
      assert.strictEqual(yield* asked(() => price.inputValue()), "5");
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => form.getByRole("switch", { name: "Hide the others" }).check());
      yield* asked(() => enter.click());
      yield* asked(() => page.getByText("1 item added").waitFor());
      yield* asked(() => main.getByRole("heading", { level: 2, name: "Hidden" }).waitFor());
      assert.isEmpty((yield* staff.unentered.find()).found);

      yield* asked(() => main.getByRole("button", { name: "Show again" }).first().click());
      // Whose the account seems to be comes a moment later, between the click into the field and the first key.
      yield* asked(() =>
        page.route("**/customer-cards/*", (route) => page.waitForTimeout(200).then(() => route.continue())),
      );
      yield* asked(() => form.locator("tbody tr").getByRole("checkbox").last().check());
      const whose = last.getByRole("combobox", { name: "Customer" });
      yield* asked(() => whose.click());
      yield* asked(() => page.waitForTimeout(400));
      yield* asked(() => whose.pressSequentially("Chorverein"));
      assert.strictEqual(yield* asked(() => whose.inputValue()), "Chorverein");
      yield* asked(() => page.unrouteAll({ behavior: "wait" }));
      yield* whatIs;
      yield* asked(() => enter.click());
      yield* asked(() => form.locator("tbody tr").waitFor({ state: "detached" }));
      const { entries } = yield* staff.staffServices.list({ query: { customerId: id } });
      assert.lengthOf(entries, 2);
      assert.lengthOf(
        Array.filter(entries, ({ server }) => server !== null),
        1,
      );
      assert.isTrue(Array.some(entries, ({ domain }) => domain === "chor.example"));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
