/**
 * How KSeF is spoken to. A program signs in with a token, opens a session with a key of its own, and sends each invoice
 * sealed with that key. What became of an invoice is asked for by the names of the session and of the invoice in it.
 *
 * @see https://api.ksef.mf.gov.pl/docs/v2/index.html
 */
import { Certificates, Failure, Http } from "@nmnmcc/wsctl/plugin";
import {
  Array,
  Data,
  DateTime,
  Duration,
  Effect,
  Number,
  Option,
  Order,
  pipe,
  Redacted,
  Schedule,
  Schema,
  String,
} from "effect";
import { Cipher, Digest, KeyFormat, KeyWrap, Mac, SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";
import { HttpClientRequest } from "effect/http";

import { KsefNumber } from "./Numbers.ts";

/** KSeF wants no more requests for so long. */
export class Busy extends Data.TaggedError("Busy")<{ readonly pause: Duration.Duration }> {}

/** The name of a session or of an invoice in one. It becomes a part of an address. */
const Reference = Schema.String.check(Schema.isPattern(/^[\dA-Z-]{36}$/u));

/** An invoice as it is asked for: the session in which it was sent, and its name there. */
export const Place = Schema.TemplateLiteralParser([Reference, "/", Reference]);
export type Place = typeof Place.Type;

const Token = Schema.Struct({ token: Schema.RedactedFromValue(Schema.NonEmptyString) });

const Challenge = Schema.Struct({ challenge: Schema.String, timestampMs: Schema.Int });
const Begun = Schema.Struct({ referenceNumber: Reference, authenticationToken: Token });
const Named = Schema.Struct({ referenceNumber: Reference });
const Redeemed = Schema.Struct({ accessToken: Token });

const status = {
  code: Schema.Int,
  description: Schema.String,
  details: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
};
const Progress = Schema.Struct({ status: Schema.Struct(status) });

const Keys = Schema.Array(
  Schema.Struct({
    certificate: Schema.String,
    publicKeyId: Schema.String,
    validFrom: Schema.DateTimeUtcFromString,
    validTo: Schema.DateTimeUtcFromString,
    usage: Schema.Array(Schema.String),
  }),
);

const Hash = Schema.String.check(Schema.isPattern(/^[\w+/]{43}=$/u));

const Found = Schema.Struct({
  ksefNumber: Schema.optional(Schema.NullOr(KsefNumber)),
  status: Schema.Struct({
    ...status,
    extensions: Schema.optional(
      Schema.NullOr(
        Schema.Struct({
          originalKsefNumber: Schema.optional(Schema.NullOr(KsefNumber)),
          originalSessionReferenceNumber: Schema.optional(Schema.NullOr(Reference)),
        }),
      ),
    ),
  }),
});
export type Found = typeof Found.Type;

const Listed = Schema.Struct({
  invoices: Schema.Array(
    Schema.Struct({ ksefNumber: Schema.optional(Schema.NullOr(Schema.String)), invoiceHash: Hash }),
  ),
});

const Problem = Schema.Struct({
  detail: Schema.optional(Schema.NullOr(Schema.String)),
  errors: Schema.optional(Schema.Array(Schema.Struct(status))),
});

/** What KSeF says, with its code. It repeats itself at times. */
export const wordsOf = ({ code, description, details }: (typeof Progress.Type)["status"]) =>
  pipe(
    [description, ...(details ?? [])],
    Array.map(String.trim),
    Array.filter(String.isNonEmpty),
    Array.dedupe,
    Array.join(" "),
    (words) => String.slice(0, 1000)(`${code}: ${words}`),
  );

const problemIn = (answer: Http.Answer) =>
  Effect.map(Effect.option(Http.json(Problem)(answer)), (problem) => {
    const { detail, errors = [] } = Option.getOrElse(problem, (): typeof Problem.Type => ({}));
    const told = Array.join(Array.map(errors, wordsOf), " ") || detail || `The answer has the status ${answer.status}.`;
    return { codes: Array.map(errors, ({ code }) => code), told: String.slice(0, 1000)(told) };
  });

const explained = (answer: Http.Answer) =>
  Effect.flatMap(problemIn(answer), ({ told }) =>
    answer.status >= 500 || answer.status === 401 ? Failure.unreachable(told) : Failure.refused(told),
  );

const read =
  <S extends Schema.Constraint>(schema: S) =>
  (answer: Http.Answer) =>
    Http.isSuccess(answer) ? Http.json(schema)(answer) : explained(answer);

/** Whether something is not there, no longer, or not for whoever asks. */
const isHidden = ({ status: code }: Http.Answer) => Array.contains([400, 403, 410], code);

/** An invoice was taken a moment ago, and cannot be read yet. */
const unready = 21165;

/** After these a session takes no more, whatever is sent: it is full, unknown, closed or out of reach. */
const ended = [21155, 21173, 21180, 21184];

/** So long KSeF pauses if it does not say how long. */
const usualPause = 60;

const pauseOf = ({ headers }: Http.Answer) =>
  Duration.seconds(
    pipe(
      Number.parse(headers["retry-after"] ?? ""),
      Option.map(Number.clamp({ minimum: 1, maximum: 86_400 })),
      Option.getOrElse(() => usualPause),
    ),
  );

/** The code with which KSeF ends a sign-in, and how it says that it is not at the end. */
const running = 100;
const done = 200;
/** What went wrong is on the side of KSeF. */
const passing = [500, 550];

/** Tokens have this length at most. The key of KSeF seals little more. */
const longestToken = 160;

const utf8 = (text: string) => new TextEncoder().encode(text);

/** What came of an invoice that was sent: its name in the session, or why KSeF does not even look at it. */
export type Handed =
  | { readonly _tag: "Taken"; readonly reference: string }
  | { readonly _tag: "Refused"; readonly words: string };

export const connect = Effect.fnUntraced(function* (api: string, nip: string, token: Redacted.Redacted) {
  const { verifying } = yield* Http.Http;
  const { digest } = yield* Digest.Digest;
  const { encrypt, generateKey } = yield* Cipher.Cipher;
  const { wrap } = yield* KeyWrap.KeyWrap;
  const { randomBytes } = yield* SecureRandom.SecureRandom;

  const send = Effect.fnUntraced(function* (request: HttpClientRequest.HttpClientRequest) {
    const answer = yield* Http.exchange(
      verifying,
      request.pipe(
        HttpClientRequest.prependUrl(api),
        HttpClientRequest.acceptJson,
        HttpClientRequest.setHeader("x-error-format", "problem-details"),
      ),
    );
    return answer.status === 429 ? yield* new Busy({ pause: pauseOf(answer) }) : answer;
  });

  /** Seals a key for the ministry, with the newest of its own that is valid and meant for that. */
  const seal = Effect.fnUntraced(function* (
    usage: "KsefTokenEncryption" | "SymmetricKeyEncryption",
    key: KeyFormat.SecretKey,
  ) {
    const now = yield* DateTime.now;
    const keys = yield* Effect.flatMap(send(HttpClientRequest.get("/security/public-key-certificates")), read(Keys));
    const newest = pipe(
      keys,
      Array.filter(
        ({ usage: usages, validFrom, validTo }) =>
          Array.contains(usages, usage) && DateTime.between(now, { minimum: validFrom, maximum: validTo }),
      ),
      Array.sortWith(({ validFrom }) => DateTime.toEpochMillis(validFrom), Order.Number),
      Array.last,
    );
    if (Option.isNone(newest)) return yield* Failure.undocumented;
    const { certificate, publicKeyId } = newest.value;
    const { publicKey } = yield* Certificates.read(certificate);
    const sealed = yield* KeyFormat.decodePublic(KeyFormat.spki, KeyWrap.rsaOaepSha256, publicKey).pipe(
      Effect.flatMap((own) => wrap(own, key)),
      Effect.catch(() => Failure.undocumented),
    );
    return { publicKeyId, sealed: Base64.encode(sealed) };
  });

  const signIn = Effect.gen(function* () {
    if (Redacted.value(token).length > longestToken)
      return yield* Failure.refused("This is no token of KSeF: it is too long.");
    const { challenge, timestampMs } = yield* Effect.flatMap(
      send(HttpClientRequest.post("/auth/challenge")),
      read(Challenge),
    );
    // Only keys are sealed here, and a key for HMAC may be any text.
    const text = yield* Effect.orDie(Mac.key(Mac.hmacSha256, utf8(`${Redacted.value(token)}|${timestampMs}`)));
    const { publicKeyId, sealed } = yield* seal("KsefTokenEncryption", text);
    const { authenticationToken, referenceNumber } = yield* HttpClientRequest.post("/auth/ksef-token").pipe(
      HttpClientRequest.bodyJsonUnsafe({
        challenge,
        contextIdentifier: { type: "Nip", value: nip },
        encryptedToken: sealed,
        publicKeyId,
      }),
      send,
      Effect.flatMap(read(Begun)),
    );
    const { status: end } = yield* HttpClientRequest.get(`/auth/rev2/${referenceNumber}`).pipe(
      HttpClientRequest.bearerToken(authenticationToken.token),
      send,
      Effect.flatMap(read(Progress)),
      Effect.repeat({
        while: ({ status: { code } }) => code === running,
        schedule: Schedule.spaced("1 second"),
        times: 30,
      }),
    );
    if (end.code === running) return yield* Failure.unreachable("KSeF has not finished the sign-in in time.");
    if (Array.contains(passing, end.code)) return yield* Failure.unreachable(wordsOf(end));
    if (end.code !== done) return yield* Failure.refused(wordsOf(end));
    return yield* HttpClientRequest.post("/auth/token/redeem").pipe(
      HttpClientRequest.bearerToken(authenticationToken.token),
      send,
      Effect.flatMap(read(Redeemed)),
      Effect.map(({ accessToken }) => accessToken.token),
    );
  });

  /** Sends an invoice into a session. One that KSeF does not even look at is refused, and it may be sent anew. */
  const hand = Effect.fnUntraced(function* (
    session: string,
    access: Redacted.Redacted,
    key: Cipher.Key,
    iv: Uint8Array,
    content: string,
  ) {
    const invoice = utf8(content);
    const encrypted = yield* Effect.orDie(encrypt(key, invoice, { iv }));
    const answer = yield* HttpClientRequest.post(`/sessions/online/${session}/invoices`).pipe(
      HttpClientRequest.bearerToken(access),
      HttpClientRequest.bodyJsonUnsafe({
        invoiceHash: Base64.encode(yield* digest(Digest.sha256, invoice)),
        invoiceSize: invoice.length,
        encryptedInvoiceHash: Base64.encode(yield* digest(Digest.sha256, encrypted)),
        encryptedInvoiceSize: encrypted.length,
        encryptedInvoiceContent: Base64.encode(encrypted),
        offlineMode: false,
      }),
      send,
    );
    if (answer.status !== 400) {
      const { referenceNumber } = yield* read(Named)(answer);
      return { _tag: "Taken", reference: `${session}/${referenceNumber}` } satisfies Handed;
    }
    const { codes, told } = yield* problemIn(answer);
    if (Array.isReadonlyArrayEmpty(codes) || Array.some(codes, (code) => Array.contains(ended, code)))
      return yield* Failure.unreachable(told);
    return { _tag: "Refused", words: told } satisfies Handed;
  });

  return {
    /** Lets a program in, as long as it says. */
    signIn,
    /** Opens a session, and gives what sends an invoice into it. It is closed at the end. */
    session: Effect.fnUntraced(function* (access: Redacted.Redacted) {
      const key = yield* Effect.orDie(generateKey(Cipher.aes256Cbc));
      const iv = yield* randomBytes(16);
      const { publicKeyId, sealed } = yield* seal("SymmetricKeyEncryption", key);
      const { referenceNumber: session } = yield* Effect.acquireRelease(
        HttpClientRequest.post("/sessions/online").pipe(
          HttpClientRequest.bearerToken(access),
          HttpClientRequest.bodyJsonUnsafe({
            formCode: { systemCode: "FA (3)", schemaVersion: "1-0E", value: "FA" },
            encryption: { encryptedSymmetricKey: sealed, initializationVector: Base64.encode(iv), publicKeyId },
          }),
          send,
          Effect.flatMap(read(Named)),
        ),
        // KSeF closes it by itself after some hours, and works on what is in it before that.
        ({ referenceNumber }) =>
          HttpClientRequest.post(`/sessions/online/${referenceNumber}/close`).pipe(
            HttpClientRequest.bearerToken(access),
            send,
            Effect.ignore,
          ),
      );
      return (content: string) => hand(session, access, key, iv, content);
    }),
    /** What KSeF says of an invoice, or nothing if it does not know it, or does not show it to whoever owns the token. */
    find: Effect.fnUntraced(function* (access: Redacted.Redacted, [session, , invoice]: Place) {
      const answer = yield* HttpClientRequest.get(`/sessions/${session}/invoices/${invoice}`).pipe(
        HttpClientRequest.bearerToken(access),
        send,
      );
      return isHidden(answer) ? null : yield* read(Found)(answer);
    }),
    /**
     * The hash of an invoice that KSeF has, or nothing if it does not show it. The session in which it was sent is shown to
     * whoever has sent it, and one of wsctl holds far less than a page. The invoice itself is shown to a token that may read.
     */
    hashOf: Effect.fnUntraced(function* (access: Redacted.Redacted, session: string | null, number: string) {
      if (session !== null) {
        const answer = yield* HttpClientRequest.get(`/sessions/${session}/invoices`).pipe(
          HttpClientRequest.setUrlParams({ pageSize: "1000" }),
          HttpClientRequest.bearerToken(access),
          send,
        );
        const { invoices } = isHidden(answer) ? { invoices: [] } : yield* read(Listed)(answer);
        const first = Array.findFirst(invoices, ({ ksefNumber }) => ksefNumber === number);
        if (Option.isSome(first)) return first.value.invoiceHash;
      }
      const answer = yield* HttpClientRequest.get(`/invoices/ksef/${number}`).pipe(
        HttpClientRequest.bearerToken(access),
        send,
      );
      if (Http.isSuccess(answer)) return Base64.encode(yield* digest(Digest.sha256, utf8(answer.text)));
      if (!isHidden(answer)) return yield* explained(answer);
      const { codes, told } = yield* problemIn(answer);
      return Array.contains(codes, unready) ? yield* Failure.unreachable(told) : null;
    }),
  };
});
