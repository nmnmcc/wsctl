/** Which pages the searches for staff find, and by which words. */
import { assert, describe, it } from "@effect/vitest";
import { Array, Record, String, Struct } from "effect";

import { finding } from "#components/Directory";
import { wordingOf } from "#components/Words";
import { OwnLanguage } from "#domain/Language";
import { grants, type Need, type Permission } from "#domain/Permission";
import type { PluginView } from "#domain/Plugins";
import { texts as de } from "#localization/catalogs/de/staff/index";
import { type StaffTexts, texts as en } from "#localization/catalogs/en/staff/index";
import { texts as fr } from "#localization/catalogs/fr/staff/index";
import { texts as ja } from "#localization/catalogs/ja/staff/index";
import { texts as ptBR } from "#localization/catalogs/pt-BR/staff/index";
import { texts as zhHans } from "#localization/catalogs/zh-Hans/staff/index";
import { texts as zhHant } from "#localization/catalogs/zh-Hant/staff/index";
import * as Navigation from "#staff/Navigation";
import { pagesBesideRules, pagesFound } from "#staff/PagesFound";
import { rulesNamed } from "#staff/SetupPlaces";

import { reader } from "../support/reader.ts";

const { site } = reader;

const catalogs = { en, de, fr, ja, "pt-BR": ptBR, "zh-Hans": zhHans, "zh-Hant": zhHant };

const plugin = (
  name: string,
  kind: PluginView["modules"][number]["kind"],
  label: string,
  enabled = true,
): PluginView => ({
  name,
  source: "bundled",
  origin: `@nmnmcc/wsctl-${name}`,
  version: "0.1.0",
  newer: null,
  about: { en: "" },
  modules: [{ name, kind, label: { en: label }, hears: [], isInUse: null, failedAt: null, failures: 0 }],
  reports: [],
  hears: [],
  hearing: { failedAt: null, failures: 0 },
  enabled,
});
const plugins = [
  plugin("stripe", "gateway", "Stripe"),
  plugin("cpanel", "panel", "cPanel & WHM"),
  plugin("paypal", "gateway", "PayPal", false),
  plugin("blesta", "importer", "Blesta", false),
];

const lookingAs = (texts: StaffTexts, permissions: ReadonlyArray<Permission>) => {
  const session = { permissions, needsSecondStep: false, needsService: false };
  return {
    texts,
    words: wordingOf(reader),
    plugins,
    visit: {
      session,
      site,
      may: (needed: Need) => grants(permissions, needed),
      sees: (tag: Parameters<typeof Navigation.maySee>[1]) => Navigation.maySee(session, tag),
    },
  };
};

/** The names of the pages that somebody finds, the best first, with what is said of each. */
const found = (text: string, permissions: ReadonlyArray<Permission> = ["all"]) =>
  Array.map(pagesFound(lookingAs(de, permissions), text), ({ about, name }) => `${name}, ${about}`);

/** Where somebody is led who types something in English. */
const led = (text: string) => Array.map(pagesFound(lookingAs(en, ["all"]), text), Struct.get("href"));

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
    const shared = found(de.frame.groups.payments);
    assert.include(shared, "Zahlungsvorgänge, Abrechnung / Zahlungen");
    assert.include(shared, "Zahlungseingänge, Abrechnung / Zahlungen");
  });

  it("have where something is set, and what it is", () => {
    const named = de.settings.setting.firstInvoiceDays.label;
    assert.isTrue(Array.some(found(named), String.endsWith(named)));
  });

  it("are only those that somebody may see", () => {
    assert.deepStrictEqual(found("gutschein", ["support"]), []);
    assert.deepStrictEqual(found("rechnung", ["support"]), []);
  });

  it("are none as long as nothing is typed", () => {
    assert.deepStrictEqual(found("  "), []);
  });

  it("are found by the words of other programs", () => {
    const words = {
      currency: "/admin/currencies",
      backup: "/admin/backups",
      smtp: "/admin/connections?kind=mail",
      gateway: "/admin/connections?kind=gateway",
      "2fa": "/admin/setup/security",
      "two-factor": "/admin/setup/security",
      "two factor": "/admin/setup/security",
      ssl: "/admin/connections?kind=certificateSupplier",
      cron: "/admin/setup/automation",
      license: "/admin/products",
      "grace period": "/admin/setup/flow",
      addon: "/admin/extras",
      "add-on": "/admin/extras",
      "addon module": "/admin/plugins",
      timezone: "/admin/setup/company",
      "time zone": "/admin/setup/company",
      "ip address": "/admin/ip-ranges",
      "new product": "/admin/products?edit=new",
      module: "/admin/plugins",
      client: "/admin/customers",
      "product/service": "/admin/products",
      webhook: "/admin/connections?kind=hook",
      "web hook": "/admin/connections?kind=hook",
      slack: "/admin/connections?kind=hook",
    };
    assert.deepStrictEqual(
      Record.filter(words, (href, text) => !Array.contains(led(text), href)),
      {},
    );
  });

  it("have the other systems that plugins work with, also before anything is set up there", () => {
    assert.deepStrictEqual(led("stripe")[0], "/admin/connections/gateway/stripe");
    assert.include(led("cpanel"), "/admin/plugins?open=cpanel");
    // Another system is read whether or not its plugin is on.
    assert.deepStrictEqual(led("blesta"), ["/admin/imports/new?system=blesta"]);
    // One that is off is told of where it is switched on.
    assert.deepStrictEqual(led("paypal")[0], "/admin/plugins?open=paypal");
  });

  it("are the same wherever somebody looks, but for the rules that stand beside them in the settings", () => {
    for (const text of ["currency", "backup", "stripe", "timezone", "invoice"]) {
      const beside = Array.map(pagesBesideRules(lookingAs(en, ["all"]), text), Struct.get("href"));
      const missing = Array.difference(led(text), beside);
      assert.isTrue(
        Array.isReadonlyArrayEmpty(missing) || Array.isReadonlyArrayNonEmpty(rulesNamed(en, text)),
        `${text}: ${Array.join(missing, ", ")}`,
      );
    }
  });

  it("have other words in every language", () => {
    const { session } = lookingAs(en, ["all"]).visit;
    const whole = { ...site, projects: true };
    const names = Array.dedupe([
      ...Array.flatMap(Navigation.sectionsFor(session, whole), ({ pages }) =>
        Array.flatMap(pages, (page) => Array.map(Navigation.allOf(page), Struct.get("tag"))),
      ),
      ...Array.flatMap(Navigation.setupFor(session, whole), ({ places }) => Array.map(places, Struct.get("name"))),
      ...Array.map(Navigation.ownFor(session), Struct.get("tag")),
    ]);
    const without = Record.map(catalogs, ({ topics }) =>
      Array.filter(names, (name) => !Record.has<string, string>(topics, name)),
    );
    assert.sameMembers(Record.keys(without), [...OwnLanguage.literals]);
    assert.deepStrictEqual(
      Record.filter(without, (missing) => Array.isReadonlyArrayNonEmpty(missing)),
      {},
    );
  });
});

describe("What is looked for", () => {
  it("is found however it is written", () => {
    for (const [text, said] of [
      ["timezone", "Time zone"],
      ["time zone", "Timezone"],
      ["two-factor", "Two factor"],
      ["addons", "Options and add-ons"],
      ["currency", "Currencies"],
      ["gateways", "Payment gateway"],
      ["prelevement", "Prélèvement"],
      ["Rechnung nummer", "Nummern der Rechnungen"],
      ["两步", "登录与两步验证"],
    ] as const)
      assert.isTrue(finding(text)(said), `${text} in ${said}`);
  });

  it("is not found in what only looks like it", () => {
    for (const [text, said] of [
      // The end of one word and the beginning of the next are no word.
      ["ssl", "Address list"],
      ["server", "Services"],
      ["tax", "Trade"],
      ["currency rates", "Currencies"],
    ] as const)
      assert.isFalse(finding(text)(said), `${text} in ${said}`);
  });
});
