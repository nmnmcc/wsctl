/**
 * What the national system for invoices was told of an invoice and of what corrects it, and what it has made of that. What it
 * has not taken can be told again, or settled by hand.
 */
import { Array, Option, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Opening } from "#components/Opening";
import { Part } from "#components/Record";
import { Recent } from "#components/Show";
import { ClearanceBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { ClearanceView, ClearedElsewhere } from "#domain/Clearances";
import { ClearanceId, InvoiceId } from "#domain/Ids";
import { addressIn } from "#domain/Site";
import { moduleName } from "#localization/Cells";

import { addresses, commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "staffBilling";
const needs = "billing.change";

class ClearAgain extends UiHttpApi.CommandService<ClearAgain>()("staff/ClearAgain", {
  ...commands,
  group,
  endpoint: "clearAgain",
}) {}
class ClearElsewhere extends UiHttpApi.CommandService<ClearElsewhere>()("staff/ClearElsewhere", {
  ...commands,
  group,
  endpoint: "clearedElsewhere",
}) {}

const AgainButton = Action.make("ClearAgainButton", ClearanceId, {
  command: ClearAgain,
  needs,
  args: (id) => ({ params: { id } }),
});
const ElsewhereForm = Form.about("ClearedElsewhereForm", ClearanceId, {
  input: ClearedElsewhere,
  command: ClearElsewhere,
  args: (payload, id) => ({ params: { id }, payload }),
});

const { Invoice: address } = Router.navigable(StaffRoute);
const Message = UiSchema.TaggedEnum({ Settled: {} });

export const Clearances = Html.component({
  name: "Clearances",
  props: Schema.Struct({
    invoiceId: InvoiceId,
    clearances: Schema.Array(ClearanceView),
    /** The one that is settled by hand. */
    cleared: Schema.NullOr(ClearanceId),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: {
      Settled: ($) => $.run(address.push({ params: { id: $.props.invoiceId } }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { cleared, clearances, invoiceId } = h.props;
      const { billing, connections } = texts;
      const { clearances: own } = billing;
      const { common, document, vocabulary } = words.messages;
      const nameOf = ({ kind, number }: ClearanceView) => document.numbered(vocabulary.documentKind[kind], number);
      const back = StaffRoute.Invoice.href({ params: { id: invoiceId } });
      const open = Array.findFirst(clearances, ({ id, isUnsettled }) => id === cleared && isUnsettled);
      return Part(
        h,
        { title: own.title },
        Table(h, words, {
          rows: clearances,
          key: ({ id }) => id,
          empty: { add: null },
          columns: [
            {
              name: connections.carried.document,
              cell: (one) =>
                h.div(nameOf(one), h.div.class("faint small").children(moduleName(one.system, words.naming))),
            },
            {
              name: connections.carried.state,
              cell: ({ detail, isHeld, mails, state }) =>
                h.div(
                  ClearanceBadge(h, words, state),
                  detail !== null && h.div.class("small").children(detail),
                  isHeld && h.div.class("faint small").children(own.held),
                  mails > 0 && h.div.class("faint small").children(own.mails(words.format.count(mails))),
                ),
            },
            { name: own.registered, cell: ({ registered }) => registered },
            {
              name: texts.logs.when,
              cell: ({ orderedAt, settledAt, until }) =>
                h.div(
                  Recent(h, words, settledAt ?? orderedAt),
                  settledAt === null &&
                    until !== null &&
                    h.div.class("faint small").children(common.about(own.until, words.format.day(until))),
                ),
            },
            {
              name: null,
              cell: (one) =>
                h.div.class("row").children(
                  one.hasFile &&
                    h.a
                      .attrs({
                        href: addressIn(visit.site, addresses.staffDocuments.clearance({ params: { id: one.id } })),
                        rel: "external",
                        download: "",
                        "aria-label": common.about(own.file, nameOf(one)),
                      })
                      .children(own.file),
                  one.isUnsettled &&
                    AgainButton(h, {
                      key: `again:${one.id}`,
                      props: {
                        subject: one.id,
                        label: own.again,
                        look: "text",
                        object: nameOf(one),
                        success: own.ordered,
                      },
                    }),
                  one.isUnsettled &&
                    Opening(h, {
                      key: `elsewhere:${one.id}`,
                      props: {
                        label: own.elsewhere,
                        about: nameOf(one),
                        href: StaffRoute.Invoice.href({ params: { id: invoiceId }, search: { cleared: one.id } }),
                        look: "text",
                        needs,
                      },
                    }),
                ),
            },
          ],
        }),
        Front(h, {
          props: { title: Option.isSome(open) ? own.elsewhere : null, name: "cleared" },
          slots: {
            form: Option.match(open, {
              onNone: () => null,
              onSome: ({ id }) =>
                ElsewhereForm(h, {
                  key: id,
                  props: { subject: id, initial: { registered: "" } },
                  onEmit: { Sent: () => Message.Settled() },
                  view: (form) => {
                    const fields = Fields.of(h, words, form);
                    return fields.form(
                      fields.text(fields.cell("registered"), { label: own.registered, hint: own.elsewhereHint }),
                      fields.finish(common.save, back),
                    );
                  },
                }),
            }),
          },
        }),
      );
    },
  })
  .pipe(Component.provide([ClearAgain.layer, ClearElsewhere.layer]));
