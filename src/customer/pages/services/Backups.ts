/** The backups of a website at its panel: which there are, having one made, and going back to one. */
import { Array, Option, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { DownloadButton } from "#components/Button";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Figures, Head } from "#components/Record";
import { Day, Status } from "#components/Show";
import { ServiceBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Words, type Wording } from "#components/Words";
import { addDays } from "#domain/CalendarDate";
import { ServiceId } from "#domain/Ids";
import { OwnServiceView } from "#domain/Services";
import { addressIn } from "#domain/Site";
import type { SiteBackup, SiteBackupRun } from "#domain/SiteBackups";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";

import { addresses, commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { hrefOf } from "./Address.ts";
import { Tabs, titleOf } from "./Frame.ts";
import { OpenPanel } from "./OpenPanel.ts";
import { GetBackups, SiteBackupsTag } from "./Queries.ts";
import { RestoreForm } from "./RestoreForm.ts";
import { rightsOf } from "./Rights.ts";
import { sizeOf } from "./Used.ts";

class MakeBackup extends UiHttpApi.CommandService<MakeBackup>()("customer/MakeBackup", {
  ...commands,
  group: "services",
  endpoint: "makeBackup",
  invalidates: () => [SiteBackupsTag],
}) {}

const MakeButton = Action.make("MakeBackup", ServiceId, { command: MakeBackup, args: (id) => ({ params: { id } }) });

class RemoveBackup extends UiHttpApi.CommandService<RemoveBackup>()("customer/RemoveBackup", {
  ...commands,
  group: "services",
  endpoint: "removeBackup",
  invalidates: () => [SiteBackupsTag],
}) {}

const RemoveButton = Action.make("RemoveBackup", Schema.Struct({ id: ServiceId, backup: Schema.String }), {
  command: RemoveBackup,
  args: (params) => ({ params }),
});

/** What goes on there, or what has become of the last one. One that was only made is among the others. */
const Standing = <M>(
  h: Html.H<M>,
  { format }: Pick<Wording, "format">,
  { services: { backups: own } }: CustomerTexts,
  { reinstalls, restores, step }: SiteBackupRun,
) => {
  const moment = restores === null ? null : format.moment(restores.madeAt);
  if (step === "making") return Status(h, "warn", own.making);
  if (step === "reinstalling") return Status(h, "warn", own.reinstalling);
  if (reinstalls) return step === "failed" && Status(h, "bad", own.notReinstalled);
  if (moment === null) return step === "failed" && Status(h, "bad", own.failed);
  if (step === "failed") return Status(h, "bad", own.restoreFailed(moment));
  return step === "done" ? Status(h, "good", own.restored(moment)) : Status(h, "warn", own.restoring(moment));
};

export const Backups = Html.component({
  name: "Backups",
  props: Schema.Struct({ service: OwnServiceView, chosen: Schema.NullOr(Schema.String) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { backups: { query: GetBackups, args: ({ props: { service } }) => ({ params: { id: service.id } }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { backups: own, parts } = texts.services;
      const { chosen, service } = h.props;
      const { id } = service;
      const rights = rightsOf(visit, service);
      const name = titleOf(words, service);
      const found = Option.getOrNull(AsyncResult.value(h.queries.backups));
      const run = found?.run ?? null;
      const isGoingOn = run !== null && run.endedAt === null;
      const madeAt = (backup: Option.Option<{ readonly madeAt: Parameters<typeof format.moment>[0] }>) =>
        Option.match(backup, { onNone: () => null, onSome: (one) => format.moment(one.madeAt) });
      const restored = Array.findFirst(found?.backups ?? [], (one) => one.id === chosen);
      const making =
        found !== null &&
        found.makes &&
        rights.edits &&
        MakeButton(h, {
          props: {
            subject: id,
            label: own.make,
            look: "main",
            isOff: isGoingOn || (found.allowed !== null && found.backups.length >= found.allowed),
            success: own.ordered,
          },
        });
      const file = (backup: string) => addresses.services.downloadBackup({ params: { id, backup } });
      const often = Array.map(found?.turns ?? [], ({ _tag }) => own.turns[_tag]);
      const kept = Array.flatMap(found?.turns ?? [], ({ _tag, kept: count }) =>
        count === null ? [] : [own.keptOf(own.turns[_tag], format.number(count))],
      );
      const opening =
        Array.contains(rights.shortcuts, "backups") &&
        OpenPanel(h, { props: { entrance: { id }, to: "backups", label: own.panel, look: "side" } });

      return Page(h, {
        props: { title: parts.backups, headTitle: messages.common.about(parts.backups, name), isPrivate: true },
        view: (page) =>
          h.article.class("stack stack-l").children(
            Head(h, {
              title: page.title(h.h1),
              state: !rights.edits
                ? ServiceBadge(h, words, service.status)
                : run !== null && Standing(h, words, texts, run),
              actions: [
                making,
                ...Array.map(found?.packs ?? [], (content) =>
                  DownloadButton(h, visit.site, {
                    label: own.packs[content],
                    path: addresses.services.packBackup({ params: { id, content } }),
                  }),
                ),
                opening,
              ],
            }),
            service.isWebsite && Tabs(h, words, texts, rights, service, "backups"),
            found !== null &&
              (Array.isReadonlyArrayNonEmpty(found.backups) ||
                Array.isReadonlyArrayNonEmpty(often) ||
                found.allowed !== null) &&
              Figures(h, [
                [own.frequency, format.list(often)],
                [own.last, madeAt(Array.head(found.backups))],
                [own.next, rights.edits && found.next !== null ? Day(h, words, found.next) : null],
                [own.earliest, madeAt(Array.last(found.backups))],
                [
                  own.kept,
                  found.allowed !== null
                    ? texts.services.usage.of(format.number(found.backups.length), format.number(found.allowed))
                    : found.most === null
                      ? format.list(kept)
                      : format.number(found.most),
                ],
              ]),
            h.div.class("stack").children(
              AsyncResult.isFailure(h.queries.backups)
                ? h.p.class("faint").children(own.unknown)
                : Loaded(h, words, h.queries.backups, ({ allowed, backups, downloads, keptFor, restores }) =>
                    Table(h, words, {
                      rows: backups,
                      key: (backup) => backup.id,
                      empty: { text: own.none, add: null },
                      columns: [
                        { name: own.madeAt, cell: (backup) => format.moment(backup.madeAt) },
                        ...(Array.some(backups, ({ parts: held }) => Array.isReadonlyArrayNonEmpty(held))
                          ? [
                              {
                                name: own.contents,
                                cell: (backup: SiteBackup) =>
                                  format.list(Array.map(backup.parts, (part) => own.part[part])),
                              },
                            ]
                          : []),
                        {
                          name: own.size,
                          isNumber: true,
                          cell: ({ megabytes }) => (megabytes === null ? null : sizeOf(words, megabytes)),
                        },
                        ...(keptFor === null
                          ? []
                          : [
                              {
                                name: own.keptUntil,
                                cell: ({ madeAt: from }: SiteBackup) =>
                                  Day(h, words, addDays(Predicate.isString(from) ? from : format.dayOf(from), keptFor)),
                              },
                            ]),
                        ...(restores
                          ? [
                              {
                                name: null,
                                cell: (backup: SiteBackup) =>
                                  !isGoingOn &&
                                  h.a
                                    .attrs({
                                      href: hrefOf(service, "backups", { backup: backup.id }),
                                      "aria-label": messages.common.about(own.restore, format.moment(backup.madeAt)),
                                    })
                                    .children(own.restore),
                              },
                            ]
                          : []),
                        ...(allowed !== null && rights.edits
                          ? [
                              {
                                name: null,
                                cell: ({ id: backup, madeAt: from }: SiteBackup) =>
                                  RemoveButton(h, {
                                    key: backup,
                                    props: {
                                      subject: { id, backup },
                                      label: messages.common.remove,
                                      look: "text",
                                      object: format.moment(from),
                                      isOff: isGoingOn,
                                      doubt: { question: own.removal(format.moment(from)), consequence: own.lost },
                                      success: own.removed,
                                    },
                                  }),
                              },
                            ]
                          : []),
                        ...(downloads
                          ? [
                              {
                                name: null,
                                cell: (backup: SiteBackup) =>
                                  h.a
                                    .attrs({
                                      href: addressIn(visit.site, file(backup.id)),
                                      rel: "external",
                                      download: "",
                                      "aria-label": messages.common.about(own.download, format.moment(backup.madeAt)),
                                    })
                                    .children(own.download),
                              },
                            ]
                          : []),
                      ],
                    }),
                  ),
            ),
            Front(h, {
              props: {
                title:
                  isGoingOn || found?.restores !== true || Option.isNone(restored)
                    ? null
                    : own.title(format.moment(restored.value.madeAt)),
                name: "backup",
              },
              slots: {
                form:
                  found !== null &&
                  Option.isSome(restored) &&
                  RestoreForm(h, { key: restored.value.id, props: { service, shelf: found, backup: restored.value } }),
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([GetBackups.layer, MakeBackup.layer, RemoveBackup.layer]));
