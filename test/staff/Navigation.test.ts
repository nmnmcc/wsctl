import { assert, describe, it } from "@effect/vitest";
import { Array, Option } from "effect";

import { RulesPage } from "#domain/Settings";
import { texts } from "#localization/catalogs/en/staff/index";
import * as Navigation from "#staff/Navigation";
import { StaffRoute } from "#staff/routes";

const sections = Navigation.sectionsFor(
  { permissions: ["all"], needsSecondStep: false, needsService: false },
  { projects: true },
);

/** What stands above the title of a page: the names of the pages on the way to it. */
const aboveAt = (address: string) =>
  Option.map(StaffRoute.parse(address), (route) =>
    Array.map(Navigation.above(texts, Navigation.hereIn(sections, route), route), ({ label }) => label),
  );

const above = (page: string) => aboveAt(`/admin/customers/01981b6c-0000-7000-8000-000000000001/${page}`);

describe("The menu of staff", () => {
  it("has what is made for a customer below the list that it will be in", () => {
    assert.deepStrictEqual(aboveAt("/admin/orders/new"), Option.some(["Sales", "Orders"]));
    assert.deepStrictEqual(aboveAt("/admin/invoices/new"), Option.some(["Billing", "Invoices"]));
    assert.deepStrictEqual(above("new-billable"), Option.some(["Billing", "Billable items"]));
    assert.deepStrictEqual(above("new-transaction"), Option.some(["Billing", "Payments"]));
  });

  it("has everything else about a customer below the customers", () => {
    assert.deepStrictEqual(above("notes"), Option.some(["Customers"]));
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
