/**
 * Tells a program that somebody is not signed in any more, with a token that wsctl has signed.
 *
 * https://openid.net/specs/openid-connect-backchannel-1_0.html#BCRequest
 */
import { Effect, Redacted } from "effect";
import { HttpClientRequest } from "effect/http";

import { unanswered } from "#domain/Unanswered";

import { exchange, Http, isSuccess } from "./Http.ts";
import { refused, unreachable } from "./ModuleError.ts";

/** What says that somebody has asked too often, or not fast enough, and may ask again. */
const passing: ReadonlySet<number> = new Set([408, 425, 429]);

export const send = Effect.fn("SignOutNotices.send")(function* (address: string, token: Redacted.Redacted) {
  const { outward } = yield* Http;
  const request = HttpClientRequest.post(address).pipe(
    HttpClientRequest.bodyUrlParams({ logout_token: Redacted.value(token) }),
  );
  const answer = yield* exchange(outward, request).pipe(
    Effect.timeoutOrElse({
      duration: "15 seconds",
      orElse: () => unreachable(unanswered("late", { seconds: "15" })),
    }),
  );
  if (isSuccess(answer)) return undefined;
  // What it writes may repeat the token.
  const { status } = answer;
  const isFinal = status >= 400 && status < 500 && !passing.has(status);
  return yield* (isFinal ? refused : unreachable)(`${status}`);
});
