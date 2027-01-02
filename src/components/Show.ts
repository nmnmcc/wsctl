/** How single values are shown, the same on every page. */
import { Array, DateTime, Predicate, String } from "effect";
import type { View } from "effect/ui";
import { Html } from "effect/ui/html";

import type { CalendarDate } from "#domain/CalendarDate";
import type { Hue } from "#domain/Vocabulary";
import { piecesOf, withUnits } from "#localization/Unparted";

import { type Look } from "./Button.ts";
import { Icon, type IconName } from "./Icon.ts";
import { Opening } from "./Opening.ts";
import type { Wording } from "./Words.ts";

/** A moment, as the clocks of the reader show it. */
export const Moment = <M>(h: Html.H<M>, { format }: Wording, at: DateTime.Utc) =>
  h.time.attr("datetime", DateTime.formatIso(at)).children(format.instant(at));

/** The same where many stand below each other: in few letters, and whole for whoever points at it. */
export const Recent = <M>(h: Html.H<M>, { format, openedAt }: Wording, at: DateTime.Utc) =>
  h.time.attrs({ datetime: DateTime.formatIso(at), title: format.instant(at) }).children(format.recent(at, openedAt));

/** A moment as one says it on the same day, and later. */
export const spoken = ({ format, openedAt }: Pick<Wording, "format" | "openedAt">, at: DateTime.Utc) =>
  format.dayOf(at) === format.dayOf(openedAt) ? format.time(at) : format.instant(at);

export const Day = <M>(h: Html.H<M>, { format }: Wording, day: CalendarDate) =>
  h.time.attr("datetime", day).children(format.day(day));

/** An address in the middle of a sentence, whose line may end after each sign that parts it, and never before a full stop. */
export const withBreaks = <M>(h: Html.H<M>, text: string) =>
  Array.flatMap(String.split(text, /(?<=[@./-])(?!\/)/u), (part, index) => (index === 0 ? [part] : [h.wbr, part]));

/**
 * An address, a host or a name of a company. It goes on in the next line only where one of its parts ends, and what
 * still finds no room is cut.
 */
export const Breaking = <M>(h: Html.H<M>, text: string) => h.span.class("breaking").children(...withBreaks(h, text));

/** Whether there is an address in a text, of mail, of a host or of a page. */
const hasAddress = (text: string): boolean => /@|:\/\/|\p{L}\.\p{L}/u.test(text);

/** Where a line may end in a text without an address, and where not. */
const Pieces = <M>(h: Html.H<M>, text: string) =>
  Array.map(piecesOf(text), (piece, index) => (index % 2 === 0 ? piece : h.span.class("whole").children(piece)));

/**
 * What a cell, a fact or an entry says. An address in it goes on in the next line as one does, and the number of an invoice
 * or one with its unit does not, without anybody having to think of it. The space beside an address stays out of its box,
 * which would show none at its end.
 */
export const Stated = <M, C extends View.Children<M>[number]>(h: Html.H<M>, content: C) => {
  if (!Predicate.isString(content)) return content;
  const text = withUnits(content);
  if (hasAddress(text)) {
    return h.span.children(
      ...Array.flatMap(String.split(text, /(?<=\s)|(?=\s)/u), (word) =>
        hasAddress(word) ? [Breaking(h, word)] : Pieces(h, word),
      ),
    );
  }
  return piecesOf(text).length === 1 ? text : h.span.children(...Pieces(h, text));
};

/**
 * A text in its parts, between which it may go on in the next line though no browser does that by itself: after a closing
 * comma or bracket of Chinese and Japanese, if the sign of a currency follows, or the ending of a file. Where there is no
 * room it would cut the amount instead, or the last of the endings.
 */
export const partsOf = (text: string) => String.split(text, /(?<=[、，：；）])(?=[\p{Sc}.])/u);

/** What a mail, an entry or a note at a field says, where there may be little room. */
export const Said = <M>(h: Html.H<M>, text: string) =>
  h.span.children(
    ...Array.flatMap(partsOf(text), (part, index) => (index === 0 ? [Stated(h, part)] : [h.wbr, Stated(h, part)])),
  );

/** A text in one line. What finds no room is there for whoever points at it. */
export const Cut = <M>(h: Html.H<M>, text: string) => h.div.class("cut").attr("title", text).children(text);

/**
 * For what stands beside a form, and scrolls where it is higher than the window: whoever has only a keyboard gets into it,
 * and hears what it is.
 */
export const reached = (label: string) => ({ tabindex: "0", "aria-label": label }) as const;

/** For any other area that scrolls and has nothing in it to go to. It has no role by itself, without which it has no name. */
export const scrolled = (label: string) => ({ ...reached(label), role: "group" }) as const;

/** How something stands: well, waiting, wrong, under way, or nothing of these. */
export type Mood = "bad" | "good" | "info" | "quiet" | "warn";

const signs = {
  good: "check",
  warn: "schedule",
  bad: "close",
  info: "info",
  quiet: "minus",
} as const satisfies Readonly<Record<Mood, IconName>>;

const signsOfNotices = {
  info: "info",
  good: "check",
  warn: "warning",
  bad: "warning",
} as const satisfies Partial<Readonly<Record<Mood, IconName>>>;

/**
 * Nothing beside a notice is ever of its kind. The renderer matches neighbours without a key by their tag, so one that comes or
 * goes would otherwise take the place of a form beside it, and what was typed there would be gone.
 */
const PageNotice = Html.customElement({ tag: "page-notice" });

/** A notice with nothing in it yet, not even a sign. */
export const BareNotice = <M>(h: Html.H<M>, mood: keyof typeof signsOfNotices) =>
  PageNotice(h).class("notice", mood !== "info" && `notice-${mood}`);

/** What there is to know, or to be done about it. One that is about something with a sign of its own is drawn with that. */
export const Notice = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  mood: keyof typeof signsOfNotices,
  ...children: C
) => BareNotice(h, mood).children(Icon(h, signsOfNotices[mood]), ...children);

/** A sign that is read out as a word. */
export const Sign = <M>(h: Html.H<M>, drawn: View.Content<M>, said: string) =>
  h.span.class("sign").children(drawn, h.span.class("unseen").children(said));

/** The state that something is in. It is a word; the sign before it and its colour only repeat it. */
export const Status = <M>(h: Html.H<M>, mood: Mood, text: string) =>
  h.span.class("status", `status-${mood}`).children(Icon(h, signs[mood]), h.span(text));

/** The name of something, such as an entry to tick off. Only the sign before it tells its state, and is read out as a word. */
export const Marked = <M>(h: Html.H<M>, mood: Mood, said: string, name: string) =>
  h.span.class("status", `status-${mood}`).children(Sign(h, Icon(h, signs[mood]), said), h.span(name));

/** A name in the colour that the operator gave to what it names. */
export const Tag = <M>(h: Html.H<M>, hue: Hue | null, name: string) =>
  h.span.class(hue === null ? "tag" : `tag tag-${hue}`).children(name);

/** Where the first of something is made or found. */
export interface Way {
  readonly label: string;
  readonly href: string;
  /** It stands out where nothing else on the page does. */
  readonly look?: Look;
}

/** What stands where there is nothing yet: what would be there, and the way to the first one. */
export const Empty = <M>(h: Html.H<M>, { add = null, text }: { readonly text: string; readonly add?: Way | null }) =>
  h.div.class("empty").children(
    h.p(text),
    // Who may not add anything does not see the way to it.
    add !== null && Opening(h, { key: "first", props: add }),
  );

/** What a list says while it has nothing. Whether there is a way on from there is decided for each list: `null` is none. */
export interface Nothing {
  /** Said in place of the words that fit every list. */
  readonly text?: string;
  readonly add: Way | null;
}

/** Names with what they stand for. Those without anything are left out. */
export const Facts = <M, const Values extends ReadonlyArray<View.Children<M>[number]>>(
  h: Html.H<M>,
  facts: { readonly [Index in keyof Values]: readonly [name: string, value: Values[Index]] },
) => {
  const all: ReadonlyArray<readonly [name: string, value: Values[number]]> = facts;
  return h.dl
    .class("facts")
    .children(
      ...Array.flatMap(all, ([name, value]) =>
        value === null || value === ""
          ? []
          : [h.dt.key(`${name} name`).children(name), h.dd.key(name).children(Stated(h, value))],
      ),
    );
};
