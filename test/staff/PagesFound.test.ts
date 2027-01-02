/** Which pages the search for staff finds. */
import { assert, describe, it } from "@effect/vitest";
import { Array, String } from "effect";

import { wordingOf } from "#components/Words";
import { grants, type Permission } from "#domain/Permission";
import { texts } from "#localization/catalogs/de/staff/index";
import * as Navigation from "#staff/Navigation";
import { pagesFound } from "#staff/PagesFound";

import { reader } from "../support/reader.ts";

const { site } = reader;

/** The names of the pages that somebody finds, the best first, with what is said of each. */
const found = (text: string, permissions: ReadonlyArray<Permission> = ["all"]) => {
  const session = { permissions, needsSecondStep: false, needsService: false };
  const pages = pagesFound(
    texts,
    wordingOf(reader),
    {
      session,
      site,
      may: (needed) => grants(permissions, needed),
      sees: (tag) => Navigation.maySee(session, tag),
    },
    text,
  );
  return Array.map(pages, ({ about, name }) => `${name}, ${about}`);
};

describe("The pages that the search finds", () => {
  it("begin with those whose name begins with what is typed", () => {
    const [first, ...others] = found("rechnung");
    assert.strictEqual(first, "Rechnungen, Abrechnung");
    assert.deepStrictEqual(Array.take(others, 2), [
      "Rechnungen, Einstellungen",
      "Rechnung überfällig, E-Mail-Vorlagen",
    ]);
    // Then those that have it anywhere, those that are also called so, and those where it is set.
    assert.isTrue(
      others.indexOf("E-Rechnungen, Einstellungen") < others.indexOf("Nummern der Dokumente, Einstellungen"),
    );
    assert.strictEqual(others.at(-1), "Bestellungen und Dienste, Erste Rechnung per E-Mail senden");
  });

  it("have other words for the same", () => {
    assert.deepStrictEqual(found("gutschein"), ["Aktionscodes, Produkte"]);
    assert.include(found("chargeback"), "Zahlungsanfechtungen, Abrechnung");
    // Neither capitals nor accents count.
    assert.deepStrictEqual(found("GUTSCHEIN"), found("gutschein"));
  });

  it("are found by the name that they share in the menu", () => {
    const shared = found(texts.frame.groups.payments);
    assert.include(shared, "Zahlungsvorgänge, Abrechnung / Zahlungen");
    assert.include(shared, "Zahlungseingänge, Abrechnung / Zahlungen");
  });

  it("have where something is set, and what it is", () => {
    const named = texts.settings.setting.firstInvoiceDays.label;
    assert.isTrue(Array.some(found(named), String.endsWith(named)));
  });

  it("are only those that somebody may see", () => {
    assert.deepStrictEqual(found("gutschein", ["support"]), []);
    assert.deepStrictEqual(found("rechnung", ["support"]), []);
  });

  it("are none as long as nothing is typed", () => {
    assert.deepStrictEqual(found("  "), []);
  });
});
