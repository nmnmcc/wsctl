/** The mails that nobody wants, by their senders or by words in them. */
import { Array, Option, Schema, Struct } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Heading } from "#components/Editing";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { Part } from "#components/Record";
import { Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { MailFilterId } from "#domain/Ids";
import { filteredDays, filterOperators, MailFilterInput } from "#domain/Support";
import { MailFilterField } from "#domain/Vocabulary";

import { commands, queries } from "../../Client.ts";
import { CustomerLink } from "../../Links.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { subjectIn } from "../logs/IncomingParts.ts";
import { AddMailFilter } from "./Desk.ts";

class ListMailFilters extends UiHttpApi.QueryService<ListMailFilters>()("staff/ListMailFilters", {
  ...queries,
  group: "desk",
  endpoint: "mailFilters",
}) {}
class RemoveMailFilter extends UiHttpApi.CommandService<RemoveMailFilter>()("staff/RemoveMailFilter", {
  ...commands,
  group: "desk",
  endpoint: "removeMailFilter",
}) {}

class ListFilteredMails extends UiHttpApi.QueryService<ListFilteredMails>()("staff/ListFilteredMails", {
  ...queries,
  group: "desk",
  endpoint: "filteredMails",
}) {}
class TryMailFilter extends UiHttpApi.QueryService<TryMailFilter>()("staff/TryMailFilter", {
  ...queries,
  group: "desk",
  endpoint: "tryMailFilter",
}) {}

/** What a filter would have kept out lately, as soon as it is one. */
const Matches = Html.component({
  name: "FilterMatches",
  props: Schema.Struct({ filter: MailFilterInput }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    matches: { query: TryMailFilter, args: ({ props: { filter } }) => ({ payload: filter }), debounce: "300 millis" },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format } = words;
      const { mailFilters: own } = texts.support;
      return Loaded(h, words, h.queries.matches, ({ count, mails }) =>
        Part(
          h,
          { title: own.matches(format.number(filteredDays)), more: texts.reports.figures.mails(format.count(count)) },
          Table(h, words, {
            rows: mails,
            key: ({ sender, subject }) => `${sender} ${subject}`,
            empty: { text: own.noMatches, add: null },
            columns: [
              { name: own.fields.subject, cell: ({ subject }) => subject },
              { name: own.fields.sender, cell: ({ sender }) => sender },
              { name: own.count, isNumber: true, cell: (mail) => format.number(mail.count) },
            ],
          }),
        ),
      );
    },
  })
  .pipe(Component.provide(TryMailFilter.layer));

const asFilter = Schema.decodeUnknownOption(MailFilterInput);

const AddForm = Form.make("AddForm", {
  input: MailFilterInput,
  command: AddMailFilter,
  args: (payload) => ({ payload }),
});

const Menu = More.make("Menu", MailFilterId, {
  remove: More.doing({
    command: RemoveMailFilter,
    needs: "support.delete",
    args: (id: MailFilterId) => ({ params: { id } }),
  }),
});

const Message = UiSchema.TaggedEnum({ Saved: {} });

const { MailFilters: address } = Router.navigable(StaffRoute);

export const MailFilters = Html.component({
  name: "MailFilters",
  props: Schema.Struct({ route: StaffRoute.subset(["MailFilters"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    filters: { query: ListMailFilters, args: () => ({}) },
    mails: {
      query: ListFilteredMails,
      args: ({ props: { route } }) => ({ query: Struct.pick(route.search, ["before"]) }),
    },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(address.push().pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common } = messages;
      const { mailFilters: own } = texts.support;
      const days = format.number(filteredDays);
      const add = { label: own.add, href: StaffRoute.MailFilters.href({ search: { edit: "new" } }) };

      return Page(h, {
        props: { title: texts.titles.MailFilters },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Heading(h, page.title(h.h1), add),
            Front(h, {
              props: { title: h.props.route.search.edit === "new" ? own.add : null, name: "edit" },
              slots: {
                form: AddForm(h, {
                  props: {
                    subject: null,
                    initial: { field: "sender", operator: "is", value: "", sparesCustomers: true },
                  },
                  onEmit: { Sent: () => Message.Saved() },
                  view: (form) => {
                    const fields = Fields.of(h, words, form);
                    const whole = form.whole.value;
                    const { field, operator } = whole;
                    const example = operator === "domain" ? own.domain : field === "sender" && own.address;
                    return fields.form(
                      h.div.class("columns columns-s").children(
                        fields.select(
                          {
                            ...fields.cell("field"),
                            // Another part of a mail may be compared in other ways.
                            set: (next) => ({
                              ...whole,
                              field: next,
                              operator: Array.contains(filterOperators[next], operator)
                                ? operator
                                : filterOperators[next][0],
                            }),
                          },
                          {
                            label: own.field,
                            options: Array.map(MailFilterField.literals, (value) => ({
                              value,
                              label: own.fields[value],
                            })),
                          },
                        ),
                        fields.select(fields.cell("operator"), {
                          label: texts.views.operator,
                          options: Array.map(filterOperators[field], (value) => ({
                            value,
                            label: own.operators[value],
                          })),
                        }),
                      ),
                      fields.text(fields.cell("value"), {
                        label: own.value,
                        hint: example === false ? own.anyCase : example,
                      }),
                      fields.checkbox(fields.cell("sparesCustomers"), { label: own.spares }),
                      Option.match(asFilter(whole), {
                        onNone: () => null,
                        onSome: (filter) => Matches(h, { props: { filter } }),
                      }),
                      fields.finish(common.save, StaffRoute.MailFilters.href()),
                    );
                  },
                }),
              },
            }),
            Loaded(h, words, h.queries.filters, (filters) =>
              Table(h, words, {
                rows: filters,
                key: ({ id }) => id,
                empty: { text: own.empty, add },
                columns: [
                  { name: own.field, cell: ({ field }) => own.fields[field] },
                  { name: texts.views.operator, cell: ({ operator }) => own.operators[operator] },
                  {
                    name: own.value,
                    isName: true,
                    cell: ({ sparesCustomers, value }) =>
                      h.div.children(value, sparesCustomers && h.div.class("faint small").children(own.spares)),
                  },
                  { name: own.admin, cell: ({ admin }) => admin },
                  { name: own.latest, cell: ({ latestAt }) => latestAt !== null && Recent(h, words, latestAt) },
                  { name: own.kept(days), isNumber: true, cell: ({ kept }) => format.number(kept) },
                  {
                    name: null,
                    cell: ({ id, value }) =>
                      Menu(h, {
                        key: id,
                        props: {
                          subject: id,
                          about: value,
                          entries: [
                            {
                              name: "remove",
                              label: common.remove,
                              icon: "delete",
                              isBad: true,
                              doubt: { question: own.question(value) },
                            },
                          ],
                        },
                      }),
                  },
                ],
              }),
            ),
            Part(
              h,
              { title: own.mails },
              Loaded(h, words, h.queries.mails, (mails) =>
                h.div.class("stack").children(
                  Table(h, words, {
                    rows: mails.entries,
                    key: ({ id }) => id,
                    empty: { text: own.noMails, add: null },
                    columns: [
                      {
                        name: own.fields.subject,
                        cell: (mail) =>
                          visit.sees("LogEntry")
                            ? h.a
                                .attr("href", StaffRoute.LogEntry.href({ params: { id: mail.id } }))
                                .children(subjectIn(texts, mail))
                            : subjectIn(texts, mail),
                      },
                      { name: own.fields.sender, cell: ({ sender }) => sender },
                      {
                        name: texts.titles.Customer,
                        cell: ({ customer }) => customer !== null && CustomerLink(h, words, visit, customer),
                      },
                      { name: texts.logs.incoming.filter, cell: ({ filter }) => filter },
                      { name: messages.document.day, cell: ({ createdAt }) => Recent(h, words, createdAt) },
                    ],
                  }),
                  Pager(h, h.props.route.search.before, mails, (search) => StaffRoute.MailFilters.href({ search })),
                ),
              ),
            ),
          ),
      });
    },
  })
  .pipe(
    Component.provide([ListMailFilters.layer, ListFilteredMails.layer, AddMailFilter.layer, RemoveMailFilter.layer]),
  );
