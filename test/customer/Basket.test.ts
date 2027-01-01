import { assert, describe, it, layer } from "@effect/vitest";
import { Array, Context, DateTime, Effect, Latch, Layer, Queue, Redacted, Ref, Schema, Struct } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { KeyValueStore } from "effect/persistence";
import { TestClock } from "effect/testing";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";

import { Agree, Basket, broughtBy, Change, changing, type Contents, empty, Keep } from "#customer/Basket";
import { clients } from "#customer/Client";
import type { BundledPart, CartDomain, KeptDomain } from "#domain/Cart";
import { BundleId, ProductId } from "#domain/Ids";
import { type NewItem, nothing, OwnCart } from "#domain/OwnCart";
import { PromotionCode } from "#domain/Promotions";
import { HostName, Line, Slug } from "#domain/Text";

/** A plan, as the browser keeps it. */
const encoded = `{
  "id": "one",
  "product": {
    "productId": "0198f000-0000-7000-8000-000000000001",
    "parentId": null,
    "quantity": 1,
    "cycle": "monthly",
    "domain": null,
    "choices": [],
    "addons": []
  },
  "shelf": { "group": "hosting", "product": "starter" },
  "name": { "text": "Starter", "language": "en" }
}`;
const plan: NewItem = {
  product: {
    productId: ProductId.make("0198f000-0000-7000-8000-000000000001"),
    parentId: null,
    quantity: 1,
    cycle: "monthly",
    domain: null,
    choices: [],
    addons: [],
  },
  shelf: { group: Slug.make("hosting"), product: Slug.make("starter") },
  name: { text: Line.make("Starter"), language: "en" },
};

const domain = (name: string, years = 1): KeptDomain => ({
  name: HostName.make(name),
  kind: "register",
  years,
  authCode: null,
  extras: [],
  nameservers: [],
  language: null,
});

const both = Change.cases.Added.make({ items: [plan], domains: [domain("ada.com")] });

/** The plan and a domain as the two parts of one bundle. */
const bundleId = BundleId.make("0198f000-0000-7000-8000-00000000000b");
const bundled = (name: string, set = "1") => {
  const part = (index: number): BundledPart => ({ bundleId, set, part: index });
  return {
    items: [{ ...plan, product: { ...plan.product, bundled: part(0) } }],
    domains: [{ ...domain(name), bundled: part(1) }],
  };
};

/** The sets that parts of the bundle belong to, of products first. */
const setsIn = ({ domains, items }: Contents) => [
  ...Array.map(items, ({ product }) => product.bundled?.set),
  ...Array.map(domains, (one) => one.bundled?.set),
];

/** Does it with what the browser keeps, and says what is in the basket then. */
const keep = (change: Change | null, known = empty, isOwned = false) =>
  Keep.make({ changes: Array.fromNullishOr(change), known, isOwned }).effect;

const anew = (id: string, ...items: ReadonlyArray<NewItem>) =>
  Change.cases.Reconfigured.make({ id, items, domains: [] });

/** What there is of products, whatever the basket calls each. */
const productsIn = ({ items }: Contents): ReadonlyArray<NewItem> => Array.map(items, Struct.omit(["id"]));

/** The calls that the browser makes by itself, one after another. */
class Calls extends Context.Service<Calls, Queue.Queue<string>>()("test/Calls") {
  static readonly layer = Layer.effect(this, Queue.unbounded<string>());
}
const counting = clients.pipe(
  Layer.provide(
    Layer.effect(
      HttpClient.HttpClient,
      Effect.map(Calls, (calls) =>
        HttpClient.make((request) =>
          Effect.as(
            Queue.offer(calls, `${request.method} ${new URL(request.url).pathname}`),
            HttpClientResponse.fromWeb(request, new Response(null, { status: 204 })),
          ),
        ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("https://billing.example"))),
      ),
    ),
  ),
  Layer.provideMerge(Calls.layer),
);

layer(Keep.layer.pipe(Layer.provideMerge(Layer.merge(KeyValueStore.layerMemory, counting))), { buildPerTest: true })(
  "The basket",
  (test) => {
    test.effect("is there again when someone comes back", () =>
      Effect.gen(function* () {
        const filled = yield* keep(both);
        assert.deepStrictEqual(yield* keep(null), filled);
        assert.deepStrictEqual(productsIn(filled), [plan]);
        assert.deepStrictEqual(filled.domains, [domain("ada.com")]);
      }),
    );

    test.effect("has one of each domain, as it was last chosen", () =>
      Effect.gen(function* () {
        yield* keep(both);
        const next = Change.cases.Added.make({ items: [], domains: [domain("bob.com"), domain("ada.com", 2)] });
        const { domains } = yield* keep(next);
        assert.deepStrictEqual(domains, [domain("ada.com", 2), domain("bob.com")]);
      }),
    );

    test.effect("has what a link puts in once, however often it is followed", () =>
      Effect.gen(function* () {
        const linked = Change.cases.Added.make({ items: [plan], domains: [domain("ada.com")], isOnce: true });
        yield* keep(linked);
        assert.lengthOf((yield* keep(linked)).items, 1);
        const other = { ...plan, product: { ...plan.product, quantity: 2 } };
        const { domains, items } = yield* keep(Change.cases.Added.make({ items: [other], domains: [], isOnce: true }));
        assert.deepStrictEqual([items.length, domains.length], [2, 1]);
        // Whoever presses the button once more wants one more.
        assert.lengthOf((yield* keep(both)).items, 3);
      }),
    );

    test.effect("has a bundle as often as it was put in, each with its own parts", () =>
      Effect.gen(function* () {
        yield* keep(Change.cases.Added.make(bundled("ada.com")));
        const twice = yield* keep(Change.cases.Added.make(bundled("bob.com")));
        assert.deepStrictEqual(setsIn(twice), ["1", "2", "1", "2"]);
        // The place of one that is gone is free again.
        yield* keep(Change.cases.Unbundled.make({ bundleId, set: "1" }));
        const thrice = yield* keep(Change.cases.Added.make(bundled("eve.com")));
        assert.deepStrictEqual(setsIn(thrice), [undefined, "2", "1", undefined, "2", "1"]);
      }),
    );

    test.effect("has a bundle once for a domain, however often it is put in with it", () =>
      Effect.gen(function* () {
        yield* keep(Change.cases.Added.make(bundled("ada.com")));
        yield* keep(Change.cases.Added.make(bundled("bob.com")));
        const again = yield* keep(Change.cases.Added.make(bundled("ada.com")));
        assert.strictEqual(again.items.length, 2);
        assert.deepStrictEqual(setsIn(again), ["2", "1", "2", "1"]);
      }),
    );

    test.effect("has no bundle any more once a part of it is gone, until that comes back", () =>
      Effect.gen(function* () {
        const whole = yield* keep(Change.cases.Added.make(bundled("ada.com")));
        const less = yield* keep(Change.cases.DomainRemoved.make({ name: HostName.make("ada.com") }));
        assert.deepStrictEqual(productsIn(less), [plan]);
        const again = yield* keep(Change.cases.Put.make(whole));
        assert.deepStrictEqual([again.items, again.domains], [whole.items, whole.domains]);
        // The same domain without the bundle takes its place in the cart as well.
        assert.deepStrictEqual(setsIn(yield* keep(both)), [undefined, undefined, undefined]);
      }),
    );

    test.effect("has the parts of a bundle as they were last chosen", () =>
      Effect.gen(function* () {
        yield* keep(Change.cases.Added.make(bundled("ada.com")));
        yield* keep(Change.cases.Added.make(bundled("bob.com")));
        const { items } = bundled("ada.com");
        // Its offer has one part less by now.
        const next = yield* keep(Change.cases.Rebundled.make({ bundleId, set: "1", items, domains: [] }));
        assert.deepStrictEqual(setsIn(next), ["2", "1", "2"]);
        assert.deepStrictEqual(Array.map(next.domains, Struct.get("name")), ["bob.com"]);
        const other = Change.cases.Replaced.make({
          name: HostName.make("bob.com"),
          by: { ...domain("eve.com"), bundled: { bundleId, set: "2", part: 1 } },
        });
        assert.deepStrictEqual(setsIn(yield* keep(other)), ["2", "1", "2"]);
      }),
    );

    test.effect("loses one thing at a time, which can come back as it was", () =>
      Effect.gen(function* () {
        yield* keep(both);
        const { items } = yield* keep(both);
        assert.lengthOf(items, 2);
        const [first, second] = items;
        assert(first !== undefined && second !== undefined);
        const once = yield* keep(Change.cases.ItemRemoved.make({ id: first.id }));
        assert.deepStrictEqual(once.items, [second]);
        const less = { ...second, product: { ...second.product, quantity: 2 } };
        const changed = yield* keep(Change.cases.Put.make({ items: [less, first], domains: [] }));
        assert.deepStrictEqual(changed.items, [less, first]);
        const none = yield* keep(Change.cases.DomainRemoved.make({ name: HostName.make("ada.com") }));
        assert.deepStrictEqual(none.domains, []);
      }),
    );

    test.effect("takes another domain in the place of one, also for the product that is set up with it", () =>
      Effect.gen(function* () {
        const [old, next] = [domain("ada.com"), domain("ada.org")];
        const hosted: NewItem = { ...plan, product: { ...plan.product, domain: old.name } };
        yield* keep(Change.cases.Added.make({ items: [hosted, plan], domains: [old, domain("bob.com")] }));
        const swapped = yield* keep(Change.cases.Replaced.make({ name: old.name, by: next }));
        assert.deepStrictEqual(swapped.domains, [next, domain("bob.com")]);
        assert.deepStrictEqual(
          Array.map(swapped.items, ({ product }) => product.domain),
          [next.name, null],
        );
        // One that is in the basket already is there once.
        const { domains } = yield* keep(Change.cases.Replaced.make({ name: next.name, by: domain("bob.com", 2) }));
        assert.deepStrictEqual(domains, [domain("bob.com", 2)]);
      }),
    );

    test.effect(
      "has a product as it was configured last, in its place, and no domain that nothing is for any more",
      () =>
        Effect.gen(function* () {
          const [old, next] = [domain("ada.com"), domain("ada.org", 2)];
          const hosted = (name: KeptDomain): NewItem => ({ ...plan, product: { ...plan.product, domain: name.name } });
          const { items } = yield* keep(
            Change.cases.Added.make({ items: [hosted(old), plan], domains: [old, domain("bob.com")] }),
          );
          const [first, second] = items;
          assert(first !== undefined && second !== undefined);
          const moved = yield* keep({ ...anew(first.id, hosted(next)), domains: [next] });
          assert.deepStrictEqual(moved.items, [{ id: first.id, ...hosted(next) }, second]);
          assert.deepStrictEqual(moved.domains, [domain("bob.com"), next]);

          // Both are for the domain, which stays for the one that is not changed.
          const shared = yield* keep(anew(second.id, hosted(next), plan));
          assert.deepStrictEqual(productsIn(shared), [hosted(next), hosted(next), plan]);
          const once = yield* keep(anew(first.id, plan));
          assert.deepStrictEqual(once.domains, [domain("bob.com"), next]);
          const none = yield* keep(anew(second.id, plan));
          assert.deepStrictEqual(none.domains, [domain("bob.com")]);
        }),
    );

    test.effect("never leaves with the browser what a registry was told of someone", () =>
      Effect.gen(function* () {
        const told: CartDomain = { ...domain("ada.us"), answers: { us_nexus: Redacted.make("C11") } };
        yield* keep(Change.cases.Added.make({ items: [], domains: [told] }));
        assert.deepStrictEqual((yield* keep(null)).domains, [domain("ada.us")]);
        const { get } = yield* KeyValueStore.KeyValueStore;
        assert.notInclude(yield* get("wsctl-cart"), "C11");
      }),
    );

    test.effect("drops what does not fit any more and keeps the rest", () =>
      Effect.gen(function* () {
        const storage = yield* KeyValueStore.KeyValueStore;
        yield* storage.set(
          "wsctl-cart",
          `{
          "items": [{ "product": "of an earlier version" }, ${encoded}],
          "domains": [7],
          "promotion": "not a code!",
          "referral": { "code": "ada" }
        }`,
        );
        assert.deepStrictEqual(yield* keep(null), { ...empty, items: [{ id: "one", ...plan }], isUntold: true });
        yield* storage.set("wsctl-cart", "nothing that anyone can read");
        assert.deepStrictEqual(yield* keep(null), empty);
      }),
    );

    test.effect("remembers who brought someone for a while, also after they have ordered", () =>
      Effect.gen(function* () {
        const until = DateTime.add(yield* DateTime.now, { days: 90 });
        const referral = { code: Line.make("ada"), until };
        yield* keep(both);
        yield* keep(Change.cases.PromotionChosen.make({ promotion: PromotionCode.make("WELCOME") }));
        yield* keep(Change.cases.Referred.make({ referral }));
        assert.deepStrictEqual(yield* keep(Change.cases.Ordered.make({})), { ...empty, referral });
        yield* TestClock.adjust("89 days");
        assert.deepStrictEqual((yield* keep(null)).referral, referral);
        yield* TestClock.adjust("1 day");
        assert.strictEqual((yield* keep(null)).referral, null);
      }),
    );

    test.effect("counts for the last link that somebody has followed, and tells it once that they begin a cart", () =>
      Effect.gen(function* () {
        const calls = yield* Calls;
        const until = DateTime.add(yield* DateTime.now, { days: 30 });
        const followed = (slug: string) => Change.cases.Followed.make({ link: { slug: Slug.make(slug), until } });
        yield* keep(followed("flyer"));
        assert.deepStrictEqual(broughtBy(yield* keep(followed("newsletter"))), {
          referrer: null,
          link: Slug.make("newsletter"),
        });
        yield* keep(both);
        assert.strictEqual(yield* Queue.take(calls), "POST /api/tracking-links/newsletter/carts");
        yield* keep(both);
        // Whoever orders again within the time does so because of the same link.
        assert.strictEqual(broughtBy(yield* keep(Change.cases.Ordered.make({}))).link, "newsletter");
        yield* keep(both);
        yield* keep(followed("flyer"));
        yield* keep(both);
        assert.strictEqual(yield* Queue.take(calls), "POST /api/tracking-links/flyer/carts");
        assert.strictEqual(yield* Queue.size(calls), 0);
        yield* TestClock.adjust("30 days");
        assert.deepStrictEqual(broughtBy(yield* keep(null)), { referrer: null });
      }),
    );
  },
);

const full = new KeyValueStore.KeyValueStoreError({ message: "The browser keeps nothing", method: "set" });
const refusing = Layer.succeed(
  KeyValueStore.KeyValueStore,
  KeyValueStore.makeStringOnly({
    get: () => Effect.fail(full),
    set: () => Effect.fail(full),
    remove: () => Effect.fail(full),
    clear: Effect.fail(full),
    keys: Effect.fail(full),
    size: Effect.fail(full),
  }),
);

layer(Keep.layer.pipe(Layer.provide(Layer.merge(refusing, counting))))("A browser that keeps nothing", (test) => {
  test.effect("still has a basket as long as the page is open", () =>
    Effect.gen(function* () {
      const filled = yield* keep(both);
      assert.deepStrictEqual(productsIn(filled), [plan]);
      assert.deepStrictEqual(yield* keep(null, filled), filled);
    }),
  );
});

const json = Schema.toCodecJson(OwnCart);

/** An account that keeps a cart, as one browser after another sees it. */
const account = Effect.gen(function* () {
  const cart = yield* Ref.make(nothing);
  const isAway = yield* Ref.make(false);
  /** Closed while an answer is on the way. */
  const way = yield* Latch.make(true);
  const server = HttpClient.make((request) =>
    Effect.gen(function* () {
      yield* way.await;
      if (yield* Ref.get(isAway)) return new Response(null, { status: 503 });
      if (request.method === "GET") return Response.json(yield* Schema.encodeEffect(json)(yield* Ref.get(cart)));
      const body = request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "";
      yield* Ref.set(cart, yield* Schema.decodeEffect(Schema.fromJsonString(json))(body));
      return new Response(null, { status: 204 });
    }).pipe(
      Effect.orDie,
      Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
    ),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("https://billing.example")));
  const keeping = Layer.merge(Keep.layer, Agree.layer).pipe(
    Layer.provide(clients),
    Layer.provide(Layer.succeed(HttpClient.HttpClient, server)),
    Layer.provide(Layer.fresh(KeyValueStore.layerMemory)),
  );
  const browser = Effect.map(Layer.build(keeping), (services) => ({
    /** What somebody does who is not signed in. */
    visit: (change: Change | null) => Effect.provideContext(keep(change), services),
    /** The same once they are, and what is in the basket after the account was asked. */
    own: (change: Change | null) =>
      keep(change, empty, true).pipe(
        Effect.flatMap((known) => Agree.make({ known }).effect),
        Effect.provideContext(services),
      ),
  }));
  return { browser, cart, isAway, keeping, way };
});

const brought = Change.cases.Referred.make({
  referral: { code: Line.make("ada"), until: DateTime.makeUnsafe("2030-01-01T00:00:00Z") },
});

/** A page to which somebody with an account was brought by an affiliate, with a code as soon as they go on. */
const Brought = Component.provide(
  Html.component({
    name: "Brought",
    props: Schema.Struct({ linked: Schema.NullOr(PromotionCode) }),
    model: Schema.Null,
    message: UiSchema.TaggedEnum({ Told: {} }),
    reads: { basket: Basket },
  }).make({
    init: () => null,
    update: { Told: ($) => $.send(Basket, changing(brought)) },
    view: (h) => {
      const { contents, isRead } = h.reads.basket;
      return h.main(
        h.button.on("click", { _tag: "Told" }).children("Tell"),
        h.p(contents.referral === null ? "Nobody" : contents.referral.code),
        h.strong(contents.promotion ?? "None"),
        h.output(isRead ? `${contents.items.length}` : "?"),
      );
    },
  }),
  [{ provider: Basket, props: ({ linked }) => ({ isOwned: true, linked }) }],
);
const Visiting = Html.component({
  name: "Visiting",
  model: Schema.Struct({ linked: Schema.NullOr(PromotionCode) }),
  message: UiSchema.TaggedEnum({ WentOn: {} }),
}).make({
  init: () => ({ linked: null }),
  update: { WentOn: () => ({ linked: PromotionCode.make("WELCOME") }) },
  view: (h, { linked }) =>
    h.div(h.button.on("click", { _tag: "WentOn" }).children("Go on"), Brought(h, { props: { linked } })),
});

describe("The basket of somebody with an account", () => {
  it.effect("is the same on every device", () =>
    Effect.gen(function* () {
      const { browser, cart } = yield* account;
      const [laptop, phone] = yield* Effect.all([browser, browser]);
      const moved: KeptDomain = { ...domain("ada.org"), kind: "transfer", authCode: Line.make("secret") };
      const filled = yield* laptop.own(Change.cases.Added.make({ items: [plan], domains: [moved] }));
      assert.isFalse(filled.isUntold);
      // What lets a domain go stays where it was typed.
      const [told] = (yield* Ref.get(cart)).domains;
      assert(told !== undefined);
      assert.notProperty(told, "authCode");
      const seen = yield* phone.own(null);
      assert.deepStrictEqual(productsIn(seen), [plan]);
      assert.deepStrictEqual(seen.domains, [{ ...moved, authCode: null }]);

      yield* phone.own(Change.cases.Added.make({ items: [], domains: [domain("ada.com")] }));
      assert.deepStrictEqual((yield* laptop.own(null)).domains, [moved, domain("ada.com")]);
      // What was ordered on the phone is not offered on the laptop once more.
      yield* Ref.set(cart, nothing);
      yield* phone.own(Change.cases.Ordered.make({}));
      assert.deepStrictEqual(yield* laptop.own(null), empty);
    }),
  );

  it.effect("does not come back once it was ordered, however late the account learns of what was in it", () =>
    Effect.gen(function* () {
      const { browser, cart, isAway } = yield* account;
      const laptop = yield* browser;
      yield* Ref.set(isAway, true);
      const filled = yield* laptop.own(both);
      yield* Ref.set(isAway, false);
      yield* Ref.set(cart, { ...nothing, items: filled.items });
      assert.deepStrictEqual(yield* laptop.own(Change.cases.Ordered.make({})), empty);
      assert.deepStrictEqual(yield* Ref.get(cart), nothing);
    }),
  );

  it.effect("is what they have filled before they sign in, or else what the account has", () =>
    Effect.gen(function* () {
      const { browser, cart } = yield* account;
      const [laptop, phone, other] = yield* Effect.all([browser, browser, browser]);
      yield* laptop.own(Change.cases.Added.make({ items: [], domains: [domain("ada.com")] }));

      // Whoever puts something in and takes it out again has not emptied what they did not see.
      yield* phone.visit(Change.cases.Added.make({ items: [], domains: [domain("bob.com")] }));
      yield* phone.visit(Change.cases.DomainRemoved.make({ name: HostName.make("bob.com") }));
      assert.deepStrictEqual((yield* phone.own(null)).domains, [domain("ada.com")]);

      yield* other.visit(both);
      assert.deepStrictEqual(productsIn(yield* other.own(null)), [plan]);
      assert.lengthOf((yield* Ref.get(cart)).items, 1);
      yield* other.own(Change.cases.DomainRemoved.make({ name: HostName.make("ada.com") }));
      assert.deepStrictEqual((yield* laptop.own(null)).domains, []);
    }),
  );

  it.effect("is not lost while the account cannot be reached", () =>
    Effect.gen(function* () {
      const { browser, cart, isAway } = yield* account;
      const laptop = yield* browser;
      yield* laptop.own(both);
      yield* Ref.set(isAway, true);
      const more = yield* laptop.own(Change.cases.Added.make({ items: [], domains: [domain("bob.com")] }));
      assert.deepStrictEqual(more.domains, [domain("ada.com"), domain("bob.com")]);
      yield* Ref.set(isAway, false);
      assert.lengthOf((yield* laptop.own(null)).domains, 2);
      assert.lengthOf((yield* Ref.get(cart)).domains, 2);
    }),
  );

  it.effect("keeps what is in it if something changes here before the account has said what that is", () =>
    Effect.gen(function* () {
      const { browser, cart, keeping, way } = yield* account;
      yield* (yield* browser).own(both);
      const before = yield* Ref.get(cart);
      yield* way.close;
      const services = yield* Layer.build(Layer.merge(keeping, TestHost.layer()));
      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Visiting, {});
        const count = HtmlLocator.role("status");
        yield* play.click(HtmlLocator.role("button", { name: "Tell" }));
        yield* play.click(HtmlLocator.role("button", { name: "Go on" }));
        yield* play.expect(count).toHaveText("?");
        yield* way.open;
        yield* play.expect(count).toHaveText("1");
        yield* play.expect(HtmlLocator.role("paragraph")).toHaveText("ada");
        yield* play.expect(HtmlLocator.role("strong")).toHaveText("WELCOME");
      }).pipe(Effect.provideContext(services));
      assert.deepStrictEqual(yield* Ref.get(cart), { ...before, promotion: PromotionCode.make("WELCOME") });
    }),
  );
});
