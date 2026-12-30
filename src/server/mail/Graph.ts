/**
 * Hands mails to Microsoft Graph, which takes them from a mailbox at Microsoft
 * also where the organization has SMTP turned off, as it is at most of them.
 *
 * @see https://learn.microsoft.com/en-us/graph/api/user-sendmail
 * @see https://learn.microsoft.com/en-us/graph/outlook-send-mime-message
 */
import { Effect, Option, Schema } from "effect";
import { HttpClientRequest } from "effect/http";

import { type Answer, exchange, Http, isSuccess } from "../modules/Http.ts";
import { refused, unreachable } from "../modules/ModuleError.ts";
import type { GraphRoute, Letter } from "./Mailer.ts";
import { written } from "./Mime.ts";

const Failure = Schema.fromJsonString(
  Schema.Struct({ error: Schema.Struct({ code: Schema.String, message: Schema.String }) }),
);

const said = ({ status, text }: Answer): string =>
  Option.match(Schema.decodeOption(Failure)(text), {
    onNone: () => `Microsoft Graph answered with status ${status}.`,
    onSome: ({ error: { code, message } }) => `${code}: ${message}`,
  });

/** Hands over what stands for a letter: all of it, with its head, in Base64. */
const handOver = Effect.fnUntraced(function* ({ from, letIn, token }: GraphRoute, content: string) {
  const { verifying } = yield* Http;
  const whose = letIn === "person" ? "me" : `users/${encodeURIComponent(from)}`;
  return yield* exchange(
    verifying,
    HttpClientRequest.post(`https://graph.microsoft.com/v1.0/${whose}/sendMail`).pipe(
      HttpClientRequest.bearerToken(token),
      HttpClientRequest.bodyText(content, "text/plain"),
    ),
  );
});

/** Whether Graph has read what it was handed and did not like it. Everything else is not about the letter. */
const isAboutLetter = ({ status }: Answer): boolean => status === 400 || status === 413;

const failed = (answer: Answer, isRefusal: boolean) => (isRefusal ? refused : unreachable)(said(answer));

export const send = Effect.fn("Graph.send")(function* (route: GraphRoute, letter: Letter) {
  const content = yield* written(route.from, letter);
  const answer = yield* handOver(route, content.toString("base64"));
  yield* isSuccess(answer) ? Effect.void : failed(answer, isAboutLetter(answer));
});

/** Hands over something that is no letter. Whoever may not send is told that first, and everybody else that it is none. */
export const check = Effect.fn("Graph.check")(function* (route: GraphRoute) {
  const answer = yield* handOver(route, "?");
  const { status } = answer;
  yield* isSuccess(answer) || isAboutLetter(answer) ? Effect.void : failed(answer, status < 500 && status !== 429);
});
