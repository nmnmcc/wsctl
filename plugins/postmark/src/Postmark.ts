/**
 * Postmark, a service that delivers emails.
 *
 * @see https://postmarkapp.com/developer/api/email-api
 * @see https://postmarkapp.com/developer/api/overview
 */
import { Failure, Http, Relay, Setting } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Record, Redacted, Schema, String } from "effect";
import { Base64 } from "effect/encoding";
import { HttpClientRequest } from "effect/http";

const api = "https://api.postmarkapp.com";

const Problem = Schema.Struct({ ErrorCode: Schema.Int, Message: Schema.String });

/**
 * What Postmark has against a letter itself, by its numbers: an address or a size that cannot be, a reader who gets nothing
 * more, and a kind of file that it does not take. Everything else is about the account.
 */
const aboutLetter: ReadonlyArray<number> = [300, 406, 411];

const problemIn = Effect.fnUntraced(function* (answer: Http.Answer) {
  const { ErrorCode: code, Message: message } = yield* Http.json(Problem)(answer);
  return { code, detail: `${message} (${code})` };
});

const notLetIn = Effect.fnUntraced(function* (answer: Http.Answer) {
  const { detail } = yield* problemIn(answer);
  return yield* answer.status === 401 ? Failure.refused(detail) : Failure.unreachable(detail);
});

const notTaken = Effect.fnUntraced(function* (answer: Http.Answer) {
  if (answer.status === 413) return yield* Failure.refused("Postmark takes no email of more than 10 MB.");
  const { code, detail } = yield* problemIn(answer);
  return yield* Array.contains(aboutLetter, code) ? Failure.refused(detail) : Failure.unreachable(detail);
});

/** The longest that an address with its name may be. */
const longest = 255;

/** An address with a name, in which quotation marks end what is quoted. */
const addressed = ({ address, name }: Relay.Letter["to"]): string => {
  const whole = `"${String.replaceAll(/["\\]/g, "\\$&")(name)}" <${address}>`;
  return name === "" || whole.length > longest ? address : whole;
};

export const postmark = Relay.make({
  settings: Schema.Struct({
    from: Setting.Email,
    token: Setting.Secret,
    stream: Setting.OptionalLine,
    bulkStream: Setting.OptionalLine,
  }),
  open: ({ bulkStream, from, stream, token }) =>
    Effect.map(Http.Http, ({ verifying }) => {
      const usual = stream || "outbound";
      const ask = (request: HttpClientRequest.HttpClientRequest) =>
        Http.exchange(
          verifying,
          request.pipe(
            HttpClientRequest.acceptJson,
            HttpClientRequest.setHeader("X-Postmark-Server-Token", Redacted.value(token)),
          ),
        );
      return {
        from,
        trial: Effect.gen(function* () {
          const answer = yield* ask(HttpClientRequest.get(`${api}/server`));
          yield* Http.isSuccess(answer) ? Effect.void : notLetIn(answer);
        }),
        send: Effect.fnUntraced(function* (letter) {
          const { enclosures, headers, html, isBulk, replyTo, subject, text, to } = letter;
          const answer = yield* ask(
            HttpClientRequest.post(`${api}/email`).pipe(
              HttpClientRequest.bodyJsonUnsafe({
                From: addressed(letter.from),
                To: addressed(to),
                ...(replyTo !== null && { ReplyTo: replyTo }),
                Subject: subject,
                TextBody: text,
                HtmlBody: html,
                Headers: Array.map(Record.toEntries(headers), ([name, value]) => ({ Name: name, Value: value })),
                Attachments: Array.map(enclosures, ({ content, name, type }) => ({
                  Name: name,
                  Content: Base64.encode(content),
                  ContentType: type,
                })),
                MessageStream: isBulk ? bulkStream || usual : usual,
              }),
            ),
          );
          yield* Http.isSuccess(answer) ? Effect.void : notTaken(answer);
        }),
      };
    }),
});
