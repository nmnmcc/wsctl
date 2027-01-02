/** The files that make the look, each of which waits in the draft as soon as it is chosen, so that the preview has it. */
import { Array, Equal, Record, Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import { Failure } from "#components/Failure";
import { Files } from "#components/Files";
import { failed, idle, Outcome, pending, Submission } from "#components/Submission";
import { Words } from "#components/Words";
import { acceptedTypes, addressOf, isPicture, LookFile, LookFileKind, type LookFileType } from "#domain/Look";
import { addressIn } from "#domain/Site";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DraftSettings } from "./SectionForm.ts";

export class SendLookFile extends UiHttpApi.CommandService<SendLookFile>()("staff/SendLookFile", {
  ...commands,
  group: "look",
  endpoint: "sendFile",
  args: { params: Schema.Struct({ kind: LookFileKind }), files: Files },
  request: ({ files, params }) => {
    const payload = new FormData();
    Array.forEach(files, (file) => {
      payload.append("file", file);
    });
    return { params, payload };
  },
}) {}

const endings: Readonly<Record<LookFileType, string>> = {
  svg: ".svg",
  png: ".png",
  jpeg: ".jpg,.jpeg",
  woff2: ".woff2",
};

/** What a browser offers to choose from for a kind. */
export const acceptedFor = (kind: LookFileKind): string =>
  Array.join(
    Array.map(acceptedTypes[kind], (type) => endings[type]),
    ",",
  );

/** What a file is chosen with. */
export const FileChooser = <M>(
  h: Html.H<M>,
  {
    about,
    accept,
    isBusy,
    label,
    name,
    onChosen,
  }: {
    /** The endings of the files that there are to choose from. */
    readonly accept: string;
    readonly label: string;
    /** What the button does, with what it is for, as whoever only hears it knows no more. */
    readonly name: string;
    /** The ID of what says more about it. */
    readonly about: string;
    readonly isBusy: boolean;
    readonly onChosen: (files: typeof Files.Type) => M;
  },
) =>
  h.label
    .class("button button-text")
    .attr("aria-busy", isBusy ? "true" : undefined)
    .children(
      label,
      h.input
        .class("unseen")
        .attrs({
          type: "file",
          accept,
          "aria-label": name,
          "aria-describedby": about,
        })
        // It is emptied each time, so that the same file can be chosen again.
        .value("")
        .on("change", ({ files }) => onChosen(files)),
    );

const Named = Schema.NullOr(LookFile);
const Message = UiSchema.TaggedEnum({
  Chose: { files: Files },
  /** Which file there is to be, if any. */
  Wanted: { file: Named },
  Done: {},
  Failed: { failure: Failure },
});

const LookFileRow = Html.component({
  name: "LookFileRow",
  props: Schema.Struct({
    kind: LookFileKind,
    /** What visitors see, and what they would see if the draft held. */
    published: Named,
    wanted: Named,
    /** What stands there without a file of its own, if there is a logo. */
    otherwise: Schema.NullOr(Schema.Literals(["logo", "name"])),
  }),
  model: Schema.Struct({ submission: Submission }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
}).make({
  init: () => ({ submission: idle }),
  update: {
    Chose: ($, { files }) =>
      files.length === 0
        ? $.model
        : $.set({ submission: pending }).run(
            SendLookFile.make({ params: { kind: $.props.kind }, files }).pipe(
              Command.match({
                onSuccess: (file) => Message.Wanted({ file }),
                onFailure: (failure) => Message.Failed({ failure }),
              }),
            ),
          ),
    Wanted: ($, { file }) =>
      $.set({ submission: pending }).run(
        DraftSettings.make({ payload: Record.singleton($.props.kind, file) }).pipe(
          Command.match({
            onSuccess: () => Message.Done(),
            onFailure: (failure) => Message.Failed({ failure }),
          }),
        ),
      ),
    Done: () => ({ submission: idle }),
    Failed: (_, { failure }) => ({ submission: failed(failure) }),
  },
  view: (h, { submission }) => {
    const { texts, visit, words } = h.reads;
    const { kind, otherwise, published, wanted } = h.props;
    const { common } = words.messages;
    const { help, label } = texts.settings.setting[kind];
    const { choose, otherwise: instead, replace } = texts.setup.look;
    const about = `look-${kind}-about`;
    const isWaiting = !Equal.equals(published, wanted);
    const isBusy = submission._tag === "Pending";
    const choosing = wanted === null ? choose : replace;
    const leaving = isWaiting ? common.undo : common.remove;
    return h.li.children(
      h.div.class("lines-text").children(
        h.span(label),
        h.span
          .class("lines-about")
          .id(about)
          .children(
            wanted === null
              ? otherwise === null
                ? help
                : `${instead[otherwise]} · ${help}`
              : h.a.attrs({ href: addressIn(visit.site, addressOf(wanted)), target: "_blank" }).children(wanted.name),
          ),
        Outcome(h, words, submission),
      ),
      h.div.class("lines-end").children(
        FileChooser(h, {
          accept: acceptedFor(kind),
          label: choosing,
          name: `${label} · ${choosing}`,
          about,
          isBusy,
          onChosen: (files) => Message.Chose({ files }),
        }),
        (isWaiting || wanted !== null) &&
          Button(h, {
            label: leaving,
            look: "text",
            isBusy,
            onPress: Message.Wanted({ file: isWaiting ? published : null }),
          }).attr("aria-label", `${label} · ${leaving}`),
      ),
    );
  },
});

/** The file of each kind, if there is one. */
const Each = Schema.Struct({ logo: Named, darkLogo: Named, paperLogo: Named, icon: Named, typeface: Named });

/** What stands where a logo has no file of its own. */
const otherwiseOf = (kind: LookFileKind, { logo }: typeof Each.Type) => {
  if (logo === null) return null;
  if (kind === "darkLogo") return "logo";
  return kind === "paperLogo" ? (isPicture(logo) ? "logo" : "name") : null;
};

export const LookFiles = Html.component({
  name: "LookFiles",
  props: Schema.Struct({ published: Each, wanted: Each }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { published, wanted } = h.props;
      return h.section.children(
        h.h2(h.reads.texts.setup.settings.groups.files),
        h.ul.class("lines").children(
          ...Array.map(LookFileKind.literals, (kind) =>
            LookFileRow(h, {
              key: kind,
              props: { kind, published: published[kind], wanted: wanted[kind], otherwise: otherwiseOf(kind, wanted) },
            }),
          ),
        ),
      );
    },
  })
  .pipe(Component.provide([SendLookFile.layer]));
