/** The databases of a website, with who gets into each. */
import { Array, Option, Redacted, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Query, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Copyable } from "#components/Copyable";
import { known } from "#components/Everything";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Facts } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { minimumLength } from "#domain/Password";
import { OwnServiceView } from "#domain/Services";
import { NewDatabase, PasswordChange } from "#domain/SiteTools";

import { commands, outside } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { hrefOf, visit } from "./Address.ts";
import { sizeOf } from "./Used.ts";

const group = "siteTools";
const DatabasesTag = Query.Tag("siteDatabases");

class ListDatabases extends UiHttpApi.QueryService<ListDatabases>()("customer/ListDatabases", {
  ...outside,
  group,
  endpoint: "databases",
  staleTime: "5 minutes",
  tags: [...known.tags, DatabasesTag],
}) {}

const changing = { ...commands, group, invalidates: () => [DatabasesTag] } as const;
class AddDatabase extends UiHttpApi.CommandService<AddDatabase>()("customer/AddDatabase", {
  ...changing,
  endpoint: "addDatabase",
}) {}
class RemoveDatabase extends UiHttpApi.CommandService<RemoveDatabase>()("customer/RemoveDatabase", {
  ...changing,
  endpoint: "removeDatabase",
}) {}
class SetDatabasePassword extends UiHttpApi.CommandService<SetDatabasePassword>()("customer/SetDatabasePassword", {
  ...changing,
  endpoint: "setDatabasePassword",
}) {}

const AddForm = Form.about("DatabaseForm", ServiceId, {
  input: NewDatabase,
  command: AddDatabase,
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
});
const PasswordForm = Form.about("DatabasePasswordForm", Schema.Struct({ id: ServiceId, user: Schema.String }), {
  input: PasswordChange,
  command: SetDatabasePassword,
  args: (payload, params) => ({ params, payload }),
  isOnceOnly: true,
});
const RemoveButton = Action.make("RemoveDatabase", Schema.Struct({ id: ServiceId, database: Schema.String }), {
  command: RemoveDatabase,
  args: (params) => ({ params }),
});

const Message = UiSchema.TaggedEnum({ Changed: {} });

export const Databases = Html.component({
  name: "Databases",
  props: Schema.Struct({
    service: OwnServiceView,
    /** Whether a form stands in front of the page, and whose password it is about. Without one it is for a new database. */
    isOpen: Schema.Boolean,
    user: Schema.NullOr(Schema.String),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: { found: { query: ListDatabases, args: ({ props: { service } }) => ({ params: { id: service.id } }) } },
})
  .make({
    init: () => null,
    // Goes back to the page behind the form.
    update: { Changed: ($) => $.run(visit($.props.service, "tools").pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { common } = messages;
      const { mail, tools } = texts.services;
      const { databases: own } = tools;
      const { isOpen, service, user } = h.props;
      const { id } = service;
      const found = Option.getOrNull(AsyncResult.value(h.queries.found));
      const hint = mail.passwordHint(format.number(minimumLength));
      return h.div.children(
        Part(
          h,
          {
            title: own.title,
            more: h.a
              .attrs({
                href: hrefOf(service, "tools", { form: "database" }),
                "aria-label": common.about(common.new, own.one),
              })
              .children(common.new),
          },
          Loaded(h, words, h.queries.found, ({ databases, host }) =>
            h.div.class("stack").children(
              Table(h, words, {
                rows: databases,
                key: ({ name }) => name,
                empty: { text: own.none, add: null },
                columns: [
                  {
                    name: own.one,
                    cell: ({ name }) => Copyable(h, { key: name, props: { text: name, isName: true } }),
                  },
                  {
                    name: own.users,
                    cell: ({ name, users }) =>
                      h.div.class("stack stack-s").children(
                        ...Array.map(users, (each) =>
                          h.div.class("row").children(
                            // The user of a database mostly has its name, and can get into several.
                            Copyable(h, { key: `${each} ${name}`, props: { text: each, isName: true } }),
                            h.a
                              .attrs({
                                href: hrefOf(service, "tools", { form: "database", address: each }),
                                "aria-label": common.about(mail.newPassword, each),
                              })
                              .children(mail.newPassword),
                          ),
                        ),
                      ),
                  },
                  {
                    name: mail.used,
                    isNumber: true,
                    cell: ({ usedMegabytes }) => usedMegabytes !== null && sizeOf(words, usedMegabytes),
                  },
                  {
                    name: null,
                    cell: ({ name }) =>
                      RemoveButton(h, {
                        key: name,
                        props: {
                          subject: { id, database: name },
                          label: common.remove,
                          look: "text",
                          object: name,
                          doubt: { question: own.removal(name), consequence: own.lost },
                          success: own.removed,
                        },
                      }),
                  },
                ],
              }),
              databases.length > 0 && Facts(h, [[own.host, Copyable(h, { props: { text: host, isName: true } })]]),
            ),
          ),
        ),
        Front(h, {
          props: { title: !isOpen ? null : user === null ? own.create : mail.newPassword, name: "form" },
          slots: {
            form:
              isOpen &&
              (user === null
                ? AddForm(h, {
                    props: { subject: id, initial: { name: "", password: Redacted.make("") }, success: own.done },
                    onEmit: { Sent: () => Message.Changed() },
                    view: (form) => {
                      const fields = Fields.of(h, words, form);
                      return fields.form(
                        fields.text(fields.cell("name"), {
                          label: own.name,
                          hint:
                            found === null
                              ? undefined
                              : tools.ftp.full(
                                  `${found.naming.before}${fields.cell("name").value}${found.naming.after}`,
                                ),
                        }),
                        fields.password(fields.cell("password"), {
                          label: mail.password,
                          hint,
                          autocomplete: "new-password",
                        }),
                        fields.submit(common.add),
                      );
                    },
                  })
                : PasswordForm(h, {
                    key: user,
                    props: {
                      subject: { id, user },
                      initial: { password: Redacted.make("") },
                      success: own.passwordChanged,
                    },
                    onEmit: { Sent: () => Message.Changed() },
                    view: (form) => {
                      const fields = Fields.of(h, words, form);
                      return fields.form(
                        fields.password(fields.cell("password"), {
                          label: common.about(mail.newPassword, user),
                          hint,
                          autocomplete: "new-password",
                        }),
                        h.p.class("faint").children(own.toldToPrograms),
                        fields.submit(common.save),
                      );
                    },
                  })),
          },
        }),
      );
    },
  })
  .pipe(Component.provide([ListDatabases.layer, AddDatabase.layer, RemoveDatabase.layer, SetDatabasePassword.layer]));
