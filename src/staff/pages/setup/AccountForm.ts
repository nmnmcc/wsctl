/** The form for the account of the operator at a module of a plugin: what it is told, and whether it is used. */
import { Array, Equal, Option, Predicate, Record, Redacted, Schema, Struct } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Copyable } from "#components/Copyable";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { BareNotice } from "#components/Show";
import { Unfold } from "#components/Unfold";
import { Words } from "#components/Words";
import { SettingsTrial } from "#domain/Connections";
import {
  AccountInput,
  AccountKind,
  blankSettings,
  GatewayView,
  ModuleName,
  ModuleSettings,
  ModuleView,
  notificationsPath,
  type Subscribing,
} from "#domain/Modules";
import { addressIn } from "#domain/Site";

import { commands } from "../../Client.ts";
import { brought, ModuleFields } from "../../ModuleFields.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Steps } from "./ConnectionParts.ts";

class SaveAccount extends UiHttpApi.CommandService<SaveAccount>()("staff/SaveAccount", {
  ...commands,
  group: "connections",
  endpoint: "saveAccount",
}) {}

/**
 * The form can hold the settings of any module. What is wrong with them is
 * said by the plugin that brings it, as only the server has its schema.
 */
const SettingsForm = Form.about("SettingsForm", Schema.Struct({ kind: AccountKind, name: ModuleName }), {
  input: AccountInput,
  command: SaveAccount,
  args: (payload, params) => ({ params, payload }),
  // Once they are stored, the secrets are not needed here any more.
  forget: (values) => ({ ...values, settings: Record.filter(values.settings, Predicate.not(Redacted.isRedacted)) }),
});

class TrySettings extends UiHttpApi.CommandService<TrySettings>()("staff/TrySettings", {
  ...commands,
  group: "connections",
  endpoint: "trySettings",
}) {}

const TryButton = Action.make(
  "TrySettings",
  Schema.Struct({ kind: AccountKind, name: ModuleName, settings: ModuleSettings }),
  { command: TrySettings, args: ({ settings, ...params }) => ({ params, payload: { settings } }) },
);

const Saved = UiSchema.TaggedEnum({ Saved: {} });
/** What was tried, so that nobody takes it for a test of what the form has by now. */
const Tried = Schema.Struct({ settings: ModuleSettings, result: SettingsTrial });
const Message = UiSchema.TaggedEnum({ Saved: {}, Tried: Tried.fields });

const readSettings = Schema.decodeOption(ModuleSettings);

export const AccountForm = Html.component({
  name: "AccountForm",
  props: Schema.Struct({
    kind: AccountKind,
    account: ModuleView,
    /** What a payment provider sends notices about, if it does. */
    notifications: GatewayView.fields.notifications,
    /** Where the page is without this form. */
    back: Schema.String,
  }),
  model: Schema.Struct({ tried: Schema.NullOr(Tried) }),
  message: Message,
  events: Saved,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => ({ tried: null }),
    update: {
      Saved: ($) => $.emit(Saved.Saved()),
      Tried: (_, tried) => ({ tried: Struct.pick(tried, ["result", "settings"]) }),
    },
    view: (h, { tried }) => {
      const { texts, visit, words } = h.reads;
      const { account, back, kind, notifications } = h.props;
      const { label, name } = account;
      const own = texts.setup.modules;
      const { connections } = texts;
      const inputs = brought(words, account.fields);

      // A provider that sends all of its events has none to choose.
      const told = ({ before, events, isArranged }: Subscribing) => {
        const provider = words.translate(label);
        const byHand = [
          h.p(own.address(provider)),
          h.p(Copyable(h, { key: "address", props: { text: addressIn(visit.site, notificationsPath(name)) } })),
          Array.isReadonlyArrayNonEmpty(events) && h.p(own.events),
          Array.isReadonlyArrayNonEmpty(events) &&
            h.ul(
              ...Array.map(events, (event) =>
                h.li.key(event).children(Copyable(h, { key: event, props: { text: event } })),
              ),
            ),
        ] as const;
        // What is there already stays, also where a form shows nothing of it.
        const isThere = Array.contains(account.secrets, before) || (account.settings?.[before] ?? "") !== "";
        return BareNotice(h, "info")
          .class("stack")
          .children(
            h.p(h.strong(own.notifications)),
            ...(isArranged && !isThere ? [h.p(own.arranged(provider)), Unfold(h, own.byHand, ...byHand)] : byHand),
          );
      };

      const found = (steps: SettingsTrial["steps"]) =>
        h.section
          .class("stack")
          .children(
            h.h3(connections.test),
            Array.isReadonlyArrayEmpty(steps)
              ? h.p.class("faint").children(connections.untried(words.translate(label)))
              : Steps(h, words, connections, steps),
          );

      return h.div.children(
        SettingsForm(h, {
          props: {
            subject: { kind, name },
            // Whoever fills it in for the first time wants to use it.
            initial: {
              enabled: account.settings === null || account.enabled,
              settings: account.settings ?? blankSettings(inputs),
            },
          },
          onEmit: { Sent: () => Message.Saved() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { settings } = form.whole.value;
            const wanted = Option.getOrNull(readSettings(settings));
            const isShown = tried !== null && wanted !== null && Equal.equals(tried.settings, wanted);
            const steps = isShown ? tried.result.steps : null;
            // What is stored was entered for the server that stood there, so another one needs its own.
            const isElsewhere = Array.some(
              inputs,
              ({ input, name: setting }) =>
                input._tag === "Address" && settings[setting] !== account.settings?.[setting],
            );
            return fields.form(
              ModuleFields(h, fields, fields.cell("settings"), {
                inputs,
                stored: isElsewhere ? [] : account.secrets,
                before:
                  notifications === null ? undefined : { setting: notifications.before, view: told(notifications) },
              }),
              fields.checkbox(fields.cell("enabled"), { label: own.use[kind] }),
              h.div.attr("role", "status").children(steps === null ? null : found(steps)),
              fields.finish(
                words.messages.common.save,
                back,
                undefined,
                !account.isMute &&
                  wanted !== null &&
                  TryButton(h, {
                    props: { subject: { kind, name, settings: wanted }, label: connections.test },
                    onEmit: { Done: ({ result }) => Message.Tried({ result, settings: wanted }) },
                  }),
              ),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide([SaveAccount.layer, TrySettings.layer]));
