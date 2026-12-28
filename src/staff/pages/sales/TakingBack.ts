/** How staff take back what was to become of a service: that it changes, or that it ends. */
import { Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { ServiceKeeping } from "#domain/Services";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { mailTo } from "./EndingService.ts";
import { GetCourse, GetService } from "./GetService.ts";

class WithdrawChange extends UiHttpApi.CommandService<WithdrawChange>()("staff/WithdrawChange", {
  ...commands,
  group: "staffServices",
  endpoint: "withdrawChange",
}) {}
class KeepService extends UiHttpApi.CommandService<KeepService>()("staff/KeepService", {
  ...commands,
  group: "staffServices",
  endpoint: "dismissCancellation",
}) {}

/** The service keeps the plan that it has. */
export const KeepButton = Action.make("KeepPlanButton", ServiceId, {
  command: WithdrawChange,
  args: (id) => ({ params: { id } }),
}).pipe(Component.provide(WithdrawChange.layer));

const KeepForm = Form.about("KeepServiceForm", ServiceId, {
  input: ServiceKeeping,
  command: KeepService,
  args: (payload, id) => ({ params: { id }, payload }),
});

const Message = UiSchema.TaggedEnum({ Kept: {} });
const Events = UiSchema.TaggedEnum({ Finished: {} });

/** The service goes on that was to end. Whoever has not heard of the end needs not hear that it does not come. */
export const KeepingService = Html.component({
  name: "KeepingService",
  props: Schema.Struct({ id: ServiceId, back: Schema.String }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
  queries: {
    service: { query: GetService, args: ({ props: { id } }) => ({ params: { id } }) },
    course: { query: GetCourse, args: ({ props: { id } }) => ({ params: { id } }) },
  },
})
  .make({
    init: () => null,
    update: { Kept: ($) => $.emit(Events.Finished()) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { service: own } = texts.sales;
      const { back, id } = h.props;
      const known = AsyncResult.all({ course: h.queries.course, service: h.queries.service });
      return Loaded(h, words, known, ({ course: { readers }, service: { cancellation } }) =>
        KeepForm(h, {
          props: { subject: id, initial: { isMailed: cancellation?.isMailed ?? false } },
          onEmit: { Sent: () => Message.Kept() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.checkbox(fields.cell("isMailed"), { label: texts.billing.refunding.notify }),
              Effects(h, words, [
                { icon: "renew", name: own.dismissConsequence },
                ...(form.whole.value.isMailed
                  ? [mailTo(words, texts.frame.consequences.mails, readers === null ? [] : [readers.owner])]
                  : []),
              ]),
              fields.finish(own.dismiss, back),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide([GetService.layer, GetCourse.layer, KeepService.layer]));
