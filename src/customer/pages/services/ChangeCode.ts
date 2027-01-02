/** The field for the code of a promotion that is for the change of a service. What the change costs says whether it counts. */
import { Option, Schema, String } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { failed, idle, Submission } from "#components/Submission";
import { Words } from "#components/Words";
import { Refused } from "#domain/Errors";
import { PromotionCode } from "#domain/Promotions";

import { CodeField, type CodeTexts } from "../store/CodeParts.ts";

const Message = UiSchema.TaggedEnum({ Typed: { code: Schema.String }, Tried: {} });
const Events = UiSchema.TaggedEnum({ Chosen: { code: PromotionCode } });

const readCode = Schema.decodeOption(PromotionCode);

export const ChangeCode = Html.component({
  name: "ChangeCode",
  props: Schema.Struct({ code: Schema.String, apply: Schema.String }) satisfies Schema.Schema<CodeTexts>,
  model: Schema.Struct({ typed: Schema.String, submission: Submission }),
  message: Message,
  events: Events,
  reads: { words: Words },
}).make({
  init: () => ({ typed: "", submission: idle }),
  update: {
    Typed: (_, { code }) => ({ typed: code, submission: idle }),
    Tried: ($) => {
      const { typed } = $.model;
      // Whoever presses the button without a code has none, which is no mistake.
      if (String.trim(typed) === "") return $.model;
      return Option.match(readCode(typed), {
        onNone: () => ({ typed, submission: failed(new Refused({ rule: "promotion_not_valid" })) }),
        onSome: (code) => $.set({ typed, submission: idle }).emit(Events.Chosen({ code })),
      });
    },
  },
  view: (h, { submission, typed }) =>
    CodeField(h, h.reads.words, h.props, {
      typed,
      submission,
      onType: (code) => Message.Typed({ code }),
      onTry: Message.Tried(),
    }),
});
