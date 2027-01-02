/** The form with which staff leave unpaid invoices alone: until when, why, and what comes of it. */
import { Array, Option, Schema, Struct } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Words } from "#components/Words";
import { addDays, max } from "#domain/CalendarDate";
import { Holding, RespiteKind } from "#domain/Hold";
import { InvoiceId } from "#domain/Ids";
import { StaffInvoiceEntry, usualDays } from "#domain/Invoices";
import { Refusals } from "#domain/Several";
import { Email } from "#domain/Text";

import { commands, queries } from "../../Client.ts";
import { Consequences } from "../../Consequences.ts";
import { RecordField, recordQueries } from "../../RecordField.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class Hold extends UiHttpApi.CommandService<Hold>()("staff/Hold", {
  ...commands,
  group: "staffBilling",
  endpoint: "hold",
}) {}
class ForeseeHold extends UiHttpApi.QueryService<ForeseeHold>()("staff/ForeseeHold", {
  ...queries,
  group: "staffBilling",
  endpoint: "foreseeHold",
}) {}

const Asked = Schema.Struct({ invoices: Schema.Array(InvoiceId), ...Holding.fields });

const HoldForm = Form.about("HoldForm", Schema.Array(InvoiceId), {
  input: Holding,
  command: Hold,
  args: (holding, invoices) => ({ payload: { invoices, ...holding } }),
});

const Effects = Html.component({
  name: "HoldEffects",
  props: Schema.Struct({
    asked: Schema.NullOr(Asked),
    /** To whom the mail goes, if all of it is for one customer. */
    email: Schema.NullOr(Email),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    found: {
      query: ForeseeHold,
      // The effects are the same whatever the note says, and who gets the mail is known if there is one customer.
      args: ({ props: { asked, email } }) =>
        asked === null
          ? undefined
          : { payload: { ...asked, note: "", ticketId: null, notify: asked.notify && email === null } },
      debounce: "400 millis",
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { texts, words } = h.reads;
    const { asked, email } = h.props;
    const isMailed = asked?.notify === true && email !== null;
    return h.div
      .attr("role", "status")
      .children(
        Consequences(
          h,
          words,
          texts,
          h.queries.found,
          isMailed ? [{ icon: "mail", name: texts.templates.title.InvoiceHeld, end: email }] : [],
        ),
      );
  },
});

/** What the form has to know of each invoice. */
const Held = Schema.Struct(Struct.pick(StaffInvoiceEntry.fields, ["customer", "dueOn", "id"]));

const read = Schema.decodeOption(Holding);
type Written = typeof Holding.Encoded;

const Refused = { refused: Refusals(Schema.String) };
const Message = UiSchema.TaggedEnum({ Sent: Refused });

export const HoldingForm = Html.component({
  name: "Holding",
  props: Schema.Struct({
    chosen: Schema.NonEmptyArray(Held),
    /** The address of their customer, if they are all of one. */
    email: Schema.NullOr(Email),
    back: Schema.String,
    /** Whether nothing else is asked for than another day until which they are to be paid. */
    isDeferral: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Null,
  message: Message,
  events: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: ($, sent) => $.set(null).emit(sent),
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { today } = words;
      const { respite: kinds } = words.messages.vocabulary;
      const { holding: own, money } = texts.billing;
      const { back, chosen, email, isDeferral = false } = h.props;
      const invoices = Array.map(chosen, Struct.get("id"));
      const areOfOne = Array.every(chosen, ({ customer }) => customer.id === chosen[0].customer.id);
      const dueOn = Array.reduce(chosen, today, (last, invoice) => max(last, invoice.dueOn));
      /** What each kind begins with. */
      const usual = {
        Later: (): Written["respite"] => ({ _tag: "Later", until: addDays(dueOn, usualDays) }),
        Payment: (): Written["respite"] => ({ _tag: "Payment", until: addDays(today, visit.paymentWaitDays) }),
        Collections: (): Written["respite"] => ({ _tag: "Collections" }),
      };
      return HoldForm(h, {
        props: {
          subject: invoices,
          initial: { respite: usual.Later(), ticketId: null, note: "", notify: true },
          success: null,
        },
        onEmit: { Sent: ({ result }) => Message.Sent({ refused: result }) },
        view: (within) => {
          const fields = Fields.of(h, words, within);
          const respite = fields.cell("respite");
          const ticketId = fields.cell("ticketId");
          const { value: written } = respite;
          const draft = Option.getOrNull(read(within.whole.value));
          return fields.form(
            !isDeferral &&
              fields.segments(
                { path: `${respite.path}._tag`, value: written._tag, set: (next) => respite.set(usual[next]()) },
                {
                  label: own.kind,
                  hint: own.hint[written._tag],
                  options: Array.map(RespiteKind.literals, (each) => ({ value: each, label: kinds[each] })),
                },
              ),
            h.div.class("columns").children(
              written._tag !== "Collections" &&
                fields.day(
                  {
                    path: `${respite.path}.until`,
                    value: written.until,
                    set: (until) => respite.set({ ...written, until }),
                  },
                  { label: own.until[written._tag], ...(isDeferral ? { hint: own.hint.Later } : {}) },
                ),
              // A ticket is of one customer.
              areOfOne &&
                visit.sees("Ticket") &&
                RecordField(
                  h,
                  { texts, words },
                  within,
                  {
                    path: ticketId.path,
                    value: ticketId.value === null ? null : { _tag: "Ticket", id: ticketId.value },
                    set: (found) => ticketId.set(found?._tag === "Ticket" ? found.id : null),
                  },
                  { label: texts.titles.Ticket, only: ["Ticket"] },
                ),
            ),
            fields.area(fields.cell("note"), { label: own.note, rows: 2 }),
            fields.checkbox(fields.cell("notify"), { label: email === null ? own.notify : money.mailTo(email) }),
            Effects(h, { props: { asked: draft === null ? null : { invoices, ...draft }, email } }),
            fields.finish(isDeferral ? own.defer : own.title, back),
          );
        },
      });
    },
  })
  .pipe(Component.provide([Hold.layer, ForeseeHold.layer, recordQueries]));
