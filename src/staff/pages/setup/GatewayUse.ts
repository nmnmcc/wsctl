/** What is paid through a payment provider, and the form that puts another one in its place. */
import { Array, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Figures, Part } from "#components/Record";
import { type Wording, Words } from "#components/Words";
import { GatewayName } from "#domain/Modules";
import { GatewayReplacement, type GatewayUse } from "#domain/Payments";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { moduleName } from "#localization/Cells";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { ListGateways } from "./Parts.ts";

class ReplaceGateway extends UiHttpApi.CommandService<ReplaceGateway>()("staff/ReplaceGateway", {
  ...commands,
  group: "connections",
  endpoint: "replaceGateway",
}) {}

const Replacing = Form.about("GatewayReplacementForm", GatewayName, {
  input: GatewayReplacement,
  command: ReplaceGateway,
  args: (payload, gateway) => ({ params: { gateway }, payload }),
});

const Message = UiSchema.TaggedEnum({ Replaced: {} });

const { Connection: address } = Router.navigable(StaffRoute);

/** What is still to be paid through it. */
export const GatewayUsePart = <M>(
  h: Html.H<M>,
  { format }: Wording,
  { connections: { use: own }, titles }: StaffTexts,
  { customers, domains, invoices, keeping, services }: GatewayUse,
  gateway: GatewayName,
) =>
  customers + domains + invoices + keeping + services > 0 &&
  Part(
    h,
    {
      title: own.title,
      more: Opening(h, {
        key: "replace",
        props: {
          label: own.replace,
          href: StaffRoute.Connection.href({
            params: { kind: "gateway", name: gateway },
            search: { replace: "yes" },
          }),
        },
      }),
    },
    Figures(h, [
      [titles.Services, format.number(services)],
      [titles.Domains, format.number(domains)],
      [own.invoices, format.number(invoices)],
      [own.customers, format.number(customers)],
      [own.keeping, format.number(keeping)],
    ]),
  );

/** Puts another provider in the place of one. */
export const GatewayReplacementForm = Html.component({
  name: "GatewayReplacement",
  props: Schema.Struct({
    gateway: GatewayName,
    /** How many customers would be asked for a payment method, if another provider keeps any. */
    alone: Schema.NullOr(Schema.Int),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: { gateways: { query: ListGateways, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: {
      Replaced: ($) => $.run(address.push({ params: { kind: "gateway", name: $.props.gateway } }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, words } = h.reads;
      const { use: own } = texts.connections;
      const { alone, gateway } = h.props;
      return Loaded(h, words, h.queries.gateways, (known) => {
        const others = Array.filter(known, ({ enabled, name }) => enabled && name !== gateway);
        return Replacing(h, {
          props: { subject: gateway, initial: { by: null, asks: alone !== null && alone > 0 } },
          onEmit: { Sent: () => Message.Replaced() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              h.p(own.effect),
              fields.optionalSelect(fields.cell("by"), {
                label: own.by,
                none: own.any,
                options: Array.map(others, ({ name }) => ({ value: name, label: moduleName(name, words.naming) })),
              }),
              alone !== null &&
                alone > 0 &&
                fields.checkbox(fields.cell("asks"), { label: own.asks(words.format.count(alone)) }),
              fields.finish(own.replace, StaffRoute.Connection.href({ params: { kind: "gateway", name: gateway } })),
            );
          },
        });
      });
    },
  })
  .pipe(Component.provide([ListGateways.layer, ReplaceGateway.layer]));
