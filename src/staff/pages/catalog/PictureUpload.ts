/** A new picture for a product. The file is sent as soon as it is chosen, and stands beside the name once the form is saved. */
import { Array, Option, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Failure } from "#components/Failure";
import { Files } from "#components/Files";
import { failed, idle, Outcome, pending, Submission } from "#components/Submission";
import { Words } from "#components/Words";
import { PictureId } from "#domain/Ids";

import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { AddPictures } from "../content/PictureForm.ts";
import { FileChooser } from "../setup/LookFiles.ts";

const Added = UiSchema.TaggedEnum({ Added: { id: PictureId } });
const Message = UiSchema.TaggedEnum({
  Chose: { files: Files },
  Sent: { ids: Schema.Array(PictureId) },
  Failed: { failure: Failure },
});

export const PictureUpload = Html.component({
  name: "PictureUpload",
  props: Schema.Struct({}),
  model: Schema.Struct({ submission: Submission }),
  message: Message,
  events: Added,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => ({ submission: idle }),
    update: {
      Chose: ($, { files }) =>
        files.length === 0
          ? $.model
          : $.set({ submission: pending }).run(
              AddPictures.make({ files }).pipe(
                Command.match({
                  onSuccess: (ids) => Message.Sent({ ids }),
                  onFailure: (failure) => Message.Failed({ failure }),
                }),
              ),
            ),
      Sent: ($, { ids }) =>
        Option.match(Array.head(ids), {
          onNone: () => $.set({ submission: idle }),
          onSome: (id) => $.set({ submission: idle }).emit(Added.Added({ id })),
        }),
      Failed: (_, { failure }) => ({ submission: failed(failure) }),
    },
    view: (h, { submission }) => {
      const { texts, visit, words } = h.reads;
      const { types } = visit.site.files.pictures;
      const own = texts.catalog.products;
      const about = h.id("about");
      return h.div.children(
        h.span.id(about).class("unseen").children(own.picture),
        FileChooser(h, {
          accept: Array.join(types ?? [], ","),
          label: own.uploadPicture,
          name: own.uploadPicture,
          about,
          isBusy: submission._tag === "Pending",
          onChosen: (files) => Message.Chose({ files }),
        }),
        Outcome(h, words, submission),
      );
    },
  })
  .pipe(Component.provide(AddPictures.layer));
