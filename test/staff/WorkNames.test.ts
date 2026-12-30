import { assert, describe, it } from "@effect/vitest";

import { hearing } from "#domain/Hearing";
import { ModuleName } from "#domain/Modules";
import { catalogs } from "#localization/Catalogs";
import { texts } from "#localization/catalogs/en/staff/index";
import { deedName, objectName, workName } from "#staff/pages/logs/TroubleText";

const words = {
  messages: catalogs.en,
  naming: {
    modules: { "club-points": { kind: "connector", label: { en: "Club points" } } },
    translate: ({ en = "" }) => en,
  },
} as const;
const work = { task: "hear", subject: hearing(ModuleName.make("club-points"), "InvoicePaid") } as const;

describe("What a plugin was told of", () => {
  it("has the name that the event has everywhere", () => {
    assert.strictEqual(deedName(texts, "tell InvoicePaid"), "Invoice paid");
    assert.strictEqual(deedName(texts, "hear InvoicePaid"), "Invoice paid");
    // What a module calls its own calls stays as it is, even where it looks alike.
    assert.strictEqual(deedName(texts, "tell Nobody"), "tell Nobody");
    assert.strictEqual(deedName(texts, "createCharge"), "createCharge");
  });

  it("has the name of its plugin beside it where the job has failed", () => {
    assert.strictEqual(objectName({ texts, words }, work), "Club points · Invoice paid");
    assert.include(workName({ texts, words }, work), "Club points · Invoice paid");
    assert.strictEqual(objectName({ texts, words }, { ...work, task: "charge" }), "club-points InvoicePaid");
  });
});
