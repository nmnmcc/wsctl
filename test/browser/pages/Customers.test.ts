/** Every page for customers and visitors. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect } from "effect";

import { CustomerRoute } from "#customer/routes";
import { joao, lena } from "#demo/Sample";

import { Installation } from "../installation.ts";
import { asked, browsers, opened, signIn, visitor, watchReloads } from "../person.ts";
import {
  affiliateOf,
  at,
  consentOf,
  entryOf,
  fillCart,
  look,
  newsOf,
  partingOf,
  quoteOf,
  serverOf,
  services,
  paymentOf,
  sharedOf,
  transferOf,
  walk,
  walking,
} from "../walk.ts";

const isOfService = (tag: string) => tag === "Service" || tag === "ServicePart";
const isOfWithdrawal = (tag: string) => tag === "Withdrawals" || tag === "Withdrawal";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The pages", (it) => {
  it.effect(
    "for customers and visitors",
    () =>
      Effect.gen(function* () {
        const { url } = yield* Installation;
        const browser = yield* browsers;
        // Links in mails lead to these, another service to the next one, and to the last one the links of affiliates.
        const { code } = yield* affiliateOf(browser, url);
        const shared = yield* sharedOf(browser, url);
        const quote = yield* quoteOf();
        const abroad = yield* visitor(browser, { baseURL: url, locale: "fr" });
        yield* watchReloads(abroad);
        const shop = yield* opened(abroad);
        yield* asked(() => shop.goto(at("/store")));
        yield* fillCart(shop);
        const strangers = yield* walk(abroad, CustomerRoute, [
          at("/"),
          at("/store#cart"),
          at("/checkout"),
          // What the operator has linked stands at the foot with its whole address, as anything that is elsewhere.
          at("/pages/about-us"),
          at("/pages/terms-of-service?version=1"),
          at("/domains?renew=schmidt-und-toechter.org&renew=nobody.org"),
          at("/login/code"),
          at("/login/recover"),
          at("/login/keep/token"),
          at("/login/restore/token"),
          at("/password/token"),
          at("/invitation/token"),
          at("/service-password/token"),
          at("/access/token"),
          at("/forward/token"),
          at("/unsubscribe/token"),
          yield* newsOf(lena),
          at("/status/follow/token"),
          at("/waiting/token"),
          at("/login/with/google?error=server_error"),
          at("/login/step/duo"),
          at(`/a/${code}`),
          at("/l/spring"),
          shared,
          `${shared}/transfer/banktransfer`,
          at("/pay/token"),
          quote,
          `${quote}?form=accept`,
          at("/quotes/0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708/token"),
          at("/invoice-files/token"),
          at("/transfer-code/token"),
          at("/domain-order/token"),
          at("/payment-method/token"),
          at("/mandate/token"),
          at("/consent/stopped?why=address"),
        ]);
        const context = yield* visitor(browser, { baseURL: url, locale: "de" });
        yield* signIn(context, url, "customer", lena);
        const page = yield* opened(context);
        yield* asked(() => page.goto(at("/store")));
        yield* fillCart(page);
        // Other applications send customers here, to ask them whether they may learn who they are.
        const consent = yield* consentOf(context, url, { name: "Forum", address: "https://forum.example" });
        const customers = yield* walk(context, CustomerRoute, [
          at("/store#cart"),
          at("/checkout"),
          at("/domains?renew=schmidt-und-toechter.org"),
          at("/"),
          at("/verify/token"),
          consent,
          // They have them sign out as well.
          yield* partingOf(context, url),
          yield* transferOf(context),
          yield* paymentOf(context),
          // Nothing leads there while no way to pay keeps payment methods.
          at("/account/payment-methods"),
        ]);
        // A service that is no website has pages of its own once it runs.
        const running = yield* walk(context, CustomerRoute, [yield* serverOf()], { isWanted: isOfService });
        // The other customer is a company. Only private ones can withdraw from a contract.
        const alone = yield* visitor(browser, { baseURL: url, locale: "pt-BR" });
        yield* signIn(alone, url, "customer", joao);
        const consumers = yield* walk(alone, CustomerRoute, [at("/withdrawals")], { isWanted: isOfWithdrawal });
        // A program of the operator lets them in too, but only to one account, and not to what is theirs alone.
        const entry = yield* entryOf();
        const entered = yield* look(yield* visitor(browser, { baseURL: url, locale: "en" }), entry);
        assert.deepStrictEqual(
          [
            ...strangers.problems,
            ...customers.problems,
            ...running.problems,
            ...consumers.problems,
            ...entered.problems,
          ],
          [],
        );
        assert.deepStrictEqual([...strangers.reloads, ...customers.reloads], []);
        assert.deepStrictEqual([...running.unseen, ...consumers.unseen], []);
        // The walks of their own have been to these. Whether another one comes by as well depends on which service it meets first.
        const isLeft = (tag: string) => !isOfService(tag) && !isOfWithdrawal(tag);
        // Only a registrar has name servers of one's own, and none is connected here. The sample has no plugin that brings a
        // page, and `PluginPages.test.ts` has one.
        assert.deepStrictEqual(Array.filter(Array.intersection(strangers.unseen, customers.unseen), isLeft), [
          "Enter",
          "DomainHosts",
          "PluginPage",
          "NotFound",
        ]);
      }),
    { timeout: walking },
  );
});
