/** What is to happen to a ticket later, and what has come of it. */
import { Array, DateTime, Option, Schema, Struct } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Rights } from "#components/Rights";
import { Status, Moment, type Mood } from "#components/Show";
import { Words } from "#components/Words";
import { noAction, noTelling, TicketPlanInput, TicketPlanView } from "#domain/Automation";
import { TicketId, TicketPlanId } from "#domain/Ids";
import { StaffTicketView } from "#domain/Support";
import { PlanConditions } from "#domain/TicketConditions";
import type { PlanState } from "#domain/Vocabulary";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { TroubleText } from "../logs/TroubleText.ts";
import { Deed, DeedRows, Doings, rowsRight } from "./Actions.ts";
import {
  ConditionLines,
  ConditionPart,
  offeredTo,
  offerings,
  offeringsLayer,
  ofPlans,
  planConditionOf,
  PlanRow,
  planRowOf,
} from "./Conditions.ts";

class PlanTicket extends UiHttpApi.CommandService<PlanTicket>()("staff/PlanTicket", {
  ...commands,
  group: "staffTickets",
  endpoint: "plan",
}) {}
class DropPlan extends UiHttpApi.CommandService<DropPlan>()("staff/DropPlan", {
  ...commands,
  group: "staffTickets",
  endpoint: "dropPlan",
}) {}

/** What is planned as a form holds it: times as one says them, and a row for each thing that is done. */
const PlanValues = Schema.Struct({
  ...TicketPlanInput.fields,
  conditions: Schema.Struct({
    ...PlanConditions.fields,
    of: Schema.Array(PlanRow).check(Schema.isMaxLength(20)),
  }),
  shown: Schema.Array(Deed),
}).check(...rowsRight);

const PlanForm = Form.about("PlanForm", TicketId, {
  input: PlanValues,
  command: PlanTicket,
  args: ({ conditions: { needs, of }, does, dueAt, skipsRestDays, tells }, id) => ({
    params: { id },
    payload: { dueAt, skipsRestDays, conditions: { needs, of: Array.map(of, planConditionOf) }, does, tells },
  }),
});

const DropButton = Action.make("DropButton", Schema.Struct({ id: TicketId, planId: TicketPlanId }), {
  command: DropPlan,
  args: (params) => ({ params }),
});

const moods: Readonly<Record<PlanState, Mood>> = {
  planned: "warn",
  done: "good",
  dropped: "quiet",
  unmet: "quiet",
  failed: "bad",
};

export const Plans = Html.component({
  name: "Plans",
  props: Schema.Struct({
    ticketId: TicketId,
    plans: Schema.Array(TicketPlanView),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, rights: Rights, visit: Visit },
  queries: offerings,
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { rights, texts, visit, words } = h.reads;
      const { vocabulary } = words.messages;
      const { plans: own } = texts.support;
      const { plans, ticketId } = h.props;

      return Part(
        h,
        {
          title: own.title,
          more:
            rights.may() &&
            h.a
              .attr("href", StaffRoute.Ticket.href({ params: { id: ticketId }, search: { form: "plan" } }))
              .children(own.add),
        },
        Array.isReadonlyArrayEmpty(plans)
          ? h.p.class("faint").children(words.messages.common.nothing)
          : Loaded(h, words, offeredTo(visit, h.queries), (offered) =>
              h.div.class("stack").children(
                ...Array.map(plans, (plan) =>
                  h.div.key(plan.id).children(
                    h.div
                      .class("row-apart")
                      .children(
                        Moment(h, words, plan.dueAt),
                        Status(h, moods[plan.state], vocabulary.planState[plan.state]),
                      ),
                    Doings(h, h.reads, plan, offered),
                    Array.isReadonlyArrayNonEmpty(plan.conditions.of) && [
                      h.div.class("faint small").children(texts.support.rules.when),
                      ConditionLines(
                        h,
                        h.reads,
                        { needs: plan.conditions.needs, of: Array.map(plan.conditions.of, planRowOf) },
                        ofPlans,
                        offered,
                      ),
                    ],
                    plan.planner !== null && h.div.class("faint small").children(own.by(plan.planner)),
                    plan.trouble !== null &&
                      h.div
                        .class("small")
                        .children(plan.state === "planned" && own.again, TroubleText(h, h.reads, plan.trouble)),
                    plan.state === "planned" &&
                      DropButton(h, {
                        key: plan.id,
                        props: {
                          subject: { id: ticketId, planId: plan.id },
                          label: own.drop,
                          look: "text",
                          object: words.format.instant(plan.dueAt),
                        },
                      }),
                  ),
                ),
              ),
            ),
      );
    },
  })
  .pipe(Component.provide([DropPlan.layer, offeringsLayer]));

/** In some days, when people begin to work. */
const soon = (here: DateTime.Zoned): DateTime.Utc =>
  DateTime.toUtc(DateTime.setParts(DateTime.add(here, { days: 3 }), { hour: 9, minute: 0, second: 0, millisecond: 0 }));

const Message = UiSchema.TaggedEnum({ Sent: {} });
const Events = UiSchema.TaggedEnum({ Planned: {} });

/** The form by which something is planned. */
export const Planning = Html.component({
  name: "Planning",
  props: Schema.Struct({ ticket: StaffTicketView }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: offerings,
})
  .make({
    init: () => null,
    update: { Sent: ($) => $.emit(Events.Planned()) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format } = words;
      const { actions, plans: own, rules } = texts.support;
      const { copies, departmentId, id, requester } = h.props.ticket;
      const { email } = requester._tag === "Customer" ? (requester.contact ?? requester) : requester;
      return Loaded(h, words, offeredTo(visit, h.queries), (offered) =>
        PlanForm(h, {
          props: {
            subject: id,
            initial: {
              dueAt: soon(format.here(words.openedAt)),
              skipsRestDays: true,
              conditions: { needs: "all", of: [{ _tag: "Replied", isNot: true }] },
              does: noAction,
              tells: noTelling,
              shown: [],
            },
          },
          onEmit: { Sent: () => Message.Sent() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { does, shown } = form.whole.value;
            const canned = Array.findFirst(offered.canned, (reply) => reply.id === does.cannedId);
            return fields.form(
              fields.moment(fields.cell("dueAt"), { label: own.due }),
              ConditionPart(h, h.reads, form, offered, ofPlans, fields.cell("conditions"), ofPlans.begun.Replied),
              h.section.class("rule-part").children(
                Part(
                  h,
                  { title: rules.does },
                  h.div.class("unlabelled").children(
                    DeedRows(h, h.reads, form, offered, departmentId, (doing) => ({
                      ...form.whole.value,
                      ...doing,
                    })),
                  ),
                ),
              ),
              fields.checkbox(fields.cell("skipsRestDays"), { label: own.skipsRestDays }),
              // Both go out as one message.
              (Array.contains(shown, "cannedId") || Array.contains(shown, "answer")) &&
                Effects(h, words, [
                  {
                    icon: "mail",
                    name: Option.match(canned, { onNone: () => actions.answer, onSome: Struct.get("name") }),
                    end: format.list(Array.dedupe([email, ...copies])),
                  },
                ]),
              fields.finish(own.save, StaffRoute.Ticket.href({ params: { id } })),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide([PlanTicket.layer, offeringsLayer]));
