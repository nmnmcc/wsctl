/** Who is kept out, by where they come from or where they get their mail, from what, and how often that has happened. */
import { Array, Predicate, Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Heading } from "#components/Editing";
import { List } from "#components/List";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Part } from "#components/Record";
import * as Several from "#components/Several";
import { Facts, Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Views } from "#components/Views";
import { Words } from "#components/Words";
import type { BlockView } from "#domain/Blocks";
import { BlockId, TrustedNetworkId } from "#domain/Ids";
import { writtenAs } from "#domain/Network";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { BlockForms } from "./BlockForms.ts";
import { subjectName } from "./BlockNames.ts";
import { BlockTrial } from "./BlockTrial.ts";
import { GetSettings } from "./Parts.ts";
import { saying } from "./SectionForm.ts";

const group = "setup";

class ListBlocks extends UiHttpApi.QueryService<ListBlocks>()("staff/ListBlocks", {
  ...queries,
  group,
  endpoint: "blocks",
}) {}
class ListTrusted extends UiHttpApi.QueryService<ListTrusted>()("staff/ListTrustedNetworks", {
  ...queries,
  group,
  endpoint: "trustedNetworks",
}) {}
class RemoveBlocks extends UiHttpApi.CommandService<RemoveBlocks>()("staff/RemoveBlocks", {
  ...commands,
  group,
  endpoint: "removeBlocks",
}) {}
class DistrustNetwork extends UiHttpApi.CommandService<DistrustNetwork>()("staff/DistrustNetwork", {
  ...commands,
  group,
  endpoint: "removeTrustedNetwork",
}) {}

const needs = "settings.delete";
const RemoveChosen = Several.work("RemoveChosen", BlockId, {
  command: RemoveBlocks,
  needs,
  args: (blocks) => ({ payload: { blocks } }),
});
const DistrustButton = Action.make("DistrustButton", TrustedNetworkId, {
  command: DistrustNetwork,
  needs,
  args: (id) => ({ params: { id } }),
});

export const Blocks = Html.component({
  name: "Blocks",
  props: Schema.Struct({ route: StaffRoute.subset(["Blocks"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    blocks: { query: ListBlocks, args: () => ({}) },
    trusted: { query: ListTrusted, args: () => ({}) },
    settings: { query: GetSettings, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { setup, titles } = texts;
      const own = setup.blocks;
      const { format, messages } = words;
      const { common } = messages;
      const said = saying(texts);
      const { search } = h.props.route;
      const add = { label: own.add, href: StaffRoute.Blocks.href({ search: { edit: "new" } }) };

      const list = (blocks: ReadonlyArray<BlockView>) => {
        const ofKind = (kind: BlockView["subject"]["_tag"]) =>
          Array.filter(blocks, ({ subject }) => subject._tag === kind);
        const shown = search.of === undefined ? blocks : ofKind(search.of);
        const view = (label: string, of: typeof search.of, some: ReadonlyArray<BlockView>) => ({
          label,
          count: format.number(some.length),
          href: StaffRoute.Blocks.href({ search: Predicate.isUndefined(of) ? {} : { of } }),
          isCurrent: search.of === of,
        });
        return h.div.class("stack").children(
          Views(h, titles.Blocks, [
            view(common.all, undefined, blocks),
            view(own.networks, "Network", ofKind("Network")),
            view(own.mailDomains, "MailDomain", ofKind("MailDomain")),
          ]),
          Several.Several(
            h,
            words,
            {
              rows: shown,
              name: ({ subject }) => subjectName(words, subject),
              actions:
                visit.may(needs) &&
                ((chosen) => [
                  RemoveChosen(h, {
                    props: {
                      subject: Array.map(chosen, Struct.get("id")),
                      label: common.remove,
                      look: "bad",
                      doubt: { question: own.removeMany(format.count(chosen.length)) },
                    },
                  }),
                ]),
            },
            List(h, words, {
              label: titles.Blocks,
              rows: shown,
              name: ({ subject }) => subjectName(words, subject),
              href: ({ id }) => StaffRoute.Blocks.href({ search: { ...search, edit: id } }),
              empty: search.of === undefined ? texts.frame.none.rules : common.notFound,
              first: { name: own.whom },
              columns: [
                {
                  name: own.areas,
                  room: 12,
                  cell: (_row, { isAutomatic, subject }) =>
                    isAutomatic
                      ? own.withPassword
                      : subject._tag === "Network"
                        ? format.list(Array.map(subject.areas, (area) => own.area[area]))
                        : own.area.accounts,
                },
                { name: own.reason, cell: (_row, { isAutomatic, reason }) => (isAutomatic ? own.automatic : reason) },
                { name: own.by, isShort: true, cell: (_row, { by, isAutomatic }) => (isAutomatic ? "wsctl" : by) },
                {
                  name: own.until,
                  isShort: true,
                  cell: (row, { until }) => (until === null ? own.always : Recent(row, words, until)),
                },
                { name: own.hits, isNumber: true, cell: (_row, { hits }) => format.number(hits) },
              ],
            }),
          ),
        );
      };

      return Page(h, {
        props: { title: titles.Blocks },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Heading(h, page.title(h.h1), add),
            Loaded(h, words, h.queries.blocks, (blocks) =>
              h.div
                .class("stack stack-l")
                .children(
                  BlockForms(h, { props: { blocks, route: h.props.route } }),
                  BlockTrial(h, { props: { address: search.address ?? "", blocks } }),
                  list(blocks),
                ),
            ),
            h.div.class("columns columns-l").children(
              Part(
                h,
                {
                  title: own.pauses,
                  more: h.a
                    .attr("href", StaffRoute.Settings.href({ params: { section: "security" } }))
                    .children(titles.Settings),
                },
                Loaded(h, words, h.queries.settings, ({ blockStaffAfter, blockStaffFor, blockStaffWithin }) =>
                  Facts(h, [
                    [
                      said("blockStaffAfter").label,
                      blockStaffAfter === null ? setup.never : format.number(blockStaffAfter),
                    ],
                    [said("blockStaffWithin").label, blockStaffAfter === null ? null : format.number(blockStaffWithin)],
                    [said("blockStaffFor").label, blockStaffAfter === null ? null : format.number(blockStaffFor)],
                  ]),
                ),
              ),
              Part(
                h,
                {
                  title: own.allowList,
                  more: Opening(h, {
                    key: "trust",
                    props: {
                      label: own.trust,
                      href: StaffRoute.Blocks.href({ search: { edit: "trust" } }),
                      look: "side",
                      icon: "add",
                    },
                  }),
                },
                Loaded(h, words, h.queries.trusted, (trusted) =>
                  Table(h, words, {
                    rows: trusted,
                    key: ({ id }) => id,
                    empty: { text: texts.frame.none.networks, add: null },
                    columns: [
                      { name: own.network, cell: ({ network }) => writtenAs(network) },
                      { name: setup.name, cell: ({ name }) => name },
                      {
                        name: null,
                        cell: ({ id, network }) =>
                          DistrustButton(h, {
                            key: id,
                            props: { subject: id, label: common.remove, look: "text", object: writtenAs(network) },
                          }),
                      },
                    ],
                  }),
                ),
              ),
            ),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListBlocks.layer,
      ListTrusted.layer,
      GetSettings.layer,
      RemoveBlocks.layer,
      DistrustNetwork.layer,
    ]),
  );
