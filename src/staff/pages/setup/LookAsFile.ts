/** The look as one file: it leaves this installation as the draft has it, and one that comes in waits there. */
import { Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { DownloadButton } from "#components/Button";
import { Failure } from "#components/Failure";
import { Files } from "#components/Files";
import { failed, idle, Outcome, pending, Submission } from "#components/Submission";
import { told } from "#components/Toasts";
import { Words } from "#components/Words";

import { addresses, commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { FileChooser } from "./LookFiles.ts";

class ImportLook extends UiHttpApi.CommandService<ImportLook>()("staff/ImportLook", {
  ...commands,
  group: "look",
  endpoint: "importLook",
  args: { files: Files },
  request: ({ files }) => {
    const payload = new FormData();
    for (const file of files) payload.append("file", file);
    return { payload };
  },
}) {}

const about = "look-as-file-about";

const Message = UiSchema.TaggedEnum({
  Chose: { files: Files },
  TakenIn: {},
  Failed: { failure: Failure },
});

export const LookAsFile = Html.component({
  name: "LookAsFile",
  model: Schema.Struct({ submission: Submission }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => ({ submission: idle }),
    update: {
      Chose: ($, { files }) =>
        files.length === 0
          ? $.model
          : $.set({ submission: pending }).run(
              ImportLook.make({ files }).pipe(
                Command.match({
                  onSuccess: () => Message.TakenIn(),
                  onFailure: (failure) => Message.Failed({ failure }),
                }),
              ),
            ),
      TakenIn: ($) => $.set({ submission: idle }).send(ToastProvider, told($.reads.texts.setup.versions.waits)),
      Failed: (_, { failure }) => ({ submission: failed(failure) }),
    },
    view: (h, { submission }) => {
      const { texts, visit, words } = h.reads;
      const { settings: labels, setup } = texts;
      const { look } = setup;
      const { section } = labels;
      return h.section.class("stack").children(
        h.h2(look.file),
        h.p
          .class("small faint")
          .id(about)
          .children(words.format.list([section.look, section.pages, section.words])),
        h.div.class("row").children(
          DownloadButton(h, visit.site, { label: look.export, path: addresses.look.exportLook() }),
          visit.may("settings.change") &&
            FileChooser(h, {
              accept: ".json",
              label: look.import,
              name: `${look.file} · ${look.import}`,
              about,
              isBusy: submission._tag === "Pending",
              onChosen: (files) => Message.Chose({ files }),
            }),
        ),
        Outcome(h, words, submission),
      );
    },
  })
  .pipe(Component.provide([ImportLook.layer]));
