/** Where an article of the help begins: in one language, and as a draft. */
import { Array, DateTime, Option, pipe, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Words } from "#components/Words";
import { ArticleTextInput } from "#domain/ArticleTexts";
import { ArticleSettings } from "#domain/Content";
import { ArticleId, TicketId } from "#domain/Ids";
import { endonyms, Language } from "#domain/Language";
import type { StaffTicketView } from "#domain/Support";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetTicket } from "../support/Ticket.ts";
import { readersIn, readyIn } from "./ArticleFields.ts";
import { ListPictures, newestOf, PictureForm } from "./PictureForm.ts";
import { choicesOf, ListCategories, ListDownloads, placesOf } from "./Sections.ts";

class AddArticle extends UiHttpApi.CommandService<AddArticle>()("staff/AddArticle", {
  ...commands,
  group: "staffContent",
  endpoint: "addArticle",
}) {}

const { body, title } = ArticleTextInput.fields;
const { categoryId, readers } = ArticleSettings.fields;

const AddForm = Form.about("AddForm", Schema.NullOr(TicketId), {
  input: Schema.Struct({ language: Language, title, body, categoryId, readers }),
  command: AddArticle,
  args: ({ language, ...given }, ticketId) => ({
    payload: {
      ...given,
      ...(ticketId === null ? {} : { ticketId }),
      title: { [language]: given.title },
      body: { [language]: given.body },
      position: 0,
      tags: [],
      publishedAt: null,
    },
  }),
});

/** What staff have told whoever asked at last, which is what an article about it has to say. */
const lastAnswerIn = ({ replies }: StaffTicketView) =>
  pipe(
    Array.filter(replies, ({ author, internal }) => author === "staff" && !internal),
    Array.sortWith(({ createdAt }) => createdAt, DateTime.Order),
    Array.last,
    Option.match({ onNone: () => "", onSome: Struct.get("message") }),
  );

const Message = UiSchema.TaggedEnum({ Added: { id: ArticleId } });

const { Article: address } = Router.navigable(StaffRoute);

export const NewArticle = Html.component({
  name: "NewArticle",
  props: Schema.Struct({ route: StaffRoute.subset(["NewArticle"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    categories: { query: ListCategories, args: () => ({}) },
    pictures: { query: ListPictures, args: () => ({ query: {} }) },
    downloads: { query: ListDownloads, args: () => ({ query: {} }) },
    ticket: {
      query: GetTicket,
      args: ({ props: { route } }) =>
        route.search.ticket === undefined ? undefined : { params: { id: route.search.ticket } },
    },
  },
})
  .make({
    init: () => null,
    update: { Added: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { announcements, articles: own, categories: sections } = texts.content;
      const source = h.props.route.search.ticket === undefined ? AsyncResult.success(null) : h.queries.ticket;
      return Page(h, {
        props: { title: texts.titles.NewArticle },
        view: (page) =>
          h.section.class("stack").children(
            page.title(h.h1),
            Loaded(
              h,
              words,
              AsyncResult.all({ categories: h.queries.categories, source }),
              ({ categories, source: from }) =>
                Array.isReadonlyArrayEmpty(categories)
                  ? h.p
                      .class("notice row")
                      .children(
                        own.noCategories,
                        h.a.attr("href", StaffRoute.Articles.href({ search: { edit: "new" } })).children(sections.add),
                      )
                  : h.div.class("beside").children(
                      AddForm(h, {
                        props: {
                          subject: from?.id ?? null,
                          initial: {
                            language: from?.language ?? words.house,
                            title: from?.subject ?? "",
                            body: from === null ? "" : lastAnswerIn(from),
                            categoryId: categories.length === 1 ? (categories[0]?.id ?? "") : "",
                            readers: "everyone",
                          },
                        },
                        onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
                        view: (form) => {
                          const fields = Fields.of(h, words, form);
                          const language = fields.cell("language");
                          return fields.form(
                            h.div.class("columns columns-s").children(
                              fields.select(fields.cell("categoryId"), {
                                label: own.category,
                                options: choicesOf(placesOf(words, categories)),
                              }),
                              fields.select(fields.cell("readers"), { label: own.readers, options: readersIn(words) }),
                              fields.select(language, {
                                label: words.messages.common.language,
                                options: Array.map(Language.literals, (value) => ({ value, label: endonyms[value] })),
                              }),
                            ),
                            fields.text(fields.cell("title"), { label: announcements.title }),
                            fields.writing(fields.cell("body"), {
                              label: own.body,
                              hint: own.bodyHint,
                              rows: 12,
                              isOwn: true,
                              lang: language.value,
                              ready: readyIn(h.reads, {
                                pictures: newestOf(h.queries.pictures),
                                downloads: newestOf(h.queries.downloads),
                              }),
                            }),
                            fields.finish(words.messages.common.save, StaffRoute.Articles.href()),
                          );
                        },
                      }),
                      h.aside
                        .class("stack")
                        .children(
                          from !== null &&
                            h.p
                              .class("notice notice-warn")
                              .children(
                                h.a
                                  .attr("href", StaffRoute.Ticket.href({ params: { id: from.id } }))
                                  .children(own.fromTicket(from.number)),
                              ),
                          h.div.class("card").children(PictureForm(h, { props: {} })),
                        ),
                    ),
            ),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListCategories.layer,
      ListPictures.layer,
      ListDownloads.layer,
      AddArticle.layer,
      GetTicket.layer,
    ]),
  );
