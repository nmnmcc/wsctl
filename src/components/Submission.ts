/** How far something is that was sent to the server. */
import { type DateTime, Schema } from "effect";
import type { View } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, LinkButton, Look } from "./Button.ts";
import { wayBack } from "./Doubt.ts";
import { explain, Failure } from "./Failure.ts";
import { Rights } from "./Rights.ts";
import { Notice } from "./Show.ts";
import { type Wording, Words } from "./Words.ts";

export const Submission = Schema.TaggedUnion({
  Idle: {},
  Pending: {},
  Failed: {
    failure: Failure,
    /** The path to the field of a form that says it. Otherwise it is said where it was asked for. */
    at: Schema.NullOr(Schema.String),
  },
  Done: {},
});
export type Submission = typeof Submission.Type;

export const idle: Submission = { _tag: "Idle" };
export const pending: Submission = { _tag: "Pending" };
export const done: Submission = { _tag: "Done" };
export const failed = (failure: Failure, at: string | null = null): Submission => ({ _tag: "Failed", failure, at });

/** Until when it was tried too often. Only then can the same be sent again. */
export const restsUntil = (submission: Submission): DateTime.Utc | null =>
  submission._tag === "Failed" && submission.failure._tag === "TooMany" ? submission.failure.until : null;

/** What went wrong, where it was asked for. It stays there until it is tried again. */
export const Wrong = <M>(h: Html.H<M>, text: string) => Notice(h, "bad", h.span(text)).attr("role", "alert");

/** Says what went wrong, if something did and no field says it. */
export const Outcome = <M>(h: Html.H<M>, words: Wording, submission: Submission) =>
  submission._tag === "Failed" && submission.at === null ? Wrong(h, explain(submission.failure, words)) : null;

const Sending = Html.component({
  name: "Sending",
  props: Schema.Struct({
    label: Schema.String,
    submission: Submission,
    look: Look,
    isOff: Schema.Boolean,
    /** What it is about, where the page has several forms that end alike. It is only heard. */
    about: Schema.optionalKey(Schema.String),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { rights: Rights, words: Words },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { about, isOff, label, look, submission } = h.props;
    return Button(h, {
      label,
      look,
      type: "submit",
      isBusy: submission._tag === "Pending",
      isOff: isOff || h.reads.rights.looksOnly || restsUntil(submission) !== null,
    }).attr("aria-label", about === undefined ? undefined : h.reads.words.messages.common.about(label, about));
  },
});

/** The button that sends a form. It stands out less where the way on is another one, and is off as long as there is none. */
export const Submit = <M>(
  h: Html.H<M>,
  label: string,
  submission: Submission,
  look: Look = "main",
  isOff = false,
  about?: string,
) => Sending(h, { props: { label, submission, look, isOff, ...(about === undefined ? {} : { about }) } });

/** The end of what stands in front of a page: the way on if there is one, with what that says, the way back, and other ways. */
export const Finish = <M, C extends View.Content<M, any> | null, More extends View.Children<M> = []>(
  h: Html.H<M>,
  { messages: { common } }: Pick<Wording, "messages">,
  back: string,
  on: C,
  says = "",
  ...more: More
) =>
  h.div
    .class("finish")
    .children(on, ...more, LinkButton(h, { label: on === null ? common.close : wayBack(common, says), href: back }));
