/**
 * What somebody has just asked for, in the words of the page. Where they have to show once more who they are before it is
 * done, they read it again there, and so know what they confirm. Once it is done, whoever does not see the page hears so.
 */
import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { type Wording, Words } from "./Words.ts";

export const Pursuit = Schema.Struct({
  /** What was pressed, or the title of the form that was sent, or that of its page. Nothing if it is on none. */
  operation: Schema.NullOr(Schema.String),
  /** What or whom it is about, unless the operation names it. */
  object: Schema.NullOr(Schema.String),
});
type Pursuit = typeof Pursuit.Type;

const Message = UiSchema.TaggedEnum({ Pursued: Pursuit.fields, Reached: { said: Schema.String } });

/** Stands around all pages. Everything that sends something tells it what that is. */
export const Purpose = Component.define({
  name: "Purpose",
  model: Schema.Struct({
    pursued: Pursuit,
    /** What was done last, until something else is asked for. */
    reached: Schema.NullOr(Schema.String),
  }),
  message: Message,
  shares: { value: ({ model }) => model, receives: ["Pursued", "Reached"] },
}).make({
  init: () => ({ pursued: { operation: null, object: null }, reached: null }),
  update: {
    Pursued: (_, { object, operation }) => ({ pursued: { object, operation }, reached: null }),
    Reached: ($, { said }) => ({ ...$.model, reached: said }),
  },
});

export const pursued = (operation: string | null, object: string | null = null) =>
  Message.Pursued({ operation, object });

/** It was done, and nothing on the page says so but the page itself, which not everybody sees. */
export const reached = (said: string) => Message.Reached({ said });

/** What a switch does when it is pressed, as its name says only what it is for. */
export const turned = ({ messages: { common } }: Pick<Wording, "messages">, name: string, isOn: boolean): string =>
  isOn ? common.turnOn(name) : common.turnOff(name);

/** Says what was done to whoever only hears the pages. */
export const Reached = Html.component({
  name: "Reached",
  model: Schema.Null,
  message: Schema.Never,
  reads: { purpose: Purpose, words: Words },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { purpose, words } = h.reads;
    return h.p
      .class("unseen")
      .attr("role", "status")
      .children(purpose.reached === null ? "" : words.messages.common.carriedOut(purpose.reached));
  },
});
