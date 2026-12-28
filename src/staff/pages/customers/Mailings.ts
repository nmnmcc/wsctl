/** The mails to many: the campaigns, and those that go out by themselves. What is on its way comes first. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Filter, FilterChoice, FilterText } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Pager } from "#components/Pager";
import { Head } from "#components/Record";
import { Status, Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Views } from "#components/Views";
import { Words } from "#components/Words";
import { type CampaignEntry, stageOf } from "#domain/Campaigns";
import type { FollowUpEntry } from "#domain/FollowUps";

import { type MailingView, StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ConditionsLine, conditionLayers, GetChoices, ListCampaigns, ListFollowUps } from "./Conditions.ts";
import { kindsIn } from "./Kinds.ts";
import { CampaignBadge } from "./Progress.ts";

type Row =
  | { readonly _tag: "Campaign"; readonly entry: CampaignEntry }
  | { readonly _tag: "FollowUp"; readonly entry: FollowUpEntry };

const written = (entry: CampaignEntry): Row => ({ _tag: "Campaign", entry });

const isOngoing = ({ status }: CampaignEntry) => Array.contains(stageOf.ongoing, status);

export const Mailings = Html.component({
  name: "Mailings",
  props: Schema.Struct({ route: StaffRoute.subset(["Mailings"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    campaigns: {
      query: ListCampaigns,
      args: ({ props: { route } }) => {
        const { view, ...sought } = route.search;
        return view === "followUps"
          ? undefined
          : { query: { ...sought, ...(view === undefined ? {} : { stage: view }) } };
      },
    },
    /** What is on its way stands above all others, however long ago it was written. */
    ongoing: {
      query: ListCampaigns,
      args: ({ props: { route } }) => {
        const { before, view, ...sought } = route.search;
        return view === undefined && before === undefined
          ? { query: { ...sought, stage: "ongoing" } as const }
          : undefined;
      },
    },
    followUps: {
      query: ListFollowUps,
      args: ({ props: { route } }) => {
        const { before, view, ...sought } = route.search;
        return (view === undefined && before === undefined) || view === "followUps" ? { query: sought } : undefined;
      },
    },
    choices: { query: GetChoices, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { campaigns: own, setup, titles } = texts;
      const { format } = words;
      const { before, view, ...sought } = h.props.route.search;
      const none = { entries: [], isLast: true } as const;
      const ofView = (value: MailingView | undefined, label: string) => ({
        label,
        href: StaffRoute.Mailings.href({ search: value === undefined ? sought : { ...sought, view: value } }),
        isCurrent: view === value,
      });

      return Page(h, {
        props: { title: titles.Mailings },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                visit.sees("NewCampaign") &&
                  LinkButton(h, { label: own.add, icon: "add", look: "main", href: StaffRoute.NewCampaign.href() }),
                visit.sees("NewFollowUp") &&
                  LinkButton(h, {
                    label: own.followUps.add,
                    icon: "add",
                    look: "side",
                    href: StaffRoute.NewFollowUp.href(),
                  }),
              ],
            }),
            Views(h, titles.Mailings, [
              ofView(undefined, own.views.all),
              ofView("ongoing", own.views.ongoing),
              ofView("followUps", own.views.followUps),
              ofView("draft", own.views.draft),
              ofView("over", own.views.over),
            ]),
            Filter(
              h,
              FilterText({ label: setup.name, name: "search", value: sought.search }),
              FilterChoice({
                label: texts.customers.mailing.kind,
                name: "kind",
                value: sought.kind,
                options: kindsIn(texts),
              }),
              FilterChoice({
                label: own.by,
                name: "author",
                value: sought.author,
                options: Option.match(AsyncResult.value(h.queries.choices), {
                  onNone: () => [],
                  onSome: ({ authors }) => Array.map(authors, ({ id, name }) => ({ value: id, label: name })),
                }),
              }),
            ),
            Loaded(
              h,
              words,
              AsyncResult.all({
                campaigns: view === "followUps" ? AsyncResult.success(none) : h.queries.campaigns,
                ongoing: view === undefined && before === undefined ? h.queries.ongoing : AsyncResult.success(none),
                followUps:
                  view === "followUps" || (view === undefined && before === undefined)
                    ? h.queries.followUps
                    : AsyncResult.success([]),
                choices: h.queries.choices,
              }),
              ({ campaigns, choices, followUps, ongoing }) => {
                const rows: ReadonlyArray<Row> = [
                  ...Array.map(ongoing.entries, written),
                  ...Array.map(followUps, (entry): Row => ({ _tag: "FollowUp", entry })),
                  ...Array.map(
                    Array.filter(campaigns.entries, (entry) => view !== undefined || !isOngoing(entry)),
                    written,
                  ),
                ];
                return h.div.class("stack").children(
                  Table(h, words, {
                    rows,
                    key: ({ entry }) => entry.id,
                    empty: { text: own.none, add: null },
                    columns: [
                      {
                        name: setup.name,
                        cell: ({ _tag, entry }) =>
                          h.a
                            .attr(
                              "href",
                              _tag === "Campaign"
                                ? StaffRoute.Campaign.href({ params: { id: entry.id } })
                                : StaffRoute.FollowUp.href({ params: { id: entry.id } }),
                            )
                            .children(entry.name),
                      },
                      {
                        name: own.state,
                        isShort: true,
                        isBeside: true,
                        cell: ({ _tag, entry }) =>
                          _tag === "Campaign"
                            ? CampaignBadge(h, words, entry.status)
                            : entry.enabled
                              ? Status(h, "good", own.followUps.enabled)
                              : Status(h, "quiet", own.followUps.off),
                      },
                      {
                        name: own.type,
                        isShort: true,
                        cell: ({ _tag }) => (_tag === "Campaign" ? own.types.campaign : own.types.followUp),
                      },
                      {
                        name: own.followUps.moment,
                        cell: ({ _tag, entry }) =>
                          _tag === "FollowUp"
                            ? own.followUps.when[entry.moment._tag](format.count(entry.moment.days))
                            : entry.startsAt === null
                              ? null
                              : Recent(h, words, entry.startsAt),
                      },
                      {
                        name: own.conditions,
                        cell: ({ entry }) => ConditionsLine(h, words, texts, entry.conditions, choices),
                      },
                      { name: own.by, cell: ({ entry }) => entry.by },
                      {
                        name: own.handled,
                        cell: ({ _tag, entry }) =>
                          _tag === "FollowUp"
                            ? format.number(entry.sent)
                            : entry.status === "draft" || entry.status === "scheduled"
                              ? null
                              : `${format.number(entry.handled)} / ${format.number(entry.recipients)}`,
                        isNumber: true,
                      },
                      {
                        name: own.receipts.failed,
                        cell: ({ _tag, entry }) =>
                          _tag === "Campaign" && entry.failed > 0
                            ? Status(h, "bad", format.number(entry.failed))
                            : null,
                        isNumber: true,
                      },
                    ],
                  }),
                  Pager(h, before, campaigns, (more) =>
                    StaffRoute.Mailings.href({
                      search: {
                        ...sought,
                        ...(view === undefined ? {} : { view }),
                        ...more,
                      },
                    }),
                  ),
                );
              },
            ),
          ),
      });
    },
  })
  .pipe(Component.provide(conditionLayers));
