/** How an order is paid with the form of a provider beside it. The provider is played, as a test reaches none. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Redacted, Schema } from "effect";
import type { Page } from "playwright-core";

import { stripeScript } from "#components/Element";
import { given, open, signIn } from "#demo/Browser";
import { staffEmail } from "#demo/Sample";
import { AccountInput } from "#domain/Modules";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, opened, settled, visitor } from "./person.ts";
import { agree, at, checkOut, fillCart, looks, send, services } from "./walk.ts";

/**
 * What the script of Stripe does as far as the page uses it: one field for the number of a card, of which 4000 is
 * declined. It notes what it is told, also for the page after the one that it leaves.
 */
const played = `
const tell = (...told) => sessionStorage.setItem("told", JSON.stringify([...JSON.parse(sessionStorage.getItem("told") ?? "[]"), told]));
window.Stripe = (key) => ({
  elements: ({ appearance, ...terms }) => {
    tell("elements", key, terms);
    const card = document.createElement("input");
    card.ariaLabel = "Card number";
    const heard = {};
    return {
      card,
      create: () => ({
        mount: (node) => { node.append(card); setTimeout(() => heard.ready(), 100); },
        on: (event, run) => { heard[event] = run; },
        destroy: () => card.remove(),
      }),
      update: (changes) => tell("update", changes),
      submit: async () => (card.value === "" ? { error: { message: "Your card number is incomplete." } } : {}),
    };
  },
  retrievePaymentIntent: async () => ({ paymentIntent: { id: "pi_1", amount: 100 } }),
  confirmPayment: async ({ clientSecret, confirmParams, elements }) => {
    tell("confirm", clientSecret);
    if (elements.card.value === "4000") return { error: { message: "Your card was declined." } };
    location.href = confirmParams.return_url;
    return new Promise(() => {});
  },
});`;

const Told = Schema.Array(Schema.Tuple([Schema.String, Schema.Unknown, Schema.optionalKey(Schema.Unknown)]));
const toldTo = (page: Page) =>
  Effect.flatMap(
    asked(() => page.evaluate(() => sessionStorage.getItem("told") ?? "[]")),
    Schema.decodeEffect(Schema.fromJsonString(Told)),
  );

const Begun = Schema.Struct({
  order: Schema.String,
  keeps: Schema.Boolean,
  inFields: Schema.optionalKey(Schema.Boolean),
});
const begunWith = Schema.decodeUnknownOption(Schema.fromJsonString(Begun));

/** Has the server offer Stripe with a form of its own, and somebody new put a product into their basket. */
const shopping = Effect.gen(function* () {
  const { offer, url } = yield* Installation;
  const { staff } = yield* open(url).pipe(Effect.tap((api) => signIn(api, "staff", staffEmail)));
  yield* staff.connections.saveAccount({
    params: { kind: "gateway", name: "stripe" },
    payload: yield* given(AccountInput, {
      enabled: false,
      settings: {
        keepMethods: true,
        publishableKey: "pk_test_1",
        restrictedKey: Redacted.make("rk_test_1"),
        webhookSecret: Redacted.make("whsec_1"),
      },
    }),
  });
  yield* offer("stripe");
  const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en-GB" }));
  const begun = Array.empty<typeof Begun.Type>();
  yield* asked(() =>
    page.route("**/api/payables/*/checkouts", (route) => {
      const [wish] = Array.fromOption(begunWith(route.request().postData()));
      if (wish === undefined) return route.abort();
      begun.push(wish);
      return route.fulfill({
        json: {
          _tag: "Embedded",
          element: {
            _tag: "Stripe",
            publishableKey: "pk_test_1",
            clientSecret: "pi_1_secret_1",
            locale: "en",
            intent: "payment",
            returnUrl: `${url}/orders/${wish.order}`,
          },
        },
      });
    }),
  );
  return { begun, page };
});

/** Goes on to the checkout and chooses to pay by Stripe. */
const choosing = Effect.fn("choosing")(function* (page: Page) {
  yield* asked(() => page.goto(at("/store?currency=EUR")));
  yield* fillCart(page);
  yield* checkOut(page);
  yield* asked(() => page.locator('main form [name="account.address.country"]').selectOption("GB"));
  yield* asked(() => page.locator('main form [name="way"][value="stripe"]').check());
});

const newcomer = (email: string) => ({ "account.name": "Sam Reed", email });

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The form of a provider beside an order", (it) => {
  it.effect("takes a card before anything is ordered, and pays with it at once", () =>
    Effect.gen(function* () {
      const { begun, page } = yield* shopping;
      const problems = listenTo(page);
      yield* asked(() =>
        page.route(stripeScript, (route) => route.fulfill({ body: played, contentType: "text/javascript" })),
      );
      yield* choosing(page);
      const card = page.getByRole("textbox", { name: "Card number" });
      yield* asked(() => card.waitFor());
      yield* looks(page, problems);

      // A card that is not all there orders nothing.
      yield* asked(() => page.locator('main form [name="account.name"]').fill("Sam Reed"));
      yield* asked(() => page.locator('main form [name="email"]').fill("sam.reed@example.com"));
      yield* asked(() => page.getByRole("checkbox", { name: /^Save/u }).check());
      yield* agree(page);
      yield* asked(() => page.locator("main form button[type=submit]").click());
      yield* asked(() => page.getByText("Your card number is incomplete.").waitFor());
      assert.isEmpty(begun);
      assert.include(page.url(), at("/checkout"));

      yield* asked(() => card.fill("4242"));
      // Nothing else has changed since, of which the page would hear.
      yield* send(page, {}, "**/orders/*");
      yield* settled(page);
      const [order = ""] = Array.map(begun, (each) => each.order);
      assert.deepStrictEqual(begun, [{ order, keeps: true, inFields: true }]);
      assert.include(page.url(), at(`/orders/${order}`));
      const told = yield* toldTo(page);
      const euros = { currency: "eur", setupFutureUsage: null };
      assert.deepStrictEqual(told, [
        ["elements", "pk_test_1", { mode: "payment", captureMethod: "automatic", amount: 1540, ...euros }],
        // Less is to be paid once they have said where they are, and then they have it kept.
        ["update", { amount: 1400, ...euros }],
        ["update", { amount: 1400, ...euros, setupFutureUsage: "off_session" }],
        ["update", { amount: 100 }],
        ["confirm", "pi_1_secret_1"],
      ]);
      yield* asked(() => page.goto(at("/checkout")));
      yield* asked(() => page.getByRole("heading", { name: "Cart empty" }).waitFor());
      // Nobody was asked either whether to leave what they had filled in.
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("has the server ask what came of it when a card is declined, and leads back to the order", () =>
    Effect.gen(function* () {
      const { begun, page } = yield* shopping;
      const problems = listenTo(page);
      yield* asked(() =>
        page.route(stripeScript, (route) => route.fulfill({ body: played, contentType: "text/javascript" })),
      );
      yield* choosing(page);
      yield* asked(() => page.getByRole("textbox", { name: "Card number" }).fill("4000"));
      yield* send(page, newcomer("kim.reed@example.com"), "**/orders/*?payment_intent=pi_1");
      yield* asked(() => page.getByRole("button", { name: /^Pay \D*\d/u }).waitFor());
      assert.lengthOf(begun, 1);
      yield* asked(() => page.goto(at("/checkout")));
      yield* asked(() => page.getByRole("heading", { name: "Cart empty" }).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("holds up nobody where it does not come", () =>
    Effect.gen(function* () {
      const { begun, page } = yield* shopping;
      yield* asked(() => page.route(stripeScript, (route) => route.abort()));
      yield* choosing(page);
      yield* send(page, newcomer("lee.reed@example.com"), "**/orders/*?payment=begun");
      const [first] = begun;
      assert.isUndefined(first?.inFields);
    }).pipe(Effect.scoped),
  );
});
