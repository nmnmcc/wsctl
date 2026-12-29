/** Takes records over from the zone file of another provider, in front of the page with all of them. */
import { Array, Effect, Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { DomainId } from "#domain/Ids";
import { HostName } from "#domain/Text";
import { hindering, recordKey, typeOf, valueOf, ZoneRecord } from "#domain/Zone";
import * as ZoneFile from "#domain/ZoneFile";

import * as Fields from "../Fields.ts";
import { Files } from "../Files.ts";
import * as Form from "../Form.ts";
import { Icon } from "../Icon.ts";
import { told } from "../RegistrarClient.ts";
import { Table } from "../Table.ts";
import { Words } from "../Words.ts";

class AddRecords extends UiHttpApi.CommandService<AddRecords>()("registrar/AddRecords", {
  ...told,
  endpoint: "changeRecords",
}) {}

const Subject = Schema.Struct({ id: DomainId, name: HostName, records: Schema.Array(ZoneRecord) });

/** What a file adds: all records that can stand beside those that are there, and beside each other. The rest is only told. */
const addedBy = ({ name, records }: Pick<typeof Subject.Type, "name" | "records">, text: string) => {
  const found = ZoneFile.read(name, text);
  const added = Array.reduce(found.records, Array.empty<ZoneRecord>(), (before, record) =>
    Array.isReadonlyArrayEmpty(hindering([...records, ...before], record)) ? [...before, record] : before,
  );
  const left = Array.filter(found.records, (record) => !Array.contains(added, record));
  return { added, skipped: [...Array.map(left, recordKey), ...found.skipped] };
};

const FileForm = Form.about("ZoneFileForm", Subject, {
  input: Schema.Struct({ text: Schema.NonEmptyString }),
  command: AddRecords,
  needs: "services.commands",
  args: ({ text }, { id, ...there }) => ({
    params: { id },
    payload: { removed: [], added: addedBy(there, text).added },
  }),
});

const Message = UiSchema.TaggedEnum({ Chose: { files: Files }, Read: { text: Schema.String }, Added: {} });

const Events = UiSchema.TaggedEnum({ Added: {} });

const ReadFiles = Command.make("ReadZoneFile", { args: { files: Files } }, ({ files }) =>
  Effect.map(
    Effect.forEach(files, (file) => Effect.promise(() => file.text())),
    (texts) => Message.Read({ text: Array.join(texts, "\n") }),
  ),
);

export const ZoneImport = Html.component({
  name: "ZoneImport",
  props: Schema.Struct({
    ...Subject.fields,
    /** The page without the form. */
    back: Schema.String,
  }),
  model: Schema.Struct({ text: Schema.String }),
  message: Message,
  events: Events,
  reads: { words: Words },
})
  .make({
    init: () => ({ text: "" }),
    update: {
      Chose: ($, { files }) => $.run(ReadFiles.make({ files })),
      Read: (_, { text }) => ({ text }),
      Added: ($) => $.emit(Events.Added()),
    },
    view: (h, { text: chosen }) => {
      const { words } = h.reads;
      const { common, registry } = words.messages;
      const { records: labels, zone: own } = registry;
      const { back, ...subject } = h.props;
      return h.div.class("stack").children(
        h.label.class("button").children(
          Icon(h, "clip"),
          h.span(common.files.choose),
          h.input
            .class("unseen")
            .attr("type", "file")
            .value("")
            .on("change", ({ files }) => Message.Chose({ files })),
        ),
        FileForm(h, {
          // A file that is chosen takes the place of all that was written.
          key: chosen,
          props: { subject, initial: { text: chosen }, success: labels.saved },
          onEmit: { Sent: () => Message.Added() },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { added, skipped } = addedBy(subject, form.whole.value.text);
            return fields.form(
              fields.area(fields.cell("text"), { label: own.file, rows: 8 }),
              Array.isReadonlyArrayNonEmpty(added) &&
                Table(h, words, {
                  rows: added,
                  key: recordKey,
                  columns: [
                    { name: labels.kind, cell: (record) => h.code(typeOf(record)) },
                    { name: labels.host, cell: ({ host }) => h.code(host) },
                    { name: own.value, cell: (record) => h.code(valueOf(record)) },
                  ],
                }),
              Array.isReadonlyArrayNonEmpty(skipped) &&
                h.section
                  .class("stack")
                  .children(
                    h.h3(own.skipped),
                    h.ul.children(...Array.map(skipped, (line, index) => h.li.key(`${index}`).children(h.code(line)))),
                  ),
              Array.isReadonlyArrayNonEmpty(added)
                ? fields.finish(own.take(words.format.count(added.length)), back)
                : h.p.class("faint small").attr("role", "status").children(own.nothingRead),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide(AddRecords.layer));
