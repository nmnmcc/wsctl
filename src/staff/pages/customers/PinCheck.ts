/**
 * Tells whether somebody on the telephone is the person that they say they are: they know the PIN of that person, or a
 * code that a mail brings there while they speak.
 */
import { Redacted, Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Notice, Recent } from "#components/Show";
import { Words } from "#components/Words";
import { UserId } from "#domain/Ids";
import { HeardPin, PinVerdict } from "#domain/Users";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class ComparePin extends UiHttpApi.CommandService<ComparePin>()("staff/ComparePin", {
  ...commands,
  group: "users",
  endpoint: "comparePhonePin",
}) {}
class SendCode extends UiHttpApi.CommandService<SendCode>()("staff/SendPhoneCode", {
  ...commands,
  group: "users",
  endpoint: "sendPhoneCode",
}) {}

const PinForm = Form.about("PinForm", UserId, {
  input: HeardPin,
  command: ComparePin,
  needs: "customers.access",
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
  isFleeting: true,
});
const CodeButton = Action.make("PhoneCodeButton", UserId, {
  command: SendCode,
  needs: "customers.access",
  args: (id) => ({ params: { id } }),
});

const Message = UiSchema.TaggedEnum({ Compared: PinVerdict.fields });

export const PinCheck = Html.component({
  name: "PinCheck",
  props: Schema.Struct({ userId: UserId }),
  model: Schema.Struct({ verdict: Schema.NullOr(PinVerdict) }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => ({ verdict: null }),
    update: { Compared: (_, { at, shown }) => ({ verdict: { at, shown } }) },
    view: (h, { verdict }) => {
      const { texts, visit, words } = h.reads;
      const { pin: own } = texts.customers.people;
      const { phonePin: hasPins } = visit.site;
      const { userId } = h.props;
      return h.div.class("stack").children(
        PinForm(h, {
          // What came out stands below, and nothing is saved.
          props: { success: null, subject: userId, initial: { pin: Redacted.make("") } },
          onEmit: { Sent: ({ result }) => Message.Compared(result) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              fields.password(fields.cell("pin"), { label: hasPins ? own.heard : own.heardCode, autocomplete: "off" }),
              h.div
                .class("row")
                .children(
                  fields.submit(own.compare, "side"),
                  CodeButton(h, { props: { subject: userId, label: own.sendCode, success: own.codeSent } }),
                ),
            );
          },
        }),
        verdict !== null &&
          Notice(
            h,
            verdict.shown === null ? "bad" : "good",
            h.div
              .class("row")
              .children(
                verdict.shown === null
                  ? hasPins
                    ? own.wrong
                    : own.wrongCode
                  : { pin: own.right, code: own.codeRight }[verdict.shown],
                h.span.class("faint small").children(Recent(h, words, verdict.at)),
              ),
          ).attr("role", "status"),
      );
    },
  })
  .pipe(Component.provide([ComparePin.layer, SendCode.layer]));
