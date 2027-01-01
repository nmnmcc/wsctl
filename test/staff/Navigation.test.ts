import { assert, describe, it } from "@effect/vitest";
import { Array, Option, Struct } from "effect";

import { RulesPage } from "#domain/Settings";
import { texts } from "#localization/catalogs/en/staff/index";
import * as Navigation from "#staff/Navigation";
import { StaffRoute } from "#staff/routes";

const ada = { name: "Ada", permissions: ["all"], needsSecondStep: false, needsService: false } as const;
const sections = Navigation.sectionsFor(ada, { projects: true });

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
  Array.map(Navigation.dockOf(Navigation.sectionsFor(session, { projects: true })), Struct.get("area"));

describe("The menu of staff", () => {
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
