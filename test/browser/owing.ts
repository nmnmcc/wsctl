/** A customer who has something to pay. */
import { Effect } from "effect";

import { type Browser, given, open, signIn } from "#demo/Browser";
import * as Company from "#demo/Company";
import { staffEmail } from "#demo/Sample";
import { NewCustomer } from "#domain/Accounts";
import { Composition } from "#domain/Composing";
import type { CustomerId } from "#domain/Ids";

import { Installation } from "./installation.ts";

/** Gives a customer an unpaid invoice for each amount. */
export const invoiced = (staff: Browser["staff"], id: CustomerId, amounts: ReadonlyArray<number>) =>
  Effect.flatMap(Company.today, (today) =>
    Effect.forEach(
      amounts,
      Effect.fnUntraced(function* (amount) {
        const invoiceId = yield* staff.staffBilling.addInvoice({
          params: { id },
          payload: yield* given(Composition, {
            services: [],
            domains: [],
            billables: [],
            lines: [{ description: "Beratung", amount, taxable: false, taxClassId: null }],
            due: today,
            notes: "",
            isDraft: false,
            notify: false,
          }),
        });
        return yield* staff.staffBilling.invoice({ params: { id: invoiceId } });
      }),
    ),
  );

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
  const invoices = yield* invoiced(staff, id, amounts);
  return { id, invoices, staff, today };
});
