/** The news that the operator publishes, with what waits for its time. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterChoice, FilterText } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { endonyms, Language } from "#domain/Language";
import type { ViewConditions } from "#domain/SavedViews";
import { spanOfMonth } from "#domain/Spans";

import { queries } from "../../Client.ts";
import { nothingIn } from "../../Nothing.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { SavedViews } from "../../SavedViews.ts";
import { publicationStates, Published, stateCondition, stateViews } from "../../States.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { SubjectLink } from "./AnnouncementFields.ts";
import { LanguageBoxes, LanguageKey } from "./LanguageBoxes.ts";

class ListAnnouncements extends UiHttpApi.QueryService<ListAnnouncements>()("staff/ListAnnouncements", {
  ...queries,
  group: "staffContent",
  endpoint: "announcements",
}) {}
class GetFigures extends UiHttpApi.QueryService<GetFigures>()("staff/GetAnnouncementFigures", {
  ...queries,
  group: "staffContent",
  endpoint: "announcementFigures",
}) {}

export const Announcements = Html.component({
  name: "Announcements",
  props: Schema.Struct({ route: StaffRoute.subset(["Announcements"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    announcements: {
      query: ListAnnouncements,
      args: ({ props }) => ({ query: Struct.omit(props.route.search, ["saving"]) }),
    },
    figures: { query: GetFigures, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { common } = messages;
      const { announcements: own, articles } = texts.content;
      const { before, saving, ...search } = h.props.route.search;
      const at = (next: typeof h.props.route.search) => StaffRoute.Announcements.href({ search: next });
      const figures = Option.getOrUndefined(AsyncResult.value(h.queries.figures));
      const add = { label: texts.titles.NewAnnouncement, href: StaffRoute.NewAnnouncement.href() };
      const parts = [
        FilterText({ label: articles.search, name: "search", value: search.search }),
        FilterChoice({
          label: common.language,
          name: "language",
          value: search.language,
          options: Array.map(Language.literals, (value) => ({ value, label: endonyms[value] })),
        }),
        FilterChoice({
          label: own.month,
          name: "month",
          value: search.month,
          options: Array.map(figures?.months ?? [], ({ month }) => ({
            value: month,
            label: format.month(spanOfMonth(month).from),
          })),
        }),
        FilterChoice({
          label: articles.writer,
          name: "writer",
          value: search.writer,
          options: Array.map(figures?.writers ?? [], ({ id, name }) => ({ value: id, label: name })),
        }),
      ];
      const listed: ViewConditions = { _tag: "Announcements", filter: search };
      return Page(h, {
        props: { title: texts.titles.Announcements },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [Opening(h, { props: { ...add, look: "main", icon: "add" } })],
            }),
            SavedViews(h, {
              props: {
                label: own.state,
                tabs: stateViews(words, {
                  names: publicationStates(texts),
                  counts: figures?.states ?? {},
                  all: figures?.all,
                  now: search.state,
                  href: (state) => at(state === undefined ? {} : { state }),
                }),
                list: "Announcements",
                asked: listed,
                parts: [stateCondition("state", own.state, publicationStates(texts)), ...parts],
                saving,
              },
            }),
            Filter(h, ...parts),
            Loaded(h, words, h.queries.announcements, (announcements) =>
              h.div.class("stack").children(
                Table(h, words, {
                  rows: announcements.entries,
                  key: ({ id }) => id,
                  empty: nothingIn(words, search, { text: texts.frame.none.announcements, add }),
                  columns: [
                    {
                      name: own.title,
                      cell: ({ id, title }) =>
                        h.a
                          .attr("href", StaffRoute.Announcement.href({ params: { id } }))
                          .children(words.translate(title)),
                    },
                    { name: own.state, isBeside: true, cell: ({ state }) => Published(h, texts, state) },
                    {
                      name: own.publishedAt,
                      cell: ({ publishedAt }) => publishedAt !== null && Recent(h, words, publishedAt),
                    },
                    { name: own.about, cell: ({ about }) => about !== null && SubjectLink(h, h.reads, about) },
                    {
                      name: articles.languages,
                      cell: ({ title }) =>
                        LanguageBoxes(
                          h,
                          { texts, words },
                          Array.map(Struct.keys(title), (language) => ({ language, isOutdated: false })),
                        ),
                    },
                    {
                      name: articles.views,
                      isNumber: true,
                      cell: ({ state, views }) => state === "published" && format.number(views),
                    },
                  ],
                }),
                Array.isReadonlyArrayNonEmpty(announcements.entries) && LanguageKey(h, h.reads, ["has", "missing"]),
                Pager(h, before, announcements, (more) => at({ ...search, ...more }), { asked: listed }),
              ),
            ),
          ),
      });
    },
  })
  .pipe(Component.provide([ListAnnouncements.layer, GetFigures.layer]));
