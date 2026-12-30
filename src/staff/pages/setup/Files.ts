/** Where files are kept: on this server, or in buckets of object stores, chosen for each kind of file. */
import { Array, Number, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Meter } from "#components/Control";
import { Editing } from "#components/Editing";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Figures, Head, Part } from "#components/Record";
import { Breaking } from "#components/Show";
import { ScanBadge } from "#components/Status";
import { Table } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import { gathered } from "#domain/Completed";
import { StoreId } from "#domain/Ids";
import type { Page as PageOf } from "#domain/Page";
import { StoredAs } from "#domain/StoredFile";
import {
  type ClosedFile,
  FilePlace,
  type FilesView,
  Homes,
  ScannerState,
  StoreEdit,
  StoreInput,
  type StoreView,
} from "#domain/Stores";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";

const group = "stores";

class GetFiles extends UiHttpApi.QueryService<GetFiles>()("staff/GetFiles", {
  ...queries,
  group,
  endpoint: "files",
  // Files that move or wait for the scanner get fewer without anybody doing something here.
  refetchInterval: (result) =>
    AsyncResult.isSuccess(result) && Array.some(result.value.kinds, ({ elsewhere }) => elsewhere > 0)
      ? "10 seconds"
      : undefined,
}) {}
class ListClosedFiles extends UiHttpApi.QueryService<ListClosedFiles>()("staff/ListClosedFiles", {
  ...queries,
  group,
  endpoint: "closedFiles",
  refetchInterval: (result) =>
    AsyncResult.isSuccess(result) && Array.some(result.value.entries, ({ scan }) => scan._tag === "Waiting")
      ? "10 seconds"
      : undefined,
}) {}
class AddStore extends UiHttpApi.CommandService<AddStore>()("staff/AddStore", {
  ...commands,
  group,
  endpoint: "addStore",
}) {}
class EditStore extends UiHttpApi.CommandService<EditStore>()("staff/EditStore", {
  ...commands,
  group,
  endpoint: "editStore",
}) {}
class RemoveStore extends UiHttpApi.CommandService<RemoveStore>()("staff/RemoveStore", {
  ...commands,
  group,
  endpoint: "removeStore",
}) {}
class SaveHomes extends UiHttpApi.CommandService<SaveHomes>()("staff/SaveHomes", {
  ...commands,
  group,
  endpoint: "saveHomes",
}) {}
class MoveFiles extends UiHttpApi.CommandService<MoveFiles>()("staff/MoveFiles", {
  ...commands,
  group,
  endpoint: "moveFiles",
}) {}

class ScanFile extends UiHttpApi.CommandService<ScanFile>()("staff/ScanFile", {
  ...commands,
  group,
  endpoint: "scanFile",
}) {}
class ReleaseFile extends UiHttpApi.CommandService<ReleaseFile>()("staff/ReleaseFile", {
  ...commands,
  group,
  endpoint: "releaseFile",
}) {}

/** Both forms hold the same. A bucket and where in it the files lie are chosen once, and a secret is only sent to change it. */
const StoreValues = Schema.Struct({
  ...StoreEdit.fields,
  bucket: StoreInput.fields.bucket,
  prefix: StoreInput.fields.prefix,
});
type Values = typeof StoreValues.Encoded;

const AddForm = Form.make("AddForm", {
  input: gathered(StoreValues, StoreInput),
  command: AddStore,
  args: (payload) => ({ payload }),
});
const EditForm = Form.about("EditForm", StoreId, {
  input: StoreValues,
  command: EditStore,
  args: (values, id) => ({ params: { id }, payload: Struct.omit(values, ["bucket", "prefix"]) }),
  forget: (values) => Struct.omit(values, ["secretKey"]),
});
const HomesForm = Form.make("HomesForm", { input: Homes, command: SaveHomes, args: (payload) => ({ payload }) });

const filled = Form.filled(StoreValues);
const blank: Values = {
  name: "",
  endpoint: "",
  region: "",
  pathStyle: false,
  accessKey: "",
  bucket: "",
  prefix: "",
};

/** Where in a bucket the files lie, as the services write it. */
const placeOf = ({ bucket, prefix }: Pick<Values, "bucket" | "prefix">) => `${bucket}/${prefix}`;

const encodedHomes = Form.filled(Homes);
const homesOf = ({ kinds }: FilesView) =>
  encodedHomes(
    Array.reduce(
      kinds,
      { attachments: null, mails: null, downloads: null, pictures: null, look: null, accounts: null, portraits: null },
      (homes: Homes, { home, kind }) => ({
        ...homes,
        [kind]: home,
      }),
    ),
  );

const StoreInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  { setup }: StaffTexts,
  form: Fields.Parts<Values>,
  isNew: boolean,
) => {
  const fields = Fields.of(h, words, form);
  const own = setup.files;
  const { bucket, prefix } = form.whole.value;
  return fields.form(
    fields.text(fields.cell("name"), { label: setup.name }),
    fields.text(fields.cell("endpoint"), { label: own.endpoint, hint: own.endpointHint, type: "url" }),
    fields.text(fields.cell("region"), { label: own.region, hint: own.regionHint }),
    isNew && fields.text(fields.cell("bucket"), { label: own.bucket }),
    isNew && fields.text(fields.cell("prefix"), { label: own.prefix, hint: own.prefixHint }),
    !isNew && h.p.class("faint").children(own.where(placeOf({ bucket, prefix }))),
    fields.checkbox(fields.cell("pathStyle"), { label: own.pathStyle }),
    fields.text(fields.cell("accessKey"), { label: own.accessKey, autocomplete: "off" }),
    fields.secret(fields.cell("secretKey"), { label: own.secretKey, isStored: !isNew }),
    fields.finish(words.messages.common.save, StaffRoute.Files.href()),
  );
};

const Menu = More.make("Menu", StoreId, {
  remove: More.doing({ command: RemoveStore, needs: "settings.delete", args: (id: StoreId) => ({ params: { id } }) }),
});
const args = (storedAs: string) => ({ params: { storedAs } });
const ClosedMenu = More.make("ClosedMenu", StoredAs, {
  scan: More.doing({ command: ScanFile, needs: "settings.change", args }),
  release: More.doing({ command: ReleaseFile, needs: "settings.change", args }),
});
/** Where staff find what a file belongs to. */
const whereIs = FilePlace.match({
  Ticket: ({ id }) => StaffRoute.Ticket.href({ params: { id } }),
  Project: ({ id }) => StaffRoute.Project.href({ params: { id } }),
  Quote: ({ id }) => StaffRoute.Quote.href({ params: { id } }),
  CannedReply: ({ id }) => StaffRoute.CannedReplies.href({ search: { edit: id } }),
  Customer: ({ id }) => StaffRoute.CustomerFiles.href({ params: { id } }),
  Download: ({ id }) => StaffRoute.Download.href({ params: { id } }),
  Template: ({ id, message }) =>
    message === null
      ? StaffRoute.OwnTemplate.href({ params: { id } })
      : StaffRoute.MailTemplate.href({ params: { message } }),
});
const MoveButton = Action.make("MoveButton", Schema.Null, { command: MoveFiles, args: () => ({}) });

const { Files: address } = Router.navigable(StaffRoute);

const Message = UiSchema.TaggedEnum({ Saved: {} });

export const Files = Html.component({
  name: "Files",
  props: Schema.Struct({ route: StaffRoute.subset(["Files"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: {
    files: { query: GetFiles, args: () => ({}) },
    closed: {
      query: ListClosedFiles,
      args: ({ props: { route } }) => ({ query: Struct.pick(route.search, ["before"]) }),
    },
  },
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.run(address.push().pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { setup, titles } = texts;
      const own = setup.files;
      const { format, messages } = words;
      const { save } = messages.common;
      const { before } = h.props.route.search;

      const isNoneClosed =
        before === undefined &&
        Option.exists(AsyncResult.value(h.queries.closed), ({ entries }) => Array.isReadonlyArrayEmpty(entries));
      const blocked = (closed: PageOf<ClosedFile>) =>
        Part(
          h,
          { title: own.closed },
          Table(h, words, {
            rows: closed.entries,
            key: ({ storedAs }) => storedAs,
            empty: { add: null },
            columns: [
              {
                name: setup.name,
                cell: ({ name, place }) => h.a.attr("href", whereIs(place)).children(Breaking(h, name)),
              },
              { name: own.kind, cell: ({ kind }) => messages.vocabulary.fileKind[kind] },
              { name: own.size, isNumber: true, cell: ({ size }) => format.fileSize(size) },
              {
                name: setup.state,
                cell: ({ scan }) =>
                  h.div(
                    scan._tag !== "Passed" && ScanBadge(h, words, scan._tag),
                    scan._tag === "Found" && scan.what !== null && h.div.class("faint small").children(scan.what),
                  ),
              },
              {
                name: null,
                cell: ({ name, scan, storedAs }) =>
                  ClosedMenu(h, {
                    key: storedAs,
                    props: {
                      subject: storedAs,
                      about: name,
                      entries: [
                        // One that waits is looked at by itself.
                        scan._tag !== "Waiting" && {
                          name: "scan",
                          label: own.scanAgain,
                          icon: "renew",
                          success: own.scanned,
                        },
                        {
                          name: "release",
                          label: own.release,
                          icon: "check",
                          isBad: true,
                          doubt: { question: own.releaseQuestion(name), consequence: own.releaseConsequence },
                        },
                      ],
                    },
                  }),
              },
            ],
          }),
          Pager(h, before, closed, (more) => StaffRoute.Files.href({ search: more }), { about: own.closed }),
        );

      return Page(h, {
        props: { title: titles.Files },
        view: (page) =>
          h.section.class("stack stack-l").children(
            Head(h, { title: page.title(h.h1) }),
            Loaded(h, words, h.queries.files, (files) => {
              const { kinds, scanner, stores } = files;
              const moving = Array.filter(kinds, ({ elsewhere }) => elsewhere > 0);
              const sumOf = (what: "bytes" | "elsewhere" | "files") =>
                Number.sumAll(Array.map(kinds, Struct.get(what)));
              const nameOf = (home: StoreId | null) =>
                Option.match(
                  Array.findFirst(stores, ({ id }) => id === home),
                  { onNone: () => own.here, onSome: Struct.get("name") },
                );
              const choices = Array.map(stores, ({ id, name }) => ({ value: id, label: name }));
              return h.div.class("stack stack-l").children(
                Editing(h, h.props.route.search.edit, stores, {
                  adding: {
                    title: own.add,
                    form: () =>
                      AddForm(h, {
                        props: { subject: null, initial: blank },
                        onEmit: { Sent: () => Message.Saved() },
                        view: (form) => StoreInputs(h, words, texts, form, true),
                      }),
                  },
                  changing: {
                    title: own.edit,
                    form: (store: StoreView) =>
                      EditForm(h, {
                        props: { subject: store.id, initial: filled(Struct.omit(store, ["id", "files"])) },
                        onEmit: { Sent: () => Message.Saved() },
                        view: (form) => StoreInputs(h, words, texts, form, false),
                      }),
                  },
                }),
                Figures(h, [
                  [own.files, format.number(sumOf("files"))],
                  [own.size, format.fileSize(sumOf("bytes"))],
                  [own.toMove, moving.length === 0 ? null : format.number(sumOf("elsewhere"))],
                  [
                    own.scanner,
                    ScannerState.match(scanner, {
                      None: () => own.noScanner,
                      Answering: Struct.get("about"),
                      Silent: () => own.scannerSilent,
                    }),
                  ],
                ]),
                moving.length > 0 &&
                  h.section
                    .class("card stack")
                    .attr("aria-label", own.toMove)
                    .children(
                      ...Array.map(moving, ({ elsewhere, files: held, home, kind }) =>
                        h.div.key(kind).children(
                          Meter(h, {
                            label: `${messages.vocabulary.fileKind[kind]} → ${nameOf(home)}`,
                            end: `${format.number(held - elsewhere)} / ${format.number(held)}`,
                            value: held - elsewhere,
                            most: held,
                          }),
                        ),
                      ),
                      // A move that has failed is tried again by itself, and at once by this.
                      h.div(
                        MoveButton(h, { props: { subject: null, label: own.moveAgain, success: own.movingAgain } }),
                      ),
                    ),
                !isNoneClosed && Loaded(h, words, h.queries.closed, blocked),
                HomesForm(h, {
                  props: { subject: null, initial: homesOf(files), success: own.saved },
                  view: (form) => {
                    const fields = Fields.of(h, words, form, "rows");
                    return fields.sheet(
                      h.section.class("card stack").children(
                        h.h2(own.homes),
                        Table(h, words, {
                          rows: kinds,
                          key: ({ kind }) => kind,
                          empty: { add: null },
                          columns: [
                            { name: own.kind, cell: ({ kind }) => messages.vocabulary.fileKind[kind] },
                            { name: own.files, isNumber: true, cell: ({ files: held }) => format.number(held) },
                            { name: own.size, isNumber: true, cell: ({ bytes }) => format.fileSize(bytes) },
                            {
                              name: own.location,
                              cell: ({ kind }) =>
                                h.div.class("cell-field").children(
                                  fields.optionalSelect(fields.cell(kind), {
                                    label: messages.common.about(own.location, messages.vocabulary.fileKind[kind]),
                                    options: choices,
                                    none: own.here,
                                  }),
                                ),
                            },
                          ],
                        }),
                      ),
                      fields.submit(save),
                    );
                  },
                }),
                Part(
                  h,
                  {
                    title: own.buckets,
                    more:
                      stores.length > 0 &&
                      Opening(h, {
                        props: {
                          label: own.add,
                          icon: "add",
                          href: StaffRoute.Files.href({ search: { edit: "new" } }),
                        },
                      }),
                  },
                  Table(h, words, {
                    rows: stores,
                    key: ({ id }) => id,
                    empty: {
                      text: own.none,
                      add: { label: own.add, href: StaffRoute.Files.href({ search: { edit: "new" } }) },
                    },
                    columns: [
                      {
                        name: setup.name,
                        cell: ({ id, name }) =>
                          h.a.attr("href", StaffRoute.Files.href({ search: { edit: id } })).children(name),
                      },
                      { name: own.bucket, cell: placeOf },
                      { name: own.endpoint, cell: ({ endpoint }) => endpoint.host },
                      {
                        name: own.files,
                        isNumber: true,
                        cell: ({ files: held }) => format.count(held).text,
                      },
                      {
                        name: null,
                        cell: ({ id, name }) =>
                          Menu(h, {
                            key: id,
                            props: {
                              subject: id,
                              about: name,
                              entries: [
                                {
                                  name: "remove",
                                  label: messages.common.remove,
                                  icon: "delete",
                                  isBad: true,
                                  doubt: { question: own.question(name), consequence: own.consequence },
                                },
                              ],
                            },
                          }),
                      },
                    ],
                  }),
                ),
              );
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      GetFiles.layer,
      ListClosedFiles.layer,
      AddStore.layer,
      EditStore.layer,
      RemoveStore.layer,
      SaveHomes.layer,
      MoveFiles.layer,
      ScanFile.layer,
      ReleaseFile.layer,
    ]),
  );
