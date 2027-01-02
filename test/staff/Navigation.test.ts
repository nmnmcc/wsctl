import { assert, describe, it } from "@effect/vitest";
import { Array, Option, pipe, Record, String, Struct } from "effect";

import { type PluginPage, PluginPageName } from "#domain/PluginPages";
import { RulesPage } from "#domain/Settings";
import { texts } from "#localization/catalogs/en/staff/index";
import * as Navigation from "#staff/Navigation";
import { StaffRoute } from "#staff/routes";

const ada = { name: "Ada", permissions: ["all"], needsSecondStep: false, needsService: false } as const;
const site = { projects: true, pluginPages: [] };
const sections = Navigation.sectionsFor(ada, site);

/** What stands above the title of a page: the names of the pages on the way to it. */
const aboveAt = (address: string) =>
  Option.map(StaffRoute.parse(address), (route) =>
    Array.map(Navigation.above(texts, Navigation.hereIn(sections, route), route), ({ label }) => label),
  );

/** The name that a page shares with others, and those of them to which it does not lead itself. */
const sharedAt = (address: string) =>
  Option.map(StaffRoute.parse(address), (route) =>
    Navigation.sharedBy(texts, Navigation.hereIn(sections, route), route, ada),
  );

const above = (page: string) => aboveAt(`/admin/customers/01981b6c-0000-7000-8000-000000000001/${page}`);

/** The areas at the end of a small window. */
const shown = (session: Navigation.Session) =>
  Array.map(Navigation.dockOf(Navigation.sectionsFor(session, site)), Struct.get("area"));

/** Whether the menu leads to the pages of plugins, if there are these. */
const found = (pluginPages: ReadonlyArray<PluginPage>) =>
  Array.some(Navigation.sectionsFor(ada, { ...site, pluginPages }), ({ pages }) =>
    Array.some(pages, ({ tag }) => tag === "PluginPages"),
  );

describe("The menu of staff", () => {
  it("leads to the pages that plugins bring, once there is one", () => {
    const calls = { title: { en: "Calls" }, about: { en: "Who has called." } };
    assert.isFalse(found([]));
    // A section stands on the page of a record, and has no place in the menu.
    assert.isFalse(found([{ ...calls, name: PluginPageName.make("our-phones:recent"), on: "Service", area: null }]));
    assert.isTrue(found([{ ...calls, name: PluginPageName.make("our-phones:calls"), on: null, area: null }]));
  });

  it("has four areas at the end of a small window, those that one opens on the way first", () => {
    assert.deepStrictEqual(shown(ada), ["overview", "customers", "support", "sales"]);
    assert.deepStrictEqual(shown({ ...ada, permissions: ["billing"] }), ["overview", "customers", "sales", "billing"]);
  });

  it("has what is made for a customer below the list that it will be in", () => {
    assert.deepStrictEqual(aboveAt("/admin/orders/new"), Option.some(["Sales", "Orders"]));
    assert.deepStrictEqual(aboveAt("/admin/invoices/new"), Option.some(["Billing", "Invoices"]));
    assert.deepStrictEqual(above("new-billable"), Option.some(["Billing", "Billable items"]));
    assert.deepStrictEqual(above("new-transaction"), Option.some(["Billing", "Payments"]));
  });

  it("has everything else about a customer below the customers", () => {
    assert.deepStrictEqual(above("notes"), Option.some(["Customers"]));
  });

  it("has a place for every record, which the title of its page leads back to", () => {
    const astray = pipe(
      Record.toEntries(StaffRoute.routes),
      Array.filter(([, { path }]) => String.endsWith("/:id")(path)),
      Array.filter(([, { path }]) =>
        Option.exists(
          aboveAt(String.replace(":id", "01981b6c-0000-7000-8000-000000000001")(path)),
          Array.isReadonlyArrayEmpty,
        ),
      ),
      Array.map(([name]) => name),
    );
    assert.deepStrictEqual(astray, []);
  });

  it("calls the views of what waits by one name, and has each to-do below theirs", () => {
    for (const address of ["/admin", "/admin/todos", "/admin/done"]) {
      assert.deepStrictEqual(sharedAt(address), Option.some({ name: texts.titles.Queue, pages: [] }));
      assert.deepStrictEqual(aboveAt(address), Option.some([]));
    }
    const todo = "/admin/todos/01981b6c-0000-7000-8000-000000000001";
    assert.deepStrictEqual(sharedAt(todo), Option.some(null));
    assert.deepStrictEqual(aboveAt(todo), Option.some(["Workbench", "To do", "To-do list"]));
  });

  it("has every page of the settings below the first one, also by its address", () => {
    const first = StaffRoute.Setup.href();
    for (const section of RulesPage.literals) {
      assert.strictEqual(StaffRoute.Settings.href({ params: { section } }), `${first}/${section}`);
    }
  });

  it("has a connection below those of its kind, or below all if only a plugin brings the kind", () => {
    assert.deepStrictEqual(
      aboveAt("/admin/connections/gateway/stripe"),
      Option.some(["Settings", "Connections", "Payment providers"]),
    );
    assert.deepStrictEqual(
      aboveAt("/admin/connections/connector/our-crm"),
      Option.some(["Settings", "Connections", "All connections"]),
    );
  });
});
