import { Answers, Failure, Http, Setting } from "@nmnmcc/wsctl/plugin";
/** How a WISECP is asked, by the public reference of the part of its API that is for administrators. */
import { Array, Effect, Option, Record, Schema, Stream } from "effect";
import { HttpClientRequest } from "effect/http";

const { Answer, entriesIn, isEntry, text, within } = Answers;

/** How somebody gets in: with an API key of an administrator. */
export const settings = Setting.Struct({ address: Setting.Address, key: Setting.Secret });
export type Access = typeof settings.Type;

const Said = Schema.Struct({
  data: Schema.optionalKey(Schema.Unknown),
  meta: Schema.optionalKey(Schema.Unknown),
  total: Schema.optionalKey(Schema.Unknown),
  error: Schema.optionalKey(Answer),
});

type Given = Readonly<Record<string, string>>;

/** Asks for one thing. A key may only ask so often in a minute, and whoever goes on then is locked out for longer. */
export const asking = ({ address, key }: Access) =>
  Effect.fnUntraced(function* (path: string, given: Given = {}) {
    const { verifying } = yield* Http.Http;
    const url = within(address, `api/v1/admin/${path}`);
    const request = HttpClientRequest.get(url).pipe(
      HttpClientRequest.setUrlParams(given),
      HttpClientRequest.bearerToken(key),
    );
    const told = yield* Http.patiently(verifying, request);
    const answer = yield* Effect.catch(Http.json(Said)(told), () =>
      Failure.unreachable(`No WISECP with version 1 of the API answers at ${url.href} (status ${told.status}).`),
    );
    return answer.error === undefined
      ? answer
      : yield* Failure.refused(`${path}: ${text(answer.error, "message") || "It did not say why."}`);
  });

export type Ask = ReturnType<typeof asking>;

/** One thing with all that is told of it. */
export const one = (ask: Ask, path: string): Effect.Effect<Answers.Entry, Failure.ModuleError, Http.Http> =>
  Effect.map(ask(path), ({ data }) => (isEntry(data) ? data : {}));

/** A list that comes as a whole. */
export const all = (ask: Ask, path: string) => Effect.map(ask(path), ({ data }) => entriesIn(data));

const Meta = Schema.Struct({ total: Schema.Int });
const metaIn = Schema.decodeUnknownOption(Meta);

const atOnce = 100;

/** All entries of a list that comes in parts. What is written there meanwhile moves the parts, so they are counted. */
export const listed = Effect.fnUntraced(function* (ask: Ask, path: string, given: Given = {}) {
  const part = Effect.fnUntraced(function* (page: number) {
    const { data, meta, total: beside } = yield* ask(path, { ...given, page: `${page}`, limit: `${atOnce}` });
    const entries = entriesIn(data);
    const { total } = yield* Effect.mapError(
      // The example for services has the number beside the entries, where the reference says that it never is.
      Effect.fromOption(metaIn(meta ?? { total: beside })),
      () => new Failure.ModuleError({ reason: "Unreachable", detail: `${path} does not say how many there are.` }),
    );
    // Not every list says which part is the next one.
    return [[{ entries, total }], page * atOnce < total ? Option.some(page + 1) : Option.none()] as const;
  });
  const parts = yield* Stream.runCollect(Stream.paginate(1, part));
  const own = new Map(
    Array.flatMap(parts, ({ entries }) => Array.map(entries, (entry) => [text(entry, "id"), entry] as const)),
  );
  return Array.some(parts, ({ total }) => total !== own.size)
    ? yield* Failure.unreachable(`What ${path} lists has changed meanwhile. Try again when nobody works there.`)
    : Array.fromIterable(own.values());
});

/** All messages of a ticket. They come from the newest to the oldest, and each part says what is before it. */
export const messagesIn = (ask: Ask, ticket: string) =>
  Stream.runCollect(
    Stream.paginate("", (before: string) =>
      Effect.map(
        ask(`tickets/${ticket}/messages`, { limit: "50", ...(before === "" ? {} : { before_reply_id: before }) }),
        ({ data, meta }) => {
          const said = isEntry(meta) ? meta : {};
          const oldest = text(said, "oldest_reply_id");
          return [
            entriesIn(data),
            Answers.isYes(said, "has_more") && oldest !== before ? Option.some(oldest) : Option.none(),
          ] as const;
        },
      ),
    ),
  );

/** What is written in several languages, in the one of the installation or else in the first. */
export const spokenIn = (entry: Answers.Entry, name: string, language: string): Answers.Entry => {
  const texts = entry[name];
  const words = isEntry(texts) ? texts : {};
  return Option.getOrElse(
    Array.findFirst([words[language], ...Record.values(words)], isEntry),
    (): Answers.Entry => ({}),
  );
};

export const entryIn = (entry: Answers.Entry, name: string): Answers.Entry => {
  const part = entry[name];
  return isEntry(part) ? part : {};
};
