/** What staff decide when an invoice is cancelled: what becomes of the orders that wait for it, and of the time it is for. */
import { Array } from "effect";

import type * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import type { StaffInvoiceView, Withdrawal } from "#domain/Invoices";
import type { Need } from "#domain/Permission";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { TimeField, timeOptions } from "./TimeField.ts";

type Time = Withdrawal["time"];

interface Asked {
  readonly invoice: Pick<StaffInvoiceView, "lines" | "orders">;
  readonly visit: { readonly may: (needed: Need) => boolean };
}

const coversTime = ({ invoice }: Asked) =>
  Array.some(invoice.lines, (line) => line.coversTime && line.standing === "billed");

/** Whoever may not cancel orders is not asked about them. */
const waitingFor = ({ invoice, visit }: Asked) =>
  visit.may("orders.change") ? Array.filter(invoice.orders, ({ isPending }) => isPending) : [];

/** What is chosen at first. */
export const timeAtFirst = (asked: Asked): Time =>
  Array.isReadonlyArrayNonEmpty(waitingFor(asked)) ? "dropped" : coversTime(asked) ? "rebilled" : null;

export const CancelFields = <M, Whole extends object>(
  { texts, words }: { readonly texts: StaffTexts; readonly words: Wording },
  fields: Fields.Fields<M, Whole>,
  time: Form.Cell<Time, Whole>,
  asked: Asked,
) => {
  const { billing, sales } = texts;
  const waiting = waitingFor(asked);
  if (Array.isReadonlyArrayEmpty(waiting)) return coversTime(asked) ? TimeField(fields, texts, time) : null;
  return fields.radios(
    { ...time, value: time.value ?? "rebilled" },
    {
      label: words.format.list(Array.map(waiting, ({ number }) => sales.order.title(number))),
      options: [
        { value: "dropped", label: sales.order.cancel },
        ...(coversTime(asked)
          ? timeOptions(texts)
          : [{ value: "rebilled" as const, label: billing.invoice.keepOrder }]),
      ],
    },
  );
};
