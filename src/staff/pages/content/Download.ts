/** A file that customers can have: what is said of it, who can have it, and its versions. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import { Files, packing } from "#components/Files";
import * as Form from "#components/Form";
import { Close, Front } from "#components/Front";
import { Loaded, LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Pager } from "#components/Pager";
import { Figures, Head, Part } from "#components/Record";
import { Breaking, Day, Status } from "#components/Show";
import { Rows } from "#components/Table";
import { Words } from "#components/Words";
import {
  DownloadInput,
  type DownloadRecord,
  NewVersion,
  VersionInput,
  type VersionRecord,
  withdrawnFor,
} from "#domain/Downloads";
import { DownloadId, DownloadVersionId } from "#domain/Ids";
import { addressIn } from "#domain/Site";

import { addresses, commands, queries } from "../../Client.ts";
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
import { accessNamed, plainAddress, standingOf } from "./DownloadStanding.ts";
import { ListPictures, newestOf } from "./PictureForm.ts";
import { ListCategories, placesOf } from "./Sections.ts";

const pack = packing(NewVersion);
const Subject = Schema.Struct({ id: DownloadId, version: DownloadVersionId });
type Subject = typeof Subject.Type;

class GetDownload extends UiHttpApi.QueryService<GetDownload>()("staff/GetDownload", {
  ...queries,
  group: "staffContent",
  endpoint: "download",
}) {}
class ListVersions extends UiHttpApi.QueryService<ListVersions>()("staff/ListDownloadVersions", {
  ...queries,
  group: "staffContent",
  endpoint: "downloadVersions",
}) {}
class EditDownload extends UiHttpApi.CommandService<EditDownload>()("staff/EditDownload", {
  ...commands,
  group: "staffContent",
  endpoint: "editDownload",
}) {}
class RemoveDownload extends UiHttpApi.CommandService<RemoveDownload>()("staff/RemoveDownload", {
  ...commands,
  group: "staffContent",
  endpoint: "removeDownload",
}) {}
class AddVersion extends UiHttpApi.CommandService<AddVersion>()("staff/AddDownloadVersion", {
  ...commands,
  group: "staffContent",
  endpoint: "addDownloadVersion",
  args: { params: Schema.Struct({ id: DownloadId }), input: NewVersion, files: Files },
  request: ({ files, input, params }) => ({ params, payload: pack(input, files) }),
}) {}
class EditVersion extends UiHttpApi.CommandService<EditVersion>()("staff/EditDownloadVersion", {
  ...commands,
  group: "staffContent",
  endpoint: "editDownloadVersion",
}) {}
class OfferVersion extends UiHttpApi.CommandService<OfferVersion>()("staff/OfferDownloadVersion", {
  ...commands,
  group: "staffContent",
  endpoint: "offerDownloadVersion",
}) {}
class WithdrawVersion extends UiHttpApi.CommandService<WithdrawVersion>()("staff/WithdrawDownloadVersion", {
  ...commands,
  group: "staffContent",
  endpoint: "withdrawDownloadVersion",
}) {}

const EditForm = Form.about("EditDownloadForm", DownloadId, {
  input: DownloadInput,
  command: EditDownload,
  args: (payload, id) => ({ params: { id }, payload }),
});
const AddVersionForm = Form.about("AddVersionForm", DownloadId, {
  input: Schema.Struct({ version: VersionInput, source: Source, isReplacing: Schema.Boolean }),
  command: AddVersion,
  args: ({ isReplacing, source, version }, id) => ({
    params: { id },
    input: { ...version, isReplacing, url: source.url },
    files: source.enclosures.files,
  }),
});
const EditVersionForm = Form.about("EditVersionForm", Subject, {
  input: VersionInput,
  command: EditVersion,
  args: (payload, params) => ({ params, payload }),
});
const filled = Form.filled(DownloadInput);
const versionFilled = Form.filled(VersionInput);

const Menu = More.make("DownloadMenu", DownloadId, {
  remove: More.doing({
    command: RemoveDownload,
    needs: "content.delete",
    args: (id: DownloadId) => ({ params: { id } }),
    backTo: () => StaffRoute.Downloads.href(),
  }),
});
const params = (subject: Subject) => ({ params: subject });
const VersionMenu = More.make("VersionMenu", Subject, {
  offer: More.doing({ command: OfferVersion, needs: "content.change", args: params }),
  withdraw: More.doing({ command: WithdrawVersion, needs: "content.change", args: params }),
});

const Message = UiSchema.TaggedEnum({ Saved: { name: Schema.Literals(["edit", "version"]) } });

export const Download = Html.component({
  name: "Download",
  props: Schema.Struct({ route: StaffRoute.subset(["Download"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    download: { query: GetDownload, args: ({ props: { route } }) => ({ params: route.params }) },
    versions: {
      query: ListVersions,
      args: ({
        props: {
          route: {
            params: of,
            search: { before },
          },
        },
      }) => ({ params: of, query: before === undefined ? {} : { before } }),
    },
    categories: { query: ListCategories, args: () => ({}) },
    pictures: {
      query: ListPictures,
      args: ({ props }) => (props.route.search.version === undefined ? undefined : { query: {} }),
    },
    groups: { query: ListProductGroups, args: ({ reads: { visit } }) => (visit.may("catalog") ? {} : undefined) },
    products: { query: ListProducts, args: ({ reads: { visit } }) => (visit.may("catalog") ? {} : undefined) },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($, { name }) => $.run(Close.make({ name }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, translate } = words;
      const { common } = messages;
      const { articles, downloads: own, pictures: ofPictures } = texts.content;
      const { params: which, search } = h.props.route;
      const { id } = which;
      const at = (next: typeof search) => StaffRoute.Download.href({ params: which, search: next });
      const list = search.before === undefined ? {} : { before: search.before };
      const back = at(list);
      const categories = Option.getOrElse(AsyncResult.value(h.queries.categories), Array.empty);
      const products = Option.getOrElse(AsyncResult.value(h.queries.products), Array.empty);
      const pictures = newestOf(h.queries.pictures);
      const nameOf = ({ number, publishedOn }: Pick<VersionRecord, "number" | "publishedOn">) =>
        number ?? format.day(publishedOn);

      const editing = (download: DownloadRecord) =>
        EditForm(h, {
          props: { subject: id, initial: filled(download) },
          onEmit: { Sent: () => Message.Saved({ name: "edit" }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              ...downloadFields(h, h.reads, fields, form.whole, {
                categories,
                goods: goodsIn(h.queries),
                known: download,
              }),
              fields.finish(common.save, back),
            );
          },
        });

      const adding = ({ access, latest, services }: DownloadRecord) =>
        AddVersionForm(h, {
          props: {
            subject: id,
            initial: {
              version: blankVersion(words),
              source: noSource(visit.site.files.downloads),
              // Of files without numbers nobody could tell the older ones apart.
              isReplacing: latest !== null && latest.number === null,
            },
          },
          onEmit: { Sent: () => Message.Saved({ name: "version" }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              ...sourceFields(h.reads, fields, fields.cell("source")),
              ...versionFields(h.reads, fields, fields.cell("version"), {
                pictures,
                isTold: access._tag === "Owners",
                services,
              }),
              latest !== null &&
                fields.checkbox(fields.cell("isReplacing"), {
                  label: own.replacing,
                  hint: own.replace(format.number(withdrawnFor)),
                }),
              fields.finish(common.save, back),
            );
          },
        });

      const changing = ({ access, services }: DownloadRecord, version: VersionRecord) =>
        EditVersionForm(h, {
          props: { subject: { id, version: version.id }, initial: versionFilled(version) },
          onEmit: { Sent: () => Message.Saved({ name: "version" }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            return fields.form(
              ...versionFields(h.reads, fields, form.whole, {
                pictures,
                isTold: access._tag === "Owners" && version.mailed === null,
                services,
              }),
              fields.finish(common.save, back),
            );
          },
        });

      const fileOf = ({ file, id: version, url }: VersionRecord) =>
        file === null
          ? url !== null && h.a.attrs({ href: url.href, rel: "external" }).children(Breaking(h, plainAddress(url)))
          : file.scan._tag === "Passed"
            ? h.a
                .attrs({
                  href: addressIn(
                    visit.site,
                    addresses.staffContent.downloadFile({ params: which, query: { version } }),
                  ),
                  rel: "external",
                  download: "",
                })
                .children(Breaking(h, file.name))
            : Breaking(h, file.name);

      return LoadedPage(h, words, h.queries.download, (download) => {
        const title = translate(download.title);
        const place = Array.findFirst(
          placesOf(words, categories),
          ({ category }) => category.id === download.categoryId,
        );
        const isTold = download.access._tag === "Owners";
        const versions = Option.match(AsyncResult.value(h.queries.versions), {
          onNone: Array.empty<VersionRecord>,
          onSome: ({ entries }) => entries,
        });
        const changed = Array.findFirst(
          versions,
          (version) => version.id === search.version && version.keptUntil === null,
        );
        return Page(h, {
          props: { title },
          view: (page) =>
            h.section.class("stack stack-l").children(
              Head(h, {
                title: page.title(h.h1),
                about: translate(download.body),
                actions: [
                  Opening(h, {
                    key: "version",
                    props: {
                      label: own.newVersion,
                      href: at({ ...list, version: "new" }),
                      look: "main",
                      icon: "upload",
                    },
                  }),
                  Opening(h, {
                    key: "edit",
                    props: { label: own.edit, href: at({ ...list, edit: "file" }), look: "side" },
                  }),
                  Menu(h, {
                    props: {
                      subject: id,
                      entries: [
                        {
                          name: "remove",
                          label: common.remove,
                          icon: "delete",
                          isBad: true,
                          doubt: {
                            question: texts.catalog.question(title),
                            consequence: texts.catalog.consequence,
                          },
                        },
                      ],
                    },
                  }),
                ],
              }),
              Figures(h, [
                [articles.category, Option.getOrNull(Option.map(place, ({ path }) => path))],
                [own.access, accessNamed(h.reads, products, download.access)],
                [texts.titles.Services, download.services === null ? null : format.number(download.services)],
                [own.downloads, format.number(download.downloads)],
              ]),
              Part(
                h,
                { title: own.versions },
                Loaded(h, words, h.queries.versions, (found) =>
                  h.div.class("stack").children(
                    Array.isReadonlyArrayNonEmpty(found.entries) &&
                      Rows(h, words, {
                        rows: found.entries,
                        key: (version) => version.id,
                        columns: [
                          { name: own.version, cell: ({ number }) => number ?? "–" },
                          { name: own.publishedOn, cell: ({ publishedOn }) => Day(h, words, publishedOn) },
                          { name: own.file, cell: fileOf },
                          {
                            name: ofPictures.size,
                            isNumber: true,
                            cell: ({ file }) => file !== null && format.fileSize(file.size),
                          },
                          {
                            name: own.downloads,
                            isNumber: true,
                            cell: (version) => format.number(version.downloads),
                          },
                          ...(isTold
                            ? [
                                {
                                  name: own.mailed,
                                  isNumber: true,
                                  cell: ({ isAnnounced, keptUntil, mailed }: VersionRecord) =>
                                    mailed !== null
                                      ? format.number(mailed)
                                      : isAnnounced && keptUntil === null
                                        ? own.underway
                                        : null,
                                },
                              ]
                            : []),
                          {
                            name: texts.setup.state,
                            cell: (version) =>
                              version.keptUntil === null
                                ? standingOf(h, words, texts, version)
                                : h.div.children(
                                    Status(h, "quiet", own.withdrawn),
                                    h.div
                                      .class("faint small")
                                      .children(
                                        common.about(own.keptUntil, format.day(format.dayOf(version.keptUntil))),
                                      ),
                                  ),
                          },
                          {
                            name: null,
                            cell: (version) =>
                              VersionMenu(h, {
                                key: version.id,
                                props: {
                                  subject: { id, version: version.id },
                                  about: nameOf(version),
                                  entries: More.possible([
                                    version.keptUntil === null &&
                                      visit.may("content.change") && {
                                        label: own.editVersion,
                                        icon: "edit",
                                        href: at({ ...list, version: version.id }),
                                      },
                                    version.keptUntil === null
                                      ? { name: "withdraw", label: own.withdraw, icon: "undo" }
                                      : { name: "offer", label: own.offer, icon: "check" },
                                  ]),
                                },
                              }),
                          },
                        ],
                      }),
                    Pager(h, search.before, found, (more) => at(more)),
                  ),
                ),
              ),
              Front(h, {
                key: "edit",
                props: { name: "edit", title: search.edit === undefined ? null : own.edit },
                slots: {
                  form: h.div.key(search.edit ?? "none").children(search.edit !== undefined && editing(download)),
                },
              }),
              Front(h, {
                key: "version",
                props: {
                  name: "version",
                  title: search.version === "new" ? own.newVersion : Option.isSome(changed) ? own.editVersion : null,
                },
                slots: {
                  form: h.div
                    .key(search.version ?? "none")
                    .children(
                      search.version === "new"
                        ? adding(download)
                        : Option.match(changed, { onNone: () => null, onSome: (one) => changing(download, one) }),
                    ),
                },
              }),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([
      Close.layer,
      GetDownload.layer,
      ListVersions.layer,
      ListCategories.layer,
      ListPictures.layer,
      ListProductGroups.layer,
      ListProducts.layer,
      EditDownload.layer,
      RemoveDownload.layer,
      AddVersion.layer,
      EditVersion.layer,
      OfferVersion.layer,
      WithdrawVersion.layer,
    ]),
  );
