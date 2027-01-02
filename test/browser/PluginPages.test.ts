/** Pages and sections of a plugin that an operator has in a folder, as staff and customers find them. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, Layer, Path, Schema, String } from "effect";
import type { Page } from "playwright-core";

import { lena } from "#demo/Sample";

import { Folders, Installation } from "./installation.ts";
import { asked, browsers, listenTo, opened, signIn, thereAre, visitor, wide } from "./person.ts";
import { at, looks, Office, services } from "./walk.ts";

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Json));

/** A folder with the plugin, as `WSCTL_PLUGINS` names one. */
const folder = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const home = yield* files.makeTempDirectoryScoped();
  const peers = { "@nmnmcc/wsctl": "*", "drizzle-orm": "*", effect: "*" };
  const manifest = {
    name: "our-phones",
    version: "1.0.0",
    type: "module",
    exports: "./index.ts",
    peerDependencies: peers,
  };
  yield* files.writeFileString(path.join(home, "package.json"), yield* encode(manifest));
  const { href } = new URL("../support/phones.ts", import.meta.url);
  yield* files.writeFileString(path.join(home, "index.ts"), `export { phones as default } from "${href}";\n`);
  return [home];
});

const press = (page: Page, name: string) =>
  asked(() => page.getByRole("dialog").getByRole("button", { name, exact: true }).click());
const closed = (page: Page) => asked(() => page.locator("dialog[open]:not(.toasts)").waitFor({ state: "detached" }));
const go = (page: Page, address: string) => asked(() => page.goto(at(address), { waitUntil: "networkidle" }));

const brought = Layer.effect(Folders, folder).pipe(Layer.provide(NodeServices.layer));

layer(Layer.provide(services, brought), {
  timeout: "2 minutes",
  excludeTestServices: true,
})("What a plugin brings", (it) => {
  it.effect("is a page for staff, with what they can do there", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const main = page.locator("main");
      yield* asked(() => page.setViewportSize(wide));
      yield* go(page, "/admin/health");
      yield* asked(() => page.getByRole("link", { name: "Plugin pages", exact: true }).click());
      yield* looks(page, problems);
      yield* asked(() => main.getByRole("link", { name: "Calls", exact: true }).click());
      yield* asked(() => main.getByRole("heading", { name: "Last calls" }).waitFor());
      // What a plugin says is text, whatever it looks like.
      yield* asked(() => main.getByText("<b>All</b> of them.").waitFor());
      yield* looks(page, problems);

      yield* asked(() => main.getByRole("link", { name: "Divert", exact: true }).click());
      const form = page.getByRole("dialog");
      yield* asked(() => form.getByLabel("Number").fill("0"));
      yield* looks(page, problems);
      yield* press(page, "Divert");
      yield* asked(() => form.getByText("Nobody answers at 0.").waitFor());
      yield* asked(() => form.getByLabel("Number").fill("110"));
      yield* press(page, "Divert");
      yield* closed(page);
      assert.isFalse(new URL(page.url()).searchParams.has("plugin"));

      yield* asked(() => main.getByRole("button", { name: "Forget all calls" }).click());
      const question = page.getByRole("alertdialog");
      yield* asked(() => question.getByText("Nobody knows then who has called.").waitFor());
      yield* asked(() => question.getByRole("button", { name: "Forget all calls" }).click());
      yield* closed(page);
      yield* go(page, "/admin/records");
      for (const deed of ["Divert", "Forget all calls"]) {
        yield* thereAre(main.getByText(`Carried out “${deed}” on “Calls”`), 1);
      }

      yield* go(page, "/admin/plugin-pages/our-phones:mood");
      yield* asked(() => main.getByText("First 200 rows").waitFor());
      // The plugin has declined once.
      yield* looks(
        page,
        Array.filter(problems, (problem) => !String.includes("409")(problem)),
      );
      yield* go(page, "/admin/plugin-pages/our-phones:nothing");
      yield* asked(() => main.getByRole("heading", { name: "Page not found" }).waitFor());
    }).pipe(Effect.scoped),
  );

  it.effect("is a part of the page of a service for customers, and a page in their menu", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, viewport: wide });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const main = page.locator("main");
      yield* go(page, "/services");
      yield* asked(() => main.locator(`a[href*="/services/"]`).first().click());
      const section = main.locator("section", { has: page.getByRole("heading", { name: "Telephone" }) });
      yield* asked(() => section.getByText("sip:").waitFor());
      yield* looks(page, problems);

      yield* asked(() => section.getByRole("link", { name: "Show code" }).click());
      yield* press(page, "Show code");
      yield* asked(() => page.getByRole("dialog").getByText("the code of the box").waitFor());
      yield* looks(page, problems);
      // It was told once.
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      yield* thereAre(page.getByText("the code of the box"), 0);
      yield* go(page, String.slice(at("").length)(new URL(page.url()).pathname));

      yield* asked(() => section.getByRole("link", { name: "Open box" }).click());
      yield* press(page, "Open box");
      yield* asked(() => page.getByRole("dialog").getByRole("link", { name: "/services" }).click());
      yield* asked(() => page.waitForURL(`**${at("/services")}`));

      yield* go(page, "/plugin-pages/our-phones:recent");
      yield* asked(() => main.getByRole("button", { name: /^Call again/u }).click());
      yield* asked(() => page.locator(".toasts .toast").first().waitFor());
      yield* looks(page, problems);
    }).pipe(Effect.scoped),
  );
});
