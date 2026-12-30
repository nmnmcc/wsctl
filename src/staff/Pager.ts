/** The end of every list for staff: which of its entries are there, how many it has, and the way to the others. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { type Found, isPart, Parts, Shown, shownOf } from "#components/Pager";
import type { ViewLink } from "#components/Views";
import { Words } from "#components/Words";
import { ViewConditions } from "#domain/SavedViews";

import { countText, CountMatches } from "./SavedViews.ts";
import { Texts } from "./Texts.ts";

/** The same as `Parts` for a list of which nothing says how many entries it has: they are counted by what it is asked. */
const Counted = Html.component({
  name: "Counted",
  props: Schema.Struct({ asked: ViewConditions, shown: Shown, about: Schema.NullOr(Schema.String) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { matches: { query: CountMatches, args: ({ props: { asked } }) => ({ payload: asked }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const all = Option.map(AsyncResult.value(h.queries.matches), ({ count }) => countText(words, texts, count));
      const { about, shown } = h.props;
      return Parts(h, { props: { ...shown, all: Option.getOrNull(all), about } });
    },
  })
  .pipe(Component.provide(CountMatches.layer));

/** How many entries a list has now, of whose views each says how many are in it with whatever else is asked. */
export const countOf = (views: ReadonlyArray<Pick<ViewLink<never>, "count" | "isCurrent">>) =>
  Option.getOrUndefined(Option.map(Array.findFirst(views, Struct.get("isCurrent")), Struct.get("count")));

export const Pager = <M, Place>(
  h: Html.H<M>,
  current: Place | undefined,
  found: Found<NoInfer<Place>>,
  href: (more: { readonly before?: Place }) => string,
  {
    about,
    all,
    asked,
  }: {
    /** How many entries it has, where a view of the list says that already. */
    readonly all?: string | undefined;
    /** What the list is asked. As long as there are more entries than one part has, they are counted by it. */
    readonly asked?: ViewConditions;
    /** What the list is called, where the page has another one. */
    readonly about?: string;
  } = {},
) => {
  const shown = shownOf(current, found, href);
  const key = `pager ${about ?? ""}`;
  if (shown.count === 0 && !isPart(shown)) return null;
  return asked === undefined || !isPart(shown)
    ? Parts(h, { key, props: { ...shown, all: all ?? null, about: about ?? null } })
    : Counted(h, { key, props: { asked, shown, about: about ?? null } });
};
