/** A list and one of its entries: beside each other in a wide window, and one at a time in others. */
import { Array, Effect, Option, Schema, Stream } from "effect";
import { Command, Component, Mount, UiSchema, type View } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";

import { LinkButton } from "./Button.ts";
import { GoingOn } from "./GoingOn.ts";
import { PatchAddress } from "./Searching.ts";
import { Empty } from "./Show.ts";
import { Words } from "./Words.ts";

/** Where there is room for a list and one of its entries. */
export const beside = "(width >= 52.5rem)";

/** Shows another entry beside the list. The way back leads out of the list, and not through all that was looked at. */
export const opening = (id: string) => PatchAddress.make({ patch: { open: id }, isStep: false }).pipe(Command.asNoop);

interface Entry {
  readonly id: string;
}
const placeOf = (entries: ReadonlyArray<Entry>, open: string | undefined) =>
  Array.findFirstIndex(entries, ({ id }) => id === open);

/** The entry that stands so many places behind the one that is open, or the first if none of them is. */
export const turnedBy = <A extends Entry>(entries: ReadonlyArray<A>, open: string | undefined, by: number) =>
  Array.get(entries, Option.match(placeOf(entries, open), { onNone: () => 0, onSome: (index) => index + by }));

/** The entry with which to go on once the one that is open has left the list. */
export const nextAfter = <A extends Entry>(entries: ReadonlyArray<A>, open: string | undefined) =>
  Option.flatMap(placeOf(entries, open), (index) =>
    Option.orElse(Array.get(entries, index + 1), () => Array.get(entries, index - 1)),
  );

/** An entry and where it stands in the list. */
export interface Standing<A> {
  readonly entry: A;
  readonly place: number;
}

/** Where the one that is open stands now, if the list has it. */
export const standingOf = <A extends Entry>(entries: ReadonlyArray<A>, open: string | undefined) =>
  Option.map(
    Option.all({ place: placeOf(entries, open), entry: Array.findFirst(entries, ({ id }) => id === open) }),
    (standing): Standing<A> => standing,
  );

/**
 * The list with the one that is open where it stood. What somebody does to it may take it out of the list, and whoever is
 * still at it sees it there, and goes on from there, until they open another one.
 */
export const withStanding = <A extends Entry>(
  entries: ReadonlyArray<A>,
  open: string | undefined,
  stood: Standing<A> | null,
): ReadonlyArray<A> =>
  stood === null || stood.entry.id !== open || Option.isSome(placeOf(entries, open))
    ? entries
    : [...Array.take(entries, stood.place), stood.entry, ...Array.drop(entries, stood.place)];

/** What the one that is open is called, if the list has it. */
export const calledIn = <A extends Entry>(
  entries: ReadonlyArray<A>,
  open: string | null | undefined,
  nameOf: (entry: A) => string,
): string | null =>
  Option.getOrNull(
    Option.map(
      Array.findFirst(entries, ({ id }) => id === open),
      nameOf,
    ),
  );

/** The keys that go through the list while one of its entries is open. */
export const turning = <M>(turned: (by: number) => M) =>
  HtmlSubscription.shortcuts([
    { key: "j", message: turned(1), repeat: true },
    { key: "k", message: turned(-1), repeat: true },
  ]);

const Message = UiSchema.TaggedEnum({
  Measured: { isWide: Schema.Boolean },
  Opened: { called: Schema.NullOr(Schema.String) },
});

/** Whether an entry stands beside its list. The keys that lead through lists are those of that list then, and of none in the entry. */
export const IsBeside = Component.sharedKey({ name: "Room", schema: Schema.Boolean });

/**
 * Whether there is room for both. The style decides what is shown, and this what a link of the list does. It also knows
 * whether something has just been taken away that the list still has, and says which entry somebody has opened: the focus
 * stays in the list, so whoever does not see the entry would not know that it is there.
 */
const Room = Html.component({
  name: "Room",
  props: Schema.Struct({
    /** The entry that somebody has opened, and what it is called. */
    open: Schema.NullOr(Schema.String),
    called: Schema.NullOr(Schema.String),
  }),
  model: Schema.Struct({
    isWide: Schema.Boolean,
    /** What was opened since the page is there. What it came with is no news. */
    opened: Schema.NullOr(Schema.String),
  }),
  message: Message,
  reads: { going: GoingOn, words: Words },
  shares: { key: IsBeside, value: ({ model }) => model.isWide, schema: Schema.Boolean },
}).make({
  init: () => ({ isWide: false, opened: null }),
  onPropsChange: ({ called, open }, previous) => (open === previous.open ? undefined : Message.Opened({ called })),
  update: {
    Measured: ($, { isWide }) => ({ ...$.model, isWide }),
    Opened: ($, { called }) => ({ ...$.model, opened: called }),
  },
  subscriptions: () => [HtmlSubscription.onMediaQuery(beside, (isWide) => Message.Measured({ isWide }))],
  parts: (p, { isWide, opened }) => {
    const { common } = p.reads.words.messages;
    return {
      isWide,
      isOld: p.reads.going.leaving !== "nothing",
      said: opened === null ? "" : common.about(common.opened, opened),
    };
  },
});

/** Another entry begins at its top, however far the one before it was read. */
const FromTop = Mount.make(
  "FromTop",
  { args: { open: Schema.NullishOr(Schema.String) } },
  (pane: HTMLElement, _, changes) =>
    Stream.runForEach(changes, () =>
      Effect.sync(() => {
        pane.scrollTop = 0;
      }),
    ).pipe(Effect.as(Component.noop)),
);

// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- The page sees through it what both panes need.
export const Panes = <M, L extends View.Children<M>[number], E extends View.Children<M>[number]>(
  h: Html.H<M>,
  {
    back,
    called,
    entry,
    isOffered,
    isSlim = false,
    list,
    none,
    open,
  }: {
    readonly list: (isWide: boolean) => L;
    /** The entry that is open, if there is one. */
    readonly entry: E | null;
    /**
     * Which one that is, also if nobody has opened it. The pane stays when another one comes, so that nothing is lost of
     * what somebody has entered in it or has asked for. What belongs to one entry alone has the key of that entry.
     */
    readonly open: string | null | undefined;
    /** What it is called, for whoever only hears that it is open, or null if the list does not know. */
    readonly called: string | null;
    /**
     * Nobody has opened the entry: it stands beside the list, and where there is no room for both the list is there. It
     * is not even asked for while it may be the one that was just taken away.
     */
    readonly isOffered: boolean;
    /** Whether the list needs so little of it that an entry can have two columns itself. */
    readonly isSlim?: boolean;
    /** Leads to the list again where it is not there any more. */
    readonly back: { readonly label: string; readonly href: string };
    /** What stands beside the list while nothing is open, unless the list says enough. */
    readonly none?: string;
  },
) =>
  Room(h, {
    props: { open: isOffered ? null : (open ?? null), called: isOffered ? null : called },
    view: ({ isOld, isWide, said }) =>
      h.div.class("panes", isSlim && "panes-slim", entry !== null && !isOffered && "panes-open").children(
        h.div.class("unseen").attr("role", "status").children(said),
        h.div.class("pane-list").children(list(isWide)),
        entry === null || (isOffered && isOld)
          ? h.div
              .key("none")
              .class("pane-entry pane-none")
              .children(none !== undefined && Empty(h, { text: none }))
          : h.div
              .key("entry")
              .class("pane-entry", isOffered && "pane-none")
              // It can be longer than the window, and is scrolled by itself then, with the keys as well.
              .attr("tabindex", isWide ? "0" : undefined)
              .onMount(FromTop({ open }))
              .children(
                h.div
                  .class("pane-back")
                  .children(LinkButton(h, { label: back.label, icon: "left", look: "text", href: back.href })),
                entry,
              ),
      ),
  });
