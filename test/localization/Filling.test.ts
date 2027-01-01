/** What a language of a plugin says of a wsctl that has more to say than the one that it was made for. */
import { assert, describe, it } from "@effect/vitest";

import { letters } from "#localization/catalogs/en/letters";
import { mail } from "#localization/catalogs/en/mail";
import { completed, lackingIn } from "#localization/Filling";
import * as Language from "#plugin/Language";

const english = {
  title: "Home",
  list: ["one", "two"],
  deep: { hello: (name: string) => `Hello, ${name}`, news: "News", none: "" },
};

describe("A catalog that lacks texts", () => {
  it("says those in English, and the others itself", () => {
    const older: object = { title: "Inicio", list: ["uno"], deep: { hello: "Hola", news: "Novedades" } };
    const { catalog, lacks } = completed<object>(english, older, "customer");
    assert.deepStrictEqual(lacks, ["customer.deep.hello", "customer.deep.none"]);
    assert.propertyVal(catalog, "title", "Inicio");
    assert.nestedPropertyVal(catalog, "deep.news", "Novedades");
    assert.nestedPropertyVal(catalog, "deep.hello", english.deep.hello);
    assert.deepPropertyVal(catalog, "list", ["uno"]);
  });

  it("is as it was given if it lacks none", () => {
    const whole = { ...english, title: "Inicio" };
    assert.strictEqual(completed(english, whole).catalog, whole);
    assert.isEmpty(lackingIn(english, whole));
  });

  it("has whole emails also where words of them are new", () => {
    assert.deepStrictEqual(Language.draftsOf({ ...letters, subject: { ...letters.subject, Welcome: "" } }), mail.draft);
  });
});
