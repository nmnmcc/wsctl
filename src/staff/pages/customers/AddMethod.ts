/** The form in front of the payment methods of a customer that adds one: asked for with a link, or given here at once. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Radios } from "#components/Control";
import { Effects } from "#components/Effects";
import { ProviderForm } from "#components/Element";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Leave } from "#components/Leave";
import { Loaded } from "#components/Loaded";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { CustomerId } from "#domain/Ids";
import { type KeepingKinds, MethodLinkInput, MethodLinkView } from "#domain/MethodLinks";
import { GatewayName } from "#domain/Modules";
import { Element, Keeping, type KeptKind } from "#domain/Payments";
import { moduleName } from "#localization/Cells";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { mailTo } from "../sales/EndingService.ts";
import { GetBelongings, keyOf, peopleIn } from "./Belongings.ts";

export class GetMethodLink extends UiHttpApi.QueryService<GetMethodLink>()("staff/GetMethodLink", {
  ...queries,
  group: "staffBilling",
  endpoint: "methodLink",
}) {}
class ListMethodKinds extends UiHttpApi.QueryService<ListMethodKinds>()("staff/ListMethodKinds", {
  ...queries,
  group: "staffBilling",
  endpoint: "methodKinds",
}) {}
class SendMethodLink extends UiHttpApi.CommandService<SendMethodLink>()("staff/SendMethodLink", {
  ...commands,
  group: "staffBilling",
  endpoint: "sendMethodLink",
}) {}
class KeepPayMethod extends UiHttpApi.CommandService<KeepPayMethod>()("staff/KeepPayMethod", {
  ...commands,
  group: "staffBilling",
  endpoint: "keepPayMethod",
  invalidates: () => [],
}) {}

const LinkForm = Form.about("MethodLinkForm", CustomerId, {
  input: MethodLinkInput,
  command: SendMethodLink,
  args: (payload, id) => ({ params: { id }, payload }),
  backTo: (id) => StaffRoute.CustomerBilling.href({ params: { id } }),
});

/** The kinds that can be left with some providers, if there is something to choose from. */
const kindsWith = (all: ReadonlyArray<KeepingKinds>, gateways: ReadonlyArray<GatewayName>): ReadonlyArray<KeptKind> =>
  Array.dedupe(Array.flatMap(all, ({ gateway, kinds }) => (Array.contains(gateways, gateway) ? kinds : [])));

/** Asks for one in a mail, and says what is charged to it. */
const AskByLink = Html.component({
  name: "AskByLink",
  props: Schema.Struct({ id: CustomerId, asked: MethodLinkView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    belongings: {
      query: GetBelongings,
      args: ({ props: { id } }) => ({ payload: { _tag: "Customer", id } as const }),
    },
    kinds: { query: ListMethodKinds, args: ({ props: { id } }) => ({ params: { id } }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { payMethods: own } = texts.customers;
      const { asked, id } = h.props;
      return Loaded(h, words, AsyncResult.all([h.queries.belongings, h.queries.kinds]), ([{ people }, allKinds]) =>
        LinkForm(h, {
          props: {
            subject: id,
            initial: {
              to: { _tag: "Owner" },
              days: 7,
              gateways: asked.gateways,
              kinds: null,
              invoices: Array.map(asked.invoices, Struct.get("id")),
              isFirst: true,
              isAutomatic: asked.isAutomatic,
            },
            success: own.sent,
          },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { days, gateways, invoices, to } = form.whole.value;
            const kinds = kindsWith(allKinds, gateways);
            const kind = fields.cell("kinds");
            const reader = Array.findFirst(people, ({ addressee }) => keyOf(addressee) === keyOf(to));
            const charged = Array.filter(asked.invoices, (invoice) => Array.contains(invoices, invoice.id));
            return fields.form(
              h.div.class("form-pairs").children(
                h.div.class("stack").children(
                  fields.select(
                    {
                      path: "to",
                      value: keyOf(to),
                      set: (key) => ({
                        ...form.whole.value,
                        to: Option.match(
                          Array.findFirst(people, ({ addressee }) => keyOf(addressee) === key),
                          { onNone: () => to, onSome: Struct.get("addressee") },
                        ),
                      }),
                    },
                    { label: texts.logs.mails.to, options: peopleIn(texts, people) },
                  ),
                  fields.integer(fields.cell("days"), {
                    label: own.lasting,
                    unit: texts.setup.settings.units.days(format.count(days)),
                  }),
                ),
              ),
              asked.gateways.length > 1 &&
                fields.checks(
                  { ...fields.cell("gateways"), set: (next) => ({ ...form.whole.value, gateways: next, kinds: null }) },
                  {
                    label: messages.common.payMethods.way,
                    options: Array.map(asked.gateways, (value) => ({ value, label: moduleName(value, words.naming) })),
                  },
                ),
              Array.isReadonlyArrayNonEmpty(kinds) &&
                fields.checks(
                  { ...kind, value: kind.value ?? kinds },
                  { label: own.kind, options: Array.map(kinds, (value) => ({ value, label: own.kinds[value] })) },
                ),
              Array.isReadonlyArrayNonEmpty(asked.invoices) &&
                fields.checks(fields.cell("invoices"), {
                  label: own.charged,
                  options: Array.map(asked.invoices, ({ balance, id: value, number }) => ({
                    value,
                    label: number,
                    end: format.money(balance),
                  })),
                }),
              fields.checkbox(fields.cell("isFirst"), { label: own.first, isSwitch: true }),
              fields.checkbox(fields.cell("isAutomatic"), { label: own.automatic, isSwitch: true }),
              Effects(h, words, [
                ...Option.match(reader, {
                  onNone: () => [],
                  onSome: ({ email }) => [mailTo(words, texts.frame.consequences.mails, [email])],
                }),
                ...Array.map(Array.take(charged, 1), ({ balance: { currency } }) => ({
                  icon: "payment" as const,
                  name: own.charged,
                  end: format.money({
                    currency,
                    amount: Amount.sumAll(Array.map(charged, ({ balance }) => balance.amount)),
                  }),
                })),
              ]),
              fields.finish(own.byLink, StaffRoute.CustomerBilling.href({ params: { id } })),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide([GetBelongings.layer, ListMethodKinds.layer, SendMethodLink.layer]));

const OpenButton = Action.make("OpenProviderForm", Schema.Struct({ id: CustomerId, gateway: GatewayName }), {
  command: KeepPayMethod,
  args: ({ gateway, id }) => ({ params: { id }, payload: { gateway } }),
});

const byLink = "link";

const Message = UiSchema.TaggedEnum({ Picked: { way: Schema.String }, Begun: { keeping: Keeping } });

export const AddMethod = Html.component({
  name: "AddMethod",
  props: Schema.Struct({
    id: CustomerId,
    asked: MethodLinkView,
    /** The providers whose form staff can fill in themselves. */
    here: Schema.Array(GatewayName),
  }),
  model: Schema.Struct({
    /** The provider whose form is filled in here. Nothing as long as nobody has chosen between that and a link. */
    way: Schema.NullOr(Schema.String),
    /** That form, which only the provider can open. */
    element: Schema.NullOr(Element),
  }),
  message: Message,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => ({ way: null, element: null }),
    update: {
      Picked: ($, { way }) => ({ ...$.model, way }),
      Begun: ($, { keeping }) =>
        Keeping.match(keeping, {
          Redirect: ({ url }) => $.run(Leave.make({ to: url.href }).pipe(Command.asNoop)),
          Embedded: ({ element }) => ({ ...$.model, element }),
        }),
    },
    view: (h, { element, way }) => {
      const { texts, words } = h.reads;
      const { payMethods: own } = texts.customers;
      const { payMethods: shared } = words.messages.common;
      const { asked, here, id } = h.props;
      if (element !== null) {
        return ProviderForm(h, { key: element.clientSecret, props: { element, label: shared.keep } });
      }
      const ways: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
        ...(Array.isReadonlyArrayNonEmpty(asked.gateways) ? [{ value: byLink, label: own.byLink }] : []),
        ...Array.map(here, (value) => ({ value, label: own.here(moduleName(value, words.naming)) })),
      ];
      const chosen = way ?? ways[0]?.value ?? null;
      return h.div.class("stack stack-l").children(
        Radios(h, words, {
          id: "way",
          name: "way",
          label: own.entry,
          isRequired: true,
          options: ways,
          value: chosen,
          onPick: (picked) => Message.Picked({ way: picked }),
        }),
        chosen === byLink && AskByLink(h, { props: { id, asked } }),
        ...Array.map(
          Array.filter(here, (name) => name === chosen),
          (gateway) =>
            OpenButton(h, {
              key: gateway,
              props: { subject: { id, gateway }, label: words.messages.invoice.onward, look: "main" },
              onEmit: { Done: ({ result }) => Message.Begun({ keeping: result }) },
            }),
        ),
      );
    },
  })
  .pipe(Component.provide([KeepPayMethod.layer]));
