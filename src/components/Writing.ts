/** The field for a text with Markdown: buttons for its marks and for texts that are ready, and how it will look. */
import { Array, Option, pipe, Schema, String } from "effect";
import { Component, UiSchema, type View } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";

import { mentionedIn, strangersIn } from "#domain/Mentions";
import { type Facts, gapsIn, partsOf } from "#domain/Placeholders";
import { isLatestFirst, type ReplyView } from "#domain/Support";

import { Button } from "./Button.ts";
import { type About, calledAt, nameOf, Note } from "./Control.ts";
import type * as Fields from "./Fields.ts";
import type * as Form from "./Form.ts";
import { Icon, type IconName } from "./Icon.ts";
import {
  around,
  asCode,
  before,
  begunName,
  type Inserted,
  inserted,
  isTaking,
  namedSo,
  quoted,
  type Selection,
} from "./Insertion.ts";
import { beginningOf, Prose, Unlinked } from "./Prose.ts";
import { Steady } from "./Steady.ts";
import type { Wording } from "./Words.ts";

const Span = Schema.Struct({ start: Schema.Int, end: Schema.Int });

const Message = UiSchema.TaggedEnum({
  Opened: { name: Schema.String },
  Selected: { selection: Span },
  Changed: { selection: Span },
  Sought: { name: Schema.String },
  Placed: {},
  Looked: {},
  /** Another one of the names that are offered is the one that a key takes. */
  Turned: { to: Schema.Int },
  /** No name is wanted here. */
  Shut: {},
  /** Somebody has pressed the key that leads here. */
  Wanted: {},
});

const Text = Html.ref("Text", "textarea");

const Place = Schema.Struct({
  selection: Schema.NullOr(Span),
});

/**
 * Where somebody is in the text that they write. A component among the tools reads it to put something in there, and
 * tells it with `Changed` where they go on.
 */
export const Caret = Component.sharedKey({ name: "Pen", schema: Place, message: Message, receives: ["Changed"] });
export const Changed = Message.Changed;

/** What is known of a text while somebody writes it, besides the text. */
const Pen = Html.component({
  name: "Pen",
  props: Schema.Struct({
    /** Whether somebody has just asked for the field, and writes in it at once. */
    isAwaited: Schema.Boolean,
    /** The key that leads to the field from anywhere on the page. */
    shortcut: Schema.optional(Schema.String),
  }),
  model: Schema.Struct({
    ...Place.fields,
    /** The list of texts that is open. */
    open: Schema.NullOr(Schema.String),
    /** A part of the name of the text that they look for in it. */
    sought: Schema.String,
    /** Whether it is shown as it will look. */
    isShown: Schema.Boolean,
    /** Which of the names that are offered a key takes, and whether none is wanted. */
    at: Schema.Int,
    isShut: Schema.Boolean,
  }),
  message: Message,
  shares: { key: Caret, value: ({ model: { selection } }) => ({ selection }), schema: Place, receives: ["Changed"] },
}).make({
  init: ($) => {
    const first = $.set({ selection: null, open: null, sought: "", isShown: false, at: 0, isShut: false });
    return $.props.isAwaited ? first.run(HtmlCommand.focus(Text, () => Message.Placed())) : first;
  },
  update: {
    Opened: ($, { name }) => ({ ...$.model, open: $.model.open === name ? null : name, sought: "" }),
    Sought: ($, { name }) => ({ ...$.model, sought: name }),
    Selected: ($, { selection }) => ({ ...$.model, selection, at: 0, isShut: false }),
    // One goes on writing where the change was.
    Changed: ($, { selection }) =>
      $.set({ ...$.model, open: null, selection }).run(
        HtmlCommand.focus(Text, () => Message.Placed()),
        HtmlCommand.select(Text, () => Message.Placed(), selection),
      ),
    Placed: ($) => $.model,
    Looked: ($) => ({ ...$.model, isShown: !$.model.isShown }),
    Turned: ($, { to }) => ({ ...$.model, at: to }),
    Shut: ($) => ({ ...$.model, isShut: true }),
    Wanted: ($) => $.run(HtmlCommand.focus(Text, () => Message.Placed())),
  },
  subscriptions: ({ props: { shortcut } }) => [
    shortcut !== undefined && HtmlSubscription.shortcuts([{ key: shortcut, message: Message.Wanted() }]),
  ],
  parts: (p, { at, isShown, isShut, open, selection, sought }) => ({
    at,
    isShown,
    isShut,
    open,
    selection,
    sought: String.toLowerCase(sought),
    text: p.part("textarea", (b) =>
      b
        .ref(Text)
        .on("selectionchange", ({ selectionEnd, selectionStart }) =>
          selectionStart === null || selectionEnd === null
            ? undefined
            : Message.Selected({ selection: { start: selectionStart, end: selectionEnd } }),
        ),
    ),
    changes: p.part("button", (b, { end, start }: Selection) =>
      b.on("click", Message.Changed({ selection: { start, end } })),
    ),
    /** The same field while names are offered below it, which its keys choose among. */
    names: p.part("textarea", (b, { count, end, start }: Selection & { readonly count: number }) =>
      b
        .on("blur", Message.Shut())
        .on(
          "keydown",
          (event) =>
            event.composing
              ? undefined
              : event.key === "ArrowDown"
                ? Message.Turned({ to: Math.min(at + 1, count - 1) })
                : event.key === "ArrowUp"
                  ? Message.Turned({ to: Math.max(at - 1, 0) })
                  : event.key === "Escape"
                    ? Message.Shut()
                    : isTaking(event)
                      ? Message.Changed({ selection: { start, end } })
                      : undefined,
          { preventDefault: true },
        ),
    ),
    /** One of these names. A press on it leaves the focus in the field. */
    stays: p.part("button", (b) => b.on("mousedown", Message.Placed(), { preventDefault: true })),
    opens: p.part("button", (b, name: string) =>
      b
        .attrs({ type: "button", "aria-expanded": open === name ? "true" : "false" })
        .on("click", Message.Opened({ name })),
    ),
    seeks: p.part("input", (b) =>
      b
        .attr("type", "search")
        .value(sought)
        .on("input", ({ value }) => Message.Sought({ name: value }))
        // Enter alone is not meant for the form around it.
        .on("keydown", ({ ctrl, key, meta }) => (key === "Enter" && !ctrl && !meta ? Message.Placed() : undefined), {
          preventDefault: true,
        }),
    ),
    looks: p.part("button", (b) =>
      b.attrs({ type: "button", "aria-pressed": isShown ? "true" : "false" }).on("click", Message.Looked()),
    ),
  }),
});

/** Texts that can be put into the one that somebody is writing. */
export interface Ready {
  readonly title: string;
  readonly icon?: IconName;
  /**
   * They are people, who hear of what is written once an @ stands before their name. They are offered as soon as somebody
   * writes one.
   */
  readonly named?: {
    /** Whoever writes hears of nothing, and is not offered: this is their name, if they have one. */
    readonly self: string | null;
    /** Those who do not get to read it. Whoever names one of them is told so, and how they would get to. */
    readonly others: ReadonlyArray<{ readonly name: string }>;
    readonly way: { readonly label: string; readonly href: string } | null;
  };
  readonly texts: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    /** What shows which one it is, if the name does not. */
    readonly glimpse?: string;
    readonly text: string;
  }>;
}

/** What was said in a ticket, the latest first, to be answered part by part. */
export const quotesIn = <A extends Pick<ReplyView, "createdAt" | "message"> & { readonly id: string }>(
  { format, messages }: Wording,
  replies: ReadonlyArray<A>,
  authorOf: (reply: A) => string,
): Ready => ({
  title: messages.common.writing.quoteFrom,
  icon: "copy",
  texts: Array.map(isLatestFirst(replies) ? replies : Array.reverse(replies), (reply) => ({
    id: reply.id,
    name: `${authorOf(reply)} · ${format.instant(reply.createdAt)}`,
    glimpse: beginningOf(reply.message),
    text: quoted(reply.message),
  })),
});

/** What a message has below its text. The page puts it in order, and more beside it. */
export interface Tools<M> {
  /** The buttons that open the lists of texts. */
  readonly lists: ReadonlyArray<Form.Drawn<M>>;
  /** Shows how the text will look. */
  readonly preview: Form.Drawn<M>;
}

/** As many are found without looking for them. */
const few = 5;

/** People, each to be named with an @ in what staff write to each other. */
export const peopleIn = (
  title: string,
  people: ReadonlyArray<{ readonly id: string; readonly name: string }>,
  self: { readonly id: string; readonly name: string } | null,
  { others = [], way = null }: Partial<Omit<NonNullable<Ready["named"]>, "self">> = {},
): Ready => ({
  title,
  icon: "customer",
  named: { self: self?.name ?? null, others, way },
  texts: pipe(
    people,
    Array.filter(({ id }) => id !== self?.id),
    Array.map(({ id, name }) => ({ id, name, text: `@${name} ` })),
  ),
});

/** The marks are those that people know from other programs. Each has a button. */
export const Writing = <M, Whole extends object, C extends View.Content<M, any>, T extends View.Content<M, any>>(
  h: Html.H<M>,
  words: Wording,
  form: Fields.Parts<Whole>,
  cell: Form.Cell<string, Whole>,
  {
    about,
    below = null,
    facts,
    field,
    isAwaited,
    isNamed = false,
    isOwn,
    lang,
    ready,
    shortcut,
    tools,
  }: {
    /** Whether somebody has just asked for the field, and writes in it at once. */
    readonly isAwaited: boolean;
    readonly about: About;
    /** What the placeholders in it stand for, once that is known. */
    readonly facts: Facts | null;
    /** Draws the field itself around its control. */
    readonly field: (control: Html.H<M>["textarea"]) => C;
    readonly isOwn: boolean;
    readonly lang: string | undefined;
    readonly ready: ReadonlyArray<Ready>;
    readonly shortcut?: string | undefined;
    /** Whether its name stands above it although its tools stand below. */
    readonly isNamed?: boolean;
    /** The tools of a message, which stand below it and leave its name to what is above. Without them, all is above. */
    readonly tools?: ((tools: Tools<M>) => ReadonlyArray<T | null>) | undefined;
    /** What stands between the text and its tools. */
    readonly below?: Form.Drawn<M> | null;
  },
) => {
  const own = words.messages.common.writing;
  const { value } = cell;
  const offered = Array.filter(ready, ({ texts }) => Array.isReadonlyArrayNonEmpty(texts));
  return Pen(h, {
    // A form can have several, such as one in each language.
    key: cell.path,
    props: { isAwaited, shortcut },
    view: ({ at, changes, isShown, isShut, looks, names, open, opens, seeks, selection, sought, stays, text }) => {
      const mark = (icon: IconName, name: string, change: (text: string, selection: Selection | null) => Inserted) => {
        const next = change(value, selection);
        return changes(
          form.changes(
            h.button.class("mark").attrs({ type: "button", "aria-label": name, title: name }).children(Icon(h, icon)),
            cell.set(next.text),
          ),
          next,
        );
      };
      const marks = [
        mark("bold", own.bold, around("**")),
        mark("italic", own.italic, around("*")),
        mark("heading", own.heading, before("## ")),
        mark("code", own.code, asCode),
        mark("link", own.link, around("[", "](https://)")),
        mark("list", own.list, before("- ")),
        mark("quote", own.quote, before("> ")),
      ];
      const label = (look: string) =>
        h.label
          .class(look)
          .attr("for", form.id(cell.path))
          .children(...nameOf(h, words, about));
      const group = h.div.class("marks").attrs({
        role: "group",
        "aria-label": words.messages.common.about(own.marks, calledAt(words, cell.path, about.label)),
      });
      const list = ({ texts, title }: Ready) =>
        h.div
          .key(title)
          .class("card stack")
          .children(
            texts.length > few &&
              h.label
                .class("box")
                .children(seeks(h.input.attrs({ "aria-label": own.seek, placeholder: own.seek })), Icon(h, "search")),
            h.ul
              .class("stack choices")
              .attr("aria-label", title)
              .children(
                ...Array.map(
                  Array.filter(texts, ({ name }) => String.includes(sought)(String.toLowerCase(name))),
                  ({ glimpse, id, name, text: addition }) => {
                    const next = inserted(value, addition, selection);
                    return h.li
                      .key(id)
                      .children(
                        changes(form.changes(Button(h, { label: name, look: "text" }), cell.set(next.text)), next),
                        glimpse !== undefined && h.div.class("glimpse faint small").children(glimpse),
                      );
                  },
                ),
              ),
          );
      const opened = Array.map(offered, (each) => (open === each.title ? list(each) : null));

      const people = Array.findFirst(ready, ({ named }) => named !== undefined).pipe(Option.getOrNull);
      const begun = people === null || isShut ? null : begunName(value, selection);
      const offers = begun === null || people === null ? [] : Array.take(namedSo(people.texts, begun.part), few);
      const taken = Math.min(at, offers.length - 1);
      const whole = (name: string) => inserted(value, name, { start: begun?.start ?? 0, end: selection?.end ?? 0 });
      const offerId = (id: string) => form.id(`${cell.path}-${id}`);
      const control = text(h.textarea.attrs({ lang, "aria-keyshortcuts": shortcut }));
      const chosen = offers[taken];
      const box =
        chosen === undefined
          ? control
          : names(form.completes(control, cell.set(whole(chosen.text).text)), {
              ...whole(chosen.text),
              count: offers.length,
            }).attrs({
              "aria-autocomplete": "list",
              "aria-controls": offerId("people"),
              "aria-activedescendant": offerId(chosen.id),
            });
      const { others = [], way = null } = people?.named ?? {};
      const readers = people?.texts ?? [];
      const mentioned = mentionedIn(value, [...readers, ...others]);
      const heard = Array.filter(readers, (one) => Array.contains(mentioned, one));
      const unseeing = Array.filter(others, (one) => Array.contains(mentioned, one));
      const strangers =
        people === null
          ? []
          : Array.filter(
              strangersIn(value, [
                ...people.texts,
                ...others,
                ...Array.map(Array.fromNullishOr(people.named?.self), (name) => ({ name })),
              ]),
              // The one that somebody is just writing may still become one.
              (name) => chosen === undefined || begun === null || !String.startsWith(name)(begun.part),
            );
      const written = [
        field(box),
        Note(h, about),
        chosen !== undefined &&
          people !== null &&
          h.div
            .class("lookup-list")
            .id(offerId("people"))
            .attrs({ role: "listbox", "aria-label": people.title })
            .children(
              ...Array.map(offers, ({ id, name, text: naming }) => {
                const next = whole(naming);
                return stays(changes(form.changes(h.button, cell.set(next.text)), next))
                  .key(id)
                  .class("menu-entry")
                  .id(offerId(id))
                  .attrs({
                    role: "option",
                    tabindex: "-1",
                    "aria-selected": id === chosen.id ? "true" : "false",
                    "data-highlighted": id === chosen.id ? "" : undefined,
                  })
                  .children(h.span.class("menu-text").children(name));
              }),
            ),
        Array.isReadonlyArrayNonEmpty(heard) &&
          h.p
            .class("with-icon faint small")
            .children(Icon(h, "mail"), own.told(words.format.list(Array.map(heard, ({ name }) => name)))),
        ...Array.map(unseeing, ({ name }) =>
          h.p
            .key(`unseeing ${name}`)
            .class("with-icon small")
            .attr("role", "status")
            .children(
              Icon(h, "warning"),
              h.span(
                own.unseen(name),
                way !== null && " ",
                way !== null && h.a.attr("href", way.href).children(way.label),
              ),
            ),
        ),
        ...Array.map(strangers, (name) =>
          h.p
            .key(`stranger ${name}`)
            .class("with-icon small")
            .attr("role", "status")
            .children(Icon(h, "warning"), own.nobody(name)),
        ),
        ...Array.map(facts === null ? [] : gapsIn(value, facts), (placeholder) =>
          h.p
            .key(`gap ${placeholder}`)
            .class("with-icon small")
            .attr("role", "status")
            .children(Icon(h, "warning"), own.gap(placeholder)),
        ),
      ];
      const shown =
        facts === null
          ? value
          : Array.join(
              Array.map(partsOf(value, facts), (part) => part.text),
              "",
            );
      return h.div.class("field").children(
        ...(tools === undefined
          ? [
              h.div
                .class("row-apart")
                .children(
                  label("field-label"),
                  group.children(...marks, looks(Button(h, { label: own.preview, look: "text" }))),
                ),
              Array.isReadonlyArrayNonEmpty(offered) &&
                h.div
                  .class("row")
                  .children(
                    ...Array.map(offered, ({ title }) =>
                      opens(h.button.class("button").children(title, Icon(h, "down")), title),
                    ),
                  ),
              ...opened,
              ...written,
            ]
          : [
              label(isNamed ? "field-label" : "unseen"),
              ...written,
              below,
              h.div.class("row-apart").children(
                h.div.class("tools").children(
                  ...tools({
                    lists: Array.map(offered, ({ icon, title }) =>
                      opens(
                        h.button.class("tool").children(icon !== undefined && Icon(h, icon), Steady(h, title)),
                        title,
                      ),
                    ),
                    preview: looks(h.button.class("tool").children(Icon(h, "eye"), Steady(h, own.preview))),
                  }),
                ),
                group.children(...marks),
              ),
              ...opened,
            ]),
        isShown &&
          h.section
            .class("card")
            .attrs({ "aria-label": own.preview, lang })
            .children(isOwn ? Prose(h, shown) : Unlinked(h, shown)),
      );
    },
  });
};
