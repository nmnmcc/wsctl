/** The pages of the operator: what readers find of them and when, and which terms customers have accepted. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, Predicate, Redacted, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import type { NewsReaders } from "#domain/Content";
import type { DepartmentId, OwnPageId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { PagePlace, PageTexts, PageUse } from "#domain/OwnPages";
import { noSearchTexts } from "#domain/SearchTexts";
import type { TermsMark } from "#domain/TermsOfService";
import { Email, Slug } from "#domain/Text";
import type { Translated } from "#domain/Translated";
import * as Accounts from "#server/Accounts";
import { Database } from "#server/database/Database";
import { inquiry, known, operation } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as OwnPages from "#server/OwnPages";
import type { Reader } from "#server/Readers";
import * as TermsOfService from "#server/TermsOfService";

import { addAdmin, addDepartment, answerOf, as, asAdmin } from "../support/desk.ts";
import * as World from "../support/world.ts";

const texts = (text: string, values: Partial<PageTexts> = {}): PageTexts => ({
  title: { en: "Terms" },
  blocks: [{ _tag: "Text", text: { en: text } }],
  searchTexts: noSearchTexts,
  ...values,
});

const ordinary = (readers: NewsReaders, ...places: ReadonlyArray<PagePlace>): PageUse => ({
  _tag: "Ordinary",
  readers,
  places,
});

const visitor: Reader = { language: "en", customer: null };

const publish = (id: OwnPageId, written: PageTexts) =>
  Effect.andThen(operation(OwnPages.write(id, written)), operation(OwnPages.publish(id)));

/** A page that readers can see. */
const added = Effect.fnUntraced(function* (title: string, use: PageUse, written: PageTexts) {
  const id = yield* operation(OwnPages.add({ title: { en: title }, use }));
  yield* publish(id, { ...written, title: { en: title } });
  return id;
});

const read = (slug: string, version?: number, reader = visitor) =>
  answerOf(inquiry(OwnPages.shown(Slug.make(slug), reader, version)));

/** The text that a reader finds. */
const textOf = (slug: string, version?: number, reader = visitor) =>
  inquiry(OwnPages.shown(Slug.make(slug), reader, version)).pipe(
    Effect.map(({ blocks }) => Array.map(blocks, (block) => (block._tag === "Text" ? block.text.text : block._tag))),
  );

/** What the menu has for a reader. */
const inMenu = (reader: Reader) =>
  Effect.map(inquiry(OwnPages.linked(reader)), ({ menu }) => Array.map(menu, ({ label }) => label.text));

/** What the box on a form is about for whoever reads it now. */
const markedIn = (language: Language) =>
  Effect.map(inquiry(TermsOfService.rules(language)), ({ terms }): TermsMark | undefined =>
    terms === null ? undefined : Struct.pick(terms, ["version", "language"]),
  );
const marked = markedIn("en");

/** Terms in several languages, of which only some say something else from the second version on. */
const inLanguages = (title: Translated, text: Translated) => texts("", { title, blocks: [{ _tag: "Text", text }] });

layer(World.layer, { buildPerTest: true })("Own pages", (test) => {
  test.effect("are read as they were published last, and keep what they have said before", () =>
    Effect.gen(function* () {
      const id = yield* operation(OwnPages.add({ title: { en: "Who we are" }, use: ordinary("everyone", "menu") }));
      const { slug } = yield* inquiry(OwnPages.view(id));
      assert.strictEqual(slug, "who-we-are");
      assert.strictEqual(yield* read(slug), "NotFound");

      yield* publish(id, texts("First"));
      assert.deepStrictEqual(yield* textOf(slug), ["First"]);

      // What is written is not read before it is published.
      yield* operation(OwnPages.write(id, texts("Second")));
      assert.deepStrictEqual(yield* textOf(slug), ["First"]);
      assert.deepStrictEqual(Array.map(yield* inquiry(OwnPages.list), Struct.pick(["state", "isChanged"])), [
        { state: "published", isChanged: true },
      ]);
      yield* operation(OwnPages.publish(id));
      // Nothing was changed since, so there is no third version.
      yield* operation(OwnPages.publish(id));
      const { isChanged, versions } = yield* inquiry(OwnPages.view(id));
      assert.isFalse(isChanged);
      assert.deepStrictEqual(Array.map(versions, Struct.get("number")), [2, 1]);
      // Nobody has accepted the first one, so nobody has to be able to read it.
      assert.strictEqual(yield* read(slug, 1), "NotFound");

      yield* operation(OwnPages.withdraw(id));
      assert.strictEqual(yield* read(slug), "NotFound");
      yield* operation(OwnPages.remove(id));
      assert.strictEqual(yield* answerOf(inquiry(OwnPages.view(id))), "NotFound");
    }),
  );

  test.effect("are linked for those who may read them, in the order in which they were made", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer("Ada");
      const customer: Reader = { language: "en", customer: { id: customerId, seesServices: true, seesMoney: true } };
      yield* added("About", ordinary("everyone", "menu", "footer"), texts("About"));
      yield* added("Handbook", ordinary("customers", "menu"), texts("Handbook"));
      yield* added("Hidden", ordinary("everyone"), texts("Hidden"));
      const begun = yield* operation(OwnPages.add({ title: { en: "Begun" }, use: ordinary("everyone", "menu") }));
      assert.isString(begun);
      assert.deepStrictEqual(yield* inMenu(visitor), ["About"]);
      assert.deepStrictEqual(yield* inMenu(customer), ["About", "Handbook"]);
      const turnedAway = yield* Effect.flip(inquiry(OwnPages.shown(Slug.make("handbook"), visitor)));
      assert.isTrue(Predicate.isTagged(turnedAway, "Unauthorized"), "a visitor is asked to sign in");
      assert.deepStrictEqual(yield* textOf("handbook", undefined, customer), ["Handbook"]);
      // Whoever has the address reads it, and so do search engines.
      assert.deepStrictEqual(yield* textOf("hidden"), ["Hidden"]);
      assert.deepStrictEqual(
        Array.map(yield* inquiry(OwnPages.listed), ({ path }) => path),
        ["/pages/about", "/pages/hidden"],
      );
    }),
  );

  test.effect("show what there is at the moment, and leave out the products of a group that is gone", () =>
    Effect.gen(function* () {
      const { read: kept } = yield* Database;
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { groupId } = Option.getOrThrow(
        Option.fromUndefinedOr(yield* kept.query.products.findFirst({ where: { id: product } })),
      );
      const departmentId: DepartmentId = yield* addDepartment("Sales");
      assert.isNotNull(groupId);
      if (groupId === null) return;
      const { departments, groups } = yield* inquiry(OwnPages.choices);
      assert.include(Array.map(groups, Struct.get("id")), groupId);
      assert.include(Array.map(departments, Struct.get("id")), departmentId);
      const blocks: PageTexts["blocks"] = [
        { _tag: "Products", groupId },
        { _tag: "Text", text: { en: "Between" } },
        { _tag: "Domains" },
        { _tag: "Status" },
        { _tag: "Contact", departmentId },
      ];
      yield* added("Offers", ordinary("everyone"), texts("", { blocks }));
      assert.deepStrictEqual(yield* textOf("offers"), ["Products", "Between", "Domains", "Status", "Contact"]);
    }),
  );

  test.effect("are published once they say something, and no sooner", () =>
    Effect.gen(function* () {
      const id = yield* operation(OwnPages.add({ title: { en: "Privacy" }, use: { _tag: "Privacy" } }));
      assert.strictEqual(yield* answerOf(operation(OwnPages.publish(id))), "page_empty");
      const { state, versions } = yield* inquiry(OwnPages.view(id));
      assert.deepStrictEqual([state, versions], ["draft", []]);
      yield* publish(id, texts("What we keep"));
      assert.deepStrictEqual(yield* textOf("privacy"), ["What we keep"]);
    }),
  );

  test.effect("leave in the log when which version of them was published", () =>
    Effect.gen(function* () {
      const id = yield* operation(OwnPages.add({ title: { en: "Terms" }, use: { _tag: "Terms" } }));
      yield* publish(id, texts("First"));
      yield* publish(id, texts("Second"));
      yield* operation(OwnPages.withdraw(id));
      yield* operation(OwnPages.publish(id));
      const entries = yield* Database.use(({ read: from }) =>
        from.query.activities.findMany({ columns: { activity: true }, orderBy: { id: "asc" } }),
      );
      const told = Array.map(entries, ({ activity }) =>
        activity._tag === "PagePublished" ? `${activity._tag} ${activity.number}` : activity._tag,
      );
      assert.deepStrictEqual(
        Array.dropWhile(told, (one) => one !== "PageAdded"),
        [
          "PageAdded",
          "RecordSaved",
          "PagePublished 1",
          "RecordSaved",
          "PagePublished 2",
          "PageWithdrawn",
          "PagePublished 2",
        ],
      );
    }),
  );

  test.effect("are seen by staff before they are published", () =>
    Effect.gen(function* () {
      const id = yield* operation(OwnPages.add({ title: { en: "Soon" }, use: ordinary("customers") }));
      yield* operation(OwnPages.write(id, texts("Soon")));
      const seen = yield* textOf("soon").pipe(Effect.provideService(OwnPages.Drafted, id));
      assert.deepStrictEqual(seen, ["Soon"]);
    }),
  );

  test.effect("have one page with the terms, which everyone reads in every version", () =>
    Effect.gen(function* () {
      const id = yield* added("Terms", { _tag: "Terms" }, texts("Old"));
      yield* publish(id, texts("New"));
      assert.deepStrictEqual(yield* textOf("terms", 1), ["Old"]);
      assert.deepStrictEqual(yield* textOf("terms"), ["New"]);
      const shown = yield* inquiry(OwnPages.shown(Slug.make("terms"), visitor, 1));
      assert.deepStrictEqual(Array.map(shown.versions, Struct.get("number")), [2, 1]);

      const another = operation(OwnPages.add({ title: { en: "More terms" }, use: { _tag: "Terms" } }));
      assert.strictEqual(yield* answerOf(another), "own_pages_use_taken");
      const about = yield* operation(OwnPages.add({ title: { en: "About" }, use: ordinary("everyone") }));
      const moved = operation(OwnPages.place(about, { slug: Slug.make("terms"), use: ordinary("everyone") }));
      assert.strictEqual(yield* answerOf(moved), "own_pages_slug_taken");
    }),
  );

  test.effect(
    "tell nobody else what was written for customers once they become the terms or the page about privacy",
    () =>
      Effect.forEach(["Terms", "Privacy"] as const, (_tag) =>
        Effect.gen(function* () {
          const slug = Slug.make(`for-customers-${String.toLowerCase(_tag)}`);
          const id = yield* added(slug, ordinary("customers"), texts("Discounts of our partners"));
          yield* publish(id, texts("Fewer discounts"));

          // Who sees it changes with what it is for, so readers find nothing before staff publish it as that.
          yield* operation(OwnPages.place(id, { slug, use: { _tag } }));
          for (const version of [undefined, 1, 2]) assert.strictEqual(yield* read(slug, version), "NotFound");
          const { privacy, terms } = yield* inquiry(OwnPages.linked(visitor));
          assert.deepStrictEqual([terms, privacy], [null, null]);

          yield* publish(id, texts("For everyone"));
          assert.deepStrictEqual(yield* textOf(slug), ["For everyone"]);
          for (const version of [1, 2]) assert.strictEqual(yield* read(slug, version), "NotFound");
          const { versions } = yield* inquiry(OwnPages.shown(slug, visitor));
          assert.deepStrictEqual(Array.map(versions, Struct.get("number")), [3]);
          assert.deepStrictEqual(
            Array.map((yield* inquiry(OwnPages.view(id))).versions, Struct.pick(["number", "isOpen"])),
            [
              { number: 3, isOpen: true },
              { number: 2, isOpen: false },
              { number: 1, isOpen: false },
            ],
          );
          yield* operation(OwnPages.withdraw(id));
        }),
      ),
  );

  test.effect("become the terms at once where everyone reads them, without what they said before", () =>
    Effect.gen(function* () {
      const slug = Slug.make("rules");
      const id = yield* added("Rules", ordinary("everyone"), texts("With a mistake"));
      yield* publish(id, texts("Corrected"));
      yield* operation(OwnPages.write(id, texts("Not ready")));
      yield* operation(OwnPages.place(id, { slug, use: { _tag: "Terms" } }));
      assert.deepStrictEqual(yield* textOf(slug), ["Corrected"]);
      assert.strictEqual(yield* read(slug, 1), "NotFound");
      const { isChanged, state } = yield* inquiry(OwnPages.view(id));
      assert.deepStrictEqual({ isChanged, state }, { isChanged: true, state: "published" });

      // From now on all that it says can be read for good.
      const { version } = yield* inquiry(OwnPages.shown(slug, visitor));
      yield* publish(id, texts("New"));
      assert.deepStrictEqual(yield* textOf(slug, version), ["Corrected"]);
      const { versions } = yield* inquiry(OwnPages.shown(slug, visitor));
      assert.deepStrictEqual(Array.map(versions, Struct.get("number")), [version + 1, version]);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("The terms of service", (test) => {
  test.effect("take the place of the address in the settings once they are a page", () =>
    Effect.gen(function* () {
      assert.isNull((yield* inquiry(TermsOfService.rules("en"))).terms);
      yield* World.setRules({ termsPage: { en: "/help/terms", de: "https://example.com/agb" }, privacyPage: {} });
      const { terms } = yield* inquiry(TermsOfService.rules("de"));
      assert.strictEqual(terms?.url, "https://example.com/agb");
      // Without a page in the language that somebody reads, they read the one of the operator.
      assert.strictEqual((yield* inquiry(TermsOfService.rules("fr"))).terms?.language, "en");

      yield* added("Terms", { _tag: "Terms" }, texts("Old"));
      yield* added("Privacy", { _tag: "Privacy" }, texts("Nothing is kept"));
      const rules = yield* inquiry(TermsOfService.rules("de"));
      assert.include(rules.terms?.url, "/pages/terms");
      assert.include(rules.privacyUrl ?? "", "/pages/privacy");
    }),
  );

  test.effect("are accepted with an order in the version that was read, which stays as it was", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id: ada } = yield* World.addCustomer("Ada");
      const cart = { products: [World.cartProduct(product)] };
      const order = (acceptedTerms?: TermsMark) =>
        World.order(ada, cart, null, acceptedTerms === undefined ? {} : { acceptedTerms }).pipe(World.asCustomer(ada));

      // Who has no terms asks nobody to accept any.
      const { order: first } = yield* order();
      assert.isNull((yield* World.onAccount(ada, Orders.view(first.id))).acceptedTerms);

      const id = yield* added("Terms", { _tag: "Terms" }, texts("Old"));
      assert.strictEqual(yield* answerOf(order()), "terms_not_accepted");
      const old = yield* marked;
      const { order: second } = yield* order(old);

      yield* TestClock.adjust("1 day");
      yield* publish(id, texts("New"));
      // Somebody had the page with the order open since yesterday.
      assert.strictEqual(yield* answerOf(order(old)), "terms_changed");
      yield* order(yield* marked);

      const { acceptedTerms } = yield* World.onAccount(ada, Orders.view(second.id));
      assert.include(acceptedTerms?.url, "/pages/terms?version=1&in=en");
      assert.deepStrictEqual(
        Array.map((yield* inquiry(OwnPages.view(id))).versions, Struct.pick(["number", "acceptances"])),
        [
          { number: 2, acceptances: 1 },
          { number: 1, acceptances: 1 },
        ],
      );

      // What somebody has accepted they can read whatever becomes of the page, which therefore cannot be deleted.
      yield* operation(OwnPages.withdraw(id));
      assert.strictEqual(yield* read("terms"), "NotFound");
      assert.deepStrictEqual(yield* textOf("terms", 1), ["Old"]);
      assert.strictEqual(yield* answerOf(operation(OwnPages.remove(id))), "in_use");
    }),
  );

  test.effect("are accepted by whoever becomes a customer", () =>
    Effect.gen(function* () {
      yield* added("Terms", { _tag: "Terms" }, texts("Old"));
      const signIn = { email: Email.make("ada@example.com"), password: Redacted.make("correct horse battery staple") };
      const arriving = (values: Parameters<typeof World.signUp>[1]) =>
        World.signUp(signIn, values).pipe(as({ _tag: "Guest", ip: "192.0.2.1" }));
      assert.strictEqual(yield* answerOf(arriving({})), "terms_not_accepted");
      const acceptedTerms = yield* marked;
      assert.isDefined(acceptedTerms);
      if (acceptedTerms === undefined) return;
      yield* arriving({ acceptedTerms });
      const { read: kept } = yield* Database;
      const { id } = yield* known(kept.query.customers.findFirst({ where: { email: signIn.email } }));
      const { acceptedTerms: accepted } = yield* World.onAccount(id, Accounts.staffView);
      assert.include(accepted?.url, "/pages/terms?version=1");
    }),
  );

  test.effect("are of the version since which they say what they do in the language that somebody reads", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id: ada } = yield* World.addCustomer("Ada");
      const order = (acceptedTerms?: TermsMark) =>
        World.order(
          ada,
          { products: [World.cartProduct(product)] },
          null,
          acceptedTerms === undefined ? {} : { acceptedTerms },
        ).pipe(World.asCustomer(ada));
      const title = { en: "Terms", de: "Bedingungen" };
      const id = yield* operation(OwnPages.add({ title, use: { _tag: "Terms" } }));
      yield* publish(id, inLanguages(title, { en: "Old", de: "Alt" }));
      const before = { en: yield* marked, de: yield* markedIn("de") };
      yield* publish(id, inLanguages(title, { en: "New", de: "Alt" }));

      const german: Reader = { language: "de", customer: null };
      const found = Effect.fnUntraced(function* (reader: Reader, wanted?: number) {
        const { version, versions } = yield* inquiry(OwnPages.shown(Slug.make("terms"), reader, wanted));
        return {
          text: yield* textOf("terms", wanted, reader),
          version,
          versions: Array.map(versions, Struct.get("number")),
        };
      });
      assert.deepStrictEqual(yield* found(visitor), { text: ["New"], version: 2, versions: [2, 1] });
      assert.deepStrictEqual(yield* found(german), { text: ["Alt"], version: 1, versions: [1] });
      assert.deepStrictEqual(yield* found(german, 2), { text: ["Alt"], version: 1, versions: [1] });
      // Whoever reads a language that the page does not have reads that of the operator.
      assert.deepStrictEqual(yield* found({ language: "fr", customer: null }), {
        text: ["New"],
        version: 2,
        versions: [2, 1],
      });

      // Nobody has to agree again to what they have read, and nobody agrees to what they have not.
      assert.deepStrictEqual(yield* markedIn("de"), before.de);
      assert.strictEqual(yield* answerOf(order(before.en)), "terms_changed");
      const { order: placed } = yield* order(before.de);
      const { acceptedTerms } = yield* World.onAccount(ada, Orders.view(placed.id));
      assert.include(acceptedTerms?.url, "/pages/terms?version=1&in=de");

      // Staff read where something is new, and where not.
      const { versions } = yield* inquiry(OwnPages.view(id));
      assert.deepStrictEqual(Array.map(versions, Struct.pick(["number", "changedIn", "acceptances"])), [
        { number: 2, changedIn: ["en"], acceptances: 0 },
        { number: 1, changedIn: ["en", "de"], acceptances: 1 },
      ]);
      yield* operation(OwnPages.write(id, inLanguages(title, { en: "New", de: "Neu" })));
      assert.deepStrictEqual((yield* inquiry(OwnPages.view(id))).changedIn, ["de"]);

      // What is no text is the same in every language.
      yield* publish(
        id,
        texts("", { title, blocks: [{ _tag: "Text", text: { en: "New", de: "Alt" } }, { _tag: "Domains" }] }),
      );
      assert.deepStrictEqual(yield* found(german), { text: ["Alt", "Domains"], version: 3, versions: [3, 1] });
    }),
  );

  test.effect("are accepted as they are read where a language has some of them and not all", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id: ada } = yield* World.addCustomer("Ada");
      const title = { en: "Terms" };
      const id = yield* operation(OwnPages.add({ title, use: { _tag: "Terms" } }));
      yield* publish(id, inLanguages(title, { en: "Old", fr: "Ancien" }));
      yield* publish(id, inLanguages(title, { en: "New", fr: "Ancien" }));
      const acceptedTerms = yield* markedIn("fr");
      assert.isDefined(acceptedTerms);
      if (acceptedTerms === undefined) return;
      const { order } = yield* World.order(ada, { products: [World.cartProduct(product)] }, null, {
        acceptedTerms,
      }).pipe(World.asCustomer(ada));
      const { acceptedTerms: accepted } = yield* World.onAccount(ada, Orders.view(order.id));
      assert.include(accepted?.url, "/pages/terms?version=1&in=fr");
    }),
  );

  test.effect("are accepted by nobody in the place of a customer", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id: ada } = yield* World.addCustomer("Ada");
      const admin = yield* addAdmin("Grace");
      yield* added("Terms", { _tag: "Terms" }, texts("Old"));
      const { order } = yield* World.order(ada, { products: [World.cartProduct(product)] }).pipe(asAdmin(admin));
      assert.isNull((yield* inquiry(Orders.staffView(order.id))).acceptedTerms);
    }),
  );

  test.effect("are accepted where they are elsewhere by their address", () =>
    Effect.gen(function* () {
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id: ada } = yield* World.addCustomer("Ada");
      yield* World.setRules({ termsPage: { en: "https://example.com/terms" } });
      const acceptedTerms = yield* marked;
      assert.isDefined(acceptedTerms);
      if (acceptedTerms === undefined) return;
      const order = (told: TermsMark) =>
        World.order(ada, { products: [World.cartProduct(product)] }, null, { acceptedTerms: told }).pipe(
          World.asCustomer(ada),
        );
      assert.strictEqual(
        yield* answerOf(order({ ...acceptedTerms, version: "https://example.com/others" })),
        "terms_changed",
      );
      yield* order(acceptedTerms);
      const { acceptedTerms: accepted } = yield* World.onAccount(ada, Accounts.staffView);
      assert.strictEqual(accepted?.url, "https://example.com/terms");
      assert.isNull(accepted?.publishedAt);
    }),
  );
});
