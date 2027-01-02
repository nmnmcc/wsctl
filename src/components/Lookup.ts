/**
 * A field in which one types a part of a name and takes one of those that are
 * found for it. The browser has no control for a list that comes from
 * elsewhere, so this one is of the kit, which knows the keys and what is said
 * of it to those who do not see it.
 */
import { Array, Effect, Option, Predicate, Schema } from "effect";
import { Command, Component, Renderer, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Combobox } from "effect/ui/kit";

import { About, Field, saying } from "./Control.ts";
import { Icon } from "./Icon.ts";
import { Words } from "./Words.ts";

export const Offer = Schema.Struct({
  value: Schema.String,
  label: Schema.String,
  /** What tells those of the same name apart. */
  detail: Schema.optionalKey(Schema.String),
  /** It is found, so that nobody goes on looking for it, but cannot be taken. */
  disabled: Schema.optionalKey(Schema.Boolean),
});
export type Offer = typeof Offer.Type;

const Message = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  Typed: { text: Schema.String },
  Picked: { value: Schema.String },
  Entered: {},
  Selected: {},
  Escaped: {},
});

const Line = Html.ref("Lookup", "input");

/**
 * Closes the form in front of the page that the field is in, as Escape does in any other field. The kit keeps that key
 * from the browser, to clear a field whose list is shut, and here what is chosen stays.
 */
const Leave = Command.make("Leave", { args: {} }, () =>
  Renderer.Refs.use((refs) => refs.lookup(Line)).pipe(
    Effect.map(
      Option.map((line) => {
        // Where there is no browser, nothing is in front of a page.
        if ("Element" in globalThis && line instanceof Element) line.closest("dialog")?.requestClose();
      }),
    ),
    Effect.as(Component.noop),
  ),
);

const Events = UiSchema.TaggedEnum({
  Picked: { value: Schema.String },
  /** Somebody looks for something that may not be among the options yet. */
  Typed: { text: Schema.String },
});

export const Lookup = Html.component({
  name: "Lookup",
  props: Schema.Struct({
    about: About,
    /** What was found for the text, or the one that is chosen as long as nobody types. */
    options: Schema.Array(Offer),
    /** Nothing is chosen as long as there is none. */
    value: Schema.NullOr(Schema.String),
    /** What stands there as long as nothing is found. */
    empty: Schema.String,
    /**
     * Whether what the options say of the one that is chosen is still on its way. Nobody writes into the field until then,
     * as the name would come in the middle of what they write.
     */
    isComing: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Struct({
    isOpen: Schema.Boolean,
    /** What someone looks for. Otherwise the name of what is chosen stands there. */
    typed: Schema.NullOr(Schema.String),
    /** What was picked last. Its name stands there at once, as what the options say of it may take a moment. */
    picked: Schema.NullOr(Offer),
  }),
  message: Message,
  events: Events,
  reads: { words: Words },
}).make({
  init: () => ({ isOpen: false, typed: null, picked: null }),
  update: {
    Opened: ($) => $.evolve({ isOpen: () => true }),
    Closed: ($) => ({ ...$.model, isOpen: false, typed: null }),
    Typed: ($, { text }) => $.set({ ...$.model, isOpen: true, typed: text }).emit(Events.Typed({ text })),
    Picked: ($, { value }) => {
      const picked = Option.getOrNull(Array.findFirst($.props.options, (option) => option.value === value));
      return $.set({ isOpen: false, typed: null, picked }).emit(Events.Picked({ value }));
    },
    // Whoever comes into the field looks for somebody else, so that what they write takes the place of the name.
    Entered: ($) => $.run(HtmlCommand.select(Line, () => Message.Selected())),
    Selected: ($) => $.model,
    Escaped: ($) => $.run(Leave.make({})),
  },
  view: (h, { isOpen, picked, typed }) => {
    const { about, empty, isComing = false, options, value } = h.props;
    const { words } = h.reads;
    const chosen = Option.orElse(
      Array.findFirst(options, (option) => option.value === value),
      () => Option.filter(Option.fromNullOr(picked), (option) => option.value === value),
    );
    const details = new Map(Array.map(options, ({ detail, value: own }) => [own, detail] as const));
    return Combobox(h, {
      props: {
        open: isOpen,
        value: Option.isSome(chosen) ? value : null,
        items: options,
        required: about.isRequired,
        disabled: isComing && typed === null && Option.isNone(chosen),
        inputValue: typed ?? Option.match(chosen, { onNone: () => "", onSome: ({ label }) => label }),
        locale: words.language,
        autoHighlight: true,
        dismissLabel: words.messages.common.close,
        // It may match the text in something that its name does not say, such as an address.
        filter: "none",
      },
      onEmit: {
        RequestedOpen: () => Message.Opened(),
        RequestedClose: () => Message.Closed(),
        Picked: ({ value: own }) => (Predicate.isString(own) ? Message.Picked({ value: own }) : undefined),
        RequestedInputValue: ({ inputValue, reason }) =>
          reason === "input-change" || reason === "input-clear"
            ? Message.Typed({ text: inputValue })
            : reason === "escape-key"
              ? Message.Escaped()
              : undefined,
        Highlighted: () => undefined,
        Settled: () => undefined,
      },
      view: (combobox) =>
        Field(
          h,
          words,
          about,
          combobox.inputGroup(h.div.class("box")).children(
            combobox.input(
              h.input
                .ref(Line)
                .attrs({ ...saying(about), spellcheck: "false" })
                .on("focus", Message.Entered()),
            ),
            Icon(h, "search"),
            combobox.positioner(h.div.class("lookup")).children(
              combobox.popup(h.div.class("lookup-list")).children(
                combobox.empty(h.div.class("field-hint")).children(empty),
                combobox.list(h.div.attr("aria-label", about.label)).children(
                  ...Array.map(combobox.items, ({ label, value: own }) => {
                    const detail = details.get(own);
                    return combobox
                      .item({ element: h.div, value: own })
                      .class("menu-entry")
                      .children(
                        h.span
                          .class("menu-text")
                          .children(label, detail !== undefined && h.span.class("field-hint").children(detail)),
                      );
                  }),
                ),
              ),
            ),
          ),
        ),
    });
  },
});
