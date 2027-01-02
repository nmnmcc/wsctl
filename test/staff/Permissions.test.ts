import { assert, describe, it } from "@effect/vitest";
import { Array, DateTime, String, Struct } from "effect";

import { common, OwnPermission, type Permission, PermissionArea, turned } from "#domain/Permission";
import type { Translated } from "#domain/Translated";
import { texts as de } from "#localization/catalogs/de/staff/index";
import { texts } from "#localization/catalogs/en/staff/index";
import { texts as fr } from "#localization/catalogs/fr/staff/index";
import { texts as ja } from "#localization/catalogs/ja/staff/index";
import { texts as ptBR } from "#localization/catalogs/pt-BR/staff/index";
import { texts as zhHans } from "#localization/catalogs/zh-Hans/staff/index";
import { texts as zhHant } from "#localization/catalogs/zh-Hant/staff/index";
import * as Format from "#localization/Format";
import { areasOf, changesOf, neededName } from "#staff/Permissions";

const format = Format.make({ language: "en", region: null, timeZone: DateTime.zoneMakeOffset(0) });

/** One plugin brings a report. */
const charges = { name: "our-bank:charges", title: { en: "Charges of the bank" } } as const;
const words = {
  format,
  translate: ({ en = "" }: Translated) => en,
  reports: [{ ...charges, about: {}, span: null, columns: [], totals: [], picture: null }],
};

/** What the page of a role says of its changes. */
const told = (before: ReadonlyArray<Permission>, after: ReadonlyArray<Permission>) =>
  Array.map(changesOf(texts, words, before, after), ({ after: now, before: then, name }) => [name, then, now]);

describe("The table of permissions", () => {
  it("calls an area as the menu calls it", () => {
    Array.forEach([de, fr, ja, ptBR, texts, zhHans, zhHant], ({ frame, permissions }) => {
      const { customers, billing, support, catalog, reports, settings } = permissions.areas;
      assert.deepStrictEqual(
        { customers, billing, support, catalog, reports, setup: settings },
        Struct.pick(frame.areas, ["customers", "billing", "support", "catalog", "reports", "setup"]),
      );
    });
  });

  it("has the reports of plugins as well, and keeps those that are granted though their plugin is off", () => {
    const granted: ReadonlyArray<Permission> = ["reports.our-shop:sales", "reports.our-bank:charges"];
    assert.deepStrictEqual(told([], ["reports.our-bank:charges"]).length, 1);
    assert.deepStrictEqual(turned(granted, ["reports.our-bank:charges"], false), ["reports.our-shop:sales"]);
    assert.deepStrictEqual(turned(granted, ["billing"], true), ["billing", ...granted]);
    assert.deepStrictEqual(common(granted, ["all"]), granted);
    assert.deepStrictEqual(common(granted, ["reports.our-shop:sales", "billing"]), ["reports.our-shop:sales"]);
  });

  it("has each of them in one place", () => {
    const all = Array.filter(OwnPermission.literals, (each) => each !== "all");
    const areas = areasOf(all);
    assert.deepStrictEqual(Array.map(areas, Struct.get("area")), [...PermissionArea.literals]);
    const placed = Array.flatMap(areas, ({ area, change, delete: gone, look, single }) => [
      ...(area === "reports" ? [] : look),
      ...change,
      ...gone,
      ...single,
    ]);
    assert.sameMembers(placed, all);
    assert.lengthOf(placed, all.length);
  });

  it("says what is not saved yet, by how far one gets and by each single permission", () => {
    assert.deepStrictEqual(told(["customers"], ["customers"]), []);
    assert.deepStrictEqual(told([], ["billing", "billing.change"]), [["Billing", "None", "Change"]]);
    assert.deepStrictEqual(told(["services"], ["services", "services.passwords"]), [
      ["Passwords, transfer codes and license keys", "Off", "On"],
    ]);
    // To report events is no part of anything that can be looked at.
    const withSteps = Array.filter(PermissionArea.literals, (area) => area !== "events");
    assert.deepStrictEqual(told(["all"], []).length, withSteps.length + Struct.keys(texts.permissions.special).length);
    const reports = Array.filter(OwnPermission.literals, String.startsWith("reports.")).length + words.reports.length;
    assert.deepStrictEqual(told([], ["reports.income"]), [["Reports", "None", `1 / ${reports}`]]);
  });

  it("names what somebody lacks as whoever grants it finds it", () => {
    assert.strictEqual(neededName(texts, words, "billing"), "Billing · View");
    assert.strictEqual(neededName(texts, words, "billing.change"), "Billing · Change");
    assert.strictEqual(neededName(texts, words, "reports"), "Reports");
    assert.strictEqual(neededName(texts, words, "reports.our-bank:charges"), "Reports · Charges of the bank");
    // Its plugin is off or gone.
    assert.strictEqual(neededName(texts, words, "reports.our-shop:sales"), "Reports · our-shop:sales");
    assert.strictEqual(neededName(texts, words, "all"), "Everything, now and in the future");
  });

  it("takes each change back alone", () => {
    const before: ReadonlyArray<Permission> = ["customers", "billing", "billing.refunds"];
    const after = turned(turned(before, ["billing"], false), ["customers.delete"], true);
    assert.deepStrictEqual(after, ["customers", "customers.delete"]);
    const changes = changesOf(texts, words, before, after);
    assert.deepStrictEqual(
      Array.map(changes, ({ key, undone }) => [key, undone]),
      [
        ["customers", ["customers"]],
        ["billing", ["customers", "customers.delete", "billing"]],
        ["billing.refunds", ["customers", "customers.delete", "billing", "billing.refunds"]],
      ],
    );
  });
});
