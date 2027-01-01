/** The files that go along with every mail of a campaign. Until it is sent, staff add and remove them. */
import { Array, Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import * as Fields from "#components/Fields";
import { enclosing, Files, SomeEnclosures } from "#components/Files";
import * as Form from "#components/Form";
import { Close } from "#components/Front";
import { Lines } from "#components/Lines";
import { Opening } from "#components/Opening";
import { Part } from "#components/Record";
import { ScanBadge } from "#components/Status";
import { Words } from "#components/Words";
import { CampaignView, openStatus } from "#domain/Campaigns";
import { CampaignFileId, CampaignId } from "#domain/Ids";
import { addressIn } from "#domain/Site";

import { addresses, commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const of = { ...commands, group: "campaigns" } as const;

class AddFiles extends UiHttpApi.CommandService<AddFiles>()("staff/AddCampaignFiles", {
  ...of,
  endpoint: "addFiles",
  args: { params: Schema.Struct({ id: CampaignId }), files: Files },
  request: ({ files, params }) => ({ params, payload: enclosing(files) }),
}) {}
class RemoveFile extends UiHttpApi.CommandService<RemoveFile>()("staff/RemoveCampaignFile", {
  ...of,
  endpoint: "removeFile",
}) {}

const FilesForm = Form.about("CampaignFilesForm", CampaignId, {
  input: Schema.Struct({ enclosures: SomeEnclosures }),
  command: AddFiles,
  args: ({ enclosures: { files } }, id) => ({ params: { id }, files }),
});
const RemoveButton = Action.make(
  "RemoveCampaignFileButton",
  Schema.Struct({ id: CampaignId, fileId: CampaignFileId }),
  { command: RemoveFile, args: (params) => ({ params }) },
);

const Message = UiSchema.TaggedEnum({ Added: {} });

/** The form that adds some. */
export const CampaignUpload = Html.component({
  name: "CampaignUpload",
  props: Schema.Struct({ id: CampaignId }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: { Added: ($) => $.run(Close.make({ name: "form" }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { id } = h.props;
      const { files: own } = texts.projects;
      return FilesForm(h, {
        props: {
          subject: id,
          success: own.kept,
          initial: { enclosures: { files: [], limits: visit.site.files.messages } },
        },
        onEmit: { Sent: () => Message.Added() },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          return fields.form(
            fields.files(fields.cell("enclosures")),
            fields.finish(own.upload, StaffRoute.Campaign.href({ params: { id } })),
          );
        },
      });
    },
  })
  .pipe(Component.provide([AddFiles.layer, Close.layer]));

export const CampaignFiles = Html.component({
  name: "CampaignFiles",
  props: Schema.Struct({ campaign: CampaignView }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { files: own } = texts.projects;
      const { files: title } = texts.setup.delivery;
      const { files, id, status } = h.props.campaign;
      const isOpen = Schema.is(openStatus)(status) && visit.may("customers.change");
      if (Array.isReadonlyArrayEmpty(files) && !isOpen) return h.div.attr("hidden", "");
      return Part(
        h,
        {
          title,
          more:
            isOpen &&
            Opening(h, {
              props: {
                label: own.upload,
                look: "text",
                href: StaffRoute.Campaign.href({ params: { id }, search: { form: "files" } }),
              },
            }),
        },
        Array.isReadonlyArrayEmpty(files)
          ? h.p.class("faint").children(own.empty)
          : Lines(
              h,
              title,
              Array.map(files, ({ id: fileId, name, scan, size }) => ({
                key: fileId,
                name,
                href:
                  scan._tag === "Passed"
                    ? addressIn(visit.site, addresses.campaigns.file({ params: { id, fileId } }))
                    : undefined,
                link: h.a.attrs({ rel: "external", download: name }),
                end: h.div.class("row row-end").children(
                  scan._tag !== "Passed" && ScanBadge(h, words, scan._tag),
                  h.span.class("faint small").children(words.format.fileSize(size)),
                  isOpen &&
                    RemoveButton(h, {
                      key: fileId,
                      props: {
                        subject: { id, fileId },
                        label: words.messages.common.remove,
                        icon: "delete",
                        isBare: true,
                        doubt: { question: own.removeQuestion(name), consequence: own.removeConsequence },
                      },
                    }),
                ),
              })),
            ),
      );
    },
  })
  .pipe(Component.provide(RemoveFile.layer));
