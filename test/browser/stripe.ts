/** Stripe, as staff have set it up. No test reaches it, so nobody asks it whether that works. */
import { Effect, Redacted } from "effect";

import { given, open, signIn } from "#demo/Browser";
import { staffEmail } from "#demo/Sample";
import { AccountInput } from "#domain/Modules";

import { Installation } from "./installation.ts";

/** Has it keep payment methods, and take them in a form of its own if it has a key for pages. */
export const offerStripe = Effect.fnUntraced(function* (publishableKey: string) {
  const { offer, url } = yield* Installation;
  const { staff } = yield* open(url).pipe(Effect.tap((api) => signIn(api, "staff", staffEmail)));
  yield* staff.connections.saveAccount({
    params: { kind: "gateway", name: "stripe" },
    payload: yield* given(AccountInput, {
      enabled: false,
      settings: {
        keepMethods: true,
        publishableKey,
        restrictedKey: Redacted.make("rk_test_1"),
        webhookSecret: Redacted.make("whsec_1"),
      },
    }),
  });
  yield* offer("stripe");
});
