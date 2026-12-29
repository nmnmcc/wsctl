/** The form for a new file that customers can have, which stands in front of the list of the files. */
import { Array, Schema, Struct } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import { Files, packing } from "#components/Files";
import * as Form from "#components/Form";
import { Close, Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Notice } from "#components/Show";
import { Words } from "#components/Words";
import type { CategoryRecord } from "#domain/Content";
import { DownloadInput, NewDownload, VersionInput } from "#domain/Downloads";

import { commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListProductGroups, ListProducts } from "../catalog/Parts.ts";
import {
  blankVersion,
  downloadFields,
  goodsIn,
  noSource,
  Source,
  sourceFields,
  versionFields,
} from "./DownloadFields.ts";
import { ListPictures, newestOf } from "./PictureForm.ts";
import { ListCategories } from "./Sections.ts";

const pack = packing(NewDownload);

class AddDownload extends UiHttpApi.CommandService<AddDownload>()("staff/AddDownload", {
  ...commands,
  group: "staffContent",
  endpoint: "addDownload",
  args: { input: NewDownload, files: Files },
  request: ({ files, input }) => ({ payload: pack(input, files) }),
}) {}

const AddForm = Form.make("AddForm", {
  input: Schema.Struct({ download: DownloadInput, version: VersionInput, source: Source }),
  command: AddDownload,
  args: ({ download, source, version }) => ({
    input: { ...download, version: { ...version, url: source.url } },
    files: source.enclosures.files,
  }),
});

/** The category of a new file, if there is only one that it can have. */
const only = (categories: ReadonlyArray<CategoryRecord>) =>
  categories.length === 1 ? Array.join(Array.map(categories, Struct.get("id")), "") : "";

const Message = UiSchema.TaggedEnum({ Saved: {} });

const mayChoose = (visit: { readonly may: (need: "catalog") => boolean }, edit: "new" | undefined) =>
  edit !== undefined && visit.may("catalog") ? {} : undefined;

export const DownloadForms = Html.component({
  name: "DownloadForms",
  props: Schema.Struct({ route: StaffRoute.subset(["Downloads"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    categories: { query: ListCategories, args: () => ({}) },
    pictures: {
      query: ListPictures,
      args: ({ props }) => (props.route.search.edit === undefined ? undefined : { query: {} }),
    },
    groups: {
      query: ListProductGroups,
      args: ({ props, reads: { visit } }) => mayChoose(visit, props.route.search.edit),
    },
    products: { query: ListProducts, args: ({ props, reads: { visit } }) => mayChoose(visit, props.route.search.edit) },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(Close.make({ name: "edit" }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { articles, categories: sections, downloads: own } = texts.content;
      const { edit, ...search } = h.props.route.search;
      const goods = goodsIn(h.queries);
      const pictures = newestOf(h.queries.pictures);

      const adding = (categories: ReadonlyArray<CategoryRecord>) =>
        Array.isReadonlyArrayEmpty(categories)
          ? Notice(
              h,
              "info",
              articles.noCategories,
              h.a.attr("href", StaffRoute.Articles.href({ search: { edit: "new" } })).children(sections.add),
            )
          : AddForm(h, {
              props: {
                subject: null,
                initial: {
                  download: {
                    categoryId: only(categories),
                    title: {},
                    body: {},
                    access: { _tag: "Everyone" },
                    position: 0,
                  },
                  version: blankVersion(words),
                  source: noSource(visit.site.files.downloads),
                },
              },
              onEmit: { Sent: () => Message.Saved() },
              view: (form) => {
                const fields = Fields.of(h, words, form);
                const download = fields.cell("download");
                return fields.form(
                  ...sourceFields(h.reads, fields, fields.cell("source")),
                  ...downloadFields(h, h.reads, fields, download, { categories, goods, known: null }),
                  ...versionFields(h.reads, fields, fields.cell("version"), {
                    pictures,
                    isTold: download.value.access._tag === "Owners",
                    services: null,
                  }),
                  fields.finish(words.messages.common.save, StaffRoute.Downloads.href({ search })),
                );
              },
            });

      return Front(h, {
        props: { name: "edit", title: edit === undefined ? null : own.add },
        slots: {
          form: h.div
            .key(edit ?? "none")
            .children(edit !== undefined && Loaded(h, words, h.queries.categories, adding)),
        },
      });
    },
  })
  .pipe(
    Component.provide([
      Close.layer,
      ListCategories.layer,
      ListPictures.layer,
      ListProductGroups.layer,
      ListProducts.layer,
      AddDownload.layer,
    ]),
  );
