/** A program in which people sign in with their sign-in here: how that goes, what the program is told, and its secrets. */
import { Array, Schema, Struct } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Copyable } from "#components/Copyable";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Breaking, Facts, Moment, Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { ApplicationInput, type ApplicationView } from "#domain/Applications";
import { daysShown } from "#domain/Connections";
import { ApplicationId, SecretId } from "#domain/Ids";

import { commands, queries } from "../../Client.ts";
import { UserLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import {
  ApplicationInputs,
  discoveryIn,
  membersLayers,
  membersOf,
  membersQueries,
  type Values,
} from "./ApplicationParts.ts";
import { LastDays, LastTest, State } from "./ConnectionParts.ts";
import { ConnectionTest } from "./ConnectionTest.ts";
import { replacing, SecretList } from "./SecretParts.ts";

const group = "applications";

class GetApplication extends UiHttpApi.QueryService<GetApplication>()("staff/GetApplication", {
  ...queries,
  group,
  endpoint: "get",
}) {}
class EditApplication extends UiHttpApi.CommandService<EditApplication>()("staff/EditApplication", {
  ...commands,
  group,
  endpoint: "edit",
}) {}
class RemoveApplication extends UiHttpApi.CommandService<RemoveApplication>()("staff/RemoveApplication", {
  ...commands,
  group,
  endpoint: "remove",
}) {}
class ReplaceSecret extends UiHttpApi.CommandService<ReplaceSecret>()("staff/ReplaceApplicationSecret", {
  ...commands,
  group,
  endpoint: "replaceSecret",
}) {}
class EndSecret extends UiHttpApi.CommandService<EndSecret>()("staff/EndApplicationSecret", {
  ...commands,
  group,
  endpoint: "endSecret",
}) {}

const EditForm = Form.about("EditForm", ApplicationId, {
  input: ApplicationInput,
  command: EditApplication,
  args: (payload, id) => ({ params: { id }, payload }),
});
const encoded = Form.filled(ApplicationInput);
const filled = (application: ApplicationView): Values =>
  encoded(Struct.pick(application, Struct.keys(ApplicationInput.fields)));

const Replacing = replacing(ApplicationId, ReplaceSecret);
const EndButton = Action.make("EndButton", Schema.Struct({ id: ApplicationId, secret: SecretId }), {
  command: EndSecret,
  needs: "settings.delete",
  args: (params) => ({ params }),
});
const Menu = More.make("Menu", ApplicationId, {
  remove: More.doing({
    command: RemoveApplication,
    needs: "settings.delete",
    args: (id: ApplicationId) => ({ params: { id } }),
    backTo: () => StaffRoute.Connections.href({ search: { kind: "signIn" } }),
  }),
});

/** One below the other, or nothing if there is none. */
const listed = <M>(h: Html.H<M>, all: ReadonlyArray<string>) =>
  Array.isReadonlyArrayNonEmpty(all)
    ? h.ul.children(...Array.map(all, (each) => h.li.key(each).children(Breaking(h, each))))
    : null;

const Message = UiSchema.TaggedEnum({ Saved: {} });

const { Application: address } = Router.navigable(StaffRoute);

export const Application = Html.component({
  name: "Application",
  props: Schema.Struct({ route: StaffRoute.subset(["Application"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    application: { query: GetApplication, args: ({ props: { route } }) => ({ params: route.params }) },
    ...membersQueries,
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(address.push({ params: $.props.route.params }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { connections, setup } = texts;
      const own = setup.applications;
      const { params, search } = h.props.route;
      const { id } = params;
      const here = StaffRoute.Application.href({ params });
      const { choices, groups, products } = h.queries;
      const members = membersOf({ choices, groups, products });

      return LoadedPage(h, words, h.queries.application, ({ application, signIns, standing }) => {
        const { failures, lately, secrets, today } = signIns;
        const { name } = application;

        return Page(h, {
          props: { title: name },
          view: (page) =>
            h.section
              .key(id)
              .class("stack stack-l")
              .children(
                Head(h, {
                  title: page.title(h.h1),
                  state: State(h, words, texts, standing),
                  about: h.a
                    .attrs({ href: application.address.href, rel: "external" })
                    .children(Breaking(h, application.address.host)),
                  actions: [
                    ConnectionTest(h, { props: { connection: { _tag: "Application", id }, name, look: "main" } }),
                    Opening(h, {
                      key: "edit",
                      props: {
                        label: messages.common.edit,
                        href: StaffRoute.Application.href({ params, search: { do: "edit" } }),
                      },
                    }),
                    Menu(h, {
                      props: {
                        subject: id,
                        entries: [
                          {
                            name: "remove",
                            label: messages.common.remove,
                            icon: "delete",
                            isBad: true,
                            doubt: { question: own.question(name), consequence: own.consequence },
                          },
                        ],
                      },
                    }),
                  ],
                }),
                Figures(h, [
                  [own.lastSignIn, standing.succeededAt === null ? "–" : Moment(h, words, standing.succeededAt)],
                  [own.people, format.number(application.people)],
                  [own.today, format.number(today.done)],
                  [own.failedToday, format.number(today.failed)],
                ]),
                LastDays(h, words, texts, standing.days),
                h.div.class("columns columns-l").children(
                  LastTest(h, words, texts, standing.test),
                  h.section.class("card stack").children(
                    h.h2(connections.configuration),
                    Facts(h, [
                      [own.discovery, Copyable(h, { key: "discovery", props: { text: discoveryIn(visit.site) } })],
                      [own.clientId, Copyable(h, { key: "client", props: { text: id } })],
                      [own.returnAddresses, listed(h, application.returnAddresses)],
                      [own.signOutAddresses, listed(h, application.signOutAddresses)],
                      [own.noticeAddress, application.noticeAddress?.href ?? "–"],
                      [own.runs, own.places[application.keepsSecret ? "server" : "device"]],
                      [own.groups, listed(h, Array.map(application.groups, Struct.get("name")))],
                    ]),
                  ),
                ),
                application.keepsSecret &&
                  SecretList(h, words, texts, {
                    secrets,
                    name: connections.shared.client,
                    replacing: StaffRoute.Application.href({ params, search: { do: "secret" } }),
                    ending: (former) =>
                      EndButton(h, {
                        key: former.id,
                        props: {
                          subject: { id, secret: former.id },
                          label: connections.shared.end,
                          look: "text",
                          doubt: { question: connections.shared.ending, consequence: words.messages.keys.consequence },
                        },
                      }),
                  }),
                Array.isReadonlyArrayNonEmpty(failures) &&
                  Part(
                    h,
                    { title: own.failures },
                    Table(h, words, {
                      rows: failures,
                      key: ({ why }) => why,
                      empty: { add: null },
                      columns: [
                        { name: own.reason, cell: ({ why }) => own.why[why] },
                        {
                          name: connections.lastDays(format.count(daysShown.onPage)),
                          isNumber: true,
                          cell: ({ count }) => format.number(count),
                        },
                        { name: own.last, cell: ({ lastAt }) => Recent(h, words, lastAt) },
                      ],
                    }),
                  ),
                lately !== null &&
                  Array.isReadonlyArrayNonEmpty(lately) &&
                  Part(
                    h,
                    { title: own.lately },
                    Table(h, words, {
                      rows: lately,
                      key: (person) => person.id,
                      empty: { add: null },
                      columns: [
                        { name: setup.name, cell: (person) => UserLink(h, visit, person) },
                        { name: own.lastSignIn, cell: ({ at }) => Recent(h, words, at) },
                      ],
                    }),
                  ),
                Front(h, {
                  props: {
                    title: search.do === undefined ? null : search.do === "edit" ? name : connections.shared.replacing,
                    name: "do",
                  },
                  slots: {
                    form:
                      search.do === undefined
                        ? null
                        : search.do === "secret"
                          ? Replacing(h, { props: { subject: id, label: connections.shared.client, back: here } })
                          : EditForm(h, {
                              props: { subject: id, initial: filled(application) },
                              onEmit: { Sent: () => Message.Saved() },
                              view: (form) => ApplicationInputs(h, words, texts, form, members, here),
                            }),
                  },
                }),
              ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      GetApplication.layer,
      EditApplication.layer,
      RemoveApplication.layer,
      ReplaceSecret.layer,
      EndSecret.layer,
      ...membersLayers,
    ]),
  );
