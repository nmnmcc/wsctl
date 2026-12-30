/** A group of customers: what holds for all of them, and what another discount would change for each. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Figures, Head, Part, PartLink } from "#components/Record";
import { Day } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { GroupChange, type GroupPrices, type GroupView } from "#domain/Accounts";
import * as Amount from "#domain/Amount";
import { CustomerGroupId, CustomerId } from "#domain/Ids";
import type { Money } from "#domain/Money";
import { Share } from "#domain/Rate";

import { commands, queries } from "../../Client.ts";
import { CustomerField, customerQueries } from "../../CustomerField.ts";
import { CustomerLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { groupFields, RemoveGroup } from "./Groups.ts";
import { ForeseeGrouping, Foreseen } from "./Regrouping.ts";

class GetGroup extends UiHttpApi.QueryService<GetGroup>()("staff/GetCustomerGroup", {
  ...queries,
  group: "customers",
  endpoint: "getGroup",
}) {}
class GetGroupPrices extends UiHttpApi.QueryService<GetGroupPrices>()("staff/GetGroupPrices", {
  ...queries,
  group: "customers",
  endpoint: "groupPrices",
}) {}
class EditGroup extends UiHttpApi.CommandService<EditGroup>()("staff/EditCustomerGroup", {
  ...commands,
  group: "customers",
  endpoint: "editGroup",
}) {}
class JoinGroup extends UiHttpApi.CommandService<JoinGroup>()("staff/JoinCustomerGroup", {
  ...commands,
  group: "customers",
  endpoint: "edit",
}) {}

const EditForm = Form.about("EditGroupForm", CustomerGroupId, {
  input: GroupChange,
  command: EditGroup,
  args: (payload, id) => ({ params: { id }, payload }),
});
const filled = Form.filled(GroupChange);

const JoinForm = Form.about("JoinGroupForm", CustomerGroupId, {
  input: Schema.Struct({ customerId: CustomerId }),
  command: JoinGroup,
  args: ({ customerId }, groupId) => ({ params: { id: customerId }, payload: { groupId } }),
});

const Menu = More.make("GroupMenu", CustomerGroupId, {
  remove: More.doing({
    command: RemoveGroup,
    needs: "customers.delete",
    args: (id: CustomerGroupId) => ({ params: { id } }),
    backTo: () => StaffRoute.CustomerGroups.href(),
  }),
});

/** What its customers pay in a month, now and with the discount that is written at the moment. */
const Priced = Html.component({
  name: "GroupPrices",
  props: Schema.Struct({ id: CustomerGroupId, discount: Schema.NullOr(Share) }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    prices: {
      query: GetGroupPrices,
      args: ({ props: { discount, id } }) => ({ params: { id }, query: discount === null ? {} : { discount } }),
      debounce: "300 millis",
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => ({ prices: Option.getOrNull(AsyncResult.value(p.queries.prices)) }),
});

const written = Schema.decodeUnknownOption(Share);
const chosen = Schema.decodeUnknownOption(CustomerId);

const Message = UiSchema.TaggedEnum({ Joined: {} });

const { CustomerGroup: address } = Router.navigable(StaffRoute);

export const CustomerGroup = Html.component({
  name: "CustomerGroup",
  props: Schema.Struct({ route: StaffRoute.subset(["CustomerGroup"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { group: { query: GetGroup, args: ({ props }) => ({ params: props.route.params }) } },
})
  .make({
    init: () => null,
    update: { Joined: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, vocabulary } = messages;
      const { groups: own, people } = texts.customers;
      const { params, search } = h.props.route;
      const back = StaffRoute.CustomerGroup.href({ params });
      const joining = StaffRoute.CustomerGroup.href({ params, search: { form: "join" } });

      const members = (group: GroupView, prices: GroupPrices, isTold: boolean) => {
        const { entries, mails, total } = prices;
        const isOther = total.after.amount !== total.before.amount || mails > 0;
        const difference: Money = {
          amount: Amount.subtract(total.after.amount, total.before.amount),
          currency: total.after.currency,
        };
        const sums = [format.money(total.list), format.money(total.before)] as const;
        return h.div.class("stack stack-l").children(
          Part(
            h,
            {
              title: texts.titles.Customers,
              more: Opening(h, {
                props: {
                  label: own.join,
                  about: texts.titles.Customers,
                  look: "text",
                  href: joining,
                  needs: "customers.change",
                },
              }),
            },
            Table(h, words, {
              rows: entries,
              key: ({ customer }) => customer.id,
              empty: { add: { label: own.join, href: joining } },
              totalName: own.perMonth,
              total: isOther ? [...sums, format.money(total.after)] : sums,
              columns: [
                {
                  name: texts.titles.Customer,
                  cell: ({ customer, holds }) =>
                    h.div(
                      CustomerLink(h, words, visit, customer),
                      h.div
                        .class("small faint")
                        .children(
                          format.list(
                            Array.map(holds, ({ count, name }) =>
                              count === 1
                                ? words.translate(name)
                                : own.times(words.translate(name), format.number(count)),
                            ),
                          ),
                        ),
                    ),
                },
                {
                  name: common.project.nextInvoice,
                  cell: ({ nextInvoiceOn }) => nextInvoiceOn && Day(h, words, nextInvoiceOn),
                },
                { name: own.listed, isNumber: true, cell: ({ list }) => format.money(list) },
                { name: isOther ? own.former : own.price, isNumber: true, cell: ({ before }) => format.money(before) },
                ...(isOther
                  ? [
                      {
                        name: own.next,
                        isNumber: true,
                        cell: ({ after }: (typeof entries)[number]) => format.money(after),
                      },
                    ]
                  : []),
              ],
            }),
            entries.length < group.customers &&
              h.p.children(
                PartLink(h, words, {
                  href: StaffRoute.Customers.href({ search: { groupId: group.id } }),
                  label: common.seeAll,
                  of: texts.titles.Customers,
                }),
              ),
          ),
          isOther &&
            Effects(h, words, [
              { icon: "payment", name: own.perMonth, end: format.money(difference) },
              ...(isTold ? [{ icon: "mail" as const, name: own.mails, end: format.number(mails) }] : []),
            ]),
        );
      };

      return LoadedPage(h, words, h.queries.group, (group) => {
        const { createdAt, customers, discount, id, name } = group;
        return Page(h, {
          props: { title: name },
          view: (page) =>
            h.div.class("stack stack-l").children(
              Head(h, {
                title: page.title(h.h1),
                actions: [
                  Menu(h, {
                    props: {
                      subject: id,
                      entries: [
                        {
                          name: "remove",
                          label: common.remove,
                          icon: "delete",
                          isBad: true,
                          doubt: { question: own.question(name), consequence: own.consequence },
                        },
                      ],
                    },
                  }),
                ],
              }),
              EditForm(h, {
                props: { subject: id, initial: filled({ ...group, tellsCustomers: true }) },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  const { basics, terms } = groupFields(fields, h.reads);
                  const { discount: wanted, tellsCustomers } = form.whole.value;
                  return Priced(h, {
                    props: { id, discount: Option.getOrNull(written(wanted)) },
                    view: ({ prices }) =>
                      h.div.class("stack stack-l").children(
                        Figures(h, [
                          [
                            texts.titles.Customers,
                            h.a
                              .attr("href", StaffRoute.Customers.href({ search: { groupId: id } }))
                              .children(format.number(customers)),
                          ],
                          [own.discount, format.rate(discount)],
                          [
                            own.monthly,
                            prices &&
                              format.money({
                                amount: Amount.subtract(prices.total.list.amount, prices.total.before.amount),
                                currency: prices.total.list.currency,
                              }),
                          ],
                          [own.created, Day(h, words, format.dayOf(createdAt))],
                        ]),
                        h.div.class("form-effect").children(
                          fields.sheet(
                            fields.group(
                              "group",
                              { label: texts.customers.fields.group },
                              ...basics,
                              wanted !== discount &&
                                prices !== null &&
                                prices.mails > 0 &&
                                fields.checkbox(fields.cell("tellsCustomers"), {
                                  label: own.tell(format.count(prices.mails)),
                                }),
                            ),
                            fields.group("terms", { label: texts.customers.terms.title }, ...terms),
                            fields.save(),
                          ),
                          prices && members(group, prices, tellsCustomers),
                        ),
                      ),
                  });
                },
              }),
              Front(h, {
                props: { name: "form", title: search.form === "join" ? own.joining : null },
                slots: {
                  form:
                    search.form === "join"
                      ? JoinForm(h, {
                          props: { subject: id, initial: { customerId: "" } },
                          onEmit: { Sent: () => Message.Joined() },
                          view: (form) => {
                            const fields = Fields.of(h, words, form);
                            const cell = fields.cell("customerId");
                            const who = Option.toArray(chosen(cell.value));
                            return fields.form(
                              CustomerField(h, h.reads, form, cell, { label: texts.titles.Customer }),
                              Array.isReadonlyArrayNonEmpty(who) &&
                                Foreseen(h, {
                                  props: { customers: who, groupId: id },
                                  view: ({ found }) =>
                                    Effects(
                                      h,
                                      words,
                                      Array.flatMap(found, ({ after, before, lost }) => [
                                        {
                                          icon: "payment" as const,
                                          name: own.perMonth,
                                          before: format.money(before),
                                          end: format.money(after),
                                        },
                                        ...Array.map(lost, (term) => ({
                                          icon: "warning" as const,
                                          name: vocabulary.term[term],
                                          before: people.on,
                                          end: people.off,
                                        })),
                                      ]),
                                    ),
                                }),
                              fields.finish(own.join, back),
                            );
                          },
                        })
                      : null,
                },
              }),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      GetGroup.layer,
      GetGroupPrices.layer,
      EditGroup.layer,
      JoinGroup.layer,
      RemoveGroup.layer,
      ForeseeGrouping.layer,
      customerQueries,
    ]),
  );
