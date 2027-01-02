/** The pages that the operator has written, and the form that begins another one. */
import { Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Heading } from "#components/Editing";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { CustomerRoute } from "#customer/routes";
import { OwnPageId } from "#domain/Ids";
import { NewPage } from "#domain/OwnPages";

import { commands, queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { ordinary, useFields } from "./OwnPageFields.ts";
import { PageStanding } from "./PageStanding.ts";

class ListPages extends UiHttpApi.QueryService<ListPages>()("staff/ListPages", {
  ...queries,
  group: "staffContent",
  endpoint: "pages",
}) {}
class AddPage extends UiHttpApi.CommandService<AddPage>()("staff/AddPage", {
  ...commands,
  group: "staffContent",
  endpoint: "addPage",
}) {}

const AddForm = Form.make("AddForm", { input: NewPage, command: AddPage, args: (payload) => ({ payload }) });

const Message = UiSchema.TaggedEnum({ Added: { id: OwnPageId } });

const { OwnPage: address } = Router.navigable(StaffRoute);

export const OwnPages = Html.component({
  name: "OwnPages",
  props: Schema.Struct({ route: StaffRoute.subset(["OwnPages"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: { pages: { query: ListPages, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: { Added: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { announcements, articles, pages: own } = texts.content;
      const { readers } = words.messages.vocabulary;
      const add = { label: own.add, href: StaffRoute.OwnPages.href({ search: { edit: "new" } }) };
      return Page(h, {
        props: { title: texts.titles.OwnPages },
        view: (page) =>
          h.section.class("stack").children(
            Heading(h, page.title(h.h1), add),
            Loaded(h, words, h.queries.pages, (pages) =>
              Table(h, words, {
                rows: pages,
                key: ({ id }) => id,
                empty: { text: texts.frame.none.pages, add },
                columns: [
                  {
                    name: announcements.title,
                    cell: ({ id, slug, title }) =>
                      h.div.children(
                        h.a.attr("href", StaffRoute.OwnPage.href({ params: { id } })).children(words.translate(title)),
                        h.div.class("faint small").children(CustomerRoute.OwnPage.href({ params: { slug } })),
                      ),
                  },
                  { name: announcements.state, isBeside: true, cell: (row) => PageStanding(h, texts, row) },
                  { name: own.use, cell: ({ use }) => own.uses[use._tag] },
                  {
                    name: articles.readers,
                    cell: ({ use }) => readers[use._tag === "Ordinary" ? use.readers : "everyone"],
                  },
                  {
                    name: own.publishedAt,
                    cell: ({ publishedAt }) => publishedAt !== null && Recent(h, words, publishedAt),
                  },
                ],
              }),
            ),
            Front(h, {
              props: { title: h.props.route.search.edit === undefined ? null : own.add, name: "edit" },
              slots: {
                form: AddForm(h, {
                  props: { subject: null, initial: { title: {}, use: ordinary } },
                  onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
                  view: (form) => {
                    const fields = Fields.of(h, words, form);
                    return fields.form(
                      fields.translated(fields.cell("title"), { label: announcements.title }),
                      useFields(h, h.reads, fields, fields.cell("use")),
                      fields.finish(words.messages.common.add, StaffRoute.OwnPages.href()),
                    );
                  },
                }),
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListPages.layer, AddPage.layer]));
