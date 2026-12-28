/** Groups of customers who get the same discount. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Editing, Heading } from "#components/Editing";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { GroupInput } from "#domain/Accounts";
import { CustomerGroupId } from "#domain/Ids";
import { GroupTerm } from "#domain/Terms";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListGroups, ListGroupSavings } from "./Groups.ts";

class AddGroup extends UiHttpApi.CommandService<AddGroup>()("staff/AddCustomerGroup", {
  ...commands,
  group: "customers",
  endpoint: "addGroup",
}) {}
class EditGroup extends UiHttpApi.CommandService<EditGroup>()("staff/EditCustomerGroup", {
  ...commands,
  group: "customers",
  endpoint: "editGroup",
}) {}
class RemoveGroup extends UiHttpApi.CommandService<RemoveGroup>()("staff/RemoveCustomerGroup", {
  ...commands,
  group: "customers",
  endpoint: "removeGroup",
}) {}

const AddForm = Form.make("AddForm", { input: GroupInput, command: AddGroup, args: (payload) => ({ payload }) });
const EditForm = Form.about("EditForm", CustomerGroupId, {
  input: GroupInput,
  command: EditGroup,
  args: (payload, id) => ({ params: { id }, payload }),
});
const filled = Form.filled(GroupInput);

const RemoveButton = Action.make("RemoveButton", CustomerGroupId, {
  command: RemoveGroup,
  needs: "customers.delete",
  args: (id) => ({ params: { id } }),
});

const Message = UiSchema.TaggedEnum({ Saved: {} });

const { CustomerGroups: address } = Router.navigable(StaffRoute);

export const CustomerGroups = Html.component({
  name: "CustomerGroups",
  props: Schema.Struct({ route: StaffRoute.subset(["CustomerGroups"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    groups: { query: ListGroups, args: () => ({}) },
    savings: { query: ListGroupSavings, args: ({ reads: { visit } }) => (visit.may("billing") ? {} : undefined) },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(address.push().pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common, vocabulary } = words.messages;
      const savings = Option.getOrElse(AsyncResult.value(h.queries.savings), () => []);
      const { term } = vocabulary;
      const { groups: own } = texts.customers;

      const inputs = (fields: Fields.Fields<typeof Message.Type, typeof GroupInput.Encoded>) =>
        fields.form(
          fields.text(fields.cell("name"), { label: own.name }),
          fields.rate(fields.cell("discount"), { label: own.discount, hint: own.discountHint }),
          fields.checkbox(fields.cell("overdueExempt"), { label: term.overdueExempt }),
          fields.checkbox(fields.cell("separateInvoices"), { label: term.separateInvoices }),
          fields.checkbox(fields.cell("separateLines"), { label: term.separateLines }),
          fields.finish(common.save, StaffRoute.CustomerGroups.href()),
        );

      const add = {
        label: own.add,
        href: StaffRoute.CustomerGroups.href({ search: { edit: "new" } }),
      };
      return Page(h, {
        props: { title: texts.titles.CustomerGroups },
        view: (page) =>
          h.section.class("stack").children(
            Heading(h, page.title(h.h1), add),
            Loaded(h, words, h.queries.groups, (groups) =>
              h.div.class("stack").children(
                Editing(h, h.props.route.search.edit, groups, {
                  adding: {
                    title: own.add,
                    form: () =>
                      AddForm(h, {
                        props: {
                          subject: null,
                          initial: {
                            name: "",
                            discount: 0,
                            overdueExempt: false,
                            separateInvoices: false,
                            separateLines: false,
                          },
                        },
                        onEmit: { Sent: () => Message.Saved() },
                        view: (form) => inputs(Fields.of(h, words, form)),
                      }),
                  },
                  changing: {
                    title: own.edit,
                    form: (group) =>
                      EditForm(h, {
                        props: { subject: group.id, initial: filled(group) },
                        onEmit: { Sent: () => Message.Saved() },
                        view: (form) => inputs(Fields.of(h, words, form)),
                      }),
                  },
                }),
                Table(h, words, {
                  rows: groups,
                  key: ({ id }) => id,
                  empty: { add },
                  columns: [
                    {
                      name: own.name,
                      cell: (group) =>
                        h.a
                          .attr("href", StaffRoute.CustomerGroups.href({ search: { edit: group.id } }))
                          .children(group.name),
                    },
                    { name: own.discount, cell: ({ discount }) => words.format.rate(discount), isNumber: true },
                    {
                      name: texts.customers.terms.title,
                      cell: (group) =>
                        words.format.list(
                          Array.map(
                            Array.filter(GroupTerm.literals, (one) => group[one]),
                            (one) => term[one],
                          ),
                        ),
                    },
                    {
                      name: texts.titles.Customers,
                      isNumber: true,
                      cell: ({ customers, id }) =>
                        h.a
                          .attr("href", StaffRoute.Customers.href({ search: { groupId: id } }))
                          .children(words.format.number(customers)),
                    },
                    ...(visit.may("billing")
                      ? [
                          {
                            name: own.monthly,
                            isNumber: true,
                            cell: ({ id }: (typeof groups)[number]) =>
                              Option.getOrNull(
                                Option.map(
                                  Array.findFirst(savings, (saving) => saving.id === id),
                                  ({ monthly }) => words.format.money(monthly),
                                ),
                              ),
                          },
                        ]
                      : []),
                    {
                      name: null,
                      cell: ({ id, name }) =>
                        h.div.class("actions").children(
                          RemoveButton(h, {
                            key: id,
                            props: {
                              subject: id,
                              label: common.remove,
                              look: "text",
                              doubt: { question: own.question(name), consequence: own.consequence },
                            },
                          }),
                        ),
                    },
                  ],
                }),
              ),
            ),
          ),
      });
    },
  })
  .pipe(
    Component.provide([ListGroups.layer, ListGroupSavings.layer, AddGroup.layer, EditGroup.layer, RemoveGroup.layer]),
  );
