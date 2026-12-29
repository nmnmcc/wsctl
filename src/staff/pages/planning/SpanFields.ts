/** On which day something in the calendar begins, and on which it ends. */
import type * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

export const SpanFields = <M, Whole extends object>(
  { planning: { calendar: own } }: StaffTexts,
  fields: Fields.Fields<M, Whole>,
  cell: Form.Cell<{ readonly startsOn: string; readonly endsOn: string }, Whole>,
) => {
  const { endsOn } = cell.value;
  return [
    fields.day(
      // The last day is not left behind.
      {
        ...Form.at(cell, "startsOn"),
        set: (next) => cell.set({ startsOn: next, endsOn: endsOn < next ? next : endsOn }),
      },
      { label: own.startsOn },
    ),
    fields.day(Form.at(cell, "endsOn"), { label: own.endsOn }),
  ] as const;
};
