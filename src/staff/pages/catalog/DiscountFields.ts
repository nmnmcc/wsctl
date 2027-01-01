/** How much is taken off, as the forms for promotions and bundles ask it. */
import { Array, Record } from "effect";

import type { Fields } from "#components/Fields";
import * as Form from "#components/Form";
import type { Discount } from "#domain/Discount";
import type { Currency } from "#domain/Money";
import { noNumber } from "#domain/Problem";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

export type Off = typeof Discount.Encoded;
type Amounts = Extract<Off, { readonly amounts: unknown }>["amounts"];

/** What is taken off at first, if another kind of discount is chosen. Amounts that were written stay. */
export const blankOff = (tag: Off["_tag"], before: Off | null): Off =>
  tag === "Percent"
    ? { _tag: tag, rate: noNumber }
    : tag === "FreeSetup"
      ? { _tag: tag }
      : { _tag: tag, amounts: before !== null && "amounts" in before ? before.amounts : {} };

/** An amount in each currency that has one. */
export const AmountsFields = <M, Whole extends object>(
  fields: Fields<M, Whole>,
  { path, set, value }: Form.Cell<Amounts, Whole>,
  currencies: ReadonlyArray<Currency>,
  labelled: { readonly label: string; readonly hint: string },
) =>
  fields.group(
    path,
    labelled,
    ...Array.map(currencies, (currency) =>
      fields.optionalAmount(
        {
          path: `${path}.${currency.code}`,
          value: value[currency.code] ?? null,
          set: (amount) =>
            set(amount === null ? Record.remove(value, currency.code) : { ...value, [currency.code]: amount }),
        },
        currency,
        { label: currency.code },
      ),
    ),
  );

/** The rate or the amounts of a discount, whose kind is chosen already. */
export const OffFields = <M, Whole extends object>(
  fields: Fields<M, Whole>,
  { promotions: own }: StaffTexts["catalog"],
  { path, set, value }: Form.Cell<Off, Whole>,
  currencies: ReadonlyArray<Currency>,
) =>
  value._tag === "Percent"
    ? fields.rate(Form.at({ path, value, set }, "rate"), { label: own.rate })
    : "amounts" in value &&
      AmountsFields(fields, Form.at({ path, value, set }, "amounts"), currencies, {
        label: own.amounts,
        hint: own.amountsHint,
      });
