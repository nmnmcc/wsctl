/** Whether a service that is late is suspended by itself, and until when staff spare it. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Part } from "#components/Record";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { Leniency, StaffServiceView } from "#domain/Services";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class SpareService extends UiHttpApi.CommandService<SpareService>()("staff/SpareService", {
  ...commands,
  group: "staffServices",
  endpoint: "spare",
}) {}

const LeniencyForm = Form.about("LeniencyForm", ServiceId, {
  input: Leniency,
  command: SpareService,
  args: (payload, id) => ({ params: { id }, payload }),
});
const filled = Form.filled(Leniency);

/** Whether it is suspended by itself, and until when it is not. What is changed here is saved here. */
export const ServiceLeniency = Html.component({
  name: "ServiceLeniency",
  props: Schema.Struct({ service: StaffServiceView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const own = texts.sales.service;
      const { id, overdueExempt, remindsWhileSpared, spareUntil } = h.props.service;
      const initial = filled({ overdueExempt, remindsWhileSpared, spareUntil });
      return Part(
        h,
        { title: texts.billing.overdue },
        LeniencyForm(h, {
          key: Array.join([`${overdueExempt}`, `${remindsWhileSpared}`, `${spareUntil}`], " "),
          props: { subject: id, initial },
          view: (form) => {
            const fields = Fields.of(h, words, form, "rows");
            const exempt = fields.cell("overdueExempt");
            return fields.sections(
              fields.checkbox(
                { ...exempt, value: !exempt.value, set: (suspends) => exempt.set(!suspends) },
                { label: own.suspendsByItself },
              ),
              !exempt.value && fields.optionalDay(fields.cell("spareUntil"), { label: own.spareUntil }),
              !exempt.value && fields.checkbox(fields.cell("remindsWhileSpared"), { label: own.remindsMeanwhile }),
              form.unsaved > 0 && fields.save(),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide(SpareService.layer));
