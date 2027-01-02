/** The fields that say how money moved which no processor told of. */
import { Array, Option, pipe, Predicate, Record, Schema } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import type * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import * as Amount from "#domain/Amount";
import type { CustomerId, TransactionId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import { type MoneyWay, nameOfWay } from "#domain/Payments";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { gatewayChoices, type Naming } from "#localization/Cells";

import { KnownPayment } from "./KnownPayment.ts";

interface Cells<Whole> {
  readonly paidOn: Form.Cell<string, Whole>;
  readonly gateway: Form.Cell<typeof MoneyWay.Encoded, Whole>;
  readonly reference: Form.Cell<string, Whole>;
  /** Is missing where it is final. */
  readonly amount?: Form.Cell<number, Whole>;
  readonly fee: Form.Cell<number, Whole>;
  readonly note: Form.Cell<string, Whole>;
}

const isAmount = Schema.is(Amount.Amount);

/** The provider through which money without a provider has mostly come, which is to a bank account, if there is one. */
export const usualProvider = ({ modules }: Naming): string =>
  pipe(
    Record.toEntries(modules),
    Array.findFirst(([, named]) => named.kind === "gateway" && named.means === "transfer"),
    Option.match({ onNone: () => "", onSome: ([name]) => name }),
  );

/** A way that the books have: a provider, if there is one of that name, or else what staff have named themselves. */
export const wayCalled = (naming: Naming, name: string): typeof MoneyWay.Encoded =>
  Array.some(gatewayChoices(naming), ({ value }) => value === name) ? name : { other: name };

/** Where customers are given no bank account, staff name the way. */
export const usualWay = (naming: Naming): typeof MoneyWay.Encoded => wayCalled(naming, usualProvider(naming));

/** Stands for a way that staff name themselves. No plugin is called so. */
const otherWay = "–";

/** What a field holds. One that is blank or cannot be read holds nothing yet. */
export const read = (amount: number): Amount.Amount => (isAmount(amount) ? amount : Amount.zero);

/** The button says what is noted, once there is an amount. */
export const recording = (
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
  amount: number,
  currency: Currency,
): string =>
  read(amount) > 0
    ? texts.billing.money.record(words.format.money({ amount: read(amount), currency }))
    : texts.titles.NewTransaction;

/** The fields that say how money moved: through a provider, or in a way that staff name. */
export const wayFields = <M, Whole extends object>(
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
  fields: Fields.Fields<M, Whole>,
  way: Form.Cell<typeof MoneyWay.Encoded, Whole>,
) => {
  const own = texts.billing.invoice;
  const name = nameOfWay(way.value);
  const isOther = !Predicate.isString(way.value);
  return [
    fields.select(
      {
        path: "way",
        value: isOther ? otherWay : name,
        set: (next) => way.set(next === otherWay ? { other: "" } : next),
      },
      {
        label: words.messages.document.method,
        options: [...gatewayChoices(words.naming), { value: otherWay, label: own.otherWay }],
      },
    ),
    isOther &&
      fields.text(
        { path: `${way.path}.other`, value: name, set: (other) => way.set({ other }) },
        { label: own.nameOfWay },
      ),
  ] as const;
};

export const MoneyFields = <M, Whole extends object, C extends View.Children<M>[number] = false>(
  h: Html.H<M>,
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
  fields: Fields.Fields<M, Whole>,
  { amount, fee, gateway, note, paidOn, reference }: Cells<Whole>,
  {
    currency,
    customerId,
    direction,
    hint,
    itself = null,
    purpose,
  }: {
    readonly currency: Currency;
    readonly customerId: CustomerId;
    readonly direction: "in" | "out";
    /** What there is to know of the amount. */
    readonly hint?: string | undefined;
    /** The money itself, if the books have it already. */
    readonly itself?: TransactionId | null;
    /** The field that says what it is for. */
    readonly purpose?: C;
  },
) => {
  const { document } = words.messages;
  const { billing } = texts;
  const name = nameOfWay(gateway.value);
  const named = Predicate.isString(gateway.value) ? words.naming.modules[name] : undefined;
  return h.div.class("stack").children(
    h.div
      .class("columns columns-s")
      .children(
        amount !== undefined && fields.amount(amount, currency, { label: document.amount, hint }),
        purpose,
        fields.day(paidOn, { label: billing.money.days[direction] }),
        ...wayFields({ texts, words }, fields, gateway),
        fields.amount(fee, currency, { label: billing.fee }),
      ),
    h.div.children(
      // A provider tells of its payments by itself, and they are known again by their number.
      fields.text(reference, {
        label: document.reference,
        isDemanded: named?.kind === "gateway" && named.means !== "transfer",
      }),
      KnownPayment(h, {
        props: {
          customerId,
          gateway: name,
          reference: reference.value,
          paidOn: paidOn.value,
          amount: amount === undefined ? Amount.zero : read(amount.value),
          itself,
        },
      }),
    ),
    fields.text(note, { label: billing.internalNote }),
  );
};
