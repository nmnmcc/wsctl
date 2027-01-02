/** The fields for what affiliates earn, where that can differ from what the settings say. */
import { Predicate, Struct } from "effect";

import type * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { AffiliateTerms, ProductCommission } from "#domain/Affiliates";
import type { Currency } from "#domain/Money";
import { noNumber } from "#domain/Problem";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

type Terms = typeof AffiliateTerms.Encoded;

/** What is earned: as the settings say, nothing at all, or what is agreed. */
export type Earned = Terms | "nothing" | "usual";

export const earnedIn = (commission: typeof ProductCommission.Encoded | null): Earned => {
  if (commission === null) return "usual";
  return commission._tag === "None" ? "nothing" : Struct.omit(commission, ["_tag"]);
};
export const choiceOf = (earned: Earned): typeof ProductCommission.Encoded | null => {
  if (earned === "usual") return null;
  return earned === "nothing" ? { _tag: "None" } : { _tag: "Own", ...earned };
};

/** Fixed commissions are in the operator's own currency. */
export const CommissionFields = <M, Whole extends object>(
  fields: Fields.Fields<M, Whole>,
  { billing: { affiliate: own } }: StaffTexts,
  currency: Currency | undefined,
  { path, set, value }: Form.Cell<Earned, Whole>,
  {
    canBeNothing,
    hint,
    usual = own.usual,
  }: { readonly canBeNothing: boolean; readonly hint?: string; readonly usual?: string },
) => {
  const agreed = Predicate.isString(value) ? null : { path, set, value };
  const kindOf = Predicate.isString(value) ? value : value.commission._tag;
  const kind: Form.Cell<typeof kindOf, Whole> = {
    path: "kind",
    value: kindOf,
    set: (tag) =>
      set(
        tag === "Share" || tag === "Fixed"
          ? {
              commission: tag === "Share" ? { _tag: "Share", rate: noNumber } : { _tag: "Fixed", amount: noNumber },
              recurring: agreed?.value.recurring ?? false,
            }
          : tag,
      ),
  };
  const commissionOf = (cell: Form.Cell<Terms, Whole>) => {
    const earned = Form.at(cell, "commission");
    const { value: charge } = earned;
    return charge._tag === "Share"
      ? fields.rate(Form.at({ ...earned, value: charge }, "rate"), { label: own.commission })
      : currency !== undefined &&
          fields.amount(Form.at({ ...earned, value: charge }, "amount"), currency, { label: own.commission });
  };
  return [
    fields.select(kind, {
      label: own.kind,
      hint,
      options: [
        { value: "usual", label: usual },
        ...(canBeNothing ? [{ value: "nothing", label: own.nothing } as const] : []),
        { value: "Share", label: own.share },
        { value: "Fixed", label: own.fixed },
      ],
    }),
    agreed !== null && commissionOf(agreed),
    agreed !== null && fields.checkbox(Form.at(agreed, "recurring"), { label: own.recurring }),
  ] as const;
};
