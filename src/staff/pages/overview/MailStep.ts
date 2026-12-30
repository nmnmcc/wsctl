/** The step that has mails sent: the account for it, a test before it is saved, and what the DNS has to say of it. */
import { Equal, Option, Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import { Loaded } from "#components/Loaded";
import { Head, Part } from "#components/Record";
import { Notice } from "#components/Show";
import { Words } from "#components/Words";
import { gathered } from "#domain/Completed";
import { SettingsTrial } from "#domain/Connections";
import { MailAccountId } from "#domain/Ids";
import { MailAccountEdit, MailAccountInput, MailWay, wantsConsent } from "#domain/MailAccounts";
import { Email } from "#domain/Text";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Steps } from "../setup/ConnectionParts.ts";
import { accountFields, AddForm, AddMailAccount, blankSender } from "../setup/MailAccountForm.ts";
import { GetMailSending, MailSending } from "../setup/MailSending.ts";
import { SenderRecords } from "../setup/SenderProofs.ts";

class TryMailAccount extends UiHttpApi.CommandService<TryMailAccount>()("staff/TryMailAccount", {
  ...commands,
  group: "setup",
  endpoint: "tryMailAccount",
  invalidates: () => [],
}) {}

const TryButton = Action.make("TryMailAccount", MailAccountInput, {
  command: TryMailAccount,
  args: (payload) => ({ payload }),
  needs: "all",
});

/** The account that the form holds, once nothing of it is missing. */
const read = Schema.decodeOption(gathered(MailAccountEdit, MailAccountInput));
const readAddress = Schema.decodeOption(Email);

/** What was tried, so that nobody takes it for a test of what the form has by now. */
const Tried = Schema.Struct({ account: MailAccountInput, result: SettingsTrial });

const Told = UiSchema.TaggedEnum({
  Did: {},
  /** Somebody has to let wsctl in at the provider of the account first. */
  Waits: { id: MailAccountId },
});
const Message = UiSchema.TaggedEnum({
  Did: {},
  Waits: { id: MailAccountId },
  Tried: Tried.fields,
});

/** From which address mails go out now, if they do. */
const senderOf = MailWay.match({
  Account: ({ address, service }) => ({ address: Option.some(address), service }),
  Relay: ({ address }) => ({ address: Option.fromNullOr(address), service: null }),
  Server: ({ from }) => ({ address: Option.some(from), service: null }),
  Nowhere: () => ({ address: Option.none(), service: null }),
});

export const MailStep = Html.component({
  name: "MailStep",
  model: Schema.Struct({ tried: Schema.NullOr(Tried) }),
  message: Message,
  events: Told,
  reads: { words: Words, texts: Texts, visit: Visit },
  slots: ["title", "steps"],
  queries: { sending: { query: GetMailSending, args: () => ({}) } },
})
  .make({
    init: () => ({ tried: null }),
    update: {
      Did: ($) => $.emit(Told.Did()),
      Waits: ($, { id }) => $.emit(Told.Waits({ id })),
      Tried: (_, { account, result }) => ({ tried: { account, result } }),
    },
    view: (h, { tried }) => {
      const { texts, visit, words } = h.reads;
      const { connections, health } = texts;
      const { mail: own } = health.first;
      const { common } = words.messages;
      const back = StaffRoute.FirstSteps.href();
      return Loaded(h, words, h.queries.sending, ({ way }) => {
        const sender = senderOf(way);
        if (way._tag !== "Nowhere") {
          return h.div
            .class("stack stack-l")
            .children(
              Head(h, { title: h.slots.title, actions: [LinkButton(h, { label: common.back, href: back })] }),
              h.div
                .class("stepwise")
                .children(
                  h.slots.steps,
                  h.div
                    .class("stack stack-l")
                    .children(MailSending(h, {}), Part(h, { title: own.dns }, SenderRecords(h, { props: sender }))),
                ),
            );
        }
        return AddForm(h, {
          props: { subject: null, initial: blankSender },
          onEmit: {
            Sent: ({ result, values }) =>
              wantsConsent(values.service._tag) ? Message.Waits({ id: result }) : Message.Did(),
          },
          view: (form) => {
            const fields = Fields.of(h, words, form, "pairs");
            const { service } = form.whole.value;
            const address = readAddress(form.whole.value.address);
            const wanted = Option.getOrNull(read(form.whole.value));
            const steps =
              tried !== null && wanted !== null && Equal.equals(tried.account, wanted) ? tried.result.steps : null;
            return fields.page(
              fields.head({ title: h.slots.title, label: common.save, back }),
              h.div.class("stepwise").children(
                h.slots.steps,
                h.div.class("form-pairs stack stack-l").children(
                  Notice(h, "warn", health.health.MailsOnlyLogged),
                  fields.group(
                    "account",
                    { label: own.sending },
                    ...accountFields(h, texts, form, fields, { onlySends: true, site: visit.site }),
                  ),
                  Part(
                    h,
                    {
                      title: own.connection,
                      more:
                        wanted !== null &&
                        !wantsConsent(service._tag) &&
                        TryButton(h, {
                          props: { subject: wanted, label: connections.test, look: "side" },
                          onEmit: { Done: ({ result }) => Message.Tried({ account: wanted, result }) },
                        }),
                    },
                    h.div
                      .attr("role", "status")
                      .children(
                        steps === null
                          ? h.p.class("faint").children(connections.untested)
                          : Steps(h, words, connections, steps),
                      ),
                  ),
                  Option.isSome(address) &&
                    Part(h, { title: own.dns }, SenderRecords(h, { props: { address, service: service._tag } })),
                ),
              ),
            );
          },
        });
      });
    },
  })
  .pipe(Component.provide([GetMailSending.layer, AddMailAccount.layer, TryMailAccount.layer]));
