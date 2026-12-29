/** What becomes of the time that somebody does not have to pay. */
import type * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import type { TimeLeft } from "#domain/Corrections";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

/** That it is billed again comes first, as nobody loses anything by that. */
export const timeOptions = ({ billing: { invoice: own } }: StaffTexts) =>
  [
    { value: "rebilled", label: own.rebilled },
    { value: "waived", label: own.waivedTime },
  ] as const;

export const TimeField = <M, Whole extends object>(
  fields: Fields.Fields<M, Whole>,
  texts: StaffTexts,
  {
    path,
    set,
    value,
  }: Pick<Form.Cell<TimeLeft, Whole>, "path"> & {
    readonly value: string | null;
    readonly set: (next: NonNullable<TimeLeft>) => Whole;
  },
) =>
  fields.select<NonNullable<TimeLeft>>(
    { path, set, value: value === "waived" ? "waived" : "rebilled" },
    { label: texts.billing.invoice.time, options: timeOptions(texts) },
  );
