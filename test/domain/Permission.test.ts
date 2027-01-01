import { assert, describe, it } from "@effect/vitest";
import { Array } from "effect";

import { ExportKind, kindsFor } from "#domain/Exports";
import { grants, looks, OwnPermission, type Permission, turned } from "#domain/Permission";

const exportsWith = (permissions: ReadonlyArray<Permission>) => kindsFor((needed) => grants(permissions, needed));

describe("Permissions", () => {
  it("bring what they include, and take what goes further along", () => {
    assert.deepStrictEqual(turned([], ["billing.disputes.answer"], true), [
      "billing",
      "billing.disputes",
      "billing.disputes.answer",
    ]);
    assert.deepStrictEqual(
      turned(["billing", "billing.disputes", "billing.disputes.answer"], ["billing.disputes"], false),
      ["billing"],
    );
    assert.deepStrictEqual(turned(["customers", "customers.change", "logs"], ["customers"], false), ["logs"]);
    // What was there without what it includes gets that at the next chance.
    assert.deepStrictEqual(turned(["orders.change"], ["orders.delete"], true), [
      "orders",
      "orders.change",
      "orders.delete",
    ]);
  });

  it("let nobody make an export for everyone who only looks, or who may not see what it tells", () => {
    assert.deepStrictEqual(exportsWith(["all"]), ExportKind.literals);
    assert.deepStrictEqual(exportsWith(Array.filter(OwnPermission.literals, looks)), []);
    assert.notInclude(exportsWith(["billing", "billing.change"]), "disputes");
    assert.include(exportsWith(["billing", "billing.change", "billing.disputes"]), "disputes");
  });
});
