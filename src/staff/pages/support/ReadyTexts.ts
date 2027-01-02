/**
 * What staff put into an answer without writing it: canned replies, as they read in this ticket, and links to articles of
 * the help. They see what it is before it stands in the answer. A ticket that they are about to open is asked as one that
 * is there.
 */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { ListNavigation } from "effect/ui/kit";

import { Button } from "#components/Button";
import type * as Form from "#components/Form";
import { Icon } from "#components/Icon";
import { inserted } from "#components/Insertion";
import { foreign } from "#components/Prose";
import { Words } from "#components/Words";
import { Caret, Changed } from "#components/Writing";
import { CannedReplyId, TicketId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import { type FilledPart, isOpenText } from "#domain/Placeholders";
import { CannedFile, type ReadyTexts as Found, TicketToBe } from "#domain/Support";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";

class FindReadyTexts extends UiHttpApi.QueryService<FindReadyTexts>()("staff/FindReadyTexts", {
  ...queries,
  group: "staffTickets",
  endpoint: "readyTexts",
}) {}
class FindReadyTextsFor extends UiHttpApi.QueryService<FindReadyTextsFor>()("staff/FindReadyTextsFor", {
  ...queries,
  group: "staffTickets",
  endpoint: "readyTextsFor",
}) {}
export class GetFacts extends UiHttpApi.QueryService<GetFacts>()("staff/GetFacts", {
  ...queries,
  group: "staffTickets",
  endpoint: "facts",
}) {}
class GetFactsFor extends UiHttpApi.QueryService<GetFactsFor>()("staff/GetFactsFor", {
  ...queries,
  group: "staffTickets",
  endpoint: "factsFor",
}) {}

/** The ticket in which something is said, or the one that begins with it. */
export const Place = Schema.TaggedUnion({ Ticket: { id: TicketId }, ToBe: { ticket: TicketToBe } });

const Entry = Html.ref("ReadyEntry", "button");

interface Offer {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  /** The languages of the name and of the text, where they are not that of the page. */
  readonly nameIn: Language | undefined;
  readonly textIn: Language | undefined;
  readonly parts: ReadonlyArray<FilledPart>;
  /** What stands in the message once it is chosen. */
  readonly addition: string;
  readonly cannedId: CannedReplyId | null;
  readonly files: ReadonlyArray<CannedFile>;
}

/** A text as it reads in a ticket. What was put in for the placeholders stands out, and so does what still has to be. */
export const FilledText = <M>(h: Html.H<M>, parts: ReadonlyArray<FilledPart>, language: Language | undefined) =>
  h.p
    .class("ready-text")
    .attr("lang", language)
    .children(
      ...Array.map(parts, ({ kind, text }, index) =>
        kind === "written"
          ? text
          : h.mark
              .key(`${index}`)
              .class(kind === "gap" && "ready-gap")
              .children(text),
      ),
    );

/** The pages with a message that is filled in provide this. */
export const factsLayers = [GetFacts.layer, GetFactsFor.layer] as const;

/**
 * Knows what the placeholders in a message stand for while somebody writes it. Nobody is asked for that before there is
 * one.
 */
export const Filling = Html.component({
  name: "Filling",
  props: Schema.Struct({ place: Place, text: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    there: {
      query: GetFacts,
      args: ({ props: { place, text } }) =>
        place._tag === "Ticket" && isOpenText(text) ? { params: { id: place.id } } : undefined,
    },
    toBe: {
      query: GetFactsFor,
      args: ({ props: { place, text } }) =>
        place._tag === "ToBe" && isOpenText(text) ? { query: place.ticket } : undefined,
      debounce: "150 millis",
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: ({ props: { place }, queries: { there, toBe } }) => ({
    facts: Option.getOrNull(AsyncResult.value(place._tag === "Ticket" ? there : toBe)),
  }),
});

/** The text with what was chosen in it, and the canned reply that it was, with its files. */
const chosen = {
  text: Schema.String,
  cannedId: Schema.NullOr(CannedReplyId),
  files: Schema.Array(CannedFile),
};

/** What was chosen last for a form, and the number that tells one such choice from the next. */
export const Chosen = Schema.Struct({ ...chosen, number: Schema.Int });
type Chosen = typeof Chosen.Type;

export const nextChosen = (choice: Omit<Chosen, "number">, before: Chosen | null): Chosen => ({
  ...Struct.pick(choice, ["text", "cannedId", "files"]),
  number: (before?.number ?? 0) + 1,
});

const Message = UiSchema.TaggedEnum({
  Opened: {},
  Closed: {},
  Typed: { text: Schema.String },
  Shown: { id: Schema.String },
  Inserted: { ...chosen, end: Schema.Int },
  /** The message has changed, as by what was put into it. */
  Rewritten: {},
  /** A key that had nothing to do. It is not meant for the form around the search. */
  Held: {},
});
const Events = UiSchema.TaggedEnum({ Inserted: chosen });

/** A button that opens the search. */
const ReadyTexts = Html.component({
  name: "ReadyTexts",
  props: Schema.Struct({
    place: Place,
    /** What stands in the message so far. */
    text: Schema.String,
    /** What both are called together. */
    label: Schema.String,
    names: Schema.Struct({ replies: Schema.String, articles: Schema.String }),
  }),
  model: Schema.Struct({
    isOpen: Schema.Boolean,
    search: Schema.String,
    /** The entry that they chose to look at. Until then it is the first. */
    shown: Schema.NullOr(Schema.String),
    /** Where one goes on writing as soon as what was chosen stands in the message. */
    end: Schema.NullOr(Schema.Int),
  }),
  message: Message,
  events: Events,
  reads: { words: Words, caret: { provider: Caret, optional: true } },
  queries: {
    there: {
      query: FindReadyTexts,
      args: ({ model: { isOpen, search }, props: { place } }) =>
        isOpen && place._tag === "Ticket"
          ? { params: { id: place.id }, query: search === "" ? {} : { search } }
          : undefined,
      debounce: "150 millis",
    },
    toBe: {
      query: FindReadyTextsFor,
      args: ({ model: { isOpen, search }, props: { place } }) =>
        isOpen && place._tag === "ToBe"
          ? { query: { ...place.ticket, ...(search === "" ? {} : { search }) } }
          : undefined,
      debounce: "150 millis",
    },
  },
})
  .make({
    init: () => ({ isOpen: false, search: "", shown: null, end: null }),
    onPropsChange: ({ text }, previous) => (text === previous.text ? undefined : Message.Rewritten()),
    update: {
      Opened: () => ({ isOpen: true, search: "", shown: null, end: null }),
      Closed: ($) => ({ ...$.model, isOpen: false }),
      Typed: ($, { text }) => ({ ...$.model, search: text, shown: null }),
      Shown: ($, { id }) =>
        $.set({ ...$.model, shown: id }).run(
          HtmlCommand.scrollIntoView(Entry.at(id), () => Message.Held(), { block: "nearest" }),
        ),
      Inserted: ($, { end, ...choice }) =>
        $.set({ ...$.model, isOpen: false, end }).emit(
          Events.Inserted(Struct.pick(choice, ["cannedId", "files", "text"])),
        ),
      Rewritten: ($) => {
        const { end } = $.model;
        return end === null
          ? $.model
          : $.set({ ...$.model, end: null }).send(Caret, Changed({ selection: { start: end, end } }));
      },
      Held: ($) => $.model,
    },
    view: (h, { isOpen, search, shown }) => {
      const { caret, words } = h.reads;
      const { common } = words.messages;
      const { label, names, place, text } = h.props;
      const found = place._tag === "Ticket" ? h.queries.there : h.queries.toBe;
      const { articles, replies } = Option.getOrElse(AsyncResult.value(found), (): Found => ({
        replies: [],
        articles: [],
      }));
      const groups = {
        replies: Array.map(replies, ({ category, files, id, language, name, parts }): Offer => ({
          id,
          name,
          category,
          nameIn: undefined,
          textIn: foreign(words, { language }),
          parts,
          addition: Array.join(Array.map(parts, Struct.get("text")), ""),
          cannedId: id,
          files,
        })),
        articles: Array.map(articles, ({ beginning, category, id, link, title }): Offer => ({
          id,
          name: title.text,
          category: category.text,
          nameIn: foreign(words, title),
          textIn: foreign(words, title),
          parts: [{ text: beginning, kind: "written" }],
          addition: link,
          cannedId: null,
          files: [],
        })),
      };
      const kinds = ["replies", "articles"] as const;
      const put = ({ addition, cannedId, files }: Offer) => {
        const next = inserted(text, addition, caret?.selection ?? null);
        return Message.Inserted({ text: next.text, end: next.end, cannedId, files });
      };
      const entries = Array.flatMap(kinds, (kind) => groups[kind]);
      const at = Option.getOrElse(
        Array.findFirstIndex(entries, ({ id }) => id === shown),
        () => 0,
      );
      const current = entries[at];
      const beside = (direction: 1 | -1) =>
        Option.match(Array.get(entries, ListNavigation.step(at, entries.length - 1, direction)), {
          onNone: () => Message.Held(),
          onSome: ({ id }) => Message.Shown({ id }),
        });
      const idOf = (id: string) => h.id(`ready-${id}`);
      return h.div.class("as-is").children(
        h.button.class("tool").attr("type", "button").on("click", Message.Opened()).children(Icon(h, "book"), label),
        h.dialog
          .class("panel palette palette-wide")
          .attr("aria-label", label)
          .modal(isOpen)
          .on("cancel", Message.Closed())
          .children(
            isOpen &&
              h.div.class("ready").children(
                h.div
                  .class("ready-search")
                  .on(
                    "keydown",
                    ({ composing, key }) =>
                      composing
                        ? undefined
                        : key === "ArrowDown"
                          ? beside(1)
                          : key === "ArrowUp"
                            ? beside(-1)
                            : key === "Enter"
                              ? // Until the answer to the last letter is there, it could be another entry than the one meant.
                                current === undefined || found.waiting
                                ? Message.Held()
                                : put(current)
                              : undefined,
                    { preventDefault: true },
                  )
                  .children(
                    h.div.class("palette-head").children(
                      Icon(h, "search"),
                      h.input
                        .attrs({
                          role: "combobox",
                          inputmode: "search",
                          autofocus: "",
                          autocomplete: "off",
                          "aria-label": label,
                          "aria-expanded": "true",
                          "aria-controls": h.id("ready"),
                          "aria-activedescendant": current === undefined ? undefined : idOf(current.id),
                        })
                        .value(search)
                        .on("input", ({ value }) => Message.Typed({ text: value })),
                      h.button
                        .class("tag")
                        .attrs({ type: "button", title: common.close })
                        .on("click", Message.Closed())
                        .children("Esc"),
                    ),
                    h.div
                      .class("palette-list")
                      .id(h.id("ready"))
                      .attrs({ role: "listbox", "aria-label": label })
                      .children(
                        ...Array.map(kinds, (kind) =>
                          Array.isReadonlyArrayEmpty(groups[kind])
                            ? null
                            : h.div
                                .key(kind)
                                .attrs({ role: "group", "aria-label": names[kind] })
                                .children(
                                  h.div.class("menu-title").attr("aria-hidden", "true").children(names[kind]),
                                  ...Array.map(groups[kind], ({ category, id, name, nameIn }) =>
                                    h.button
                                      .key(id)
                                      .ref(Entry.at(id))
                                      .class("palette-entry")
                                      .id(idOf(id))
                                      .attrs({
                                        type: "button",
                                        role: "option",
                                        tabindex: "-1",
                                        "aria-selected": id === current?.id ? "true" : "false",
                                        "data-highlighted": id === current?.id ? "" : undefined,
                                      })
                                      .on("click", Message.Shown({ id }))
                                      .children(
                                        h.span.class("palette-name").attr("lang", nameIn).children(name),
                                        h.span.class("palette-about").children(category),
                                      ),
                                  ),
                                ),
                        ),
                      ),
                  ),
                h.div
                  .class("ready-shown stack")
                  .attr("role", "status")
                  .children(
                    current === undefined
                      ? found.waiting
                        ? common.loading
                        : common.notFound
                      : h.h2.attr("lang", current.nameIn).children(current.name),
                    current !== undefined && FilledText(h, current.parts, current.textIn),
                    current !== undefined &&
                      Array.isReadonlyArrayNonEmpty(current.files) &&
                      h.ul
                        .class("files")
                        .children(
                          ...Array.map(current.files, ({ id, name, size }) =>
                            h.li
                              .key(id)
                              .children(
                                Icon(h, "clip"),
                                h.span.class("files-name").children(name),
                                h.span.class("faint").children(words.format.fileSize(size)),
                              ),
                          ),
                        ),
                    current !== undefined &&
                      h.div
                        .class("row")
                        .children(
                          h.button
                            .class("button button-main")
                            .attr("type", "button")
                            .on("click", put(current))
                            .children(common.writing.insert),
                          Button(h, { label: common.cancel, onPress: Message.Closed() }),
                        ),
                  ),
              ),
          ),
      );
    },
  })
  .pipe(Component.provide([FindReadyTexts.layer, FindReadyTextsFor.layer]));

/** The button that opens the search for what goes into the message of a form, and tells what was chosen. */
export const ReadyButton = <M>(
  h: Html.H<M>,
  { support, titles }: StaffTexts,
  {
    onChosen,
    ...about
  }: {
    readonly place: typeof Place.Type;
    readonly text: string;
    readonly onChosen: (choice: Omit<Chosen, "number">) => M;
  },
) =>
  ReadyTexts(h, {
    key: "ready",
    props: {
      ...about,
      label: support.composer.ready,
      names: { replies: titles.CannedReplies, articles: titles.Articles },
    },
    onEmit: { Inserted: (choice) => onChosen(choice) },
  });

/** Tells a form of what was chosen outside of it. */
const Passing = Html.component({
  name: "Passing",
  props: Schema.Struct({ chosen: Schema.NullOr(Chosen) }),
  model: Schema.Null,
  message: Events,
  events: Events,
}).make({
  init: () => null,
  onPropsChange: ({ chosen: last }, previous) =>
    last === null || last.number === previous.chosen?.number
      ? undefined
      : Events.Inserted(Struct.pick(last, ["cannedId", "files", "text"])),
  update: ($, event) => $.emit(event),
  view: (h) => h.span.attr("hidden", ""),
});

/** What a form has in which a text can be put. */
interface Answer {
  readonly message: string;
  /** The canned replies that were put in, and the files that go along with them. */
  readonly canned: ReadonlyArray<string>;
  readonly cannedFiles: ReadonlyArray<typeof CannedFile.Encoded>;
}

/** Puts what was chosen last into the form. The search asks the server, which the controls of a form cannot. */
export const Extended = <M, Whole extends Answer>(
  h: Html.H<M>,
  form: { readonly control: Form.Within<Whole>; readonly whole: { readonly value: Whole } },
  last: Chosen | null,
) =>
  form.control(h, "extended", (within, tell) =>
    Passing(within, {
      props: { chosen: last },
      onEmit: {
        Inserted: ({ cannedId, files, text }) => {
          const { value } = form.whole;
          return tell({
            ...value,
            message: text,
            canned: Array.union(value.canned, Array.fromNullishOr(cannedId)),
            cannedFiles: Array.union(value.cannedFiles, files),
          });
        },
      },
    }),
  );
