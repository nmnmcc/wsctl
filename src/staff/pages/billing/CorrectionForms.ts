/**
 * The page on which staff correct an invoice that was issued: they take something of it back, add to it, have another one
 * take its place, or cancel it. Beside the form is the document that it would issue.
 */
import { Array, Match, Option, pipe, Result, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import { WhereFields } from "#components/Address";
import { FieldSet, Segments } from "#components/Control";
import type { Effect } from "#components/Effects";
import type { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Facts, Said } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import type { Buyer } from "#domain/Accounts";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { Correcting, CorrectingPreview } from "#domain/Correcting";
import { CreditNoteInput, DebitNoteInput, restOf } from "#domain/Corrections";
import { InvoiceId, InvoiceItemId } from "#domain/Ids";
import { InvoiceReplacement, StaffInvoiceView, usualDays, Withdrawal } from "#domain/Invoices";
import type { Party } from "#domain/Party";
import { expects } from "#domain/Problem";
import { settlementOf } from "#localization/Sums";
import { taxIdField } from "#localization/TaxId";

import { commands } from "../../Client.ts";
import { Consequences } from "../../Consequences.ts";
import { ListProductOffers } from "../../ProductField.ts";
import { CorrectionKind, StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetBillablePayer } from "./BillablePayer.ts";
import { CancelFields, timeAtFirst } from "./CancelFields.ts";
import { CancelInvoice } from "./CancelInvoice.ts";
import { CorrectionPreviewed, PreviewCorrection, readCorrection } from "./CorrectionPreviewed.ts";
import { blankLine, LineFields, withWritten } from "./InvoiceFields.ts";
import { InvoiceSheet, NoteSheet } from "./Sheets.ts";
import { TimeField } from "./TimeField.ts";

class AddCreditNote extends UiHttpApi.CommandService<AddCreditNote>()("staff/AddCreditNote", {
  ...commands,
  group: "staffBilling",
  endpoint: "addCreditNote",
}) {}
class AddDebitNote extends UiHttpApi.CommandService<AddDebitNote>()("staff/AddDebitNote", {
  ...commands,
  group: "staffBilling",
  endpoint: "addDebitNote",
}) {}
class ReplaceInvoice extends UiHttpApi.CommandService<ReplaceInvoice>()("staff/ReplaceInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "replaceInvoice",
}) {}

/** Every line of the invoice has its field, and nothing is taken back of one whose field is empty. */
const Crediting = Schema.Struct({
  ...CreditNoteInput.fields,
  lines: Schema.Array(Schema.Struct({ id: InvoiceItemId, amount: Schema.NullOr(Amount.NotZero) })).check(
    Schema.makeFilter(
      Array.some(({ amount }) => amount !== null),
      expects("some_amount"),
    ),
  ),
});
const takenOf = (lines: (typeof Crediting.Type)["lines"]) =>
  Array.flatMap(lines, ({ amount, id }) => (amount === null ? [] : [{ id, amount }]));

const CreditForm = Form.about("CreditNoteForm", InvoiceId, {
  input: Crediting,
  command: AddCreditNote,
  args: ({ lines, ...payload }, id) => ({ params: { id }, payload: { ...payload, lines: takenOf(lines) } }),
});
const DebitForm = Form.about("DebitNoteForm", InvoiceId, {
  input: DebitNoteInput,
  command: AddDebitNote,
  args: (payload, id) => ({ params: { id }, payload }),
});
const ReplaceForm = Form.about("ReplaceInvoiceForm", InvoiceId, {
  input: InvoiceReplacement,
  command: ReplaceInvoice,
  args: (payload, id) => ({ params: { id }, payload }),
});
const CancelForm = Form.about("CancelIssuedForm", InvoiceId, {
  input: Withdrawal,
  command: CancelInvoice,
  args: (payload, id) => ({ params: { id }, payload }),
});

/** In which ways an invoice can be corrected now. */
export const correctionsOf = ({ hold, isProforma, status }: Pick<StaffInvoiceView, "hold" | "isProforma" | "status">) =>
  isProforma || (status !== "unpaid" && status !== "paid")
    ? []
    : Array.filter(CorrectionKind.literals, (kind) =>
        kind === "replace" ? hold === null : kind === "cancel" ? status === "unpaid" : true,
      );

const Told = {
  Finished: {},
  /** Another way was chosen. */
  Turned: { kind: CorrectionKind },
  /** Another invoice took the place of this one. */
  Written: { id: InvoiceId },
};
const Message = UiSchema.TaggedEnum(Told);
const Events = UiSchema.TaggedEnum(Told);

type Previewed = AsyncResult.AsyncResult<CorrectingPreview, Failure>;

export const CorrectionForms = Html.component({
  name: "CorrectionForms",
  props: Schema.Struct({ invoice: StaffInvoiceView, open: CorrectionKind }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    payer: {
      query: GetBillablePayer,
      args: ({
        props: {
          invoice: { customer },
        },
      }) => ({ params: { id: customer.id } }),
    },
  },
})
  .make({
    init: () => null,
    update: {
      Finished: ($) => $.emit(Events.Finished()),
      Turned: ($, { kind }) => $.emit(Events.Turned({ kind })),
      Written: ($, { id }) => $.emit(Events.Written({ id })),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, today } = words;
      const { document } = messages;
      const { corrections: own, invoice: ofInvoice, lines: ownLines, money } = texts.billing;
      const { invoice, open } = h.props;
      const { id } = invoice;
      const { currency } = invoice.total;
      const back = StaffRoute.Invoice.href({ params: { id } });
      const onEmit = { Sent: () => Message.Finished() };
      const billed = pipe(
        invoice.lines,
        Array.filter(({ standing }) => standing === "billed"),
        Array.map((line) => ({ ...line, rest: restOf(line) })),
      );
      const reason = { label: own.reason };
      const settledSoFar = Amount.sum(invoice.credit, invoice.paid);
      /** What the old invoice says instead, if that is something else. */
      const instead = (was: string, is: string) => (was === is || was === "" ? undefined : own.before(was));
      const placeOf = ({ address, country }: Party) =>
        Array.join([...address, ...(country === null ? [] : [format.country(country)])], ", ");

      /** What is left to pay of the invoice then. */
      const settled = (after: StaffInvoiceView) => {
        const [sums, totals] = Array.partition(
          settlementOf({ ...after, currency, total: after.total.amount }, words),
          (sum) => (sum.isTotal ? Result.succeed(sum) : Result.fail(sum)),
        );
        return h.section
          .class("card stack")
          .children(
            Facts(h, [
              [ofInvoice.title(after.number ?? ""), format.money(after.total)],
              ...Array.map(sums, ({ label, value }) => [label, value] as const),
            ]),
            ...Array.map(totals, ({ label, value }) =>
              h.p.key(label).class("sum-total").children(h.span(label), h.strong.class("figure").children(value)),
            ),
          );
      };

      /**
       * The form, and beside it what it would issue. What cannot be taken back is said above the button, wherever that is.
       */
      const beside = <Whole extends { readonly reason: string }, C extends View.Children<typeof Message.Type>>(
        form: Fields.Parts<Whole>,
        preview: Previewed,
        label: string,
        more: ReadonlyArray<Effect>,
        ...content: C
      ) => {
        const fields = Fields.of(h, words, form);
        const seen = Option.getOrNull(AsyncResult.value(preview));
        const issued = seen === null ? null : (seen.replacement ?? seen.note);
        const effects = Consequences(
          h,
          words,
          texts,
          AsyncResult.map(preview, ({ consequences }) => consequences),
          more,
        );
        const isFinal = open === "cancel";
        return fields.beside(
          h.div.class("form").children(
            h.section.class("stack").children(
              FieldSet(
                h,
                words,
                { id: h.id("kinds"), label: own.kind, isRequired: true },
                Segments(h, {
                  label: own.kind,
                  name: h.id("kind"),
                  value: open,
                  options: Array.map(correctionsOf(invoice), (value) => ({ value, label: own.kinds[value] })),
                  onPick: (kind) => Message.Turned({ kind }),
                }),
              ),
              ...content,
              isFinal && effects,
            ),
            fields.finish(
              issued === null || issued.number === null ? label : own.issue(issued.number),
              back,
              isFinal ? "bad" : "main",
            ),
          ),
          h.div
            .class("stack stack-l sheet-side")
            .attr("aria-live", "polite")
            .children(
              seen !== null &&
                (seen.replacement === null
                  ? NoteSheet(h, h.reads, seen.note)
                  : InvoiceSheet(h, h.reads, seen.replacement)),
              seen !== null && seen.replacement === null && settled(seen.invoice),
              !isFinal && effects,
            ),
        );
      };

      const crediting = (email: string) => {
        const creditable = Array.filter(billed, ({ rest }) => rest !== 0);
        return CreditForm(h, {
          props: {
            subject: id,
            initial: {
              // Who has to choose from several sees what is not taken back.
              lines: Array.map(creditable, ({ id: line, rest }) => ({
                id: line,
                amount: creditable.length === 1 ? rest : null,
              })),
              reason: "",
              time: Array.some(creditable, ({ coversTime }) => coversTime) ? "rebilled" : null,
              notify: true,
            },
          },
          onEmit,
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const lines = fields.cell("lines");
            const rows = Array.zipWith(creditable, Form.entriesOf(lines), (line, cell) => ({ ...line, cell }));
            const written = form.whole.value;
            const taken = { ...written, lines: Array.filter(written.lines, ({ amount }) => amount !== null) };
            const isWhole = ({ id: line, rest }: (typeof creditable)[number]) =>
              Array.some(written.lines, ({ amount, id: each }) => each === line && amount === rest);
            return CorrectionPreviewed(h, {
              props: {
                id,
                correction: readCorrection("Credit", taken),
              },
              view: ({ preview }) =>
                beside(
                  form,
                  preview,
                  own.credit,
                  [],
                  fields.composed(
                    lines,
                    { label: ownLines.title },
                    Table(h, words, {
                      rows,
                      key: Struct.get("id"),
                      empty: { add: null },
                      columns: [
                        { name: document.description, cell: ({ what }) => Said(h, what) },
                        {
                          name: document.amount,
                          isNumber: true,
                          cell: ({ rest }) => format.money({ amount: rest, currency }),
                        },
                        {
                          name: own.kinds.credit,
                          cell: ({ cell, description }) =>
                            h.div.class("cell-field").children(
                              fields.optionalAmount(Form.at(cell, "amount"), currency, {
                                label: description,
                              }),
                            ),
                        },
                      ],
                    }),
                  ),
                  fields.text(fields.cell("reason"), reason),
                  Array.some(creditable, (line) => line.coversTime && isWhole(line)) &&
                    TimeField(fields, texts, fields.cell("time")),
                  fields.checkbox(fields.cell("notify"), { label: money.mailTo(email) }),
                ),
            });
          },
        });
      };

      /** An invoice has one day until which all of it is to be paid, which a debit note moves. */
      const moved = (correction: Correcting | null): ReadonlyArray<Effect> =>
        invoice.status === "unpaid" && correction?._tag === "Debit" && correction.due !== invoice.dueOn
          ? [
              {
                icon: "calendar",
                name: own.wholeDue,
                before: format.day(invoice.dueOn),
                end: format.day(correction.due),
              },
              { icon: "mail", name: own.reminders, end: own.anew },
            ]
          : [];

      const debiting = (email: string) =>
        DebitForm(h, {
          props: {
            subject: id,
            initial: {
              lines: [blankLine(visit.taxWrittenLines)],
              reason: "",
              due: CalendarDate.max(invoice.dueOn, CalendarDate.addDays(today, usualDays)),
              notify: true,
            },
          },
          onEmit,
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const correction = readCorrection("Debit", withWritten(form.whole.value));
            return CorrectionPreviewed(h, {
              props: { id, correction },
              view: ({ preview }) =>
                beside(
                  form,
                  preview,
                  own.debit,
                  moved(correction),
                  LineFields(h, h.reads, form, fields.cell("lines"), {
                    currency,
                    language: invoice.language,
                    payer: null,
                  }),
                  h.div
                    .class("columns")
                    .children(
                      fields.text(fields.cell("reason"), reason),
                      fields.day(fields.cell("due"), { label: document.dueOn }),
                    ),
                  fields.checkbox(fields.cell("notify"), { label: money.mailTo(email) }),
                ),
            });
          },
        });

      const replacing = (email: string, buyer: Buyer) =>
        ReplaceForm(h, {
          props: {
            subject: id,
            initial: {
              buyer,
              due: CalendarDate.max(invoice.dueOn, CalendarDate.addDays(today, usualDays)),
              notes: invoice.notes,
              lines: Array.map(billed, ({ description, id: line, rest, taxable, taxClassId }) => ({
                id: line,
                description,
                amount: rest,
                taxable,
                taxClassId,
              })),
              reason: "",
              notify: true,
            },
          },
          onEmit: { Sent: ({ result }) => Message.Written({ id: result }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const asked = fields.cell("buyer");
            const written = { ...asked, value: asked.value ?? buyer };
            const address = Form.at(written, "address");
            const labels = texts.customers.fields;
            const due = fields.cell("due");
            return CorrectionPreviewed(h, {
              props: { id, correction: readCorrection("Replace", withWritten(form.whole.value)) },
              view: ({ preview }) => {
                const now = Option.getOrNull(
                  Option.map(AsyncResult.value(preview), ({ replacement }) => replacement?.buyer ?? null),
                );
                const place = now === null ? undefined : instead(placeOf(invoice.buyer), placeOf(now));
                return beside(
                  form,
                  preview,
                  own.kinds.replace,
                  // What was paid stays paid.
                  settledSoFar === 0
                    ? []
                    : [{ icon: "payment", name: own.moved, end: format.money({ amount: settledSoFar, currency }) }],
                  fields.text(Form.at(written, "name"), {
                    label: labels.name,
                    hint: instead(invoice.buyer.name, written.value.name),
                  }),
                  fields.text(Form.at(written, "company"), {
                    label: labels.company,
                    hint: instead(invoice.buyer.company, written.value.company),
                  }),
                  WhereFields(h, words, fields, address, { isDemanded: false, label: labels.address }),
                  place !== undefined && h.p.class("field-hint").children(place),
                  h.div.class("columns").children(
                    fields.text(
                      Form.at(written, "taxId"),
                      taxIdField(address.value?.country, {
                        label: labels.taxId,
                        hint: instead(invoice.buyer.taxId, written.value.taxId),
                      }),
                    ),
                    fields.day(due, {
                      label: document.dueOn,
                      hint: due.value === invoice.dueOn ? undefined : own.before(format.day(invoice.dueOn)),
                    }),
                  ),
                  LineFields(h, h.reads, form, fields.cell("lines"), {
                    currency,
                    language: invoice.language,
                    payer: null,
                    hint: Array.some(billed, ({ coversTime }) => coversTime) ? ofInvoice.editHint : undefined,
                  }),
                  fields.area(fields.cell("notes"), { label: document.notes, rows: 2 }),
                  fields.text(fields.cell("reason"), reason),
                  fields.checkbox(fields.cell("notify"), { label: money.mailTo(email) }),
                );
              },
            });
          },
        });

      const cancelling = (email: string) =>
        CancelForm(h, {
          props: { subject: id, initial: { time: timeAtFirst({ invoice, visit }), reason: "", notify: true } },
          onEmit,
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return CorrectionPreviewed(h, {
              props: { id, correction: readCorrection("Cancel", form.whole.value) },
              view: ({ preview }) =>
                beside(
                  form,
                  preview,
                  ofInvoice.cancel,
                  [{ icon: "warning", name: ofInvoice.removeConsequence }],
                  fields.text(fields.cell("reason"), reason),
                  CancelFields(h.reads, fields, fields.cell("time"), { invoice, visit }),
                  fields.checkbox(fields.cell("notify"), { label: money.mailTo(email) }),
                ),
            });
          },
        });

      return h.div.children(
        Loaded(h, words, h.queries.payer, ({ buyer, email }) =>
          Match.value(open).pipe(
            Match.when("credit", () => crediting(email)),
            Match.when("debit", () => debiting(email)),
            Match.when("replace", () => replacing(email, buyer)),
            Match.when("cancel", () => cancelling(email)),
            Match.exhaustive,
          ),
        ),
      );
    },
  })
  .pipe(
    Component.provide([
      GetBillablePayer.layer,
      PreviewCorrection.layer,
      AddCreditNote.layer,
      AddDebitNote.layer,
      ReplaceInvoice.layer,
      CancelInvoice.layer,
      ListProductOffers.layer,
    ]),
  );
