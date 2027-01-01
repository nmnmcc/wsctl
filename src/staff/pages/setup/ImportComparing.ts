/**
 * Shows whether wsctl invoices as the other system does. With the invoices that the other one has written since its files were
 * made, wsctl invoices the same days, and what differs stands there side by side.
 */
import { Array, Result, Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import { Enclosures, Files, SomeEnclosures } from "#components/Files";
import * as Form from "#components/Form";
import { Part } from "#components/Record";
import { Status } from "#components/Show";
import { Table } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import { importMegabytes } from "#domain/api/Imports";
import { besideFiles, type FileLimits } from "#domain/Files";
import {
  ComparedDays,
  type ComparedInvoice,
  ComparisonOrder,
  ImportComparison,
  type InvoiceDifference,
} from "#domain/ImportComparison";
import { ImportFile, ImportPlan } from "#domain/Imports";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { First, ImportProblems } from "./ImportFindings.ts";

/** The files of the first day, which records each has, and how they are read. */
const Subject = Schema.Struct({ files: Files, kinds: Schema.Array(ImportFile), plan: ImportPlan });

const encodeOrder = Schema.encodeResult(besideFiles(ComparisonOrder));

class CompareImport extends UiHttpApi.CommandService<CompareImport>()("staff/CompareImport", {
  ...commands,
  group: "imports",
  endpoint: "compare",
  args: {
    files: Files,
    kinds: Schema.Array(ImportFile),
    laterInvoices: Files,
    laterLines: Files,
    order: ComparisonOrder,
  },
  request: ({ files, kinds, laterInvoices, laterLines, order }) => {
    const form = new FormData();
    form.append("input", Result.getOrThrow(encodeOrder(order)));
    Array.forEach(Array.zip(kinds, files), ([kind, file]) => {
      form.append(kind, file);
    });
    Array.forEach(laterInvoices, (file) => {
      form.append("laterInvoices", file);
    });
    Array.forEach(laterLines, (file) => {
      form.append("laterLines", file);
    });
    return { payload: form };
  },
  invalidates: () => [],
}) {}

const CompareForm = Form.about("CompareImportForm", Subject, {
  input: Schema.Struct({ invoices: SomeEnclosures, lines: Enclosures, days: ComparedDays }),
  command: CompareImport,
  args: ({ days, invoices, lines }, { files, kinds, plan }) => ({
    files,
    kinds,
    laterInvoices: invoices.files,
    laterLines: lines.files,
    order: { plan, days },
  }),
});

const limits: FileLimits = { types: [".csv"], megabytes: importMegabytes, most: 1 };
const noFile = { files: [], limits };

/** An invoice as one side has it: when, how much, and for what. */
const Invoice = <M>(
  h: Html.H<M>,
  { format }: Wording,
  { imports: own }: StaffTexts,
  { currency }: InvoiceDifference,
  invoice: ComparedInvoice | null,
) => {
  if (invoice === null) return h.span.class("faint").children(own.comparison.missing);
  const { issuedOn, lines, number, tax, total } = invoice;
  return h.div.children(
    h.div.children(format.money({ amount: total, currency })),
    tax !== 0 && h.div.class("small").children(own.comparison.tax(format.money({ amount: tax, currency }))),
    h.div.class("faint small").children(Array.join([...Array.fromNullishOr(number), format.day(issuedOn)], " · ")),
    h.div.class("faint small").children(format.list(Array.dedupe(Array.map(lines, ({ description }) => description)))),
  );
};

/** What came of it: how many are the same, what both come to, and each that differs. */
const Outcome = <M>(h: Html.H<M>, words: Wording, texts: StaffTexts, comparison: ImportComparison) => {
  const { imports: own, titles } = texts;
  const { format } = words;
  const { differences, equal, faults, laterFaults, others, refused, shifts, sums } = comparison;
  const wrong = [...faults, ...laterFaults];
  if (Array.isReadonlyArrayNonEmpty(wrong)) {
    return ImportProblems(h, words, texts, wrong, (file) => own.file[file]);
  }
  const counts = [
    { name: own.comparison.same, count: equal, isPart: false },
    ...Array.map(shifts, ({ count, days }) => ({
      name: own.comparison.shifted(format.offset(days)),
      count,
      isPart: true,
    })),
    { name: own.unequal, count: differences.length, isPart: false },
    ...(others === 0 ? [] : [{ name: own.comparison.others, count: others, isPart: false }]),
  ];
  return h.div.class("stack").children(
    refused > 0 && h.p(Status(h, "warn", own.comparison.refused(format.count(refused)))),
    Table(h, words, {
      rows: counts,
      empty: { add: null },
      key: ({ name }) => name,
      columns: [
        { name: own.file.invoices, cell: ({ isPart, name }) => (isPart ? h.span.class("faint").children(name) : name) },
        { name: own.comparison.count, isNumber: true, cell: ({ count }) => format.number(count) },
      ],
    }),
    Array.isReadonlyArrayNonEmpty(sums) &&
      Table(h, words, {
        rows: sums,
        key: ({ there }) => there.currency.code,
        columns: [
          { name: own.amount, cell: () => own.sum.invoiced },
          { name: own.thereSum, isNumber: true, cell: ({ there }) => format.money(there) },
          { name: own.hereSum, isNumber: true, isBeside: false, cell: ({ here }) => format.money(here) },
        ],
      }),
    Array.isReadonlyArrayNonEmpty(differences)
      ? First(h, words, own, differences, (rows) =>
          Table(h, words, {
            rows,
            empty: { add: null },
            key: ({ index }) => `${index}`,
            columns: [
              {
                name: titles.Customer,
                cell: ({ customer: { id, name } }) =>
                  h.div.children(name, h.div.class("faint small").children(own.one.customers(id))),
              },
              { name: own.thereSum, cell: (row) => Invoice(h, words, texts, row, row.there) },
              { name: own.hereSum, isBeside: false, cell: (row) => Invoice(h, words, texts, row, row.here) },
            ],
          }),
        )
      : h.p(Status(h, "good", own.comparison.agrees)),
  );
};

const Message = UiSchema.TaggedEnum({ Compared: { found: ImportComparison } });

export const ImportComparing = Html.component({
  name: "ImportComparing",
  props: Subject,
  model: Schema.Struct({ found: Schema.NullOr(ImportComparison) }),
  message: Message,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => ({ found: null }),
    update: { Compared: (_, { found }) => ({ found }) },
    view: (h, { found }) => {
      const { texts, words } = h.reads;
      const own = texts.imports.comparison;
      const { plan } = h.props;
      return h.section.class("card stack").children(
        Part(
          h,
          { title: own.title },
          h.p.children(own.about),
          CompareForm(h, {
            props: {
              subject: h.props,
              initial: { invoices: noFile, lines: noFile, days: { from: plan.readOn ?? "", until: "" } },
              success: null,
            },
            onEmit: { Sent: ({ result }) => Message.Compared({ found: result }) },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              const days = fields.cell("days");
              return fields.sheet(
                fields.day(Form.at(days, "from"), { label: own.from }),
                fields.day(Form.at(days, "until"), { label: own.until }),
                fields.files(fields.cell("invoices"), { label: own.invoices }),
                fields.files(fields.cell("lines"), { label: own.lines }),
                fields.submit(own.run, "side"),
              );
            },
          }),
          found !== null && Outcome(h, words, texts, found),
        ),
      );
    },
  })
  .pipe(Component.provide([CompareImport.layer]));
