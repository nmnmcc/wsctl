/**
 * How an Invoice Registration Portal is spoken to. A program signs in with a key of its own and gets a token for some hours,
 * and another key with which all is locked that goes to and fro by that token. Whether something went well is in the answer
 * and not in its status.
 *
 * @see https://einv-apisandbox.nic.in
 */
import { Failure, Http } from "@nmnmcc/wsctl/plugin";
import { Array, Data, Effect, Option, pipe, Redacted, Ref, Schema, String } from "effect";
import { SecureRandom } from "effect/crypto";
import { Base64 } from "effect/encoding";
import { HttpClientRequest } from "effect/http";

import { locked, publicKeyIn, sealed, unlocked } from "./Sealing.ts";

/** Who asks, and where. The portal gives the user name for each GSTIN, and the ID with its secret to whoever makes the program. */
export interface Access {
  readonly address: URL;
  readonly signInPath: string;
  readonly invoicePath: string;
  readonly gstin: string;
  readonly user: string;
  readonly password: Redacted.Redacted;
  readonly clientId: string;
  readonly clientSecret: Redacted.Redacted;
  readonly publicKey: string;
  /** What somebody between wsctl and the portal wants to have besides, each in a line of its own as `Name: value`. */
  readonly headers?: Redacted.Redacted | undefined;
}

/** By what every portal knows a document. It becomes a part of an address. */
export const Irn = Schema.String.check(Schema.isPattern(/^[\da-f]{64}$/u));

/** What the portal has registered, with the signed text of the code that belongs on the document. */
const Registered = Schema.Struct({
  AckNo: Schema.Union([Schema.String, Schema.Int]),
  AckDt: Schema.String,
  Irn,
  SignedQRCode: Schema.String.check(Schema.isPattern(/^[\w-]+\.[\w-]+\.[\w-]+$/u)),
  Status: Schema.optional(Schema.NullOr(Schema.String)),
});
export type Registered = typeof Registered.Type;

const Session = Schema.Struct({
  AuthToken: Schema.RedactedFromValue(Schema.NonEmptyString),
  Sek: Schema.NonEmptyString,
});

/** The pages about the calls show a list as it is, as text in JSON, and as that in Base64. */
const listOf = <T, E>(item: Schema.Codec<T, E>) => {
  const list = Schema.Array(item);
  const written = Schema.fromJsonString(list);
  return Schema.decodeUnknownOption(
    Schema.Union([list, written, Schema.StringFromBase64.pipe(Schema.decodeTo(written))]),
  );
};

const objectionsIn = listOf(
  Schema.Struct({ ErrorCode: Schema.Union([Schema.String, Schema.Int]), ErrorMessage: Schema.String }),
);

/** What is said of a document that is registered already: here, or at another portal, which is named then. */
const Known = Schema.Struct({
  Irn,
  IrnDtl: Schema.optional(Schema.NullOr(Schema.Struct({ RegIrp: Schema.optional(Schema.NullOr(Schema.String)) }))),
});
const remarksIn = listOf(Schema.Struct({ Desc: Schema.Unknown }));
const knownIn = Schema.decodeUnknownOption(Known);

const Envelope = Schema.Struct({
  Data: Schema.optional(Schema.Unknown),
  ErrorDetails: Schema.optional(Schema.Unknown),
  InfoDtls: Schema.optional(Schema.Unknown),
});

/** The portal does not do what it was asked for, and says why. */
export class Denied extends Data.TaggedError("Denied")<{
  readonly codes: ReadonlyArray<string>;
  readonly words: string;
  /** Where the document is that has the number already, if the portal says so. */
  readonly known: typeof Known.Type | null;
}> {}

/** The portal has answered, and something is wrong with it, or with this one answer. The next document can go well. */
export class Troubled extends Data.TaggedError("Troubled")<{ readonly failure: Failure.ModuleError }> {}
export const troubled = (failing: Effect.Effect<never, Failure.ModuleError>) =>
  Effect.mapError(failing, (failure) => new Troubled({ failure }));

/** The token has ended, or belongs to somebody else. */
const invalidToken = "1005";
const trouble = "5001";
/** Whoever asks is not let in, or may not ask for this company. No document has to do with that. */
const isAboutAccess = (code: string): boolean => /^1\d{3}$/u.test(code) || Array.contains(["2169", "3026"], code);

const unlessAboutAccess = (denied: Denied): Effect.Effect<never, Denied | Failure.ModuleError> =>
  Array.some(denied.codes, isAboutAccess) ? Failure.refused(denied.words) : Effect.fail(denied);

const longestWords = 1000;

/** Reads what is around every answer, and gives what is in it. */
const answered = Effect.fnUntraced(function* (answer: Http.Answer) {
  const envelope = yield* Effect.option(Http.json(Envelope)(answer));
  const { Data: data, ErrorDetails, InfoDtls } = Option.getOrElse(envelope, (): typeof Envelope.Type => ({}));
  const objections = Option.getOrElse(objectionsIn(ErrorDetails), () => []);
  const codes = Array.map(objections, ({ ErrorCode }) => `${ErrorCode}`);
  const words = pipe(
    Array.map(objections, ({ ErrorCode, ErrorMessage }) => `${ErrorCode}: ${String.trim(ErrorMessage)}`),
    Array.join("\n"),
    String.slice(0, longestWords),
  );
  if (answer.status >= 500 || Array.contains(codes, trouble)) {
    return yield* troubled(Failure.unreachable(words || `The portal has answered with the status ${answer.status}.`));
  }
  if (Array.isReadonlyArrayNonEmpty(codes)) {
    const remarks = Option.getOrElse(remarksIn(InfoDtls), () => []);
    const known = Array.getSomes(Array.map(remarks, ({ Desc }) => knownIn(Desc)));
    return yield* new Denied({ codes, words, known: known[0] ?? null });
  }
  return Option.isSome(envelope) && Http.isSuccess(answer) ? data : yield* Http.unreadable("JSON")(answer);
});

const encoded = (value: Schema.Json) => Effect.orDie(Schema.encodeEffect(Schema.fromJsonString(Schema.Json))(value));

const headerIn = String.match(/^\s*([\w-]+)\s*:\s*([\x20-\x7E]*?)\s*$/u);

const headersIn = (text: string) =>
  pipe(
    String.split("\n")(text),
    Array.filter((line) => String.trim(line) !== ""),
    Array.map((line) => Option.map(headerIn(line), ([, name = "", value = ""]) => [name, value] as const)),
    Option.all,
    Option.match({
      onNone: () =>
        Failure.refused("Each additional header has a line of its own, with its name, a colon and its value."),
      onSome: Effect.succeed,
    }),
  );

const post = (path: string, data: string) =>
  HttpClientRequest.post(path).pipe(HttpClientRequest.bodyJsonUnsafe({ Data: data }));

export const connect = Effect.fnUntraced(function* (access: Access) {
  const { verifying: client } = yield* Http.Http;
  const random = yield* SecureRandom.SecureRandom;
  const { address, clientId, clientSecret, gstin, invoicePath, password, signInPath, user } = access;
  const publicKey = yield* publicKeyIn(access.publicKey);
  const others = yield* headersIn(access.headers === undefined ? "" : Redacted.value(access.headers));
  const base = String.replace(/\/+$/u, "")(address.href);

  const ask = (request: HttpClientRequest.HttpClientRequest) =>
    request.pipe(
      HttpClientRequest.prependUrl(base),
      HttpClientRequest.acceptJson,
      HttpClientRequest.setHeaders({
        client_id: clientId,
        client_secret: Redacted.value(clientSecret),
        Gstin: gstin,
      }),
      HttpClientRequest.setHeaders(others),
      (ready) => Http.exchange(client, ready),
      Effect.flatMap(answered),
    );

  const start = Effect.gen(function* () {
    const own = yield* random.randomBytes(32);
    const credentials = yield* encoded({
      UserName: user,
      Password: Redacted.value(password),
      AppKey: Base64.encode(own),
      ForceRefreshAccessToken: false,
    });
    const secret = yield* Effect.provideService(
      sealed(publicKey, Base64.encode(credentials)),
      SecureRandom.SecureRandom,
      random,
    );
    const data = yield* ask(post(signInPath, secret));
    return yield* pipe(
      Schema.decodeUnknownOption(Session)(data),
      Option.flatMap(({ AuthToken: token, Sek }) =>
        Option.map(unlocked(own, Sek), (key) => ({ token, key: Redacted.make(key) })),
      ),
      Effect.fromOption,
      Effect.catch(() => troubled(Failure.undocumented)),
    );
  });
  type Session = Effect.Success<typeof start>;

  /** The portal wants nobody to sign in for each call, and gives the same token until that has ended. */
  const kept = yield* Ref.make(Option.none<Session>());
  const signIn = start.pipe(
    Effect.tap((session) => Ref.set(kept, Option.some(session))),
    Effect.catchTags({
      Denied: ({ words }) => Failure.refused(words),
      Troubled: ({ failure }) => Effect.fail(failure),
    }),
  );

  /** Calls with the token that there is, and once more with another one if the portal does not take that any more. */
  const call = (requestOf: (key: Uint8Array) => HttpClientRequest.HttpClientRequest) => {
    const once = Effect.fnUntraced(function* ({ key, token }: Session) {
      const own = Redacted.value(key);
      const data = yield* ask(
        requestOf(own).pipe(HttpClientRequest.setHeaders({ user_name: user, AuthToken: Redacted.value(token) })),
      );
      return yield* pipe(
        Option.liftPredicate(data, (value) => typeof value === "string"),
        Option.flatMap((text) => unlocked(own, text)),
        Option.map((bytes) => new TextDecoder().decode(bytes)),
        Option.flatMap(Schema.decodeOption(Schema.fromJsonString(Registered))),
        Effect.fromOption,
        // If the key was another one by now, the next call begins with a new one.
        Effect.catch(() => Effect.andThen(Ref.set(kept, Option.none()), troubled(Failure.undocumented))),
      );
    });
    return Ref.get(kept).pipe(
      Effect.flatMap(Option.match({ onNone: () => signIn, onSome: Effect.succeed })),
      Effect.flatMap(once),
      Effect.catchIf(
        (error) => error._tag === "Denied" && Array.contains(error.codes, invalidToken),
        () => Effect.flatMap(signIn, once),
      ),
      Effect.catchTag("Denied", unlessAboutAccess),
    );
  };

  return {
    /** Signs in, whether there is a token or not. */
    signIn,
    /** Has a document registered. */
    register: (content: string) => call((key) => post(invoicePath, locked(key, content))),
    /**
     * What the portal has under an IRN. It says so for three days. The two portals of NIC also look at each other, for
     * whoever names the other one.
     */
    find: (irn: string, portal: string | null) =>
      call(() =>
        HttpClientRequest.get(`${invoicePath}/irn/${irn}`).pipe(
          HttpClientRequest.setHeaders(portal !== null && /^NIC[12]$/u.test(portal) ? { irp: portal } : {}),
        ),
      ),
  };
});
export type Portal = Effect.Success<ReturnType<typeof connect>>;
