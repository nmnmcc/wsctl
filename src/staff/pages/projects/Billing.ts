/** Bills the time of a project: some of its entries, or all that can be billed. */
import { Array, Schema, Struct } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Form from "#components/Form";
import { Close } from "#components/Front";
import { Chosen, Worked } from "#components/Several";
import { Words } from "#components/Words";
import { ProjectId, TimeEntryId } from "#domain/Ids";
import { noNumber } from "#domain/Problem";
import { ProjectView, TimeBilling } from "#domain/Projects";

import { commands } from "../../Client.ts";
import { CustomerFront } from "../../CustomerBar.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { BillFields } from "./BillFields.ts";
import { billableIn } from "./Sums.ts";

class BillTime extends UiHttpApi.CommandService<BillTime>()("staff/BillTime", {
  ...commands,
  group: "projects",
  endpoint: "bill",
}) {}

const BillForm = Form.about("BillTimeForm", ProjectId, {
  input: TimeBilling,
  command: BillTime,
  args: (payload, id) => ({ params: { id }, payload }),
  needs: "projects.bill",
});

const Message = UiSchema.TaggedEnum({ Sent: {} });
const Events = UiSchema.TaggedEnum({ Finished: {} });

export const Billing = Html.component({
  name: "Billing",
  props: Schema.Struct({
    project: ProjectView,
    /** The entries that it is about, or none if somebody has chosen none. */
    only: Schema.Array(TimeEntryId),
    /** Where whoever bills nothing goes. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: { Sent: ($) => $.emit(Events.Finished()) },
    view: (h) => {
      const { back, only, project } = h.props;
      const { billing, id, time } = project;
      if (billing === null) return h.div();
      const shown = Array.isReadonlyArrayEmpty(only)
        ? project
        : { ...project, time: Array.filter(time, (entry) => Array.contains(only, entry.id)) };
      return BillForm(h, {
        props: {
          subject: id,
          success: h.reads.texts.projects.forms.billed,
          initial: {
            entries: Array.map(Array.flatten(billableIn(shown)), (entry) => entry.id),
            rate: billing.rate ?? noNumber,
            taxable: true,
            taxClassId: null,
            invoicing: "next",
          },
        },
        onEmit: { Sent: () => Message.Sent() },
        view: (form) => BillFields(h, h.reads, form, shown, billing, back),
      });
    },
  })
  .pipe(Component.provide(BillTime.layer));

/** The same in front of the entries of a project, for those that are ticked. */
export const BillingTicked = Html.component({
  name: "BillingTicked",
  props: Schema.Struct({ project: ProjectView, route: StaffRoute.subset(["ProjectTime"]) }),
  model: Schema.Null,
  message: UiSchema.TaggedEnum({ Billed: {} }),
  reads: { chosen: Chosen, texts: Texts },
})
  .make({
    init: () => null,
    update: {
      Billed: ($) => $.run(Close.make({ name: "form" }).pipe(Command.asNoop)).send(Chosen, Worked({ refused: [] })),
    },
    view: (h) => {
      const { chosen, texts } = h.reads;
      const { project, route } = h.props;
      const { params, search } = route;
      const { customer, time } = project;
      return CustomerFront(h, customer?.id ?? null, {
        props: { name: "form", title: search.form === undefined ? null : texts.projects.project.forms.bill },
        slots: {
          form:
            search.form === undefined
              ? null
              : Billing(h, {
                  props: {
                    project,
                    only: Array.flatMap(time, ({ id }) => (Array.contains(chosen ?? [], id) ? [id] : [])),
                    back: StaffRoute.ProjectTime.href({ params, search: Struct.omit(search, ["form"]) }),
                  },
                  onEmit: { Finished: () => ({ _tag: "Billed" }) },
                }),
        },
      });
    },
  })
  .pipe(Component.provide(Close.layer));
