/** How staff move a service to another server of its panel, from what that server needs to the end of the old account. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Redacted, Schedule } from "effect";
import type { Page } from "playwright-core";

import { open, signIn } from "#demo/Browser";
import { staffEmail } from "#demo/Sample";

import { Installation } from "./installation.ts";
import { asked, entryIn, listenTo, opened, wide } from "./person.ts";
import { at, looks, Office, services } from "./walk.ts";

const press = (page: Page, name: string) => asked(() => page.getByRole("button", { name, exact: true }).last().click());

/** A website at the first server of the sample, which has a second one of the same panel now. */
const setting = Effect.gen(function* () {
  const { otherPort, url } = yield* Installation;
  const { staff } = yield* open(url).pipe(Effect.tap((client) => signIn(client, "staff", staffEmail)));
  const [first] = yield* staff.setup.servers();
  const server = yield* Effect.fromNullishOr(first);
  const id = yield* staff.setup.addServer({
    payload: {
      ...server,
      name: "Osaka 2",
      port: otherPort,
      ip: "203.0.113.12",
      secret: Redacted.make("another token"),
    },
  });
  const params = { id };
  const { trouble } = yield* staff.setup.serverConnection({ params });
  const certificate = trouble?.certificate ?? null;
  if (certificate !== null) yield* staff.setup.trustCertificate({ params, payload: { certificate } });
  const { entries } = yield* staff.staffServices.list({ query: { search: "toechter.example", status: "active" } });
  const all = yield* Effect.forEach(entries, (entry) => staff.staffServices.get({ params: { id: entry.id } }));
  const service = yield* Effect.fromOption(Array.findFirst(all, ({ parent }) => parent === null));
  return { from: server.name, service, staff };
});

layer(services, { timeout: "3 minutes", excludeTestServices: true })("A service", (it) => {
  it.effect(
    "goes to another server when staff say so, and its old account once nobody needs it",
    () =>
      Effect.gen(function* () {
        const { from, service, staff } = yield* setting;
        const params = { id: service.id };
        const page = yield* opened(yield* Office);
        const problems = listenTo(page);
        const main = page.getByRole("main");
        const front = page.locator("dialog[open]");
        const looksRight = Effect.gen(function* () {
          // What was done is told in front of the page for a moment, or as long as the mouse is there.
          yield* asked(() => page.mouse.move(0, 0));
          yield* asked(() => page.locator(".toasts .toast").first().waitFor({ state: "detached" }));
          yield* looks(page, problems);
        });
        const heading = (name: string) => asked(() => main.getByRole("heading", { name, exact: true }).waitFor());
        const begin = Effect.gen(function* () {
          yield* asked(() => page.setViewportSize(wide));
          yield* asked(() => page.locator("main .head .menu > button").click());
          yield* asked(() => entryIn(page, "Change server").click());
          yield* asked(() => front.getByLabel("New server", { exact: true }).selectOption({ label: "Osaka 2" }));
          yield* asked(() => front.getByRole("row").filter({ hasText: "SSH key" }).getByText("Available").waitFor());
        });

        yield* asked(() => page.goto(at(`/admin/services/${service.id}`), { waitUntil: "networkidle" }));
        yield* begin;
        assert.strictEqual(yield* asked(() => front.getByText("Available", { exact: true }).count()), 4);
        yield* asked(() => front.getByText(`Old account on ${from}`).waitFor());
        yield* looksRight;

        // It can wait for its time, and somebody can think better of it until then.
        yield* asked(() => front.getByLabel(/^Start/u).fill("2099-01-31T03:00"));
        yield* press(page, "Change server");
        yield* asked(() => front.waitFor({ state: "detached" }));
        yield* heading("Move to Osaka 2");
        yield* asked(() => main.getByText(/2099/u).first().waitFor());
        yield* looksRight;
        yield* press(page, "Cancel move");
        yield* asked(() => main.getByRole("heading", { name: "Move to Osaka 2" }).waitFor({ state: "detached" }));

        yield* begin;
        yield* press(page, "Change server");
        yield* heading("Moving to Osaka 2");
        yield* looksRight;
        const { relocation } = yield* staff.staffServices.relocation({ params }).pipe(
          Effect.repeat({
            until: ({ relocation: now }) => now?.step === "left" || now?.step === "failed",
            schedule: Schedule.spaced("2 seconds"),
          }),
        );
        assert.strictEqual(relocation?.step, "left");
        yield* asked(() => page.reload({ waitUntil: "networkidle" }));
        yield* heading("Moved to Osaka 2");
        yield* asked(() => main.getByRole("link", { name: "Osaka 2" }).first().waitFor());
        yield* looksRight;

        yield* press(page, "Delete old account");
        yield* asked(() => front.getByText(`Delete old account on ${from}`).waitFor());
        yield* looksRight;
        yield* press(page, "Delete old account");
        yield* asked(() => main.getByRole("heading", { name: "Moved to Osaka 2" }).waitFor({ state: "detached" }));
        const now = yield* staff.staffServices.relocation({ params });
        assert.strictEqual(now.relocation?.step, "done");
      }).pipe(Effect.scoped),
    // The server is asked only every few seconds how far it is.
    { timeout: 120_000 },
  );
});
