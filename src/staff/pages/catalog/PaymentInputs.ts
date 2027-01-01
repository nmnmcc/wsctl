/** What a product costs, and when that is paid. */
import { Array, Match, Result } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import type { Wording } from "#components/Words";
import type { CurrencyView } from "#domain/Currencies";
import type { Payment } from "#domain/Products";
import { type DaysAhead, earliest } from "#domain/Renewals";
import type { StaffVisit } from "#domain/Site";
import { Quantities, Withdrawable } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { gatewayChoices, moduleName } from "#localization/Cells";

import { TaxClassField } from "../../TaxField.ts";
import { DaysAheadFields } from "../DaysAheadFields.ts";
import type { Marks, Values } from "./Drafts.ts";
import { OnetimeFields, RecurringFields } from "./PriceFields.ts";

const blankPayments = {
  Free: { _tag: "Free" },
  Onetime: { _tag: "Onetime", prices: [] },
  Recurring: { _tag: "Recurring", prices: [], billingDay: null, chargeNextDays: 0, periods: null, renewAhead: null },
} as const satisfies { readonly [Tag in Payment["_tag"]]: typeof Payment.Encoded & { readonly _tag: Tag } };

export const PaymentInputs = <M, Outcome extends View.Children<M>[number]>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  form: Fields.Parts<Values>,
  currencies: ReadonlyArray<CurrencyView>,
  marks: Marks<M>,
  /** What comes of it, which stands beside how it is billed. */
  outcome: Outcome,
  visit: Pick<StaffVisit, "pricesFollowRates" | "taxClasses">,
) => {
  const fields = Fields.of(h, words, form);
  const { vocabulary } = words.messages;
  const { catalog: common } = texts;
  const own = common.products;
  const { whole } = form;
  const { payment, place } = whole.value;

  /** The prices of the kind of payment that is chosen. */
  const prices = Match.valueTags(payment, {
    Free: () => null,
    Onetime: (onetime) =>
      OnetimeFields(
        h,
        words,
        texts,
        form,
        {
          path: "payment.prices",
          value: onetime.prices,
          set: (next) => ({ ...whole.value, payment: { ...onetime, prices: next } }),
        },
        currencies,
        { isFollowing: visit.pricesFollowRates },
      ),
    Recurring: (recurring) =>
      RecurringFields(
        h,
        words,
        texts,
        form,
        {
          path: "payment.prices",
          value: recurring.prices,
          set: (next) => ({ ...whole.value, payment: { ...recurring, prices: next } }),
        },
        currencies,
        { isFollowing: visit.pricesFollowRates },
      ),
  });

  /** A product whose customers can renew it as early as it says, or else as the settings say. */
  const renewing = (
    recurring: Extract<Values["payment"], { readonly _tag: "Recurring" }>,
    renewAhead: DaysAhead | null,
  ): Values => ({ ...whole.value, payment: { ...recurring, renewAhead } });

  const inUse = gatewayChoices(words.naming);
  const ways = [
    ...inUse,
    // One that was switched off since is still what was chosen.
    ...Array.filterMap(whole.value.ways, (value) =>
      Array.some(inUse, (way) => way.value === value)
        ? Result.failVoid
        : Result.succeed({ value, label: moduleName(value, words.naming) }),
    ),
  ];
  return [
    prices,
    h.div.class("parts").children(
      fields.group(
        "billing",
        { label: own.billing },
        fields.select(
          {
            path: "payment",
            value: payment._tag,
            set: (tag) => ({ ...whole.value, payment: blankPayments[tag] }),
          },
          {
            label: own.payType,
            options: [
              { value: "Recurring", label: vocabulary.payType.recurring },
              { value: "Onetime", label: vocabulary.payType.onetime },
              { value: "Free", label: vocabulary.payType.free },
            ],
          },
        ),
        payment._tag === "Recurring" &&
          fields.optionalInteger(
            {
              path: "payment.periods",
              value: payment.periods,
              set: (periods) => ({ ...whole.value, payment: { ...payment, periods } }),
            },
            { label: own.periods, none: own.endless },
          ),
        payment._tag === "Recurring" &&
          place !== null &&
          fields.optionalInteger(
            {
              path: "payment.billingDay",
              value: payment.billingDay,
              set: (billingDay) => ({ ...whole.value, payment: { ...payment, billingDay } }),
            },
            { label: own.billingDay, hint: own.billingDayHint, none: own.dayOfOrder },
          ),
        payment._tag === "Recurring" &&
          place !== null &&
          payment.billingDay !== null &&
          fields.integer(
            {
              path: "payment.chargeNextDays",
              value: payment.chargeNextDays,
              set: (chargeNextDays) => ({ ...whole.value, payment: { ...payment, chargeNextDays } }),
            },
            { label: own.chargeNextDays, unit: own.days },
          ),
        payment._tag !== "Free" &&
          place !== null &&
          fields.optionalDay(fields.cell("reducedUntil"), { label: own.reducedUntil, hint: own.reducedHint }),
        fields.select(fields.cell("quantities"), {
          label: own.quantities,
          options: Array.map(Quantities.literals, (value) => ({ value, label: vocabulary.quantities[value] })),
        }),
        fields.checkbox(fields.cell("taxable"), { label: common.taxable }),
        TaxClassField(
          fields,
          { texts, visit },
          { taxable: fields.cell("taxable"), taxClassId: fields.cell("taxClassId") },
        ),
        payment._tag !== "Free" &&
          Array.isReadonlyArrayNonEmpty(ways) &&
          fields.checks(fields.cell("ways"), {
            label: own.ways,
            hint: texts.catalog.promotions.noneMeansAll,
            options: ways,
          }),
        fields.select(fields.cell("withdrawable"), {
          label: texts.settings.section.withdrawal,
          options: Array.map(Withdrawable.literals, (value) => ({ value, label: vocabulary.withdrawable[value] })),
        }),
        payment._tag === "Recurring" &&
          fields.checkbox(
            {
              path: "payment.renewAhead",
              value: payment.renewAhead !== null,
              set: (isOwn) => renewing(payment, isOwn ? earliest : null),
            },
            { label: own.renewAhead },
          ),
        payment._tag === "Recurring" &&
          payment.renewAhead !== null &&
          DaysAheadFields(
            words,
            fields,
            {
              path: "payment.renewAhead",
              value: payment.renewAhead,
              set: (days) => renewing(payment, days),
            },
            {
              label: own.renewAheadDays,
              hint: own.renewAheadDaysHint,
              unit: (days) => texts.setup.settings.units.days(words.format.count(days)),
            },
          ),
        marks(["payment", "reducedUntil", "quantities", "taxable", "taxClassId", "ways", "withdrawable"]),
      ),
      outcome,
    ),
  ] as const;
};
