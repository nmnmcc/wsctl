/** The texts of wsctl that customers read, in two languages beside each other, with what the operator says in their place. */
import { Array, Option, Schema, Struct } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Filter, FilterChoice, FilterText } from "#components/Filter";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { languageOptions } from "#components/Profile";
import { Head } from "#components/Record";
import { Table } from "#components/Table";
import { Views } from "#components/Views";
import { Words } from "#components/Words";
import { endonymOf, type Language } from "#domain/Language";
import { TextArea, TextView, type UsualText } from "#domain/OwnWords";

import { queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { askedFor, FindText, foundBy, OwnTextForm, SaveText, troubleOf } from "./OwnTextForm.ts";

class ListTexts extends UiHttpApi.QueryService<ListTexts>()("staff/ListTexts", {
  ...queries,
  group: "look",
  endpoint: "texts",
}) {}
/** The language beside that of the house, before another one is chosen. */
const beside = (house: Language): Language => (house === "en" ? "de" : "en");

const Message = UiSchema.TaggedEnum({ Saved: {} });

const { OwnWords: address } = Router.navigable(StaffRoute);

export const OwnWords = Html.component({
  name: "OwnWords",
  props: Schema.Struct({ route: StaffRoute.subset(["OwnWords"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: {
    found: {
      query: ListTexts,
      args: ({ props: { route }, reads: { words } }) => ({
        query: {
          ...Struct.pick(route.search, ["area", "search", "view"]),
          languages: [words.house, route.search.language ?? beside(words.house)],
        },
      }),
    },
    open: {
      query: FindText,
      args: ({ props: { route }, reads: { words } }) =>
        route.search.edit === undefined ? undefined : askedFor(route.search.edit, words),
    },
  },
})
  .make({
    init: () => null,
    update: {
      Saved: ($) => $.run(address.push({ search: Struct.omit($.props.route.search, ["edit"]) }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, words } = h.reads;
      const { common } = words.messages;
      const own = texts.setup.ownWords;
      const { edit, ...narrowed } = h.props.route.search;
      const other = beside(words.house);
      const { area, language = other, search, view = "own" } = narrowed;
      const here = StaffRoute.OwnWords.href;

      const said = ({ words: all }: UsualText, of: Language) =>
        Option.match(
          Array.findFirst(all, (word) => word.language === of),
          {
            onNone: () => "–",
            onSome: ({ own: text, state, usual }) =>
              h.div.children(
                h.span
                  .attr("lang", of)
                  .class(text === null && "faint")
                  .children(text ?? usual),
                Option.fromNullOr(troubleOf(texts, state)).pipe(
                  Option.map((trouble) => h.div.class("small late").children(trouble)),
                  Option.getOrNull,
                ),
              ),
          },
        );

      return Page(h, {
        props: { title: texts.titles.OwnWords },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                LinkButton(h, {
                  label: own.inPreview,
                  icon: "eye",
                  href: StaffRoute.SitePages.href({ search: { edit: "text" } }),
                }),
              ],
            }),
            Loaded(h, words, h.queries.found, ({ counts, texts: found }) =>
              h.div.class("stack").children(
                Views(
                  h,
                  texts.titles.OwnWords,
                  Array.map(TextView.literals, (each) => ({
                    label: own.views[each],
                    count: words.format.number(counts[each]),
                    href: here({
                      search: { ...Struct.omit(narrowed, ["view"]), ...(each === "own" ? {} : { view: each }) },
                    }),
                    isCurrent: each === view,
                  })),
                ),
                Filter(
                  h,
                  FilterText({ label: own.search, name: "search", value: search }),
                  FilterChoice({
                    label: own.area,
                    name: "area",
                    value: area,
                    options: Array.map(TextArea.literals, (value) => ({ value, label: own.areas[value] })),
                  }),
                  FilterChoice({
                    label: common.language,
                    name: "language",
                    value: narrowed.language,
                    none: endonymOf(other),
                    options: languageOptions(
                      Array.filter(words.languages, (value) => value !== words.house && value !== other),
                    ),
                  }),
                ),
                Table(h, words, {
                  rows: found,
                  key: ({ id }) => id,
                  empty: {
                    text: area === undefined && search === undefined ? texts.frame.none.texts : common.notFound,
                    add: null,
                  },
                  columns: [
                    {
                      name: endonymOf(words.house),
                      cell: (text) =>
                        h.a
                          .attr("href", here({ search: { ...narrowed, edit: text.id } }))
                          .children(said(text, words.house)),
                    },
                    { name: endonymOf(language), cell: (text) => said(text, language) },
                    { name: own.area, isShort: true, cell: ({ area: of }) => own.areas[of] },
                  ],
                }),
                counts[view] > found.length &&
                  h.p.class("faint").children(own.more(words.format.number(counts[view] - found.length))),
              ),
            ),
            Front(h, {
              props: { title: edit === undefined ? null : own.edit, name: "edit" },
              slots: {
                form:
                  edit !== undefined &&
                  Loaded(h, words, h.queries.open, (found) =>
                    Option.match(foundBy(edit, found), {
                      onNone: () => h.p(common.notFound),
                      onSome: (text) =>
                        OwnTextForm(h, words, texts, text, Message.Saved(), {
                          end: (fields) => fields.finish(common.save, here({ search: narrowed })),
                        }),
                    }),
                  ),
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListTexts.layer, FindText.layer, SaveText.layer]));
