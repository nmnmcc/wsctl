/**
 * Says with the calls of a visitor which other website has led them here, so that staff know it of who becomes a customer.
 * Their browser stores nothing for that: it is said for as long as they stay on the page that they were led to.
 */
import { Effect, Option, pipe, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";

import type { Came } from "#components/Early";
import { fromHeader } from "#domain/api/Access";

import { CustomerRoute } from "./routes.ts";

/** What a page knows of it that was asked for again before anybody saw it. */
const asked = Schema.decodeUnknownOption(Schema.Struct({ referrer: Schema.String }) satisfies Schema.Schema<Came>);

/** The name of that website. A service with which somebody signs in has only sent them back. */
const cameFrom = Effect.sync((): Option.Option<string> => {
  const { document, history, location } = window;
  const { referrer } = Option.getOrElse(asked(history.state), () => document);
  const isBack = Option.exists(
    CustomerRoute.parse(`${location.pathname}${location.search}`),
    ({ _tag }) => _tag === "SignInWith" || _tag === "SecondStepAt",
  );
  return pipe(
    Option.fromNullOr(URL.parse(referrer)),
    Option.map(({ hostname }) => hostname),
    Option.filter((name) => name !== location.hostname && !isBack),
  );
});

/** Has a client say it with every call. The page has to be as it came, as its place in the history changes with it. */
export const introducing = Effect.map(
  cameFrom,
  (from) =>
    (client: HttpClient.HttpClient): HttpClient.HttpClient =>
      Option.match(from, {
        onNone: () => client,
        onSome: (name) => HttpClient.mapRequest(client, HttpClientRequest.setHeader(fromHeader, name)),
      }),
);
