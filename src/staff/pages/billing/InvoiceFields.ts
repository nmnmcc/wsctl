/** The fields of an invoice, whether it is new or changes. */
import { Array, String } from "effect";
import type { Html } from "effect/ui/html";

import { rowsFor } from "#components/Control";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import type { Wording } from "#components/Words";
import type { CustomerId } from "#domain/Ids";
import type { InvoiceEdit } from "#domain/Invoices";
import type { Language } from "#domain/Language";
import type { Currency } from "#domain/Money";
import { noNumber } from "#domain/Problem";
import type { StaffVisit } from "#domain/Site";
import * as Translated from "#domain/Translated";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { ProductLinesField } from "../../ProductField.ts";
import { TaxClassField } from "../../TaxField.ts";
import { LinesTotal, summable } from "./LinesTotal.ts";

export interface Reads {
  readonly texts: StaffTexts;
  readonly words: Wording;
  readonly visit: Pick<StaffVisit, "taxClasses" | "taxWrittenLines">;
}

type Written = typeof InvoiceEdit.Encoded;

export interface WrittenLine {
  readonly description: string;
  readonly amount: number;
  readonly taxable: boolean;
  readonly taxClassId: string | null;
}

/** A line as it is before anything is written. Whether it is taxed at first is for the operator to say. */
export const blankLine = (taxable: boolean): WrittenLine => ({
  description: "",
  amount: noNumber,
  taxable,
  taxClassId: null,
});

const isWritten = ({ amount, description }: WrittenLine) => description !== "" || !Number.isNaN(amount);

/** What of a form is there already, while somebody has only just added a line. */
export const withWritten = <A extends { readonly lines: ReadonlyArray<WrittenLine> }>(whole: A) => ({
  ...whole,
  lines: Array.filter<A["lines"][number]>(whole.lines, isWritten),
});

/** The lines of an invoice or of what is added to one, with what they come to. */
export const LineFields = <M, Whole extends object>(
  h: Html.H<M>,
  { texts, visit, words }: Reads,
  form: Fields.Parts<Whole>,
  lines: Form.Cell<ReadonlyArray<WrittenLine>, Whole>,
  {
    currency,
    hint,
    language,
    payer,
    title = texts.billing.lines.title,
  }: {
    /** What the lines are called where the invoice has others as well. */
    readonly title?: string;
    readonly currency: Currency;
    /** The language in which the customer reads the lines. */
    readonly language: Language;
    readonly hint?: string | undefined;
    /** Whose taxes are added to them, unless the page says elsewhere what they come to. */
    readonly payer: CustomerId | null;
  },
) => {
  const { messages } = words;
  const own = texts.billing.lines;
  const fields = Fields.of(h, words, form);
  return h.div.class("stack line-room").children(
    fields.entries(lines, {
      label: title,
      add: own.add,
      blank: blankLine(visit.taxWrittenLines),
      hint,
      entry: (line) =>
        h.div.class("line-fields").children(
          fields.area(Form.at(line, "description"), {
            label: messages.document.description,
            rows: rowsFor(Array.length(String.split(line.value.description, "\n"))),
          }),
          fields.amount(Form.at(line, "amount"), currency, { label: messages.document.amount }),
          fields.checkbox(Form.at(line, "taxable"), { label: own.taxable }),
          TaxClassField(
            fields,
            { texts, visit },
            { taxable: Form.at(line, "taxable"), taxClassId: Form.at(line, "taxClassId") },
          ),
        ),
    }),
    ProductLinesField(h, { texts, words }, form, currency, (costs) =>
      lines.set([
        ...Array.filter(lines.value, isWritten),
        ...Array.map(costs, ({ name, price, taxable, taxClassId }) => ({
          description: Translated.resolve(name, [language]),
          amount: price,
          taxable,
          taxClassId,
        })),
      ]),
    ),
    payer !== null &&
      LinesTotal(h, {
        props: { currency, input: summable({ _tag: "Customer", id: payer }, lines.value), part: "sum" },
      }),
  );
};

export const InvoiceFields = <M, Whole extends object>(
  h: Html.H<M>,
  reads: Reads,
  form: Fields.Parts<Whole>,
  { due, lines, notes }: { readonly [K in keyof Written]: Form.Cell<Written[K], Whole> },
  {
    currency,
    language,
    linesHint,
    payer,
  }: {
    readonly currency: Currency;
    readonly payer: CustomerId;
    readonly language: Language;
    /** What follows from removing a line. */
    readonly linesHint?: string;
  },
) => {
  const { words } = reads;
  const { document } = words.messages;
  const fields = Fields.of(h, words, form);
  return h.div
    .class("stack")
    .children(
      fields.day(due, { label: document.dueOn }),
      LineFields(h, reads, form, lines, { currency, hint: linesHint, language, payer }),
      fields.area(notes, { label: document.notes }),
    );
};
