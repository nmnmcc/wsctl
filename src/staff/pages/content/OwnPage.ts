/** A page of the operator: what it says and what stands between its texts, how readers will find it, and its versions. */
import { Array, DateTime, Option, Schema, String, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Moment } from "#components/Show";
import { Table } from "#components/Table";
import { Choices } from "#components/Views";
import { type Wording, Words } from "#components/Words";
import { CustomerRoute } from "#customer/routes";
import { OwnPageId } from "#domain/Ids";
import { endonymOf, Language } from "#domain/Language";
import { keepsVersions, languagesIn, ownPagePreviewOf, PagePlacement, PageTexts } from "#domain/OwnPages";
import { addressIn } from "#domain/Site";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { PageSheet, useFields } from "./OwnPageFields.ts";
import { PageStanding } from "./PageStanding.ts";
import { ListPictures, newestOf, picturesIn } from "./PictureForm.ts";

class GetPage extends UiHttpApi.QueryService<GetPage>()("staff/GetPage", {
  ...queries,
  group: "staffContent",
  endpoint: "page",
}) {}
class ListChoices extends UiHttpApi.QueryService<ListChoices>()("staff/ListPageChoices", {
  ...queries,
  group: "staffContent",
  endpoint: "pageChoices",
}) {}
class WritePage extends UiHttpApi.CommandService<WritePage>()("staff/WritePage", {
  ...commands,
  group: "staffContent",
  endpoint: "writePage",
}) {}
class PlacePage extends UiHttpApi.CommandService<PlacePage>()("staff/PlacePage", {
  ...commands,
  group: "staffContent",
  endpoint: "placePage",
}) {}
class PublishPage extends UiHttpApi.CommandService<PublishPage>()("staff/PublishPage", {
  ...commands,
  group: "staffContent",
  endpoint: "publishPage",
}) {}
class WithdrawPage extends UiHttpApi.CommandService<WithdrawPage>()("staff/WithdrawPage", {
  ...commands,
  group: "staffContent",
  endpoint: "withdrawPage",
}) {}
class RemovePage extends UiHttpApi.CommandService<RemovePage>()("staff/RemovePage", {
  ...commands,
  group: "staffContent",
  endpoint: "removePage",
}) {}

const WriteForm = Form.about("WriteForm", OwnPageId, {
  input: PageTexts,
  command: WritePage,
  args: (payload, id) => ({ params: { id }, payload }),
});
const written = Form.filled(PageTexts);

const PlaceForm = Form.about("PlaceForm", OwnPageId, {
  input: PagePlacement,
  command: PlacePage,
  args: (payload, id) => ({ params: { id }, payload }),
});
const placed = Form.filled(PagePlacement);

const Menu = More.make("OwnPageMenu", OwnPageId, {
  publish: More.doing({ command: PublishPage, args: (id: OwnPageId) => ({ params: { id } }) }),
  withdraw: More.doing({ command: WithdrawPage, args: (id: OwnPageId) => ({ params: { id } }) }),
  remove: More.doing({
    command: RemovePage,
    needs: "content.delete",
    args: (id: OwnPageId) => ({ params: { id } }),
    backTo: () => StaffRoute.OwnPages.href(),
  }),
});

const named = (words: Wording, languages: ReadonlyArray<Language>) =>
  words.format.list(Array.map(languages, endonymOf));

const Width = Schema.Literals(["wide", "narrow"]);

/** The draft of a page as it is kept, in the place of the pages for customers where it will be. */
const DraftPreview = Html.component({
  name: "DraftPreview",
  props: Schema.Struct({ id: OwnPageId, language: Language, savedAt: Schema.DateTimeUtc }),
  model: Schema.Struct({ width: Width }),
  message: UiSchema.TaggedEnum({ ChoseWidth: { width: Width } }),
  reads: { texts: Texts, visit: Visit },
}).make({
  init: () => ({ width: "narrow" as const }),
  update: { ChoseWidth: (_, { width }) => ({ width }) },
  view: (h, { width }) => {
    const { texts, visit } = h.reads;
    const { id, language, savedAt } = h.props;
    const { preview: own } = texts.setup;
    const address = addressIn(visit.site, ownPagePreviewOf({ id, language, mode: "light" }));
    return h.section
      .class("stack preview")
      .attr("aria-label", own.title)
      .children(
        Choices(
          h,
          own.width,
          Array.map(Width.literals, (each) => ({
            label: own.widths[each],
            isCurrent: each === width,
            onPress: { _tag: "ChoseWidth" as const, width: each },
          })),
        ),
        h.div.class("preview-window", width === "narrow" && "preview-narrow").children(
          h.iframe
            // Whatever was saved since comes in its place.
            .key(`${address} ${DateTime.formatIso(savedAt)}`)
            .attrs({ src: address, sandbox: "allow-same-origin", title: own.title }),
        ),
      );
  },
});

export const OwnPage = Html.component({
  name: "OwnPage",
  props: Schema.Struct({ route: StaffRoute.subset(["OwnPage"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    page: { query: GetPage, args: ({ props }) => ({ params: props.route.params }) },
    choices: { query: ListChoices, args: () => ({}) },
    pictures: { query: ListPictures, args: () => ({ query: {} }) },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { common } = words.messages;
      const { announcements, articles, networkIssues, pages: own } = texts.content;
      const { params, search } = h.props.route;
      const here = (next: typeof search) => StaffRoute.OwnPage.href({ params, search: next });
      const choices = Option.getOrElse(AsyncResult.value(h.queries.choices), () => ({ groups: [], departments: [] }));
      return LoadedPage(h, words, h.queries.page, (found) => {
        const { changedIn, draft, id, isChanged, savedAt, slug, state, use, versions } = found;
        const name = words.translate(draft.title);
        const address = CustomerRoute.OwnPage.href({ params: { slug } });
        const language = search.language ?? words.house;
        // Whoever reads the others goes on with what is there, and what they agree to says so.
        const same = Array.difference(languagesIn(draft), changedIn);
        const isPartly =
          keepsVersions(use) &&
          Array.isReadonlyArrayNonEmpty(versions) &&
          Array.isReadonlyArrayNonEmpty(changedIn) &&
          Array.isReadonlyArrayNonEmpty(same);
        return Page(h, {
          props: { title: name },
          view: (page) =>
            h.article.class("stack stack-l").children(
              Head(h, {
                title: page.title(h.h1),
                state: PageStanding(h, texts, found),
                actions: [
                  state === "published" &&
                    h.a.class("button").attrs({ href: address, rel: "external" }).children(articles.look),
                  LinkButton(h, { label: own.placement, href: here({ ...search, edit: "place" }) }),
                  Menu(h, {
                    props: {
                      subject: id,
                      shown: isChanged || state === "draft" ? 1 : 0,
                      entries: [
                        (isChanged || state === "draft") && {
                          name: "publish",
                          label: networkIssues.publish,
                          icon: "check",
                          success: texts.catalog.products.published,
                          ...(isPartly
                            ? {
                                doubt: {
                                  question: common.about(networkIssues.publish, name),
                                  consequence: own.partly(named(words, changedIn), named(words, same)),
                                },
                              }
                            : {}),
                        },
                        state === "published" && {
                          name: "withdraw",
                          label: announcements.withdraw,
                          icon: "edit",
                          success: announcements.draft,
                        },
                        {
                          name: "remove",
                          label: common.remove,
                          icon: "delete",
                          isBad: true,
                          doubt: { question: texts.catalog.question(name), consequence: texts.catalog.consequence },
                        },
                      ],
                    },
                  }),
                ],
              }),
              Figures(h, [
                [articles.address, address],
                [own.use, own.uses[use._tag]],
                [own.savedAt, Moment(h, words, savedAt)],
              ]),
              WriteForm(h, {
                props: { subject: id, initial: written(draft) },
                view: (form) =>
                  PageSheet(h, h.reads, Fields.of(h, words, form), form, {
                    language,
                    open: (each) => ({ href: here({ language: each }) }),
                    changed: changedIn,
                    choices,
                    pictures: picturesIn(texts, words, newestOf(h.queries.pictures)),
                    aside: DraftPreview(h, { props: { id, language, savedAt } }),
                  }),
              }),
              Array.isReadonlyArrayNonEmpty(versions) &&
                Part(
                  h,
                  { title: own.versions },
                  Table(h, words, {
                    rows: versions,
                    key: ({ number }) => `${number}`,
                    empty: { add: null },
                    columns: [
                      {
                        name: texts.content.downloads.version,
                        cell: ({ changedIn: languages, isOpen, number }) => {
                          const shown = words.format.count(number).text;
                          if (!isOpen) return shown;
                          // In any other language readers find the version before it.
                          const read = Array.contains(languages, language) ? language : languages[0];
                          const at = { version: number, ...(read === undefined ? {} : { in: read }) };
                          return h.a
                            .attrs({
                              href: CustomerRoute.OwnPage.href({ params: { slug }, search: at }),
                              rel: "external",
                            })
                            .children(shown);
                        },
                      },
                      { name: own.changedIn, cell: ({ changedIn: languages }) => named(words, languages) },
                      { name: own.publishedAt, cell: ({ publishedAt }) => Moment(h, words, publishedAt) },
                      { name: articles.writer, cell: ({ author }) => author?.name },
                      // Nobody accepts any other page.
                      ...(use._tag === "Terms"
                        ? [
                            {
                              name: own.acceptances,
                              isNumber: true,
                              cell: ({ acceptances }: (typeof versions)[number]) => words.format.number(acceptances),
                            },
                          ]
                        : []),
                    ],
                  }),
                ),
              Front(h, {
                props: { title: search.edit === undefined ? null : own.placement, name: "edit" },
                slots: {
                  form: PlaceForm(h, {
                    props: { subject: id, initial: placed(Struct.pick(found, ["slug", "use"])) },
                    view: (form) => {
                      const fields = Fields.of(h, words, form);
                      return fields.form(
                        fields.text(fields.cell("slug"), {
                          label: articles.address,
                          hint: String.replace(slug, "…")(address),
                        }),
                        useFields(h, h.reads, fields, fields.cell("use")),
                        fields.finish(common.save, here(Struct.omit(search, ["edit"]))),
                      );
                    },
                  }),
                },
              }),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      GetPage.layer,
      ListChoices.layer,
      ListPictures.layer,
      WritePage.layer,
      PlacePage.layer,
      PublishPage.layer,
      WithdrawPage.layer,
      RemovePage.layer,
    ]),
  );
