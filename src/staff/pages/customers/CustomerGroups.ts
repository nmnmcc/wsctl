/** Groups of customers who get the same discount and the same terms. */
import { Array, Option, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Heading } from "#components/Editing";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { GroupInput, type GroupView } from "#domain/Accounts";
import * as Amount from "#domain/Amount";
import { CustomerGroupId } from "#domain/Ids";
import { GroupTerm, GroupTerms } from "#domain/Terms";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { groupFields, ListGroups, ListGroupSavings, RemoveGroup } from "./Groups.ts";

class AddGroup extends UiHttpApi.CommandService<AddGroup>()("staff/AddCustomerGroup", {
  ...commands,
  group: "customers",
  endpoint: "addGroup",
}) {}

const AddForm = Form.make("AddForm", { input: GroupInput, command: AddGroup, args: (payload) => ({ payload }) });
const blank = { name: "", discount: 0, hourlyRate: null, ...Record.map(GroupTerms.fields, () => false) };

const Menu = More.make("GroupMenu", CustomerGroupId, {
  remove: More.doing({
    command: RemoveGroup,
    needs: "customers.delete",
    args: (id: CustomerGroupId) => ({ params: { id } }),
  }),
});

const Message = UiSchema.TaggedEnum({ Added: { id: CustomerGroupId } });

const { CustomerGroup: address } = Router.navigable(StaffRoute);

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
    update: { Added: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, vocabulary } = messages;
      const { groups: own, terms } = texts.customers;
      const savings = Option.getOrElse(AsyncResult.value(h.queries.savings), Array.empty);
      const isOpen = h.props.route.search.form === "new";
      const add = { label: own.add, href: StaffRoute.CustomerGroups.href({ search: { form: "new" } }) };
      const savedBy = ({ id }: GroupView) =>
        Option.map(
          Array.findFirst(savings, (saving) => saving.id === id),
          Struct.get("monthly"),
        );
      /** What stands below the last two columns. All that the discounts take off is in the currency of the operator. */
      const totalOf = (groups: ReadonlyArray<GroupView>): Array.NonEmptyReadonlyArray<string> => {
        const customers = format.number(Array.reduce(groups, 0, (sum, group) => sum + group.customers));
        return Option.match(Array.head(savings), {
          onNone: () => [customers],
          onSome: ({ monthly: { currency } }) => [
            customers,
            format.money({ amount: Amount.sumAll(Array.map(savings, ({ monthly }) => monthly.amount)), currency }),
          ],
        });
      };
      return Page(h, {
        props: { title: texts.titles.CustomerGroups },
        view: (page) =>
          h.section.class("stack").children(
            Heading(h, page.title(h.h1), add),
            Loaded(h, words, h.queries.groups, (groups) =>
              Table(h, words, {
                rows: groups,
                key: ({ id }) => id,
                empty: { add },
                total: totalOf(groups),
                columns: [
                  {
                    name: own.name,
                    cell: ({ id, name }) =>
                      h.a.attr("href", StaffRoute.CustomerGroup.href({ params: { id } })).children(name),
                  },
                  {
                    name: own.discount,
                    cell: ({ discount }) => (discount === 0 ? null : format.rate(discount)),
                    isNumber: true,
                  },
                  {
                    name: terms.title,
                    cell: (group) =>
                      format.list(
                        Array.map(
                          Array.filter(GroupTerm.literals, (one) => group[one]),
                          (one) => vocabulary.term[one],
                        ),
                      ),
                  },
                  {
                    name: own.extensions,
                    cell: ({ extensions }) =>
                      extensions === 0
                        ? own.usual
                        : visit.sees("Extensions")
                          ? h.a.attr("href", StaffRoute.Extensions.href()).children(own.ownPrices)
                          : own.ownPrices,
                  },
                  {
                    name: texts.titles.Customers,
                    isNumber: true,
                    cell: ({ customers, id }) =>
                      h.a
                        .attr("href", StaffRoute.Customers.href({ search: { groupId: id } }))
                        .children(format.number(customers)),
                  },
                  ...(visit.may("billing")
                    ? [
                        {
                          name: own.monthly,
                          isNumber: true,
                          cell: (group: GroupView) => Option.getOrNull(Option.map(savedBy(group), format.money)),
                        },
                      ]
                    : []),
                  {
                    name: null,
                    cell: ({ id, name }) =>
                      Menu(h, {
                        key: id,
                        props: {
                          subject: id,
                          about: name,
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
                  },
                ],
              }),
            ),
            Front(h, {
              props: { name: "form", title: isOpen ? own.add : null },
              slots: {
                form: isOpen
                  ? AddForm(h, {
                      props: { subject: null, initial: blank },
                      onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
                      view: (form) => {
                        const fields = Fields.of(h, words, form);
                        const asked = groupFields(fields, h.reads);
                        return fields.form(
                          ...asked.basics,
                          ...asked.terms,
                          fields.finish(common.save, StaffRoute.CustomerGroups.href()),
                        );
                      },
                    })
                  : null,
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListGroups.layer, ListGroupSavings.layer, AddGroup.layer, RemoveGroup.layer]));
