/** The accounts that get to files of a website by FTP, beside that of the service itself. */
import { Option, Redacted, Schema } from "effect";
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
import { Breaking } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { minimumLength } from "#domain/Password";
import { OwnServiceView } from "#domain/Services";
import { NewFtpAccount, PasswordChange } from "#domain/SiteTools";

import { commands, outside } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { hrefOf, visit } from "./Address.ts";

const group = "siteTools";
const FtpTag = Query.Tag("siteFtp");

class ListFtp extends UiHttpApi.QueryService<ListFtp>()("customer/ListFtp", {
  ...outside,
  group,
  endpoint: "ftp",
  staleTime: "5 minutes",
  tags: [...known.tags, FtpTag],
}) {}

const changing = { ...commands, group, invalidates: () => [FtpTag] } as const;
class AddFtp extends UiHttpApi.CommandService<AddFtp>()("customer/AddFtp", { ...changing, endpoint: "addFtp" }) {}
class RemoveFtp extends UiHttpApi.CommandService<RemoveFtp>()("customer/RemoveFtp", {
  ...changing,
  endpoint: "removeFtp",
}) {}
class SetFtpPassword extends UiHttpApi.CommandService<SetFtpPassword>()("customer/SetFtpPassword", {
  ...changing,
  endpoint: "setFtpPassword",
}) {}

const One = Schema.Struct({ id: ServiceId, account: Schema.String });
const AddForm = Form.about("FtpForm", ServiceId, {
  input: NewFtpAccount,
  command: AddFtp,
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
});
const PasswordForm = Form.about("FtpPasswordForm", One, {
  input: PasswordChange,
  command: SetFtpPassword,
  args: (payload, params) => ({ params, payload }),
  isOnceOnly: true,
});
const RemoveButton = Action.make("RemoveFtp", One, { command: RemoveFtp, args: (params) => ({ params }) });

const Message = UiSchema.TaggedEnum({ Changed: {} });

export const FtpUsers = Html.component({
  name: "FtpUsers",
  props: Schema.Struct({
    service: OwnServiceView,
    /** Whether a form stands in front of the page, and whose password it is about. Without one it is for a new account. */
    isOpen: Schema.Boolean,
    user: Schema.NullOr(Schema.String),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: { found: { query: ListFtp, args: ({ props: { service } }) => ({ params: { id: service.id } }) } },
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
      const { ftp: own } = tools;
      const { isOpen, service, user } = h.props;
      const { id } = service;
      const naming = Option.getOrNull(AsyncResult.value(h.queries.found))?.naming;
      const hint = mail.passwordHint(format.number(minimumLength));
      return h.div.children(
        Part(
          h,
          {
            title: own.title,
            more: h.a
              .attrs({
                href: hrefOf(service, "tools", { form: "ftp" }),
                "aria-label": common.about(common.new, own.one),
              })
              .children(common.new),
          },
          Loaded(h, words, h.queries.found, ({ accounts }) =>
            Table(h, words, {
              rows: accounts,
              key: ({ username }) => username,
              empty: { text: own.none, add: null },
              columns: [
                {
                  name: mail.username,
                  cell: ({ username }) => Copyable(h, { key: username, props: { text: username, isName: true } }),
                },
                { name: tools.wordpress.folder, cell: ({ folder }) => Breaking(h, folder) },
                {
                  name: null,
                  cell: ({ username }) =>
                    h.div.class("row").children(
                      h.a
                        .attrs({
                          href: hrefOf(service, "tools", { form: "ftp", address: username }),
                          "aria-label": common.about(mail.newPassword, username),
                        })
                        .children(mail.newPassword),
                      RemoveButton(h, {
                        key: username,
                        props: {
                          subject: { id, account: username },
                          label: common.remove,
                          look: "text",
                          object: username,
                          doubt: { question: own.removal(username), consequence: own.filesStay },
                          success: own.removed,
                        },
                      }),
                    ),
                },
              ],
            }),
          ),
        ),
        Front(h, {
          props: { title: !isOpen ? null : user === null ? own.create : mail.newPassword, name: "form" },
          slots: {
            form:
              isOpen &&
              (user === null
                ? AddForm(h, {
                    props: {
                      subject: id,
                      initial: { name: "", folder: "", password: Redacted.make("") },
                      success: own.done,
                    },
                    onEmit: { Sent: () => Message.Changed() },
                    view: (form) => {
                      const fields = Fields.of(h, words, form);
                      return fields.form(
                        fields.text(fields.cell("name"), {
                          label: mail.username,
                          hint: naming && own.full(`${naming.before}${fields.cell("name").value}${naming.after}`),
                        }),
                        fields.text(fields.cell("folder"), {
                          label: tools.wordpress.folder,
                          none: tools.wordpress.whole,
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
                      subject: { id, account: user },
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
                        fields.submit(common.save),
                      );
                    },
                  })),
          },
        }),
      );
    },
  })
  .pipe(Component.provide([ListFtp.layer, AddFtp.layer, RemoveFtp.layer, SetFtpPassword.layer]));
