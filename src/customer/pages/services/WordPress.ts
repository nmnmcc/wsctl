/** Each WordPress of a website: where it is, which version it has, and the way into it. */
import { Option, Redacted, Schema } from "effect";
import { Command, Component, Query, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { known } from "#components/Everything";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Leave } from "#components/Leave";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Table } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import { ServiceId } from "#domain/Ids";
import { minimumLength } from "#domain/Password";
import { OwnServiceView } from "#domain/Services";
import { NewWordPress } from "#domain/SiteTools";
import { HostName } from "#domain/Text";

import { commands, outside } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { hrefOf, visit as going } from "./Address.ts";

const group = "siteTools";
const WordPressTag = Query.Tag("wordPress");

class ListWordPress extends UiHttpApi.QueryService<ListWordPress>()("customer/ListWordPress", {
  ...outside,
  group,
  endpoint: "wordPress",
  staleTime: "5 minutes",
  tags: [...known.tags, WordPressTag],
}) {}

const changing = { ...commands, group, invalidates: () => [WordPressTag] } as const;
class InstallWordPress extends UiHttpApi.CommandService<InstallWordPress>()("customer/InstallWordPress", {
  ...changing,
  endpoint: "installWordPress",
}) {}
class UpdateWordPress extends UiHttpApi.CommandService<UpdateWordPress>()("customer/UpdateWordPress", {
  ...changing,
  endpoint: "updateWordPress",
}) {}
class EnterWordPress extends UiHttpApi.CommandService<EnterWordPress>()("customer/EnterWordPress", {
  ...commands,
  group,
  endpoint: "enterWordPress",
  invalidates: () => [],
}) {}

const InstallForm = Form.about("WordPressForm", ServiceId, {
  input: NewWordPress,
  command: InstallWordPress,
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
});
const One = Schema.Struct({ id: ServiceId, site: Schema.String });
const UpdateButton = Action.make("UpdateWordPress", One, {
  command: UpdateWordPress,
  args: (params) => ({ params }),
});
const EnterButton = Action.make("EnterWordPress", One, { command: EnterWordPress, args: (params) => ({ params }) });

/** Where a WordPress is, as people read it: without what every address begins with. */
const shownAt = ({ format }: Wording, { hostname, pathname }: URL): string => {
  const host = Option.match(Schema.decodeOption(HostName)(hostname), {
    onNone: () => hostname,
    onSome: format.host,
  });
  return pathname === "/" ? host : `${host}${pathname}`;
};

const Message = UiSchema.TaggedEnum({ Installed: {}, Entered: { url: Schema.URL } });

export const WordPress = Html.component({
  name: "WordPress",
  props: Schema.Struct({
    service: OwnServiceView,
    /** Whether the form for a new one stands in front of the page. */
    isAdding: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { found: { query: ListWordPress, args: ({ props: { service } }) => ({ params: { id: service.id } }) } },
})
  .make({
    init: () => null,
    update: {
      // Goes back to the page behind the form.
      Installed: ($) => $.run(going($.props.service, "tools").pipe(Command.asNoop)),
      Entered: ($, { url }) => $.run(Leave.make({ to: url.href }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common } = messages;
      const { mail, tools } = texts.services;
      const { wordpress: own } = tools;
      const { isAdding, service } = h.props;
      const { id } = service;
      return h.div.children(
        Part(
          h,
          {
            // A name, which is the same in every language.
            title: "WordPress",
            more: h.a
              .attrs({
                href: hrefOf(service, "tools", { form: "wordpress" }),
                "aria-label": common.about(common.new, "WordPress"),
              })
              .children(common.new),
          },
          Loaded(h, words, h.queries.found, ({ signsIn, sites, updates }) =>
            Table(h, words, {
              rows: sites,
              key: (site) => site.id,
              empty: { text: own.none, add: null },
              columns: [
                {
                  name: own.address,
                  cell: ({ url }) => h.a.attrs({ href: url.href }).children(h.b(shownAt(words, url))),
                },
                { name: own.title, cell: ({ title }) => title },
                {
                  name: own.version,
                  cell: ({ newest, version }) =>
                    newest === null || newest === version ? version : own.outdated(version, newest),
                },
                {
                  name: null,
                  cell: ({ id: site, newest, url, version }) =>
                    h.div.class("row").children(
                      signsIn &&
                        EnterButton(h, {
                          key: `enter ${site}`,
                          props: { subject: { id, site }, label: own.enter, look: "text", object: url.href },
                          onEmit: { Done: ({ result }) => Message.Entered({ url: result }) },
                        }),
                      updates &&
                        newest !== version &&
                        UpdateButton(h, {
                          key: `update ${site}`,
                          props: {
                            subject: { id, site },
                            label: own.update,
                            look: "text",
                            object: url.href,
                            doubt: { question: own.updating(url.href), consequence: own.mayBreak },
                            success: own.updated,
                          },
                        }),
                    ),
                },
              ],
            }),
          ),
        ),
        Front(h, {
          props: { title: isAdding ? own.create : null, name: "form" },
          slots: {
            form:
              isAdding &&
              InstallForm(h, {
                props: {
                  subject: id,
                  initial: {
                    folder: "",
                    username: "",
                    email: visit.session?.email ?? "",
                    password: Redacted.make(""),
                  },
                  success: own.done,
                },
                onEmit: { Sent: () => Message.Installed() },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  return fields.form(
                    fields.text(fields.cell("folder"), {
                      label: own.folder,
                      none: own.whole,
                    }),
                    fields.text(fields.cell("username"), { label: own.username }),
                    fields.text(fields.cell("email"), { label: own.email, type: "email" }),
                    fields.password(fields.cell("password"), {
                      label: mail.password,
                      hint: mail.passwordHint(format.number(minimumLength)),
                      autocomplete: "new-password",
                    }),
                    fields.submit(own.install),
                  );
                },
              }),
          },
        }),
      );
    },
  })
  .pipe(Component.provide([ListWordPress.layer, InstallWordPress.layer, UpdateWordPress.layer, EnterWordPress.layer]));
