/** Which reports and exports go out by themselves, how often, and to whom. */
import { Array, DateTime, Option, Order, pipe, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Facts, Moment } from "#components/Show";
import { Unfold } from "#components/Unfold";
import { Words } from "#components/Words";
import type { SftpTarget } from "#domain/Backups";
import {
  DispatchInput,
  type DispatchRecipient,
  DispatchView,
  mostAddresses,
  nextTime,
  Period,
  periodOf,
  type Rhythm,
  Timing,
} from "#domain/Dispatches";
import { DispatchId, ExportId } from "#domain/Ids";
import { noNumber } from "#domain/Problem";
import { AnyReport, isOwn } from "#domain/Reports";
import { clocksOf } from "#domain/Zones";

import { commands, queries } from "../../Client.ts";
import { describedIn } from "../../Reports.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetDeliveryServer } from "./DeliveryServerForm.ts";
import { ListExports } from "./ExportForm.ts";
import { areas, reportsIn } from "./Listed.ts";
import { writtenIn } from "./ReportTable.ts";

class ListRecipients extends UiHttpApi.QueryService<ListRecipients>()("staff/ListDispatchRecipients", {
  ...queries,
  group: "reports",
  endpoint: "dispatchRecipients",
}) {}
class AddDispatch extends UiHttpApi.CommandService<AddDispatch>()("staff/AddDispatch", {
  ...commands,
  group: "reports",
  endpoint: "addDispatch",
}) {}
class EditDispatch extends UiHttpApi.CommandService<EditDispatch>()("staff/EditDispatch", {
  ...commands,
  group: "reports",
  endpoint: "editDispatch",
}) {}

const AddForm = Form.make("AddDispatchForm", {
  input: DispatchInput,
  command: AddDispatch,
  args: (payload) => ({ payload }),
});
const EditForm = Form.about("EditDispatchForm", DispatchId, {
  input: DispatchInput,
  command: EditDispatch,
  args: (payload, id) => ({ params: { id }, payload }),
});
const filled = Form.filled(DispatchInput);
const readTiming = Schema.decodeUnknownOption(Timing);

/** What each rhythm begins with. */
const starts: { readonly [Tag in Rhythm["_tag"]]: Extract<Rhythm, { readonly _tag: Tag }> } = {
  Daily: { _tag: "Daily" },
  Weekly: { _tag: "Weekly", weekday: 1 },
  Monthly: { _tag: "Monthly", day: 1 },
  Quarterly: { _tag: "Quarterly" },
};
const begun = starts.Monthly;

const Finished = UiSchema.TaggedEnum({ Finished: {} });

export const DispatchForm = Html.component({
  name: "DispatchForm",
  props: Schema.Struct({
    /** What goes out already, or null if it is something new. */
    known: Schema.NullOr(DispatchView),
    /** What a new one has at first. */
    reports: Schema.Array(AnyReport),
    exports: Schema.Array(ExportId),
    /** The page without the form. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Finished,
  events: Finished,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    recipients: { query: ListRecipients, args: () => ({}) },
    exports: { query: ListExports, args: () => ({}) },
    delivery: { query: GetDeliveryServer, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: { Finished: ($) => $.emit(Finished.Finished()) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { back, known } = h.props;
      const { reports: labels, titles } = texts;
      const described = describedIn(texts, words);
      const { sending: own } = labels;
      const { format, messages } = words;
      const { common } = messages;
      const periods = { ...common.spans.names, ...own.periods };

      const inputs = (
        form: Fields.Parts<typeof DispatchInput.Encoded>,
        recipients: ReadonlyArray<DispatchRecipient>,
        exports: ReadonlyArray<{ readonly id: ExportId; readonly name: string }>,
        server: SftpTarget | null,
      ) => {
        const fields = Fields.of(h, words, form);
        const { whole } = form;
        const { hour, period, rhythm } = whole.value;
        const chosen = fields.cell("reports");
        const isAboutDays =
          whole.value.invoices !== null || Array.some(chosen.value, (name) => described(name).span !== null);
        const next = Option.flatMap(
          Option.all([readTiming({ rhythm, hour }), Option.fromNullOr(clocksOf(visit.site.timeZone))]),
          ([timing, clocks]) => nextTime(timing, DateTime.setZone(words.openedAt, clocks)),
        );
        return fields.form(
          fields.group(
            chosen.path,
            { label: titles.Reports },
            h.div.class("stack stack-s").children(
              ...Array.map(areas, (area) => {
                const open = reportsIn(area, visit);
                // One whose plugin is off or gone is still there to be taken out.
                const names =
                  area === "plugins"
                    ? Array.union(
                        open,
                        Array.filter(chosen.value, (name) => !isOwn(name)),
                      )
                    : open;
                const count = Array.intersection(names, chosen.value).length;
                return (
                  Array.isReadonlyArrayNonEmpty(names) &&
                  Unfold(
                    h,
                    h.span(labels.areas[area], count > 0 && ` · ${format.number(count)}`),
                    ...Array.map(names, (name) => fields.member(chosen, name, { label: described(name).title })),
                  ).key(area)
                );
              }),
            ),
          ),
          Array.isReadonlyArrayNonEmpty(exports) &&
            fields.checks<string>(fields.cell("exports"), {
              label: titles.Exports,
              options: Array.map(exports, ({ id, name }) => ({ value: id, label: name })),
            }),
          // Which they are is said at the list of invoices. Here they can be taken out.
          known !== null &&
            known.invoices !== null &&
            fields.checkbox(
              {
                path: "invoices",
                value: whole.value.invoices !== null,
                set: (goesOut) => ({ ...whole.value, invoices: goesOut ? known.invoices : null }),
              },
              { label: `${titles.Invoices} · ${messages.document.invoiceFiles[known.invoices.format]}` },
            ),
          h.div.class("columns columns-s").children(
            fields.select(
              {
                path: "rhythm._tag",
                value: rhythm._tag,
                // Whoever has not chosen other days wants to read about those since the last time.
                set: (tag) => ({
                  ...whole.value,
                  rhythm: starts[tag],
                  period: period === periodOf(rhythm) ? periodOf(starts[tag]) : period,
                }),
              },
              {
                label: own.rhythm,
                options: Array.map(Struct.keys(starts), (value) => ({ value, label: own.rhythms[value] })),
              },
            ),
            rhythm._tag === "Weekly" &&
              fields.select(
                {
                  path: "rhythm.weekday",
                  value: `${rhythm.weekday}`,
                  set: (day) => ({ ...whole.value, rhythm: { _tag: "Weekly", weekday: Number(day) } }),
                },
                {
                  label: own.weekday,
                  options: Array.map(Array.range(1, 7), (value) => ({
                    value: `${value}`,
                    label: writtenIn(h.reads)({ _tag: "Weekday", value }),
                  })),
                },
              ),
            rhythm._tag === "Monthly" &&
              fields.integer(
                {
                  path: "rhythm.day",
                  value: rhythm.day,
                  set: (day) => ({ ...whole.value, rhythm: { _tag: "Monthly", day: day ?? noNumber } }),
                },
                { label: own.day, hint: own.dayHint },
              ),
            fields.select(
              { path: "hour", value: `${hour}`, set: (value) => ({ ...whole.value, hour: Number(value) }) },
              {
                label: own.hour,
                hint: visit.site.timeZone,
                options: Array.map(Array.range(0, 23), (value) => ({ value: `${value}`, label: format.hour(value) })),
              },
            ),
            // What is about the present is about no other days.
            isAboutDays &&
              fields.select(fields.cell("period"), {
                label: common.spans.label,
                options: Array.map(Period.literals, (value) => ({ value, label: periods[value] })),
              }),
          ),
          Array.isReadonlyArrayNonEmpty(chosen.value) &&
            fields.checkbox(fields.cell("withFiles"), { label: own.withFiles, hint: own.filesHint }),
          fields.checks<string>(fields.cell("colleagues"), {
            label: own.colleagues,
            options: Array.map(recipients, ({ id, name }) => ({ value: id, label: name })),
          }),
          fields.lines(fields.cell("addresses"), {
            label: own.addresses,
            hint: own.addressesHint(format.number(mostAddresses)),
          }),
          server !== null &&
            fields.checkbox(fields.cell("toServer"), { label: own.server.to(server.host), hint: own.server.hint }),
          h.div
            .attr("role", "status")
            .children(
              Facts(h, [
                [
                  own.next,
                  Option.match(next, { onNone: () => "–", onSome: (time) => Moment(h, words, DateTime.toUtc(time)) }),
                ],
              ]),
            ),
          fields.finish(common.save, back),
        );
      };

      return Loaded(
        h,
        words,
        AsyncResult.all({
          recipients: h.queries.recipients,
          exports: h.queries.exports,
          delivery: h.queries.delivery,
        }),
        ({ delivery: { server }, exports, recipients }) => {
          if (known === null) {
            // Most want to have it themselves.
            const me = Array.filter(recipients, ({ id }) => id === visit.session?.id);
            return AddForm(h, {
              props: {
                subject: null,
                initial: {
                  reports: h.props.reports,
                  exports: h.props.exports,
                  invoices: null,
                  rhythm: begun,
                  hour: 8,
                  period: periodOf(begun),
                  withFiles: true,
                  colleagues: Array.map(me, Struct.get("id")),
                  addresses: [],
                  toServer: false,
                },
              },
              onEmit: { Sent: () => Finished.Finished() },
              view: (form) => inputs(form, recipients, exports, server),
            });
          }
          // Who does not get it any more is still there to be taken out.
          const everyone = pipe(
            Array.unionWith(recipients, known.colleagues, (one, other) => one.id === other.id),
            Array.sortWith(({ name }) => name, Order.String),
          );
          return EditForm(h, {
            props: {
              subject: known.id,
              initial: filled({
                ...known,
                exports: Array.map(known.exports, Struct.get("id")),
                colleagues: Array.map(known.colleagues, Struct.get("id")),
              }),
            },
            onEmit: { Sent: () => Finished.Finished() },
            view: (form) => inputs(form, everyone, exports, server),
          });
        },
      );
    },
  })
  .pipe(
    Component.provide([
      ListRecipients.layer,
      ListExports.layer,
      GetDeliveryServer.layer,
      AddDispatch.layer,
      EditDispatch.layer,
    ]),
  );
