import { assert, describe, it } from "@effect/vitest";
import { Array, Record } from "effect";

import { OwnLanguage } from "#domain/Language";
import { placesIn } from "#domain/OwnWords";
import { sentences, unanswered } from "#domain/Unanswered";
import { catalogs } from "#localization/Catalogs";
import { answerText } from "#localization/Refusals";

describe("What wsctl says of a system that does not answer", () => {
  it("has the same places in every language", () => {
    for (const language of OwnLanguage.literals) {
      const { unanswered: texts } = catalogs[language].denial;
      assert.deepStrictEqual(Record.map(texts, placesIn), Record.map(sentences, placesIn), language);
    }
  });

  it("is read in each language, also behind what it is about", () => {
    const kept = unanswered("otherForm", { form: "JSON", type: "text/html", status: "200" });
    assert.strictEqual(
      answerText(catalogs.de, kept),
      "JSON von einer API erwartet, aber text/html mit Status 200 erhalten; zu prüfen: Hostname, Port und was dort antwortet",
    );
    const refused = unanswered("refuses", { host: "panel.example:2087", code: "ECONNREFUSED" });
    assert.strictEqual(
      answerText(catalogs.fr, `Starter: ${refused}`),
      "Starter: panel.example:2087 refuse la connexion (ECONNREFUSED)",
    );
    assert.strictEqual(
      answerText(catalogs.ja, unanswered("status", { system: "Proxmox", status: "502" })),
      "Proxmox がステータス 502 で応答",
    );
  });

  it("is told apart from every other", () => {
    for (const [name, sentence] of Record.toEntries(sentences)) {
      assert.strictEqual(answerText(catalogs.en, sentence), catalogs.en.denial.unanswered[name]);
    }
  });

  it("leaves alone what another system says", () => {
    for (const said of ["Invalid credentials", "Enhance answered with status 401: Invalid session."]) {
      assert.deepStrictEqual(
        Array.map(OwnLanguage.literals, (language) => answerText(catalogs[language], said)),
        Array.map(OwnLanguage.literals, () => said),
      );
    }
  });
});
