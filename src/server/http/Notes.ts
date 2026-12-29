/** What a browser keeps while somebody is at another service. */
import { Duration, Effect, Redacted } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { elsewhereCookie } from "#domain/api/Access";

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
