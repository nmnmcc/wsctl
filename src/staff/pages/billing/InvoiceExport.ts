/** Many invoices as one file, in front of their list, and the same file for others on the first day of each month. */
import { Array, Effect, Equal, Option, Record, Schema } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { changing } from "#components/Everything";
import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Finish, Submit } from "#components/Submission";
import { Words } from "#components/Words";
import { isAllBut } from "#domain/AllBut";
import { CalendarDate, startOfMonth } from "#domain/CalendarDate";
import {
  daysOfLink,
  InvoiceFormat,
  InvoiceSelection,
  InvoicesInFile,
  issuedIn,
  MonthlyInvoices,
  mostInFile,
} from "#domain/Documents";
import { addressIn, SiteView } from "#domain/Site";
import { InvoiceStatus } from "#domain/Vocabulary";
import { gatewayChoices } from "#localization/Cells";

import { addresses, queries, StaffClient } from "../../Client.ts";
import { CustomerField, customerQueries } from "../../CustomerField.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class MeasureInvoices extends UiHttpApi.QueryService<MeasureInvoices>()("staff/MeasureInvoices", {
  ...queries,
  group: "staffDocuments",
  endpoint: "invoicesInFile",
}) {}
class GetMonthlyInvoices extends UiHttpApi.QueryService<GetMonthlyInvoices>()("staff/GetMonthlyInvoices", {
  ...queries,
  group: "staffDocuments",
  endpoint: "monthlyInvoices",
}) {}

/** Has the browser keep a file. If there is none, that is said where the browser lists such files, and the page stays. */
const keep = (href: string) =>
  Effect.sync(() => {
    const link = document.createElement("a");
    link.href = href;
    link.download = "";
    link.click();
  });

/** Changes who gets the invoices of each month if somebody has said so, and begins the download if one is wanted. */
class ExportInvoices extends Command.Service<ExportInvoices>()("staff/ExportInvoices", {
  args: {
    file: Schema.NullOr(Schema.String),
    change: Schema.NullOr(Schema.Struct({ monthly: Schema.NullOr(MonthlyInvoices) })),
  },
  success: Schema.Void,
  error: Failure,
  ...changing,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      StaffClient,
      ({ staffDocuments }) =>
        ({ change, file }) =>
          Effect.gen(function* () {
            if (change !== null) yield* staffDocuments.setMonthlyInvoices({ payload: change });
            if (file !== null) yield* keep(file);
          }).pipe(HttpApiClientError.wrap),
    ),
  );
}

const ExportInput = Schema.Struct({
  from: CalendarDate,
  until: CalendarDate,
  invoices: InvoiceSelection,
  /** Who gets the same each month, or null if nobody does. */
  recipients: Schema.NullOr(MonthlyInvoices.fields.recipients),
});
type Written = typeof ExportInput.Encoded;

/** What goes out each month until now, and the address of the installation. */
const Known = Schema.Struct({
  monthly: Schema.NullOr(MonthlyInvoices),
  site: Schema.Struct({ url: SiteView.fields.url }),
});

const monthlyOf = <Invoices, Recipients>({
  invoices,
  recipients,
}: {
  readonly invoices: Invoices;
  readonly recipients: Recipients | null;
}) => (recipients === null ? null : { invoices, recipients });

const ExportForm = Form.about("ExportInvoicesForm", Known, {
  input: ExportInput,
  command: ExportInvoices,
  // Who only reads the books can have the file as well.
  needs: "billing",
  args: (input, { monthly, site }) => ({
    file: addressIn(site, addresses.staffDocuments.invoices({ query: issuedIn(input.invoices, input) })),
    // The conditions of one file are not those of every month unless somebody says so.
    change: Equal.equals(input.recipients, monthly?.recipients ?? null) ? null : { monthly: monthlyOf(input) },
  }),
  otherwise: ExportInvoices,
  argsOtherwise: (input) => ({ file: null, change: { monthly: monthlyOf(input) } }),
  // Only who gets it each month is worth to be asked about.
  loses: ({ recipients }, { monthly }) => (Equal.equals(recipients, monthly?.recipients ?? null) ? "nothing" : "page"),
});

const written = Form.filled(ExportInput);
const saved = Form.filled(MonthlyInvoices);
const read = Schema.decodeOption(ExportInput);

/** Drafts have no number, so none of them is in a file. */
const statuses = Array.filter(InvoiceStatus.literals, (status) => status !== "draft");

/** How many documents there would be, and how large the file. */
const Measured = Html.component({
  name: "InvoicesMeasured",
  props: Schema.Struct({ asked: Schema.NullOr(InvoicesInFile) }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    figures: {
      query: MeasureInvoices,
      args: ({ props: { asked } }) => (asked === null ? undefined : { query: asked }),
      debounce: "400 millis",
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: ({ queries: { figures } }) => ({ figures }),
});

const Route = StaffRoute.subset(["Invoices"]);
type Search = (typeof Route.Type)["search"];

/** The form begins with what the list shows, and in the form that somebody has chosen for each month. */
const begun = (search: Search, monthly: MonthlyInvoices | null, today: CalendarDate): Written => {
  const until = search.issuedUntil ?? today;
  const status = Array.findFirst(statuses, (one) => one === search.status);
  return written({
    from: search.issuedFrom ?? startOfMonth(until),
    until,
    invoices: {
      customerId: search.customerId ?? monthly?.invoices.customerId ?? null,
      // The file has those of one gateway, or all.
      gateway:
        search.gateway === undefined || isAllBut(search.gateway) ? (monthly?.invoices.gateway ?? null) : search.gateway,
      status: Option.getOrElse(status, () => monthly?.invoices.status ?? null),
      corrections: monthly?.invoices.corrections ?? false,
      format: monthly?.invoices.format ?? "pdf",
    },
    recipients: monthly?.recipients ?? null,
  });
};

const Finished = UiSchema.TaggedEnum({ Finished: {} });

export const InvoiceExport = Html.component({
  name: "InvoiceExport",
  props: Schema.Struct({
    route: Route,
    /** The list without the form. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Finished,
  events: Finished,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { monthly: { query: GetMonthlyInvoices, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: { Finished: ($) => $.emit(Finished.Finished()) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, document, vocabulary } = messages;
      const { exporting: own } = texts.billing;
      const { back, route } = h.props;
      const mayChange = visit.may("billing.change");
      return Loaded(h, words, h.queries.monthly, (monthly) =>
        ExportForm(h, {
          props: {
            subject: { monthly, site: { url: visit.site.url } },
            initial: begun(route.search, monthly, words.today),
            success: own.started,
            successOtherwise: own.saved,
          },
          onEmit: { Sent: () => Finished.Finished() },
          view: (within) => {
            const fields = Fields.of(h, words, within);
            const { value } = within.whole;
            const chosen = fields.cell("invoices");
            const customer = Form.at(chosen, "customerId");
            const input = Option.getOrNull(read(value));
            const before = monthly === null ? null : saved(monthly);
            const isOther =
              value.recipients !== null && before !== null && !Equal.equals(chosen.value, before.invoices);
            return Measured(h, {
              props: { asked: input === null ? null : issuedIn(input.invoices, input) },
              view: ({ figures }) => {
                const measured = Option.getOrNull(AsyncResult.value(figures));
                /** How many documents the file has in a form. */
                const countIn = (one: InvoiceFormat): number =>
                  measured === null ? 0 : one === "electronic" ? measured.electronic : measured.documents;
                const isPossible = (one: InvoiceFormat) => countIn(one) > 0 && countIn(one) <= mostInFile[one];
                const sizeIn = (one: InvoiceFormat) => {
                  if (measured === null || !isPossible(one)) return Option.none<string>();
                  const size = format.fileSize(measured.bytes[one]);
                  return Option.some(one === "pdfs" || one === "electronic" ? own.zip(size) : size);
                };
                const saidOf = (one: InvoiceFormat) =>
                  measured === null || measured.documents === 0
                    ? Option.none<string>()
                    : countIn(one) > mostInFile[one]
                      ? Option.some(own.most(format.number(mostInFile[one])))
                      : one === "electronic"
                        ? Option.some(own.have(format.number(measured.electronic), format.number(measured.documents)))
                        : Option.none<string>();
                const now = chosen.value.format;
                return fields.form(
                  fields.group(
                    "days",
                    { label: document.invoicedOn },
                    h.div
                      .class("columns columns-s")
                      .children(
                        fields.day(fields.cell("from"), { label: common.spans.from }),
                        fields.day(fields.cell("until"), { label: common.spans.until }),
                      ),
                  ),
                  h.div.class("columns columns-s").children(
                    fields.optionalSelect(Form.at(chosen, "status"), {
                      label: texts.sales.state,
                      none: common.all,
                      options: Array.map(statuses, (one) => ({ value: one, label: vocabulary.invoiceStatus[one] })),
                    }),
                    fields.optionalSelect(Form.at(chosen, "gateway"), {
                      label: document.method,
                      none: common.all,
                      options: gatewayChoices(words.naming),
                    }),
                  ),
                  CustomerField(
                    h,
                    { texts, words },
                    within,
                    {
                      path: customer.path,
                      value: customer.value ?? "",
                      set: (id) => customer.set(id === "" ? null : id),
                    },
                    { label: texts.titles.Customer },
                  ),
                  fields.radios(Form.at(chosen, "format"), {
                    label: document.fileFormat,
                    ends: own.size,
                    options: Array.map(InvoiceFormat.literals, (one) => ({
                      value: one,
                      label: document.invoiceFiles[one],
                      isOff: measured !== null && measured.documents > 0 && !isPossible(one),
                      ...Record.getSomes({ about: saidOf(one), end: sizeIn(one) }),
                    })),
                  }),
                  fields.checkbox(Form.at(chosen, "corrections"), { label: own.corrections }),
                  mayChange &&
                    fields.switched(
                      fields.cell("recipients"),
                      { label: own.monthly, isSwitch: true, start: [] },
                      (cell) =>
                        fields.names(cell, {
                          label: own.recipients,
                          hint: isOther ? own.others : own.monthlyHint(format.number(daysOfLink)),
                        }),
                    ),
                  fields.trouble,
                  Finish(
                    h,
                    words,
                    back,
                    Submit(
                      h,
                      // It has no number before one is known.
                      measured === null ? texts.reports.exports.export : own.submit(format.count(countIn(now))),
                      within.submission,
                      "main",
                      measured !== null && !isPossible(now),
                    ),
                    own.title,
                    mayChange &&
                      within.otherwise !== null &&
                      !Equal.equals(monthlyOf({ ...value, invoices: chosen.value }), before) &&
                      within.otherwise(Button(h, { label: common.save, isOff: within.submission._tag === "Pending" })),
                  ),
                );
              },
            });
          },
        }),
      );
    },
  })
  .pipe(Component.provide([GetMonthlyInvoices.layer, MeasureInvoices.layer, ExportInvoices.layer, customerQueries]));
