/** The logo in a form. The file is sent as soon as it is chosen, and holds once the form is saved. */
import { Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { Failure } from "#components/Failure";
import { Files } from "#components/Files";
import { failed, idle, Outcome, pending, Submission } from "#components/Submission";
import { Words } from "#components/Words";
import { addressOf, LookFile } from "#domain/Look";
import { addressIn } from "#domain/Site";

import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { acceptedFor, FileChooser, SendLookFile } from "../setup/LookFiles.ts";

const Chosen = UiSchema.TaggedEnum({ Chosen: { file: Schema.NullOr(LookFile) } });
const Message = UiSchema.TaggedEnum({
  Chose: { files: Files },
  Sent: { file: LookFile },
  Failed: { failure: Failure },
  Removed: {},
});

export const LogoField = Html.component({
  name: "LogoField",
  props: Schema.Struct({ file: Schema.NullOr(LookFile) }),
  model: Schema.Struct({ submission: Submission }),
  message: Message,
  events: Chosen,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => ({ submission: idle }),
    update: {
      Chose: ($, { files }) =>
        files.length === 0
          ? $.model
          : $.set({ submission: pending }).run(
              SendLookFile.make({ params: { kind: "logo" }, files }).pipe(
                Command.match({
                  onSuccess: (file) => Message.Sent({ file }),
                  onFailure: (failure) => Message.Failed({ failure }),
                }),
              ),
            ),
      Sent: ($, { file }) => $.set({ submission: idle }).emit(Chosen.Chosen({ file })),
      Failed: (_, { failure }) => ({ submission: failed(failure) }),
      Removed: ($) => $.set({ submission: idle }).emit(Chosen.Chosen({ file: null })),
    },
    view: (h, { submission }) => {
      const { texts, visit, words } = h.reads;
      const { file } = h.props;
      const { common } = words.messages;
      const { look } = texts.setup;
      const { help, label } = texts.settings.setting.logo;
      const about = h.id("about");
      const choosing = file === null ? look.choose : look.replace;
      return h.div.class("field").children(
        h.span.class("field-label").children(texts.health.first.company.file),
        h.div.class("box").children(
          h.output
            .id(about)
            .children(
              file === null
                ? "–"
                : h.a.attrs({ href: addressIn(visit.site, addressOf(file)), target: "_blank" }).children(file.name),
            ),
          FileChooser(h, {
            accept: acceptedFor("logo"),
            label: choosing,
            name: `${label} · ${choosing}`,
            about,
            isBusy: submission._tag === "Pending",
            onChosen: (files) => Message.Chose({ files }),
          }),
          file !== null &&
            Button(h, { label: common.remove, look: "text", onPress: Message.Removed() }).attr(
              "aria-label",
              `${label} · ${common.remove}`,
            ),
        ),
        help !== undefined && h.p.class("field-hint").children(help),
        Outcome(h, words, submission),
      );
    },
  })
  .pipe(Component.provide([SendLookFile.layer]));
