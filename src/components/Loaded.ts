/** What was asked for, or why it is not there. */
import { Option, Schema, type Scope } from "effect";
import { AsyncResult } from "effect/reactivity";
import { type Component, Head, Router, type View } from "effect/ui";
import { Html, HtmlHead } from "effect/ui/html";

import { Forbidden, NotFound } from "#domain/Errors";
import type { SharedMessages } from "#localization/Messages";

import { LinkButton } from "./Button.ts";
import { explain, type Failure } from "./Failure.ts";
import { Missing } from "./Missing.ts";
import { Page } from "./Page.ts";
import { Wrong } from "./Submission.ts";
import { catalog, type Wording } from "./Words.ts";

const isMissing = Schema.is(NotFound);
/** Whether what was asked for is not there, or not for whoever asks. */
export const isNowhere = (result: AsyncResult.AsyncResult<unknown, Failure>): boolean =>
  AsyncResult.isFailure(result) && Option.exists(AsyncResult.error(result), isMissing);
const isGone = Schema.is(Schema.Union([NotFound, Forbidden]));

/**
 * What was there before still shows when asking for it again fails, so that
 * nobody loses what they are writing beside it.
 */
const remaining = <A>(failure: AsyncResult.Failure<A, Failure>): Option.Option<A> =>
  Option.exists(AsyncResult.error(failure), isGone) ? Option.none() : AsyncResult.value(failure);

/** What stands there until something has arrived. It shows only if that takes a while. */
export const Arriving = <M>(h: Html.H<M>, { messages: { common } }: Pick<Wording, "messages">) =>
  h.div.class("loading").attr("role", "status").children(common.loading);

/** Within a page, such as a list beside others. */
export const Loaded = <M, A, C extends View.Content<M, any>>(
  h: Html.H<M>,
  words: Wording,
  result: AsyncResult.AsyncResult<A, Failure>,
  view: (value: A) => C,
) =>
  AsyncResult.match(result, {
    onInitial: () => Arriving(h, words),
    onFailure: (failure) =>
      Option.match(remaining(failure), {
        onNone: () =>
          Wrong(
            h,
            Option.match(AsyncResult.error(failure), {
              onNone: () => words.messages.common.failure.broken,
              onSome: (error) => explain(error, words),
            }),
          ),
        onSome: view,
      }),
    onSuccess: ({ value }) => view(value),
  });

/**
 * What stands in for a page until it is there: its script, or what it is about. Whoever followed a link is still on the way
 * then, so there is nothing yet to scroll to, to focus and to announce.
 */
const Coming = Html.component({
  name: "Coming",
  props: Schema.Struct({
    /** They are not read here, as what stands in for a page can require only one thing, which is the router. */
    messages: catalog<SharedMessages>(),
  }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  subscriptions: () => [Router.unsettled],
  head: ({ props: { messages } }) => [
    Head.title(messages.common.loading),
    HtmlHead.meta({ name: "robots", content: "noindex" }),
  ],
  view: (h) => Arriving(h, h.props),
});

/** What stands there if the browser does not get the script of a page. */
const Lacking = Html.component({
  name: "Lacking",
  props: Schema.Struct({
    /** That of the page. */
    address: Schema.String,
    messages: catalog<SharedMessages>(),
  }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: ({ props: { messages } }) => [
    Head.title(messages.common.failure.title),
    HtmlHead.meta({ name: "robots", content: "noindex" }),
  ],
  view: (h) => {
    const { address, messages } = h.props;
    const { failure, retry } = messages.common;
    return h.section
      .class("stack")
      .children(
        h.h1(failure.title),
        h.p(failure.unreachable),
        h.div(LinkButton(h, { label: retry, icon: "renew", href: address }).attr("rel", "external")),
      );
  },
});

/** Shows it instead of the page at an address. */
export const arriving =
  <M>(h: Html.H<M>, { messages }: Wording, address: string) =>
  ({ _tag }: Component.Lazy.Result) =>
    _tag === "Failure" ? Lacking(h, { props: { address, messages } }) : Coming(h, { props: { messages } });

/** What the pages need that may stand there instead. */
type Needs = Component.Requirements<typeof Missing> | Component.Requirements<typeof Coming> | Scope.Scope;

/** A page of its own. One that does not exist says so, and so does its title. */
export const LoadedPage = <M, A, R>(
  h: Html.H<M>,
  words: Wording,
  result: AsyncResult.AsyncResult<A, Failure>,
  view: (value: A) => View.Content<M, R>,
): View.Content<M, R | Needs> => {
  const { common } = words.messages;
  return AsyncResult.match(result, {
    onInitial: () => Coming(h, { props: { messages: words.messages } }),
    onFailure: (failure) => {
      const before = remaining(failure);
      if (Option.isSome(before)) return view(before.value);
      const error = AsyncResult.error(failure);
      if (Option.exists(error, isMissing)) return Missing(h, {});
      const text = Option.match(error, {
        onNone: () => common.failure.broken,
        onSome: (known) => explain(known, words),
      });
      return Page(h, {
        props: { title: common.failure.title, isPrivate: true },
        view: (page) => h.section.class("stack").children(page.title(h.h1), h.p(text)),
      });
    },
    onSuccess: ({ value }) => view(value),
  });
};
