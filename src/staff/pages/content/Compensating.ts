/** Credit for those whom trouble with a server has hit: how much each would get, and how far it is once it is given. */
import { Array, Option, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Facts, Moment } from "#components/Show";
import { Table } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import { CompensationInput, type CompensationView } from "#domain/Compensations";
import { NetworkIssueId } from "#domain/Ids";
import type { Money } from "#domain/Money";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

export class Compensate extends UiHttpApi.CommandService<Compensate>()("staff/Compensate", {
  ...commands,
  group: "staffContent",
  endpoint: "compensate",
}) {}
class ForeseeCompensation extends UiHttpApi.QueryService<ForeseeCompensation>()("staff/ForeseeCompensation", {
  ...queries,
  group: "staffContent",
  endpoint: "foreseeCompensation",
}) {}

const sumsOf = ({ format }: Wording, totals: ReadonlyArray<Money>) => format.list(Array.map(totals, format.money));

/** Who would get how much, before the button is pressed. */
const Outlook = Html.component({
  name: "CompensationOutlook",
  props: Schema.Struct({ id: NetworkIssueId, share: CompensationInput.fields.share }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    outlook: {
      query: ForeseeCompensation,
      args: ({ props: { id, share } }) => ({ params: { id }, query: { share } }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { networkIssues: own } = texts.content;
      const { format } = words;
      return Loaded(h, words, h.queries.outlook, ({ count, customers, totals }) =>
        h.section.class("stack").children(
          count === 0
            ? h.p.class("faint").attr("role", "status").children(words.messages.rule.issue_hits_nobody)
            : Facts(h, [
                [texts.titles.Customers, format.number(count)],
                [own.total, sumsOf(words, totals)],
              ]),
          count > 0 &&
            Table(h, words, {
              rows: customers,
              key: ({ id }) => id,
              empty: { add: null },
              columns: [
                {
                  name: texts.titles.Customer,
                  cell: ({ id, name }) =>
                    visit.sees("Customer")
                      ? h.a.attr("href", StaffRoute.Customer.href({ params: { id } })).children(name)
                      : name,
                },
                { name: texts.titles.Services, isNumber: true, cell: ({ services }) => format.number(services) },
                { name: own.credit, isNumber: true, cell: ({ amount }) => format.money(amount) },
              ],
            }),
          count > customers.length &&
            h.p.class("faint").children(words.messages.common.moreEffects(format.number(count - customers.length))),
        ),
      );
    },
  })
  .pipe(Component.provide([ForeseeCompensation.layer]));

const CompensationForm = Form.about("CompensationForm", NetworkIssueId, {
  input: CompensationInput,
  command: Compensate,
  needs: "billing.change",
  args: (payload, id) => ({ params: { id }, payload }),
});

const readShare = Schema.decodeOption(CompensationInput.fields.share);

export const Compensating = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  /** The issue, what the credit is called for customers at first, and where the page is without this form. */
  { back, id, note }: { readonly id: NetworkIssueId; readonly note: string; readonly back: string },
  saved: M,
) => {
  const { networkIssues: own } = texts.content;
  return CompensationForm(h, {
    props: { subject: id, initial: { share: 10_000, note, isMailed: true }, success: own.crediting },
    onEmit: { Sent: () => saved },
    view: (form) => {
      const fields = Fields.of(h, words, form);
      return fields.form(
        fields.rate(fields.cell("share"), { label: own.share, hint: own.shareHint }),
        fields.text(fields.cell("note"), { label: own.creditNote }),
        fields.checkbox(fields.cell("isMailed"), { label: own.isMailed }),
        Option.match(readShare(form.whole.value.share), {
          onNone: () => null,
          onSome: (share) => Outlook(h, { props: { id, share } }),
        }),
        fields.finish(own.giveCredit, back),
      );
    },
  });
};

/** The credit that was given, and how many have it by now. */
export const Compensated = <M>(
  h: Html.H<M>,
  words: Wording,
  { content: { networkIssues: own }, titles }: StaffTexts,
  { author, createdAt, customers, given, note, share, totals }: CompensationView,
) => {
  const { format } = words;
  return Part(
    h,
    { title: own.credit },
    Facts(h, [
      [own.share, format.rate(share)],
      [own.total, sumsOf(words, totals)],
      [
        titles.Customers,
        given === customers ? format.number(customers) : own.givenTo(format.number(given), format.number(customers)),
      ],
      [own.creditNote, note],
      [own.creditedAt, h.span.children(Moment(h, words, createdAt), author !== null && ` · ${author}`)],
    ]),
  );
};
