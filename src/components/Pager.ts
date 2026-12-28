/**
 * Leads through a list that comes in parts. A part knows only where the next one begins, so the way back is what one has
 * come through: it is kept here, together with how much there was on it, which tells where in the list one is.
 */
import { Array, Number, Option, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { IconButton, LinkIconButton } from "./Button.ts";
import type { IconName } from "./Icon.ts";
import { Words } from "./Words.ts";

/** A part of a list that begins with the newest, or of one that people put in order themselves. */
export type Found<Place> =
  | { readonly entries: ReadonlyArray<{ readonly id: Place }>; readonly isLast: boolean }
  | { readonly entries: ReadonlyArray<unknown>; readonly next: Place | null };

const nextOf = <Place>(found: Found<Place>): Place | null =>
  "next" in found
    ? found.next
    : found.isLast
      ? null
      : Option.getOrNull(Option.map(Array.last(found.entries), ({ id }) => id));

/** Addresses are read by themselves, wherever wsctl is. */
const anywhere = "https://list.invalid";

/** The parameter in the address of a part that the one of the first part does not have so: what it is called, and what it says. */
const placeIn = (first: string, there: string) => {
  const { searchParams: without } = new URL(first, anywhere);
  const { searchParams } = new URL(there, anywhere);
  return Array.findFirst(Array.fromIterable(searchParams), ([name, value]) => without.get(name) !== value);
};

const partAt = (first: string, name: string, place: string | null): string => {
  if (place === null) return first;
  const url = new URL(first, anywhere);
  url.searchParams.set(name, place);
  return `${url.pathname}${url.search}`;
};

/** A part that one has come through, and how many entries it had. The first one begins at no place. */
const Passed = Schema.Struct({ place: Schema.NullOr(Schema.String), count: Schema.Int });

const Message = UiSchema.TaggedEnum({
  /** The address asks for another part, or for another list. */
  Left: { ...Passed.fields, isOnward: Schema.Boolean },
});

const Parts = Html.component({
  name: "Parts",
  props: Schema.Struct({
    /** The address of the first part, which may say other things as well, such as the part of another list. */
    first: Schema.String,
    /** The parameter that says where a part begins. */
    name: Schema.String,
    here: Passed.fields.place,
    /** Nothing after the last part. */
    next: Schema.NullOr(Schema.String),
    count: Schema.Int,
    /** How many entries the whole list has, where that is known. */
    all: Schema.NullOr(Schema.Int),
  }),
  model: Schema.Struct({
    passed: Schema.Array(Passed),
    /** Whether they begin where the list does. Whoever comes by a link does not know what was before. */
    isWhole: Schema.Boolean,
  }),
  message: Message,
  reads: { words: Words },
}).make({
  init: ($) => ({ passed: [], isWhole: $.props.here === null }),
  onPropsChange: ({ here }, { count, here: place, next }) =>
    here === place ? undefined : Message.Left({ place, count, isOnward: here !== null && next === here }),
  update: {
    Left: ($, { count, isOnward, place }) => {
      const { isWhole, passed } = $.model;
      const { here } = $.props;
      if (isOnward) return { isWhole, passed: [...passed, { place, count }] };
      // Also the way back of the browser, which may lead back over several.
      return Option.match(
        Array.findFirstIndex(passed, (part) => part.place === here),
        {
          onNone: () => ({ isWhole: here === null, passed: [] }),
          onSome: (index) => ({ isWhole, passed: Array.take(passed, index) }),
        },
      );
    },
  },
  view: (h, { isWhole, passed }) => {
    const { format, messages } = h.reads.words;
    const { pages: own } = messages.common;
    const { all, count, first, here, name, next } = h.props;
    const turn = (label: string, icon: IconName, href: string | null) =>
      href === null ? IconButton(h, { label, icon, isOff: true }) : LinkIconButton(h, { label, icon, href });
    const before = Array.last(passed);
    const from = Number.sumAll(Array.map(passed, (part) => part.count)) + 1;
    const until = from + count - 1;
    // The last part says how many there are in all.
    const total = all ?? (next === null ? until : null);
    const range = format.numbers(from, until);
    return h.nav
      .class("pager")
      .attr("aria-label", own.label)
      .children(
        isWhole &&
          count > 0 &&
          h.span.class("number faint small").children(total === null ? range : own.of(range, format.number(total))),
        Option.match(before, {
          onNone: () => turn(own.first, "left", here === null ? null : first),
          onSome: ({ place }) => turn(own.previous, "left", partAt(first, name, place)),
        }),
        turn(own.next, "right", next === null ? null : partAt(first, name, next)),
      );
  },
});

export const Pager = <M, Place>(
  h: Html.H<M>,
  current: Place | undefined,
  found: Found<NoInfer<Place>>,
  href: (more: { readonly before?: Place }) => string,
  {
    all = null,
    name = "list",
  }: {
    /** How many entries the whole list has, where that is known. */
    readonly all?: number | null;
    /** What tells it from the pager of another list on the page. */
    readonly name?: string;
  } = {},
) => {
  const first = href({});
  const placeOf = (place: Place | null | undefined) =>
    Option.flatMap(Option.fromNullishOr(place), (before) => placeIn(first, href({ before })));
  const here = placeOf(current);
  const next = placeOf(nextOf(found));
  return Option.match(
    Option.orElse(here, () => next),
    {
      onNone: () => null,
      onSome: ([parameter]) =>
        Parts(h, {
          key: `pager ${name}`,
          props: {
            first,
            name: parameter,
            here: Option.getOrNull(Option.map(here, ([, place]) => place)),
            next: Option.getOrNull(Option.map(next, ([, place]) => place)),
            count: found.entries.length,
            all,
          },
        }),
    },
  );
};
