/** A customer who has something to pay. */
import { Effect } from "effect";

import { given, open, signIn } from "#demo/Browser";
import * as Company from "#demo/Company";
import { staffEmail } from "#demo/Sample";
import { NewCustomer } from "#domain/Accounts";
import { Composition } from "#domain/Composing";

import { Installation } from "./installation.ts";

/** Makes one with an unpaid invoice for each amount. What staff ask of the server comes along, to see what became of it. */
export const owing = Effect.fn("owing")(function* (
  { email, name }: { readonly email: string; readonly name: string },
  amounts: ReadonlyArray<number>,
) {
  const { url } = yield* Installation;
  const { staff } = yield* open(url).pipe(Effect.tap((api) => signIn(api, "staff", staffEmail)));
  const today = yield* Company.today;
  const id = yield* staff.customers.add({
    payload: yield* given(NewCustomer, {
      name,
      reading: "",
      company: "",
      address: null,
      phone: null,
      taxId: "",
      timeZone: null,
      marketing: "none",
      email,
      language: "de",
      currency: "EUR",
    }),
  });
  const invoices = yield* Effect.forEach(
    amounts,
    Effect.fnUntraced(function* (amount) {
      const invoiceId = yield* staff.staffBilling.addInvoice({
        params: { id },
        payload: yield* given(Composition, {
          services: [],
          domains: [],
          billables: [],
          lines: [{ description: "Beratung", amount, taxable: false }],
          due: today,
          notes: "",
          isDraft: false,
          notify: false,
        }),
      });
      return yield* staff.staffBilling.invoice({ params: { id: invoiceId } });
    }),
  );
  return { id, invoices, staff, today };
});
