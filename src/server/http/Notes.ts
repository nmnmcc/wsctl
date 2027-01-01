/** What a browser keeps while somebody is at another service. */
import { Duration, Effect, Option, Redacted } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import type { Realm } from "#domain/Access";
import { CurrentVisitor, elsewhereCookie } from "#domain/api/Access";
import type { Person } from "#domain/Person";

import * as Sessions from "../Sessions.ts";
import { sessionIn } from "./Entrance.ts";

/** The note that the browser has brought back, if any. */
export const note = Effect.map(HttpApiBuilder.securityDecode(elsewhereCookie), (token) => {
  const text = Redacted.value(token);
  return text === "" ? null : text;
});

/** Has the browser keep a note until it comes back, or forget it. Nobody else sends it along. */
export const keep = (text: string | null) =>
  HttpApiBuilder.securitySetCookie(elsewhereCookie, text ?? "", {
    path: "/",
    sameSite: "strict",
    maxAge: text === null ? 0 : Duration.minutes(15),
  });

/** Who is signed in in the browser, as only they may connect something elsewhere to themselves, or show there that it is them. */
export const signedIn = Effect.fnUntraced(function* (realm: Realm) {
  const token = yield* sessionIn(realm);
  const { ip } = yield* CurrentVisitor;
  const person: Option.Option<Person> =
    realm === "staff"
      ? Option.map(yield* Sessions.staffOf(token, ip), ({ id }) => ({ _tag: "Admin", id }))
      : Option.map(yield* Sessions.userOf(token), ({ id }) => ({ _tag: "User", id }));
  return Option.getOrNull(Option.map(person, (known) => ({ person: known, token })));
});

/** Has the browser keep the note for the way, and answers where that begins. */
export const away = <E, R>(departure: Effect.Effect<{ readonly note: string; readonly url: string }, E, R>) =>
  Effect.flatMap(departure, ({ note: text, url }) => Effect.as(keep(text), { url }));
