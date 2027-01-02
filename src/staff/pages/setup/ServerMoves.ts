/** The services of a server whose accounts somebody has taken to another one, and their change to that. */
import { Array, Option, pipe, Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { explain } from "#components/Failure";
import * as Fields from "#components/Fields";
import { Filter, FilterChoice } from "#components/Filter";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Status } from "#components/Show";
import { Rows } from "#components/Table";
import { told as toastOf } from "#components/Toasts";
import { Words } from "#components/Words";
import { Refused } from "#domain/Errors";
import { ServerId } from "#domain/Ids";
import { type MovableService, type MovesFound, ServerMove, ServerMoveResult } from "#domain/ServerMoves";

import { commands, outside } from "../../Client.ts";
import { CustomerLink, ServiceLink, serviceTitle } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Trouble } from "./ServerConnection.ts";

class GetMoves extends UiHttpApi.QueryService<GetMoves>()("staff/GetServerMoves", {
  ...outside,
  group: "serverMoves",
  endpoint: "view",
}) {}
class Move extends UiHttpApi.CommandService<Move>()("staff/MoveServices", {
  ...commands,
  group: "serverMoves",
  endpoint: "move",
}) {}

const MoveForm = Form.about("MoveServicesForm", ServerId, {
  input: ServerMove,
  command: Move,
  needs: "services.change",
  args: (payload, id) => ({ params: { id }, payload }),
});

const Message = UiSchema.TaggedEnum({ Moved: { result: ServerMoveResult } });
const isReady = ({ hindrance }: MovableService) => hindrance === null;

export const ServerMoves = Html.component({
  name: "ServerMoves",
  props: Schema.Struct({ route: StaffRoute.subset(["ServerMoves"]) }),
  /** What could not be moved the last time, and why. */
  model: Schema.Struct({ left: ServerMoveResult.fields.left }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    moves: {
      query: GetMoves,
      args: ({
        props: {
          route: { params, search },
        },
      }) => ({ params, query: search }),
    },
  },
})
  .make({
    init: () => ({ left: [] }),
    update: {
      Moved: ($, { result: { left, moved } }) =>
        $.set({ left }).send(
          ToastProvider,
          toastOf($.reads.texts.comparison.move.moved($.reads.words.format.count(moved))),
        ),
    },
    view: (h, { left }) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const own = texts.comparison.move;
      const { params, search } = h.props.route;
      const { id } = params;

      const moving = (
        { to }: Extract<MovesFound, { _tag: "Told" }>,
        rows: Array.NonEmptyReadonlyArray<MovableService>,
      ) =>
        MoveForm(h, {
          // Another server has other accounts, and nothing that was chosen for this one.
          key: to.id,
          props: { subject: id, initial: { toId: to.id, services: [], isMailed: true }, success: null },
          onEmit: { Sent: ({ result }) => Message.Moved({ result }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { set, value } = form.whole;
            return fields.sections(
              form.control(h, "services", (within, tell) =>
                Rows(within, words, {
                  rows,
                  key: ({ service }) => service.id,
                  choosing: {
                    chosen: Array.filter(rows, ({ service }) => Array.contains(value.services, service.id)),
                    onChosen: (next) => tell(set({ ...value, services: Array.map(next, ({ service }) => service.id) })),
                    isOff: (row) => !isReady(row),
                    name: ({ service }) => serviceTitle(words, texts, service),
                  },
                  columns: [
                    {
                      name: texts.titles.Service,
                      cell: ({ service }) => ServiceLink(within, words, visit, service),
                    },
                    {
                      name: texts.comparison.customer,
                      cell: ({ customer }) => CustomerLink(within, words, visit, customer),
                    },
                    { name: texts.comparison.username, cell: ({ username }) => username },
                    {
                      name: own.leading,
                      cell: ({ leading }) => leading && messages.vocabulary.leading[leading],
                    },
                    {
                      name: to.name,
                      cell: ({ hindrance }) =>
                        hindrance === null
                          ? Status(within, "good", own.there)
                          : Status(within, "warn", explain(new Refused(hindrance), words)),
                    },
                  ],
                }),
              ),
              h.div
                .class("card")
                .children(
                  fields.checkbox(fields.cell("isMailed"), { label: own.notify, hint: own.notifyHint }),
                  fields.submit(own.submit(format.count(value.services.length))),
                ),
            );
          },
        });

      const told = (found: Extract<MovesFound, { _tag: "Told" }>) => {
        const { services } = found;
        const ready = Array.filter(services, isReady).length;
        return [
          Figures(h, [
            [own.ready, format.number(ready)],
            [own.missing, format.number(services.length - ready)],
          ]),
          Array.isReadonlyArrayNonEmpty(services) ? moving(found, services) : h.p.class("empty").children(own.none),
        ];
      };

      return LoadedPage(h, words, h.queries.moves, ({ found, server, targets }) =>
        Page(h, {
          props: { title: texts.titles.ServerMoves },
          view: (page) =>
            h.section.class("stack stack-l").children(
              Head(h, { title: page.title(h.h1), about: own.about(server.name) }),
              Array.isReadonlyArrayEmpty(targets)
                ? h.p.class("empty").children(own.noTarget)
                : Filter(
                    h,
                    FilterChoice({
                      label: own.target,
                      name: "to",
                      value: search.to,
                      none: messages.common.choose,
                      options: Array.map(targets, ({ id: value, name: label }) => ({ value, label })),
                    }),
                  ),
              Array.isReadonlyArrayNonEmpty(left) &&
                Part(
                  h,
                  { title: own.left },
                  Rows(h, words, {
                    rows: left,
                    key: ({ service }) => service.id,
                    columns: [
                      { name: texts.titles.Service, cell: ({ service }) => ServiceLink(h, words, visit, service) },
                      { name: texts.comparison.take.why, cell: (refused) => explain(new Refused(refused), words) },
                    ],
                  }),
                ),
              ...pipe(
                Option.fromNullishOr(found),
                Option.match({
                  onNone: () => [],
                  onSome: (one) =>
                    one._tag === "Told" ? told(one) : [Trouble(h, { texts, words }, one.hostname, one.trouble)],
                }),
              ),
            ),
        }),
      );
    },
  })
  .pipe(Component.provide([GetMoves.layer, Move.layer]));
