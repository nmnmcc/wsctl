/** The texts of the pages for customers where they stand: one that is pressed in the preview is said in own words beside it. */
import { Array, Option, Schema } from "effect";
import { Command, Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Facts } from "#components/Show";
import { Words } from "#components/Words";
import { PagePart } from "#domain/Front";
import { Language } from "#domain/Language";
import { SettingsDraft } from "#domain/SettingsVersions";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { askedFor, FindText, foundBy, OwnTextForm, SaveText } from "./OwnTextForm.ts";
import { SitePreview } from "./SitePreview.ts";

const Message = UiSchema.TaggedEnum({
  Chose: { id: Schema.String },
  /** What is no text of wsctl is written on the page about its part. */
  Pressed: { part: PagePart },
  ChoseLanguage: { language: Language },
  Counted: { places: Schema.Int },
  Saved: {},
});

const { SitePages: address } = Router.navigable(StaffRoute);

export const PageTexts = Html.component({
  name: "PageTexts",
  props: Schema.Struct({
    route: StaffRoute.subset(["SitePages"]),
    changes: SettingsDraft.fields.changes,
    /** Those that customers can choose. */
    offered: Schema.Array(Language),
  }),
  model: Schema.Struct({
    places: Schema.Int,
    /** How often something was saved, as the preview comes anew then. */
    saved: Schema.Int,
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    found: {
      query: FindText,
      args: ({ props: { route } }) => (route.search.text === undefined ? undefined : askedFor(route.search.text)),
    },
  },
})
  .make({
    init: () => ({ places: 0, saved: 0 }),
    update: {
      Chose: ($, { id }) => {
        const { language } = $.props.route.search;
        const search = { edit: "text" as const, text: id, ...(language === undefined ? {} : { language }) };
        return $.run(address.push({ search }).pipe(Command.asNoop));
      },
      Pressed: ($, { part }) => $.run(address.push({ search: { part } }).pipe(Command.asNoop)),
      ChoseLanguage: ($, { language }) =>
        $.run(address.push({ search: { ...$.props.route.search, language } }).pipe(Command.asNoop)),
      Counted: ($, { places }) => $.evolve({ places: () => places }),
      Saved: ($) => $.evolve({ saved: (times) => times + 1 }),
    },
    view: (h, { places, saved }) => {
      const { texts, visit, words } = h.reads;
      const { common } = words.messages;
      const own = texts.setup.ownWords;
      const { changes, offered, route } = h.props;
      const { language = visit.site.language, text } = route.search;
      return h.div.class("site-pages").children(
        SitePreview(h, {
          props: {
            pages: ["home", "store", "signIn", "signUp"],
            language,
            languages: offered,
            chosen: {},
            changes,
            edition: saved,
            marked: { _tag: "Text", id: text ?? null },
          },
          onEmit: {
            Chose: ({ part }) => Message.Pressed({ part }),
            ChoseText: ({ id }) => Message.Chose({ id }),
            ChoseLanguage: ({ language: chosen }) => Message.ChoseLanguage({ language: chosen }),
            Counted: ({ places: found }) => Message.Counted({ places: found }),
          },
        }),
        h.div.class("page-parts stack").children(
          text === undefined
            ? Part(h, { title: own.edit }, h.p.class("faint").children(own.unchosen))
            : Loaded(h, words, h.queries.found, (found) =>
                Option.match(foundBy(text, found), {
                  onNone: () => Part(h, { title: own.edit }, h.p.class("faint").children(common.notFound)),
                  onSome: (one) =>
                    Part(
                      h,
                      { title: own.edit },
                      Facts(h, [
                        [
                          own.area,
                          h.a
                            .attr("href", StaffRoute.OwnWords.href({ search: { view: "all", area: one.area } }))
                            .children(own.areas[one.area]),
                        ],
                        [own.onPage, words.format.number(places)],
                      ]),
                      OwnTextForm(h, words, texts, one, Message.Saved(), {
                        first: Array.dedupe([language, visit.site.language]),
                        end: (fields) => fields.submit(common.save),
                      }),
                    ),
                }),
              ),
        ),
      );
    },
  })
  .pipe(Component.provide([FindText.layer, SaveText.layer]));
