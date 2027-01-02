import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Option, Struct } from "effect";

import { wordingOf } from "#components/Words";
import { above, cannotOrder, isAt, lacking, open, placesFor, waysOn } from "#customer/Navigation";
import { CustomerRoute } from "#customer/routes";
import * as CustomerTexts from "#customer/Texts";
import type { CustomerSession, UserSession } from "#domain/Access";
import { ContactId, CustomerId, ServiceId, UserId } from "#domain/Ids";
import { OwnLanguage } from "#domain/Language";
import { type PluginPage, PluginPageName } from "#domain/PluginPages";
import { TicketNumber } from "#domain/Support";
import { Email, HostName } from "#domain/Text";
import { texts } from "#localization/catalogs/de/customer/index";

import { euro, reader } from "../support/reader.ts";

const words = wordingOf(reader);

const email = Email.make("lena@example.com");
const id = UserId.make("01981b6c-0000-7000-8000-000000000001");

const person = (accounts: number): UserSession => ({
  id,
  name: "Lena Schmidt",
  email,
  language: "de",
  isVerified: true,
  secondStepsEndAt: null,
  accounts,
  needsSecondStep: false,
});

const session: CustomerSession = {
  id: CustomerId.make("01981b6c-0000-7000-8000-000000000002"),
  name: "Lena Schmidt",
  company: "Schmidt & Töchter",
  email,
  as: { _tag: "Owner", id, name: "Lena Schmidt" },
  errand: null,
  program: null,
  permissions: [],
  website: null,
  currency: euro.code,
  language: "de",
  mailLanguage: "de",
  region: null,
  timeZone: null,
  gateway: null,
  hasProjects: false,
  hasPayMethods: false,
  isAffiliate: false,
};

const missing: CustomerRoute = {
  _tag: "Service",
  params: { id: ServiceId.make("01981b6c-0000-7000-8000-000000000003") },
  search: {},
};

const leads = (visit: { readonly person: UserSession | null; readonly session: CustomerSession | null }) =>
  Array.map(waysOn(texts, reader.messages, { ...visit, site: reader.site }, missing).links, ({ href }) => href);

describe("The ways on from a page that is missing", () => {
  const elsewhere = CustomerRoute.Accounts.href({ search: { next: CustomerRoute.print(missing) } });

  it("lead to another account if there is one, and from there to what was sought", () => {
    assert.include(leads({ person: person(2), session }), elsewhere);
    assert.include(leads({ person: person(1), session: null }), elsewhere);
    assert.notInclude(leads({ person: person(1), session }), elsewhere);
  });

  it("lead a stranger to sign in for the list in which it would be", () => {
    assert.include(
      leads({ person: null, session: null }),
      CustomerRoute.SignIn.href({ search: { next: CustomerRoute.Services.href() } }),
    );
  });
});

/** The pages that are marked in the menu for a visitor on one. */
const markedAt = (path: string) =>
  Option.match(CustomerRoute.parse(path), {
    onNone: () => [],
    onSome: (route) => Array.filter(Struct.keys(open), (page) => isAt(page, route, null)),
  });

describe("The menu of everyone", () => {
  it("marks the page to which the one belongs that somebody is on", () => {
    assert.deepStrictEqual(markedAt("/store"), ["Store"]);
    assert.deepStrictEqual(markedAt("/store/hosting"), ["Store"]);
    assert.deepStrictEqual(markedAt("/store/hosting/starter"), ["Store"]);
    assert.deepStrictEqual(markedAt("/checkout"), ["Store"]);
    assert.deepStrictEqual(markedAt("/domain-search/example.com"), ["DomainSearch"]);
    assert.deepStrictEqual(markedAt("/domains"), ["DomainSearch"], "where a visitor renews one");
    assert.deepStrictEqual(markedAt("/login"), []);
  });
});

describe("The menu of a member", () => {
  const member: CustomerSession = {
    ...session,
    as: {
      _tag: "Contact",
      id: ContactId.make("01981b6c-0000-7000-8000-000000000004"),
      userId: id,
      name: "Jonas Schmidt",
    },
    permissions: ["domains", "quotes"],
  };
  const invoices: CustomerRoute = { _tag: "Invoices", params: {}, search: {} };
  const menuOf = (who: CustomerSession) =>
    Array.map(placesFor(words, texts, who, reader.site, invoices), ({ area, href, pages }) => ({
      area,
      href,
      pages: Array.map(pages, ({ tag }) => tag),
    }));
  const billing = (who: CustomerSession) => Array.filter(menuOf(who), ({ area }) => area === "billing");

  it("has what they may not see, where they ask for it, and each area leads to what they may", () => {
    const [found] = billing(member);
    assert.include(found?.pages ?? [], "Invoices");
    assert.strictEqual(found?.href, CustomerRoute.Quotes.href());
    assert.strictEqual(billing({ ...member, permissions: ["domains"] })[0]?.href, CustomerRoute.Invoices.href());
    assert.deepStrictEqual(lacking(member, invoices), { tag: "Invoices", needed: "billing" });
    assert.isNull(lacking(member, { _tag: "Quotes", params: {}, search: {} }));
    assert.isNull(lacking(session, invoices), "the owner lacks nothing");
    assert.isNull(lacking(null, invoices), "a stranger signs in first");
  });

  it.effect("calls no area as one of its pages is called, so that nobody reads the same word twice", () =>
    Effect.gen(function* () {
      for (const language of OwnLanguage.literals) {
        const own = (yield* Effect.promise(CustomerTexts.load[language])).texts;
        for (const { area, pages } of placesFor(words, own, session, reader.site, invoices)) {
          // The first page of the products is called "All" there.
          const names = Array.map(
            Array.filter(pages, ({ tag }) => tag !== "Products"),
            ({ label }) => label,
          );
          assert.notInclude(names, own.frame.areas[area], language);
        }
      }
    }),
  );

  it("leads to the payment methods that are kept, also once no way to pay keeps any more", () => {
    const site = { ...reader.site, keepsPayMethods: false };
    const pages = (who: CustomerSession) =>
      Array.flatMap(placesFor(words, texts, who, site, invoices), (place) => Array.map(place.pages, ({ tag }) => tag));
    assert.notInclude(pages(session), "PayMethods");
    assert.include(pages({ ...session, hasPayMethods: true }), "PayMethods");
  });

  it("has the page of a plugin where that wants it, by the name that it gives it", () => {
    const name = PluginPageName.make("our-phones:calls");
    const page: PluginPage = {
      name,
      on: null,
      area: "support",
      title: { en: "Calls", de: "Anrufe" },
      about: { en: "Who has called." },
    };
    const section: PluginPage = { ...page, name: PluginPageName.make("our-phones:recent"), on: "Service", area: null };
    const site = { ...reader.site, pluginPages: [page, section] };
    const route = CustomerRoute.PluginPage({ params: { name }, search: {} });
    const places = placesFor(words, texts, session, site, route);
    const here = Array.filter(places, ({ isCurrent }) => isCurrent);
    assert.deepStrictEqual(Array.map(here, Struct.get("area")), ["support"]);
    const [last] = Array.takeRight(here[0]?.pages ?? [], 1);
    assert.deepStrictEqual(
      [last?.label, last?.href(), last?.isCurrent],
      ["Anrufe", "/plugin-pages/our-phones%3Acalls", true],
    );
    assert.deepStrictEqual(above(words, texts, places, route), [], "the menu has it, so nothing stands above it");
    const elsewhere = Array.flatMap(placesFor(words, texts, session, site, invoices), ({ pages }) => pages);
    assert.deepStrictEqual(
      Array.map(
        Array.filter(elsewhere, ({ tag }) => tag === "PluginPage"),
        ({ isCurrent, label }) => [label, isCurrent],
      ),
      [["Anrufe", false]],
    );
  });

  it("has nothing about the whole account if they get to one website only, as nobody can let them", () => {
    const limited = { ...member, permissions: ["domains"] as const, website: HostName.make("shop.example") };
    assert.deepStrictEqual(billing(limited), []);
    assert.deepStrictEqual(lacking(limited, invoices), { tag: "Invoices", needed: "billing" });
  });

  it("leaves the checkout to whoever may order, or ask the owner to", () => {
    const checkout: CustomerRoute = { _tag: "Checkout", params: {}, search: {} };
    const limited = { ...member, permissions: ["services"] as const, website: HostName.make("shop.example") };
    assert.isNull(lacking(null, checkout));
    assert.isNull(lacking(session, checkout));
    assert.isNull(lacking(member, checkout));
    assert.deepStrictEqual(lacking(limited, checkout), { tag: "Checkout", needed: "orders" });
    // Nobody fills a cart for nothing.
    const store: CustomerRoute = { _tag: "Store", params: {}, search: {} };
    assert.isTrue(cannotOrder(limited, store));
    assert.isFalse(cannotOrder(member, store));
    assert.isFalse(cannotOrder(null, store));
    assert.isFalse(cannotOrder(limited, invoices));
  });

  it("keeps nobody from a ticket of which they have the link", () => {
    const params = { number: TicketNumber.make("TCK-8") };
    assert.isNotNull(lacking(member, { _tag: "Ticket", params, search: {} }));
    assert.isNull(lacking(member, { _tag: "Ticket", params, search: { key: "abc" } }));
  });
});
