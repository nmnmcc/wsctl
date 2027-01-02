/** The step that lets customers pay: all ways that wsctl knows, and below them what it has to know of those that are on. */
import { Array, Equal, Option, Order, Predicate, Record, Redacted, Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { BareSwitch } from "#components/Control";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { brought, ModuleFields } from "#components/ModuleFields";
import { Status } from "#components/Show";
import { Rows } from "#components/Table";
import { Words } from "#components/Words";
import { blankSettings, GatewayAccounts, type GatewayView } from "#domain/Modules";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Notifying } from "../setup/Notifying.ts";
import { ListGateways } from "../setup/Parts.ts";

class SaveGateways extends UiHttpApi.CommandService<SaveGateways>()("staff/SaveGateways", {
  ...commands,
  group: "setup",
  endpoint: "saveGateways",
}) {}

const Accounts = Schema.Struct({ accounts: GatewayAccounts });
const encode = Form.filled(Accounts);

const GatewaysForm = Form.about("GatewaysForm", Schema.Null, {
  input: Accounts,
  command: SaveGateways,
  // The others stay as they are, and nobody tries them again.
  args: ({ accounts }, _, known) => {
    const written = encode({ accounts });
    return {
      payload: Record.filter(accounts, (_account, name) => !Equal.equals(written.accounts[name], known.accounts[name])),
    };
  },
  // Once they are stored, the secrets are not needed here any more.
  forget: ({ accounts }) => ({
    accounts: Record.map(accounts, (account) => ({
      ...account,
      settings: Record.filter(account.settings, Predicate.not(Redacted.isRedacted)),
    })),
  }),
});

/** Whether somebody needs an account elsewhere before customers can pay in this way. */
const needsSecret = ({ fields }: GatewayView): boolean => Array.some(fields, ({ input }) => input._tag === "Secret");

const Did = UiSchema.TaggedEnum({ Did: {} });

export const PaymentStep = Html.component({
  name: "PaymentStep",
  model: Schema.Null,
  message: Did,
  events: Did,
  reads: { words: Words, texts: Texts, visit: Visit },
  slots: ["title", "steps"],
  queries: { gateways: { query: ListGateways, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($, message) => $.emit(message),
    view: (h) => {
      const { texts, words } = h.reads;
      const { health, setup } = texts;
      const { payment: own } = health.first;
      const { common } = words.messages;
      return Loaded(h, words, h.queries.gateways, (known) => {
        // What works at once comes first, and what is there before it.
        const gateways = Array.sort(
          known,
          Order.combine(
            Order.mapInput(Order.Boolean, ({ enabled }: GatewayView) => !enabled),
            Order.mapInput(Order.Boolean, needsSecret),
          ),
        );
        return GatewaysForm(h, {
          props: {
            subject: null,
            initial: {
              accounts: Record.fromIterableWith(gateways, ({ enabled, fields, name, settings }) => [
                name,
                { enabled, settings: settings ?? blankSettings(fields) },
              ]),
            },
          },
          onEmit: { Sent: () => Did.Did() },
          view: (form) => {
            const fields = Fields.of(h, words, form, "pairs");
            const accounts = fields.cell("accounts");
            const rows = Array.flatMap(gateways, (gateway) =>
              Option.match(Form.entryOf(accounts, gateway.name), {
                onNone: () => [],
                onSome: (account) => [{ gateway, account, isOn: Form.at(account, "enabled") }],
              }),
            );
            return fields.page(
              fields.head({ title: h.slots.title, label: common.save, back: StaffRoute.FirstSteps.href() }),
              h.div.class("stepwise").children(
                h.slots.steps,
                h.div.class("form-pairs stack stack-l").children(
                  Array.isReadonlyArrayNonEmpty(rows) &&
                    Rows(h, words, {
                      rows,
                      key: ({ gateway }) => gateway.name,
                      columns: [
                        { name: health.first.step.payment, cell: ({ gateway }) => words.translate(gateway.label) },
                        { name: own.kind, room: 14, cell: ({ gateway }) => words.translate(gateway.about) },
                        {
                          name: own.automatic,
                          isShort: true,
                          cell: ({ gateway: { charges } }) => (charges ? own.charges : own.never),
                        },
                        {
                          name: setup.state,
                          isShort: true,
                          cell: ({ gateway: { enabled, isTest } }) =>
                            enabled
                              ? isTest === true
                                ? Status(h, "warn", health.first.test)
                                : Status(h, "good", setup.modules.inUse)
                              : setup.isOff,
                        },
                        {
                          name: own.on,
                          isShort: true,
                          isBeside: true,
                          cell: ({ gateway, isOn: { path, set, value } }) =>
                            form.control(h, path, (within, tell) =>
                              BareSwitch(within, {
                                label: common.about(own.on, words.translate(gateway.label)),
                                name: path,
                                isChecked: value,
                                isOff: !fields.maySend,
                                onToggle: (isOn) => tell(set(isOn)),
                              }),
                            ),
                        },
                      ],
                    }),
                  ...Array.map(
                    Array.filter(rows, ({ isOn }) => isOn.value),
                    ({ account, gateway }) => {
                      const { notifications } = gateway;
                      return h.section
                        .key(gateway.name)
                        .class("stack")
                        .children(
                          h.h2(words.translate(gateway.label)),
                          ModuleFields(h, fields, Form.at(account, "settings"), {
                            inputs: brought(words, gateway.fields),
                            stored: gateway.secrets,
                            before:
                              notifications === null
                                ? undefined
                                : {
                                    setting: notifications.before,
                                    view: Notifying(h, h.reads, gateway, notifications),
                                  },
                          }),
                        );
                    },
                  ),
                ),
              ),
            );
          },
        });
      });
    },
  })
  .pipe(Component.provide([ListGateways.layer, SaveGateways.layer]));
