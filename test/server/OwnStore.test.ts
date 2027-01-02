/** A store on a website of the operator, whose pages order for whoever is there through the API. */
import { assert, layer } from "@effect/vitest";
import { Array, Context, Effect, Layer, Option, Record, Redacted, Ref, Schema, type Scope, String } from "effect";
import { HttpEffect, HttpRouter, HttpServer, type HttpServerRequest } from "effect/http";

import { customerCookie } from "#domain/api/Access";
import { Forbidden } from "#domain/Errors";
import { FirstOrder, Placed } from "#domain/Orders";
import { SessionView } from "#domain/Sessions";
import { StoreRules } from "#domain/Site";
import { Email } from "#domain/Text";
import { keptHeaders, type OwnWebsite, OwnWebsites } from "#domain/Websites";
import { computer } from "#plugin/Testing";
import * as Applications from "#server/Applications";
import * as Arrivals from "#server/Arrivals";
import { AtWebsite } from "#server/AtWebsite";
import * as Credentials from "#server/Credentials";
import { Changes } from "#server/database/Changes";
import * as Answers from "#server/http/Answers";
import { Assets } from "#server/http/Assets";
import { Backend } from "#server/http/Backend";
import * as Logins from "#server/Logins";
import { inquiry, operation } from "#server/Operation";
import * as Payments from "#server/Payments";
import * as Sessions from "#server/Sessions";
import * as Settings from "#server/Settings";

import { jsonOf } from "../support/calls.ts";
import { proven } from "../support/proof.ts";
import * as World from "../support/world.ts";

/** Nothing is built here, and no browser asks for scripts. */
const services = Layer.mergeAll(Backend.layer, Changes.layer, Assets.none).pipe(
  Layer.provideMerge(HttpServer.layerServices),
  Layer.provideMerge(World.layer),
);

const here = "https://my.example";
const shop = "https://shop.example";
const other = "https://second.example";
const prices = "https://prices.example";
const websites: ReadonlyArray<typeof OwnWebsite.Encoded> = [
  { url: `${shop}/start`, sells: true },
  { url: other, sells: true },
  { url: prices, sells: false },
];

/** What comes with each request. */
type Requested = HttpServerRequest.HttpServerRequest | Scope.Scope;

interface Sent {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: Schema.Json;
}

/** Asks as the browser does that shows a page of a website, or a page of wsctl. */
const from =
  (origin: string) =>
  (path: string, { body, headers = {}, method = "GET" }: Sent = {}) =>
    Effect.gen(function* () {
      const answer = yield* HttpRouter.toHttpEffect(Answers.layer);
      const known = yield* Effect.context<Exclude<Effect.Services<typeof answer>, Requested>>();
      const handle = HttpEffect.toWebHandler(
        Effect.updateContext(answer, (request: Context.Context<Requested>) => Context.merge(known, request)),
      );
      const request = new Request(`${here}${path}`, {
        method,
        ...(body === undefined ? {} : { body: yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Json))(body) }),
        headers: {
          origin,
          "sec-fetch-site": origin === here ? "same-origin" : "cross-site",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...headers,
        },
      });
      return yield* Effect.promise(() => handle(request));
    }).pipe(Effect.scoped);

const atShop = from(shop);

/** Why a call is for the pages of wsctl alone. */
const refusal = (answer: Response) =>
  Effect.map(Effect.flatMap(jsonOf(answer), Schema.decodeUnknownEffect(Forbidden)), ({ why }) => why);

const bodyOf = <A, I>(answer: Response, schema: Schema.Codec<A, I>) =>
  Effect.flatMap(
    Effect.promise(() => answer.json()),
    Schema.decodeUnknownEffect(Schema.toCodecJson(schema)),
  );

/** What a page has kept of an answer, for its next call. */
const keptOf = ({ headers }: Response) =>
  Record.filter(
    Record.fromEntries(Array.map(Record.values(keptHeaders), (name) => [name, headers.get(name) ?? ""])),
    (value) => value !== "",
  );

/** What a browser asks before the first call of a page that is not of this site. */
const asks = (origin: string) =>
  from(origin)("/api/registration/order", {
    method: "OPTIONS",
    headers: { "access-control-request-method": "POST" },
  });

const { address, phone } = World.registrant;
const mia = Email.make("mia@example.com");

/** Somebody new orders on a page of the shop. */
const ordered = Effect.gen(function* () {
  yield* World.setRules({ websites });
  const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
  const body = yield* Schema.encodeEffect(Schema.toCodecJson(FirstOrder))({
    account: {
      name: "Mia Journey",
      reading: "",
      company: "",
      address,
      phone,
      taxId: "",
      language: "en",
      timeZone: null,
      marketing: "none",
      email: mia,
      currency: World.usd,
    },
    order: {
      cart: {
        products: [World.cartProduct(plan)],
        domains: [],
        renewals: [],
        renewedServices: [],
        renewedNames: [],
        promotion: null,
      },
      registrant: null,
      gateway: null,
      notes: "",
      referrer: null,
    },
  });
  const order = (send: typeof atShop) =>
    proven((headers) => send("/api/registration/order", { method: "POST", body, headers }));
  return { answer: yield* order(atShop), order };
});

layer(services, { buildPerTest: true })("A store of one's own", (test) => {
  test.effect("is asked for by its browser first, and learns what it may send", () =>
    Effect.gen(function* () {
      yield* World.setRules({ websites });
      const answer = yield* asks(shop);
      assert.strictEqual(answer.status, 204);
      assert.strictEqual(answer.headers.get("access-control-allow-origin"), shop);
      assert.include(answer.headers.get("access-control-allow-methods") ?? "", "POST");
      for (const name of [...Record.values(keptHeaders), "content-type", "wsctl-captcha"]) {
        assert.include(answer.headers.get("access-control-allow-headers") ?? "", name);
      }
      // Cookies would be those of the pages of wsctl, which no other website speaks for.
      assert.isNull(answer.headers.get("access-control-allow-credentials"));
      for (const origin of [prices, "https://stranger.example"]) {
        assert.isNull((yield* asks(origin)).headers.get("access-control-allow-origin"), origin);
      }
    }),
  );

  test.effect("knows what is on offer, and what an account takes", () =>
    Effect.gen(function* () {
      yield* World.setRules({ websites, registration: "open", requiredFields: ["phone"] });
      const answer = yield* atShop("/api/store/rules");
      World.isWith(yield* bodyOf(answer, StoreRules), { url: `${here}/`, requiredFields: ["phone"] });
      assert.strictEqual(answer.headers.get("access-control-allow-origin"), shop);
    }),
  );

  test.effect("orders for somebody new, who is signed in there and nowhere else", () =>
    Effect.gen(function* () {
      const { answer, order } = yield* ordered;
      assert.strictEqual(answer.status, 200);
      assert.lengthOf(answer.headers.getSetCookie(), 0);
      const kept = keptOf(answer);
      const session = kept[keptHeaders.session] ?? "";
      assert.match(session, /^[\w-]{43}$/);
      assert.include(answer.headers.get("access-control-expose-headers") ?? "", keptHeaders.session);

      const { id } = yield* bodyOf(answer, Placed);
      const asked = { headers: { [keptHeaders.session]: session } };
      assert.strictEqual((yield* atShop(`/api/orders/${id}`, asked)).status, 200);
      // Without it nobody is known, whatever the browser sends along.
      const cookie = `${customerCookie.key}=${session}`;
      assert.strictEqual((yield* atShop(`/api/orders/${id}`, { headers: { cookie } })).status, 401);
      // It is good on no other website, and not on the pages here.
      assert.strictEqual((yield* from(other)(`/api/orders/${id}`, asked)).status, 401);
      assert.strictEqual((yield* from(here)(`/api/orders/${id}`, { headers: { cookie } })).status, 401);
      assert.strictEqual((yield* atShop(`/api/orders/${id}`, asked)).status, 200);

      // A website that only shows prices orders nothing, and neither does one that nobody knows.
      for (const origin of [prices, "https://stranger.example"]) {
        const refused = yield* order(from(origin));
        assert.strictEqual(refused.status, 403, origin);
        assert.isNull(refused.headers.get("access-control-allow-origin"), origin);
      }
    }),
  );

  test.effect("gets to nothing that a store does not need", () =>
    Effect.gen(function* () {
      const headers = keptOf((yield* ordered).answer);
      for (const [method, path] of [
        ["GET", "/api/sign-in"],
        ["GET", "/api/sign-in/sessions"],
        ["GET", "/api/tickets"],
        ["GET", "/api/staff/self"],
        ["POST", "/api/sessions/customer"],
      ] as const) {
        const answer = yield* atShop(path, { method, headers, ...(method === "POST" ? { body: {} } : {}) });
        assert.strictEqual(answer.status, 403, path);
        assert.strictEqual(yield* refusal(answer), "other_site", path);
      }
    }),
  );

  test.effect("is no place for a session of the pages here, even of the same person", () =>
    Effect.gen(function* () {
      yield* World.setRules({ websites });
      const { id } = yield* World.addCustomer();
      const token = yield* operation(Sessions.begin(yield* World.ownerOf(id), ["password"]));
      const text = Redacted.value(token);
      const cookie = `${customerCookie.key}=${text}`;
      assert.strictEqual((yield* from(here)("/api/account", { headers: { cookie } })).status, 200);
      const headers = { cookie, [keptHeaders.session]: text };
      assert.strictEqual((yield* atShop("/api/account", { headers })).status, 401);
    }),
  );

  test.effect("signs in with a code that it has asked for itself", () =>
    Effect.gen(function* () {
      yield* World.setRules({ websites });
      const { id } = yield* World.addCustomer("Ada");
      const person = yield* World.ownerOf(id);
      const { email } = yield* Logins.byPerson(person);
      const asked = yield* proven((headers) =>
        atShop("/api/sessions/customer/code", { method: "POST", headers, body: { email, purpose: "sign_in" } }),
      );
      const begun = keptOf(asked);
      assert.deepStrictEqual(Record.keys(begun), [keptHeaders.signIn]);
      const code = Redacted.value(yield* World.lastCode);
      const enter = (send: typeof atShop) =>
        send("/api/sessions/customer/code", { method: "PUT", headers: begun, body: { code } });
      // Somebody else's page gets nowhere with it, and does not spoil it either.
      assert.strictEqual((yield* enter(from(other))).status, 409);
      const entered = yield* enter(atShop);
      assert.strictEqual(entered.status, 200);
      // What was begun is over, which an empty header says.
      assert.strictEqual(entered.headers.get(keptHeaders.signIn), "");
      const headers = keptOf(entered);
      assert.strictEqual((yield* atShop("/api/account", { headers })).status, 200);

      // They see on the pages here where that was.
      const places = yield* inquiry(Sessions.list(person, null));
      assert.deepStrictEqual(
        Array.map(places, ({ origin }) => origin),
        [shop],
      );
      const [place] = places;
      assert.isTrue(Option.isSome(Schema.decodeUnknownOption(Schema.toType(SessionView))(place)));

      const out = yield* atShop("/api/sessions/customer", { method: "DELETE", headers });
      assert.strictEqual(out.headers.get(keptHeaders.session), "");
      assert.strictEqual((yield* atShop("/api/account", { headers })).status, 401);
    }),
  );

  test.effect("is where whoever pays comes back to, as long as it sells", () =>
    Effect.gen(function* () {
      const { answer } = yield* ordered;
      const headers = keptOf(answer);
      const { invoice } = yield* bodyOf(answer, Placed);
      const pay = (returnTo: string) =>
        atShop(`/api/payables/${invoice.id}/checkouts`, {
          method: "POST",
          headers,
          body: { gateway: "stripe", returnTo },
        });
      const thanks = `${shop}/thanks?order=1`;
      assert.strictEqual((yield* pay(thanks)).status, 200);
      // Nobody is led from the page of a provider to a website of somebody else.
      for (const page of [`${other}/thanks`, "https://stranger.example/thanks", `${here}/invoices`]) {
        assert.strictEqual((yield* pay(page)).status, 404, page);
      }

      const { customerId } = yield* World.invoiceNow(invoice.id);
      const led = yield* Ref.make<ReadonlyArray<string>>([]);
      yield* Payments.checkout({ customerId, id: invoice.id, returnTo: new URL(thanks) }, "stripe", computer).pipe(
        Effect.provideService(AtWebsite, shop),
        World.stripeWith({
          checkout: ({ cancelUrl, returnUrl }) =>
            Effect.as(Ref.set(led, [returnUrl.href, cancelUrl.href]), { _tag: "Redirect", url: cancelUrl }),
        }),
      );
      const [url = "", givenUp] = yield* Ref.get(led);
      assert.strictEqual(givenUp, thanks);
      const come = (way: string) =>
        Effect.map(from(here)(String.slice(here.length)(way)), ({ headers: said }) => said.get("location") ?? "");
      assert.strictEqual(yield* come(url), `${thanks}&payment=pending`);
      const forged = String.replace(encodeURIComponent(shop), encodeURIComponent("https://stranger.example"))(url);
      assert.notStrictEqual(forged, url);
      const own = `${here}/invoices/${invoice.id}`;
      assert.isTrue(String.startsWith(own)(yield* come(forged)));
      assert.strictEqual(yield* come(`${url}&session=one`), thanks);
      World.isWith(yield* World.invoiceNow(invoice.id), { status: "paid" });

      // Once it sells no more, its sessions are good for nothing, and nobody is led there.
      yield* World.setRules({ websites: [{ url: shop, sells: false }] });
      assert.strictEqual((yield* atShop("/api/account", { headers })).status, 401);
      assert.isTrue(String.startsWith(own)(yield* come(`${url}&session=one`)));
    }),
  );

  /** Somebody who has signed in on a page of the shop, with what that page has kept. */
  const signedInAt = Effect.fnUntraced(function* (origin: string | null) {
    const { id } = yield* World.addCustomer();
    const person = yield* World.ownerOf(id);
    const token = yield* operation(Sessions.begin(person, ["password"])).pipe(Effect.provideService(AtWebsite, origin));
    return { person, token, headers: { [keptHeaders.session]: Redacted.value(token) } };
  });

  test.effect("gets nobody into another program, whatever the address says", () =>
    Effect.gen(function* () {
      yield* World.setRules({ websites });
      const { headers, person, token } = yield* signedInAt(shop);
      const back = "https://forum.example/back";
      const { clientId } = yield* operation(
        Applications.add({
          name: "Forum",
          address: new URL("https://forum.example"),
          returnAddresses: [back],
          signOutAddresses: [],
          noticeAddress: null,
          keepsSecret: true,
          groups: [],
        }),
      );
      const authorize = (more: string) =>
        Effect.map(
          atShop(
            `/oauth/authorize?${new URLSearchParams({ client_id: clientId, redirect_uri: back, response_type: "code", scope: "openid" })}${more}`,
            { headers },
          ),
          (answer) => ({ answer, to: new URL(answer.headers.get("location") ?? "") }),
        );
      const { to: question } = yield* authorize("");
      const request = question.searchParams.get("request") ?? "";
      yield* operation(Applications.allow(request, person.id, yield* Sessions.shown(token)));
      for (const more of ["", "&x=/api/"]) {
        const { answer, to } = yield* authorize(more);
        assert.isNull(to.searchParams.get("code"), more);
        assert.isNull(answer.headers.get("access-control-allow-origin"), more);
      }
    }),
  );

  test.effect("reads no page, whatever its address says", () =>
    Effect.gen(function* () {
      yield* World.setRules({ websites });
      const { headers } = yield* signedInAt(shop);
      for (const path of ["/", "/?x=/api/", "/account?x=/api/", "/invoices?x=/api/store/"]) {
        for (const origin of [shop, prices]) {
          const answer = yield* from(origin)(path, { headers });
          assert.isNull(answer.headers.get("access-control-allow-origin"), `${origin} ${path}`);
          assert.notInclude(yield* Effect.promise(() => answer.text()), "customer1@", path);
        }
      }
    }),
  );

  test.effect("signs out for good when it sells no more, and nobody else", () =>
    Effect.gen(function* () {
      const wanted = [{ url: new URL(shop), sells: true }];
      yield* operation(Settings.save({ websites: wanted }));
      const { headers } = yield* signedInAt(shop);
      const { token } = yield* signedInAt(null);
      const cookie = `${customerCookie.key}=${Redacted.value(token)}`;
      const elsewhere = [{ url: new URL(other), sells: true }];
      for (const without of [[], elsewhere, [{ url: new URL(shop), sells: false }]]) {
        const { headers: there } = yield* signedInAt(shop);
        assert.strictEqual((yield* atShop("/api/account", { headers: there })).status, 200);
        yield* operation(Settings.save({ websites: without }));
        yield* operation(Settings.save({ websites: wanted }));
        assert.strictEqual((yield* atShop("/api/account", { headers: there })).status, 401);
        assert.strictEqual((yield* from(here)("/api/account", { headers: { cookie } })).status, 200);
      }
      assert.strictEqual((yield* atShop("/api/account", { headers })).status, 401);
    }),
  );

  test.effect("is never wsctl itself, whose pages have cookies", () =>
    Effect.gen(function* () {
      yield* World.setRules({ websites: [{ url: here, sells: true }] });
      const { token } = yield* signedInAt(null);
      const cookie = `${customerCookie.key}=${Redacted.value(token)}`;
      assert.strictEqual((yield* from(here)("/api/account", { headers: { cookie } })).status, 200);
    }),
  );

  test.effect("loses its sessions when the password changes", () =>
    Effect.gen(function* () {
      yield* World.setRules({ websites });
      const { headers, person } = yield* signedInAt(shop);
      const own = yield* operation(Sessions.begin(person, ["password"]));
      assert.strictEqual((yield* atShop("/api/account", { headers })).status, 200);
      yield* Credentials.changePassword(person, Redacted.make("a long and new password 42"), own);
      assert.strictEqual((yield* atShop("/api/account", { headers })).status, 401);
    }),
  );

  test.effect("is known by its exact origin", () =>
    Effect.gen(function* () {
      yield* World.setRules({ websites });
      const { headers } = yield* signedInAt(shop);
      for (const origin of [
        "null",
        "https://shop.example.",
        "https://shop.example:8443",
        "https://SHOP.example",
        "http://shop.example",
        "https://a.shop.example",
        "https://shop.example.evil.example",
        "https://shop.example/",
        "https://shop.example, https://evil.example",
        "",
      ]) {
        const answer = yield* from(origin)("/api/account", { headers });
        assert.strictEqual(answer.status, 401, origin);
        assert.isNull(answer.headers.get("access-control-allow-origin"), origin);
        assert.isNull((yield* asks(origin)).headers.get("access-control-allow-origin"), origin);
      }
    }),
  );

  test.effect("has sessions that nobody ends from another website", () =>
    Effect.gen(function* () {
      yield* World.setRules({ websites });
      const { headers } = yield* signedInAt(shop);
      assert.strictEqual((yield* from(other)("/api/sessions/customer", { method: "DELETE", headers })).status, 204);
      assert.strictEqual((yield* atShop("/api/account", { headers })).status, 200);
      assert.strictEqual((yield* atShop("/api/sessions/customer", { method: "DELETE", headers })).status, 204);
      assert.strictEqual((yield* atShop("/api/account", { headers })).status, 401);
    }),
  );

  test.effect("knows a browser there and nowhere else", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const person = yield* World.ownerOf(id);
      const note = yield* Effect.provideService(Arrivals.noted({ before: [] }, person), AtWebsite, shop);
      const seen = (origin: string | null) =>
        Arrivals.read({ userAgent: "", clocks: "", note, from: "", region: null }).pipe(
          Effect.provideService(AtWebsite, origin),
          Effect.map((arriving) => Arrivals.hasSeen(arriving, { person, knownSince: null })),
        );
      assert.deepStrictEqual(yield* Effect.all([seen(shop), seen(other), seen(null)]), [true, false, false]);
    }),
  );

  test("is in the list once, so that nothing says two things of it", () => {
    const read = Schema.decodeOption(OwnWebsites);
    const listed = (url: string) => ({ url, sells: url === shop });
    assert.isTrue(Option.isSome(read(Array.map([shop, `${shop}:8443`, "https://www.shop.example"], listed))));
    assert.isTrue(Option.isNone(read(Array.map([shop, `${shop}:443/start`], listed))));
  });
});
