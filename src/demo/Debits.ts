/** Debits through the bank of the sample's company: how they are offered, given leave for, and handed in. */
import { Array, Effect, pipe, Redacted, String } from "effect";
import { HttpClient } from "effect/http";

import { MandateInput } from "#domain/Debits";
import type { InvoiceId } from "#domain/Ids";
import type { OwnLanguage } from "#domain/Language";
import { AccountInput, GatewayName } from "#domain/Modules";

import { type Browser, given } from "./Browser.ts";

export const gateway = GatewayName.make("sepadebit");

export const offer = Effect.fn("Debits.offer")(function* ({ staff: { connections } }: Browser) {
  yield* connections.saveAccount({
    params: { kind: "gateway", name: gateway },
    payload: yield* given(AccountInput, {
      enabled: true,
      settings: {
        creditor: "Aoi Hosting",
        // The one that the Bundesbank has for tests.
        identifier: "DE98ZZZ09999999999",
        account: "DE02 1203 0000 0000 2020 51",
        bic: "",
        noticeDays: 3,
      },
    }),
  });
});

/** Somebody has an invoice taken from their bank account, from which all later ones may be taken too. */
export const pay = Effect.fn("Debits.pay")(function* (
  { billing, mandates }: Browser["customer"],
  id: InvoiceId,
  { language, name }: { readonly language: OwnLanguage; readonly name: string },
) {
  const checkout = yield* billing.checkOut({ params: { id }, payload: { gateway } });
  if (checkout._tag !== "Redirect") return yield* Effect.die("A mandate is given on a page of its own");
  const token = Redacted.make(pipe(checkout.url.pathname, String.split("/"), Array.lastNonEmpty));
  const mandate = yield* given(MandateInput, {
    holder: name,
    number: "FR76 3000 6000 0112 3456 7890 189",
    address: null,
  });
  const { url } = yield* mandates.give({ params: { token }, payload: { language, mandate } });
  // The browser goes on by itself.
  return yield* HttpClient.get(url);
});

/** Notes that the bank has got every file that was made. */
export const handIn = Effect.fn("Debits.handIn")(function* ({ staff: { debits } }: Browser) {
  const { entries } = yield* debits.files({ query: {} });
  yield* Effect.forEach(
    Array.filter(entries, ({ state }) => state === "made"),
    ({ id }) => debits.handIn({ params: { id } }),
    { discard: true },
  );
});
