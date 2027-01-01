/** A range of IP addresses, and the services that have or had them. */
import { Array, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Close, Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Figures, Head } from "#components/Record";
import { Words } from "#components/Words";
import { IpRangeId } from "#domain/Ids";
import { writtenAs } from "#domain/Network";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { IpAssignments } from "./IpAssignments.ts";
import { EditForm, EditIpRange, filled, ListRangedServers, RangeInputs } from "./IpRangeForm.ts";

class GetIpRange extends UiHttpApi.QueryService<GetIpRange>()("staff/GetIpRange", {
  ...queries,
  group: "setup",
  endpoint: "ipRange",
}) {}
class RemoveIpRange extends UiHttpApi.CommandService<RemoveIpRange>()("staff/RemoveIpRange", {
  ...commands,
  group: "setup",
  endpoint: "removeIpRange",
}) {}

const Menu = More.make("IpRangeMenu", IpRangeId, {
  remove: More.doing({
    command: RemoveIpRange,
    needs: "settings.delete",
    args: (id: IpRangeId) => ({ params: { id } }),
    backTo: () => StaffRoute.IpRanges.href(),
  }),
});

const Message = UiSchema.TaggedEnum({ Saved: {} });

export const IpRange = Html.component({
  name: "IpRange",
  props: Schema.Struct({ route: StaffRoute.subset(["IpRange"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    range: { query: GetIpRange, args: ({ props: { route } }) => ({ params: route.params }) },
    servers: { query: ListRangedServers, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(Close.make({ name: "form" }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { params, search } = h.props.route;
      const { catalog, setup } = texts;
      const own = setup.ipRanges;
      const { format, messages } = words;
      const back = StaffRoute.IpRange.href({ params });
      return LoadedPage(
        h,
        words,
        AsyncResult.all({ range: h.queries.range, servers: h.queries.servers }),
        ({ range, servers }) => {
          const { first, gateway, given, id, kept, last, name, network, size } = range;
          const here = Array.filter(servers, (server) => Array.contains(range.servers, server.id));
          return Page(h, {
            props: { title: name },
            view: (page) =>
              h.section.class("stack stack-l").children(
                Head(h, {
                  title: page.title(h.h1),
                  actions: [
                    Opening(h, {
                      props: {
                        label: own.edit,
                        href: StaffRoute.IpRange.href({ params, search: { form: "edit" } }),
                        look: "side",
                      },
                    }),
                    Menu(h, {
                      props: {
                        subject: id,
                        entries: More.possible([
                          {
                            name: "remove",
                            label: messages.common.remove,
                            icon: "delete",
                            isBad: true,
                            doubt: { question: catalog.question(name), consequence: catalog.consequence },
                          },
                        ]),
                      },
                    }),
                  ],
                }),
                Figures(h, [
                  [own.network, writtenAs(network)],
                  [own.gateway, gateway],
                  [own.first, first],
                  [own.last, last],
                  [own.kept, Array.isReadonlyArrayEmpty(kept) ? null : format.list(kept)],
                  [
                    own.used,
                    size === null
                      ? format.number(given)
                      : setup.servers.ofAll(format.number(given), format.number(size)),
                  ],
                  [
                    own.servers,
                    Array.isReadonlyArrayEmpty(here) ? null : format.list(Array.map(here, (server) => server.name)),
                  ],
                ]),
                IpAssignments(h, { props: { of: { _tag: "Range", id }, before: search.before } }),
                Front(h, {
                  props: {
                    name: "form",
                    title: search.form === "edit" && visit.may("settings.change") ? own.edit : null,
                  },
                  slots: {
                    form:
                      search.form === "edit" && visit.may("settings.change")
                        ? EditForm(h, {
                            props: { subject: id, initial: filled(range) },
                            onEmit: { Sent: () => Message.Saved() },
                            view: (form) => RangeInputs(h, words, texts, form, servers, back),
                          })
                        : null,
                  },
                }),
              ),
          });
        },
      );
    },
  })
  .pipe(
    Component.provide([GetIpRange.layer, ListRangedServers.layer, EditIpRange.layer, RemoveIpRange.layer, Close.layer]),
  );
