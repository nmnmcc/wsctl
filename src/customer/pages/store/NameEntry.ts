/** The field for one more domain, which says at once whether that can be a name. */
import { Array, Match, Option, pipe, Result, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { FormFocusInvalid } from "effect/ui/kit";

import { Button } from "#components/Button";
import { TextField } from "#components/Control";
import { Untouch } from "#components/Untouched";
import { Words } from "#components/Words";
import { domainIn } from "#domain/DomainIdeas";
import * as Problem from "#domain/Problem";
import { HostName } from "#domain/Text";

import { Texts } from "../../Texts.ts";

const Message = UiSchema.TaggedEnum({ Typed: { name: Schema.String }, Tried: {} });
const Events = UiSchema.TaggedEnum({ Named: { name: HostName } });

const Root = Html.ref("NameEntry", "form");

const read = Schema.decodeResult(HostName, { reportInput: true });

export const NameEntry = Html.component({
  name: "NameEntry",
  /** Whether what is typed was to be taken, and is no name. */
  model: Schema.Struct({ typed: Schema.String, isTried: Schema.Boolean }),
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts },
}).make({
  init: () => ({ typed: "", isTried: false }),
  update: {
    Typed: (_, { name }) => ({ typed: name, isTried: false }),
    Tried: ($) => {
      const { typed } = $.model;
      return Result.match(read(domainIn(typed)), {
        onFailure: () => $.set({ typed, isTried: true }).run(FormFocusInvalid.make({ ref: Root })),
        // The field is there for the next one. That it is blank by then is nothing that somebody has done wrong.
        onSuccess: (name) =>
          $.set({ typed: "", isTried: false })
            .emit(Events.Named({ name }))
            .run(Untouch.make({ form: Root })),
      });
    },
  },
  view: (h, { isTried, typed }) => {
    const { texts, words } = h.reads;
    const { domain } = texts.store;
    const { common } = words.messages;
    const problem = pipe(
      Result.getFailure(read(domainIn(typed))),
      Option.filter(() => isTried),
      Option.flatMap(({ issue }) => Array.head([...Problem.ofIssue(issue).values()])),
      Option.map(Match.valueTags(common.problem(words.format))),
      Option.getOrUndefined,
    );
    return h.form
      .ref(Root)
      .class("row row-code")
      .attrs({ method: "post", novalidate: "" })
      .on("submit", Message.Tried())
      .children(
        TextField(h, words, {
          id: h.id("name"),
          name: "name",
          label: domain.name,
          hint: domain.nameHint,
          isRequired: true,
          value: typed,
          problem,
          onUpdate: (name) => Message.Typed({ name }),
        }),
        Button(h, { label: common.add, type: "submit" }),
      );
  },
});
