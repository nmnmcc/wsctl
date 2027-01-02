/** What takes the space of a website: each kind beside all that there is, its databases, and its largest folders. */
import { Array, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { Meter } from "#components/Control";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Breaking, Day } from "#components/Show";
import { Table } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import { OwnServiceView } from "#domain/Services";
import type { SpaceUse } from "#domain/Space";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { OpenPanel } from "./OpenPanel.ts";
import { GetSpace } from "./Queries.ts";
import { rightsOf } from "./Rights.ts";
import { sizeOf } from "./Used.ts";

const kinds = ["files", "mail", "databases"] as const;

/** The kinds of which the panel tells how much they take. */
const toldIn = (space: SpaceUse) =>
  Array.flatMap(kinds, (kind) => {
    const megabytes = space[kind];
    return megabytes === null ? [] : [{ kind, megabytes }];
  });

const KindMeter = <M>(
  h: Html.H<M>,
  words: Wording,
  { services: { backups } }: CustomerTexts,
  { kind, megabytes }: ReturnType<typeof toldIn>[number],
  most: number | null,
) =>
  h.div
    .key(kind)
    .children(
      Meter(h, { label: backups.part[kind], end: sizeOf(words, megabytes), value: megabytes, most, isBad: false }),
    );

/** The same in short, for where nothing has been counted yet: a panel is counted once a night, and tells its space at once. */
export const SpaceInShort = Html.component({
  name: "SpaceInShort",
  props: Schema.Struct({ service: OwnServiceView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { space: { query: GetSpace, args: ({ props: { service } }) => ({ params: { id: service.id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const unknown = h.p.class("faint").children(texts.services.usage.unknown);
      if (AsyncResult.isFailure(h.queries.space)) return unknown;
      return Loaded(h, words, h.queries.space, (space) => {
        const told = toldIn(space);
        return Array.isReadonlyArrayEmpty(told)
          ? unknown
          : h.div.class("stack").children(...Array.map(told, (one) => KindMeter(h, words, texts, one, null)));
      });
    },
  })
  .pipe(Component.provide(GetSpace.layer));

export const Space = Html.component({
  name: "Space",
  props: Schema.Struct({
    service: OwnServiceView,
    /** How much there is, if that is known and not endless. */
    limit: Schema.NullOr(Schema.Finite),
    /** Whether nothing else tells what the service uses. */
    isAlone: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { space: { query: GetSpace, args: ({ props: { service } }) => ({ params: { id: service.id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format } = words;
      const { backups, mail: ofMail, panel, pieces, usage: own } = texts.services;
      const { isAlone, limit, service } = h.props;
      const { shortcuts } = rightsOf(visit, service);
      // A panel that is silent now has nothing to do with what is shown above.
      if (AsyncResult.isFailure(h.queries.space)) {
        return isAlone ? h.p.class("faint").children(own.unknown) : h.div();
      }
      const opening = (to: "databases" | "files", object: string) =>
        Array.contains(shortcuts, to) &&
        OpenPanel(h, {
          key: to,
          props: { entrance: { id: service.id }, to, label: pieces.open, look: "text", object },
        });
      return h.div.class("stack stack-l").children(
        Loaded(h, words, h.queries.space, (space) => {
          const { eachDatabase, folders } = space;
          const told = toldIn(space);
          const all = Array.reduce(told, 0, (sum, { megabytes }) => sum + megabytes);
          const rest = limit === null ? null : Math.max(limit - all, 0);
          const most = limit === null ? null : Math.max(limit, all);
          return h.div.class("stack stack-l").children(
            h.div.class("columns columns-l").children(
              Array.isReadonlyArrayNonEmpty(told) &&
                Part(
                  h,
                  { title: own.kinds },
                  h.div
                    .class("stack")
                    .children(
                      ...Array.map(told, (one) => KindMeter(h, words, texts, one, most)),
                      rest !== null &&
                        Meter(h, { label: ofMail.free, end: sizeOf(words, rest), value: rest, most, isBad: false }),
                    ),
                ),
              eachDatabase !== null &&
                Part(
                  h,
                  { title: backups.part.databases, more: opening("databases", backups.part.databases) },
                  Table(h, words, {
                    rows: eachDatabase,
                    key: ({ name }) => name,
                    empty: { text: own.noDatabases, add: null },
                    columns: [
                      { name: own.name, cell: ({ name }) => Breaking(h, name) },
                      { name: backups.size, cell: ({ megabytes }) => sizeOf(words, megabytes), isNumber: true },
                    ],
                  }),
                ),
            ),
            folders !== null &&
              Part(
                h,
                { title: own.folders, more: opening("files", own.folders) },
                Table(h, words, {
                  rows: folders,
                  key: ({ path }) => path,
                  empty: { text: own.noFolders, add: null },
                  columns: [
                    { name: own.path, cell: ({ path }) => Breaking(h, path) },
                    ...(Array.some(folders, ({ files }) => files !== null)
                      ? [
                          {
                            name: panel.shortcut.files,
                            cell: ({ files }: (typeof folders)[number]) =>
                              files === null ? null : format.number(files),
                            isNumber: true,
                          },
                        ]
                      : []),
                    ...(Array.some(folders, ({ changedAt }) => changedAt !== null)
                      ? [
                          {
                            name: own.changed,
                            cell: ({ changedAt }: (typeof folders)[number]) =>
                              changedAt !== null && Day(h, words, format.dayOf(changedAt)),
                          },
                        ]
                      : []),
                    { name: backups.size, cell: ({ megabytes }) => sizeOf(words, megabytes), isNumber: true },
                  ],
                }),
              ),
          );
        }),
      );
    },
  })
  .pipe(Component.provide(GetSpace.layer));
