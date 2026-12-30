/** The payment methods that providers keep for a customer, which staff add, change and remove for them, and how they are charged. */
import { Array, Option, Schema, String, Struct } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import * as More from "#components/More";
import { ExpiryText, MethodState, PayMethodInputs } from "#components/PayMethods";
import { Part, PartLink } from "#components/Record";
import { Facts, Notice } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { CustomerId, PayMethodId } from "#domain/Ids";
import { PayMethodEdit } from "#domain/Payments";
import { CountryCode } from "#domain/Text";
import { moduleName } from "#localization/Cells";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { AddMethod, GetMethodLink } from "./AddMethod.ts";

export class ListPayMethods extends UiHttpApi.QueryService<ListPayMethods>()("staff/ListPayMethods", {
  ...queries,
  group: "staffBilling",
  endpoint: "payMethods",
}) {}
class GetCharging extends UiHttpApi.QueryService<GetCharging>()("staff/GetCharging", {
  ...queries,
  group: "staffBilling",
  endpoint: "charging",
}) {}
class ListKeepers extends UiHttpApi.QueryService<ListKeepers>()("staff/ListKeepers", {
  ...queries,
  group: "staffBilling",
  endpoint: "payMethodKeepers",
}) {}
class WithdrawMethodLink extends UiHttpApi.CommandService<WithdrawMethodLink>()("staff/WithdrawMethodLink", {
  ...commands,
  group: "staffBilling",
  endpoint: "withdrawMethodLink",
}) {}
class ArrangePayMethods extends UiHttpApi.CommandService<ArrangePayMethods>()("staff/ArrangePayMethods", {
  ...commands,
  group: "staffBilling",
  endpoint: "arrangePayMethods",
}) {}
class EditPayMethod extends UiHttpApi.CommandService<EditPayMethod>()("staff/EditPayMethod", {
  ...commands,
  group: "staffBilling",
  endpoint: "editPayMethod",
}) {}
class RemovePayMethod extends UiHttpApi.CommandService<RemovePayMethod>()("staff/RemovePayMethod", {
  ...commands,
  group: "staffBilling",
  endpoint: "removePayMethod",
}) {}

const WithdrawButton = Action.make("WithdrawMethodLink", CustomerId, {
  command: WithdrawMethodLink,
  args: (id) => ({ params: { id } }),
});

const Subject = Schema.Struct({ id: CustomerId, method: PayMethodId });
const Menu = More.make("Menu", Schema.Struct({ ...Subject.fields, others: Schema.Array(PayMethodId) }), {
  /** They are charged one after the other, so the first is the one that is meant. */
  first: More.doing({
    command: ArrangePayMethods,
    needs: "billing.change",
    args: ({ id, method, others }: { id: CustomerId; method: PayMethodId; others: ReadonlyArray<PayMethodId> }) => ({
      params: { id },
      payload: [method, ...others],
    }),
  }),
  remove: More.doing({
    command: RemovePayMethod,
    needs: "billing.delete",
    args: ({ id, method }: typeof Subject.Type) => ({ params: { id, method } }),
  }),
});

const EditForm = Form.about("EditForm", Subject, {
  input: PayMethodEdit,
  command: EditPayMethod,
  args: (payload, params) => ({ params, payload }),
});
const filled = Form.filled(PayMethodEdit);

const Message = UiSchema.TaggedEnum({ Saved: {} });

/** The page as it is with nothing in front of it. */
export const withoutForm = (search: Extract<StaffRoute, { readonly _tag: "CustomerBilling" }>["search"]) =>
  Struct.omit(search, ["form", "kept"]);

const { CustomerBilling: address } = Router.navigable(StaffRoute);

export const PayMethodsOf = Html.component({
  name: "PayMethodsOf",
  props: Schema.Struct({
    route: StaffRoute.subset(["CustomerBilling"]),
    /** Where an address of their own begins. */
    country: Schema.NullOr(CountryCode),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    methods: { query: ListPayMethods, args: ({ props }) => ({ params: props.route.params }) },
    charging: { query: GetCharging, args: ({ props }) => ({ params: props.route.params }) },
    keepers: { query: ListKeepers, args: ({ props }) => ({ params: props.route.params }) },
    asked: { query: GetMethodLink, args: ({ props }) => ({ params: props.route.params }) },
  },
})
  .make({
    init: () => null,
    update: {
      Saved: ($) => {
        const { params, search } = $.props.route;
        return $.run(address.push({ params, search: withoutForm(search) }).pipe(Command.asNoop));
      },
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common, document } = words.messages;
      const { charging, payMethods: shared } = common;
      const { payMethods: own } = texts.customers;
      const { country } = h.props;
      const { params, search } = h.props.route;
      const { id } = params;
      const { form, kept } = search;
      const mayChange = visit.may("billing.change");
      const said = (isSo: boolean) => (isSo ? common.yes : common.no);
      const here = (more: typeof search) =>
        StaffRoute.CustomerBilling.href({ params, search: { ...withoutForm(search), ...more } });

      return Loaded(h, words, h.queries.asked, (asked) =>
        Loaded(h, words, h.queries.keepers, ({ gateways }) =>
          Loaded(h, words, h.queries.methods, (methods) => {
            const { open } = asked;
            const canAdd = mayChange && Array.isReadonlyArrayNonEmpty([...asked.gateways, ...gateways]);
            const isAdding = canAdd && form === "method";
            const rows = Array.map(methods, (method, index) => ({ ...method, isFirst: index === 0 }));
            const editing = Option.getOrNull(Array.findFirst(methods, (method) => method.id === form));
            return Part(
              h,
              {
                title: own.title,
                more:
                  canAdd &&
                  PartLink(h, words, { href: here({ form: "method" }), label: common.new, of: shared.method }),
              },
              kept === "pending" && Notice(h, "info", shared.pending).attr("role", "status"),
              kept === "failed" && Notice(h, "bad", shared.failed).attr("role", "alert"),
              open !== null &&
                Notice(
                  h,
                  "info",
                  h.span(own.open(open.recipient, words.format.day(open.until))),
                  mayChange &&
                    WithdrawButton(h, {
                      props: { subject: id, label: own.withdraw, look: "text", success: own.withdrawn },
                    }),
                ),
              Front(h, {
                props: { title: isAdding ? shared.add : null, name: "form" },
                slots: { form: isAdding ? AddMethod(h, { props: { id, asked, here: gateways } }) : null },
              }),
              Front(h, {
                props: { title: editing === null ? null : shared.edit, name: "edit" },
                slots: {
                  form:
                    editing === null
                      ? null
                      : EditForm(h, {
                          key: editing.id,
                          props: {
                            subject: { id, method: editing.id },
                            initial: filled(editing),
                            success: common.saved,
                          },
                          onEmit: { Sent: () => Message.Saved() },
                          view: (inputs) =>
                            PayMethodInputs(h, words, Fields.of(h, words, inputs), { country, back: here({}) }),
                        }),
                },
              }),
              Table(h, words, {
                rows,
                key: (method) => method.id,
                empty: { text: own.empty, add: null },
                columns: [
                  {
                    name: shared.method,
                    cell: ({ gateway, isFirst, label, name }) =>
                      h.div(
                        label,
                        h.div
                          .class("small faint")
                          .children(
                            Array.join(
                              Array.filter(
                                [isFirst ? own.isFirst : "", name, moduleName(gateway, words.naming)],
                                String.isNonEmpty,
                              ),
                              " · ",
                            ),
                          ),
                      ),
                  },
                  { name: document.validUntil, cell: ({ expires }) => ExpiryText(words, expires) },
                  { name: shared.state, cell: (method) => MethodState(h, words, method) },
                  {
                    name: null,
                    cell: ({ id: method, isFirst, label }) =>
                      Menu(h, {
                        key: method,
                        props: {
                          subject: {
                            id,
                            method,
                            others: Array.filter(Array.map(methods, Struct.get("id")), (other) => other !== method),
                          },
                          about: label,
                          entries: [
                            ...(isFirst ? [] : [{ name: "first", label: own.makeFirst, icon: "check" as const }]),
                            { label: common.edit, icon: "edit", href: here({ form: method }) },
                            {
                              name: "remove",
                              label: common.remove,
                              icon: "delete",
                              isBad: true,
                              doubt: { question: shared.question(label), consequence: shared.consequence },
                            },
                          ],
                        },
                      }),
                  },
                ],
              }),
              Loaded(
                h,
                words,
                h.queries.charging,
                ({ chargesNext, currency, day, isAutomatic, limit, noticeDays, usesCredit }) =>
                  Facts(h, [
                    [charging.automatic, said(isAutomatic)],
                    [
                      charging.notice,
                      isAutomatic ? (noticeDays === null ? charging.none : words.format.days(noticeDays)) : null,
                    ],
                    [charging.day, isAutomatic ? (day === null ? charging.whenDue : words.format.number(day)) : null],
                    [
                      charging.limit,
                      isAutomatic
                        ? limit === null
                          ? charging.none
                          : words.format.money({ amount: limit, currency })
                        : null,
                    ],
                    [charging.usesCredit, said(usesCredit)],
                    [charging.next, isAutomatic ? said(chargesNext) : null],
                  ]),
              ),
            );
          }),
        ),
      );
    },
  })
  .pipe(
    Component.provide([
      ListPayMethods.layer,
      GetCharging.layer,
      ListKeepers.layer,
      GetMethodLink.layer,
      WithdrawMethodLink.layer,
      ArrangePayMethods.layer,
      EditPayMethod.layer,
      RemovePayMethod.layer,
    ]),
  );
