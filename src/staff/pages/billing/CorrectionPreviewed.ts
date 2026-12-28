/** A credit note or debit note while it is written: what is on it with its taxes, and what comes of it. */
import { Array, Option, Schema, String, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import type { Effect } from "#components/Effects";
import { Part } from "#components/Record";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import type { CorrectionPreview } from "#domain/Consequences";
import { CorrectionInput } from "#domain/Corrections";
import { StaffInvoiceView } from "#domain/Invoices";

import { queries } from "../../Client.ts";
import { Consequences } from "../../Consequences.ts";
import { Texts } from "../../Texts.ts";

class PreviewCorrection extends UiHttpApi.QueryService<PreviewCorrection>()("staff/PreviewCorrection", {
  ...queries,
  group: "staffBilling",
  endpoint: "previewCorrection",
}) {}

const decode = Schema.decodeUnknownOption(CorrectionInput);

/** What a form holds, once it is a note. The reason changes nothing, and who gets a mail is said by the form. */
export const readNote = (written: { readonly reason: string }, _tag: CorrectionInput["_tag"]) =>
  Option.getOrNull(decode({ ...written, _tag, reason: String.trim(written.reason) || "–", notify: false }));

export const CorrectionPreviewed = Html.component({
  name: "CorrectionPreviewed",
  props: Schema.Struct({
    invoice: Schema.Struct(Struct.pick(StaffInvoiceView.fields, ["dueOn", "id", "status"])),
    /** Nothing as long as something of it is not written yet. */
    correction: Schema.NullOr(CorrectionInput),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    preview: {
      query: PreviewCorrection,
      args: ({ props: { correction, invoice } }) =>
        correction === null ? undefined : { params: { id: invoice.id }, payload: correction },
      debounce: "300 millis",
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { document, vocabulary } = messages;
      const { preview } = h.queries;
      const { correction, invoice } = h.props;
      const { corrections: own } = texts.billing;

      /** An invoice has one day until which all of it is to be paid, which a debit note moves. */
      const moved: ReadonlyArray<Effect> =
        correction?._tag === "Debit" && invoice.status === "unpaid" && correction.due !== invoice.dueOn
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

      const drawn = ({
        amount: { currency },
        kind,
        lines,
        number,
        subtotal,
        taxes,
        total,
      }: CorrectionPreview["note"]) => {
        const rows = Array.map(lines, (line, index) => ({ ...line, index }));
        const changed = (label: string, { now, was }: typeof total, isTotal = false) => ({
          label,
          value: format.money({ amount: Amount.subtract(now, was), currency }),
          isTotal,
        });
        return Part(
          h,
          {
            title: document.numbered(vocabulary.documentKind[kind], number),
            more: h.span.class("tag").children(texts.setup.mails.preview),
          },
          Table(h, words, {
            rows,
            key: ({ index }) => `${index}`,
            empty: { add: null },
            columns: [
              { name: document.description, cell: ({ description }) => description },
              { name: document.amount, isNumber: true, cell: ({ amount }) => format.money({ amount, currency }) },
            ],
            sums: [
              ...(Array.isReadonlyArrayEmpty(taxes) ? [] : [changed(document.net, subtotal)]),
              ...Array.map(taxes, ({ name, rate, ...tax }) => changed(`${name} ${format.rate(rate)}`, tax)),
              changed(document.total, total, true),
            ],
          }),
        );
      };

      return h.div
        .class("stack stack-l")
        .attr("aria-live", "polite")
        .children(
          Option.getOrNull(Option.map(AsyncResult.value(preview), ({ note }) => drawn(note))),
          Consequences(
            h,
            words,
            texts,
            AsyncResult.map(preview, ({ consequences }) => consequences),
            moved,
          ),
        );
    },
  })
  .pipe(Component.provide(PreviewCorrection.layer));
