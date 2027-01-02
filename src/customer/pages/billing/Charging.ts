/** How the invoices of the account are paid by themselves, which its customer decides. */
import { Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import * as Toggle from "#components/Toggle";
import { Words } from "#components/Words";
import { Charging, OwnCharging } from "#domain/Payments";

import { commands, queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

export class GetCharging extends UiHttpApi.QueryService<GetCharging>()("customer/GetCharging", {
  ...queries,
  group: "billing",
  endpoint: "charging",
}) {}
class ChooseCharging extends UiHttpApi.CommandService<ChooseCharging>()("customer/ChooseCharging", {
  ...commands,
  group: "billing",
  endpoint: "chooseCharging",
}) {}

/** The switch that has credit pay new invoices, on its own. */
const CreditToggle = Toggle.make("CreditToggle", Charging, (charging, usesCredit) =>
  ChooseCharging.make({ payload: { ...charging, usesCredit } }),
).pipe(Component.provide(ChooseCharging.layer));

export const CreditSwitch = Html.component({
  name: "CreditSwitch",
  props: OwnCharging,
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { credit: own } = h.reads.texts.billing;
    return CreditToggle(h, {
      props: {
        subject: h.props,
        id: "automatic-credit",
        isOn: h.props.usesCredit,
        isOff: false,
        label: h.reads.words.messages.common.charging.usesCredit,
        isBare: true,
        told: { on: own.turnedOn, off: own.turnedOff },
      },
    });
  },
});

const ChargingForm = Form.about("ChargingForm", Schema.Null, {
  input: Charging,
  command: ChooseCharging,
  args: (payload) => ({ payload }),
});
const filled = Form.filled(Charging);

export const ChargingRules = Html.component({
  name: "ChargingRules",
  props: Schema.Struct({
    ...OwnCharging.fields,
    /** Whether anything is there that can be charged, or can be added. */
    isCharged: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { words } = h.reads;
      const { charging: own, saved } = words.messages.common;
      const { currency, isByHand, isCharged } = h.props;
      return ChargingForm(h, {
        props: {
          subject: null,
          initial: filled(Struct.omit(h.props, ["currency", "isByHand", "isCharged"])),
          success: saved,
        },
        view: (form) => {
          const fields = Fields.of(h, words, form, "rows");
          return fields.sheet(
            fields.group(
              "charging",
              { label: own.title },
              ...(isByHand
                ? [h.p.children(own.byHand)]
                : !isCharged
                  ? []
                  : [
                      fields.checkbox(fields.cell("isAutomatic"), { label: own.automatic }),
                      fields.optionalInteger(fields.cell("noticeDays"), {
                        label: own.notice,
                        unit: own.days,
                        none: own.none,
                      }),
                      fields.optionalInteger(fields.cell("day"), { label: own.day, none: own.whenDue }),
                      fields.optionalAmount(fields.cell("limit"), currency, { label: own.limit, none: own.none }),
                      fields.checkbox(fields.cell("chargesNext"), { label: own.next }),
                    ]),
              fields.checkbox(fields.cell("usesCredit"), { label: own.usesCredit }),
            ),
            fields.save("side"),
          );
        },
      });
    },
  })
  .pipe(Component.provide(ChooseCharging.layer));
