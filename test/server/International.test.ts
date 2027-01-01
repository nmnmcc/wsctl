import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, Predicate, Ref, Schema } from "effect";

import { CartDomain } from "#domain/Cart";
import type { CustomerId, DomainId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import { HostName, likelyLanguage, type NameLanguage } from "#domain/Text";
import * as Domains from "#server/Domains";
import { inquiry, operation } from "#server/Operation";
import type * as Shoppers from "#server/Shoppers";
import * as Store from "#server/Store";

import * as World from "../support/world.ts";

const guest: Shoppers.Visitor = { language: "en", customerId: null };

const statesOf = (wanted: string) =>
  Effect.map(Store.findDomains({ wanted: World.wish(wanted) }, guest), ({ domains }) =>
    Array.map(domains, ({ name, state }) => `${name} ${state}`),
  );

/** The rule that refuses something, if one does. */
const ruleOf = <A, R>(effect: Effect.Effect<A, { readonly _tag: string }, R>) =>
  Effect.match(effect, {
    onFailure: (error) => (Predicate.hasProperty(error, "rule") ? error.rule : error._tag),
    onSuccess: () => "none",
  });

/** The rule that keeps a domain from being ordered, if one does. */
const quote = (domain: CartDomain) =>
  Effect.map(
    inquiry(
      Store.quote(
        { products: [], domains: [domain], renewals: [], renewedServices: [], renewedNames: [], promotion: null },
        guest,
      ),
    ),
    ({ domains: [quoted] }) => quoted?.refusal?.rule ?? "none",
  );

const isCartDomain = (domain: CartDomain) => Option.isSome(Schema.decodeOption(CartDomain)(domain));

const books = "xn--bcher-kva";

/** Staff change the language of a domain, and keep everything else. */
const edit = Effect.fnUntraced(function* (customerId: CustomerId, id: DomainId, language: NameLanguage | null) {
  const {
    agreed,
    agreedExtras,
    expiresOn,
    gateway,
    includedIn,
    notes,
    priceGuaranteedUntil,
    registrant,
    registrar,
    status,
    years,
  } = yield* inquiry(Domains.staffView(id));
  const values = {
    agreed,
    agreedExtras,
    expiresOn,
    gateway,
    includedIn,
    notes,
    priceGuaranteedUntil,
    registrant,
    registrar,
    status,
    years,
    language,
  };
  return yield* ruleOf(World.onAccount(customerId, Domains.edit(id, values)));
});

layer(World.layer, { buildPerTest: true })("Names in other letters than a to z", (test) => {
  test.effect("are likely in the language that their letters tell", () =>
    Effect.gen(function* () {
      const names = [
        "bücher.com",
        "café.com",
        "例え.com",
        "中文.com",
        "пример.com",
        "한국.com",
        "example.com",
        "ø.com",
      ];
      const likely = (reader: Language) =>
        Effect.forEach(names, (name) =>
          Effect.map(Schema.decodeEffect(HostName)(name), (host) => likelyLanguage(host, reader)),
        );
      assert.deepStrictEqual(yield* likely("en"), ["de", "fr", "ja", "zh", "ru", "ko", null, null]);
    }),
  );

  test.effect("are likely in the language of whoever looks for them, if that has all of their letters", () =>
    Effect.gen(function* () {
      const cases = [
        ["日本語.com", "ja", "ja"],
        ["日本語.com", "zh-Hant", "zh"],
        ["日本語.com", "de", "zh"],
        ["スター.com", "ja", "ja"],
        ["スター.com", "zh-Hans", "ja"],
        ["café.com", "pt-BR", "pt"],
        ["café.com", "de", "fr"],
        ["münchen.com", "fr", "de"],
        ["example.com", "ja", null],
      ] as const;
      for (const [name, reader, language] of cases) {
        assert.strictEqual(likelyLanguage(yield* Schema.decodeEffect(HostName)(name), reader), language, name);
      }
    }),
  );

  test("have a language only where they are registered", () => {
    assert.isTrue(isCartDomain(World.cartDomain(`${books}.com`, { language: "de" })));
    assert.isTrue(isCartDomain(World.cartDomain(`${books}.com`, { language: null })));
    assert.isFalse(isCartDomain(World.cartDomain("books.com", { language: "en" })));
    assert.isFalse(
      isCartDomain(World.cartDomain(`${books}.com`, { kind: "transfer", authCode: "code", language: "de" })),
    );
  });

  test.effect("are sold where the registrar of their extension registers them", () =>
    Effect.gen(function* () {
      yield* operation(World.addExtension(".net", { registrar: "resellerclub" }));
      assert.deepStrictEqual(yield* statesOf("bücher"), [`${books}.com ascii_only`, `${books}.net available`]);
      assert.deepStrictEqual(yield* statesOf("books"), ["books.com available", "books.net available"]);
      assert.strictEqual(yield* quote(World.cartDomain(`${books}.com`, { language: "de" })), "domain_ascii_only");
      assert.strictEqual(yield* quote(World.cartDomain(`${books}.net`, { language: "de" })), "none");
      // A transfer brings a name that is registered already.
      const transfer = World.cartDomain(`${books}.com`, { kind: "transfer", authCode: "code" });
      assert.strictEqual(yield* quote(transfer), "none");

      yield* World.setRules({ internationalNames: false });
      assert.deepStrictEqual(yield* statesOf("bücher"), [`${books}.com ascii_only`, `${books}.net ascii_only`]);
      assert.strictEqual(yield* quote(World.cartDomain(`${books}.net`, { language: "de" })), "domain_ascii_only");
      assert.strictEqual(yield* quote(transfer), "domain_ascii_only");
    }),
  );

  test.effect("are sold only in the letters that their extension takes, where staff say which", () =>
    Effect.gen(function* () {
      const letters = { single: "äöü", scripts: ["Hira"] } as const;
      yield* operation(World.addExtension(".net", { registrar: "resellerclub", letters }));
      const kanji = "xn--wgv71a";
      assert.deepStrictEqual(yield* statesOf("bücher"), [`${books}.com ascii_only`, `${books}.net available`]);
      assert.deepStrictEqual(yield* statesOf("日本"), [`${kanji}.com ascii_only`, `${kanji}.net letters`]);
      assert.strictEqual(yield* quote(World.cartDomain(`${books}.net`, { language: "de" })), "none");
      assert.strictEqual(yield* quote(World.cartDomain(`${kanji}.net`, { language: "ja" })), "domain_letters");
      const transfer = World.cartDomain(`${kanji}.net`, { kind: "transfer", authCode: "code" });
      assert.strictEqual(yield* quote(transfer), "none");
    }),
  );

  test.effect("tell their registry their language, which staff can correct", () =>
    Effect.gen(function* () {
      yield* operation(World.addExtension(".net", { registrar: "resellerclub" }));
      const { customer, domain } = yield* World.holding({ name: `${books}.net`, language: "de" });
      const told = yield* World.Outside.use(({ calls }) => Ref.get(calls));
      assert.include(told, `register ${books}.net in de`);

      assert.strictEqual(yield* edit(customer.id, domain.id, "fr"), "none");
      assert.strictEqual((yield* inquiry(Domains.staffView(domain.id))).language, "fr");
    }),
  );

  test.effect("are the only ones with a language", () =>
    Effect.gen(function* () {
      const { customer, domain } = yield* World.holding();
      assert.strictEqual(yield* edit(customer.id, domain.id, "de"), "domain_language");
      assert.strictEqual(yield* edit(customer.id, domain.id, null), "none");
    }),
  );
});
