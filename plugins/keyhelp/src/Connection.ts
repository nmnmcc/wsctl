/**
 * The REST API of KeyHelp, which takes an API key in a header and knows everything by a name as well as by its ID. What is
 * left out of a change stays as it is.
 */
import { Failure, Http, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Number, Option, Record, Redacted, Schema } from "effect";
import { HttpClientRequest } from "effect/http";

/** What can be counted for a client, and how much of it the hosting plan allows. */
const Reading = Schema.Struct({ value: Schema.Finite, max: Schema.Finite });

const Stats = Schema.Struct({
  disk_space: Reading,
  traffic: Reading,
  domains: Reading,
  email_accounts: Reading,
  email_addresses: Reading,
  email_forwardings: Reading,
  databases: Reading,
  ftp_users: Reading,
  scheduled_tasks: Reading,
});
export type Stats = typeof Stats.Type;

export const Client = Schema.Struct({
  id: Schema.Int,
  username: Schema.String,
  email: Schema.String,
  is_suspended: Schema.Boolean,
  created_at: Schema.String,
  contact_data: Schema.Struct({ first_name: Schema.String, last_name: Schema.String, company: Schema.String }),
  permissions: Schema.Struct({ email_catchall: Schema.Boolean, ftp: Schema.Boolean }),
});

/** A domain with what KeyHelp serves for it: a folder below `/www/`, or the address to which it leads on. */
export const Site = Schema.Struct({
  id_user: Schema.Int,
  domain: Schema.String,
  php_version: Schema.String,
  target: Schema.Struct({ target: Schema.String, is_forwarding: Schema.Boolean }),
});

const Mistake = Schema.Struct({ message: Schema.String });

/** What a client has, which KeyHelp tells at once or kind by kind. */
const kinds = [
  "domains",
  "certificates",
  "emails",
  "databases",
  "ftp_users",
  "scheduled_tasks",
  "directory_protections",
] as const;
type Kind = (typeof kinds)[number];

/** What KeyHelp says instead of a number where there is no limit. */
const unlimited = -1;

const megabytes = (bytes: number) => Number.round(bytes / 1024 ** 2, 2);

/** A limit as KeyHelp writes it. */
export const limitOf = (most: number): number | null => (most === unlimited ? null : most);
export const megabytesOf = (most: number): number | null => (most === unlimited ? null : megabytes(most));

export const readingOf = ({ max, value }: typeof Reading.Type) => ({ used: value, limit: limitOf(max) });
export const sizeOf = ({ max, value }: typeof Reading.Type) => ({ used: megabytes(value), limit: megabytesOf(max) });

const { bodyJsonUnsafe, delete: del, get, post, put } = HttpClientRequest;

/** A path of the API, with the names in it as they are. */
export const at = (texts: TemplateStringsArray, ...names: ReadonlyArray<string | number>): string =>
  Array.join(
    Array.map(texts, (text, index) => {
      const name = names[index];
      return name === undefined ? text : `${text}${encodeURIComponent(name)}`;
    }),
    "",
  );

const known = (answer: Http.Answer) =>
  answer.status === 404 ? Failure.refused("KeyHelp does not know what was asked for.") : Effect.succeed(answer);

export const connect = (http: Http.Http["Service"], server: Panel.Reached) => {
  const { base, client } = Panel.endpoint(http, server);

  /** Sends a request, and gives back an answer of success or of something that is not there. */
  const send = Effect.fn("KeyHelp.send")(function* (request: HttpClientRequest.HttpClientRequest) {
    const answer: Http.Answer = yield* Http.exchange(
      client,
      request.pipe(
        HttpClientRequest.prependUrl(`${base}/api/v2`),
        HttpClientRequest.setHeader("X-API-Key", Redacted.value(server.secret)),
        HttpClientRequest.acceptJson,
      ),
    );
    if (Http.isSuccess(answer) || answer.status === 404) return answer;
    const failure = yield* Effect.option(Http.json(Mistake)(answer));
    const detail = Option.match(failure, {
      onNone: () => `KeyHelp answered with status ${answer.status}.`,
      onSome: ({ message }) => message,
    });
    // It answers so for some seconds whenever it has its web server read the domains anew.
    return yield* answer.status === 429 || answer.status >= 500 ? Failure.unreachable(detail) : Failure.refused(detail);
  });

  const read = <A>(path: string, data: Schema.Codec<A, unknown>) =>
    send(get(path)).pipe(Effect.flatMap(known), Effect.flatMap(Http.json(data)));

  /** What is at a path, if there is anything. */
  const find = <A>(path: string, data: Schema.Codec<A, unknown>) =>
    Effect.flatMap(send(get(path)), (answer) =>
      answer.status === 404 ? Effect.succeedNone : Effect.asSome(Http.json(data)(answer)),
    );

  const add = (path: string, values: Readonly<Record<string, unknown>>) =>
    send(post(path).pipe(bodyJsonUnsafe(values))).pipe(Effect.flatMap(known), Effect.asVoid);
  const change = (path: string, values: Readonly<Record<string, unknown>>) =>
    send(put(path).pipe(bodyJsonUnsafe(values))).pipe(Effect.flatMap(known), Effect.asVoid);
  /** Deletes what is at a path. What is not there is deleted. */
  const remove = (path: string) => Effect.asVoid(send(del(path)));

  const clientOf = (username: string) => read(at`/clients/name/${username}`, Client);
  const statsOf = (username: string) => read(at`/clients/name/${username}/stats`, Stats);

  /**
   * The client, as long as the hosting plan has room for more of something. KeyHelp does not say that it looks at that
   * itself when it is asked with an API key.
   */
  const withRoom = Effect.fn("KeyHelp.withRoom")(function* (username: string, kind: keyof Stats, more = 1) {
    const [found, { [kind]: now }] = yield* Effect.all([clientOf(username), statsOf(username)], {
      concurrency: "unbounded",
    });
    const most = limitOf(now.max);
    return most === null || now.value + more <= most
      ? found
      : yield* Failure.refused("The hosting plan does not allow more of these.");
  });

  /** What a client has of one kind. */
  const held = <A>(username: string, kind: Kind, item: Schema.Codec<A, unknown>) => {
    const Held = Schema.Struct({ [kind]: Schema.Array(item) });
    const urlParams = Record.fromEntries(Array.map(kinds, (one) => [one, `${one === kind}`] as const));
    return Effect.flatMap(
      send(get(at`/clients/name/${username}/resources`, { urlParams })).pipe(
        Effect.flatMap(known),
        Effect.flatMap(Http.json(Held)),
      ),
      (all) => Option.match(Record.get(all, kind), { onNone: () => Failure.undocumented, onSome: Effect.succeed }),
    );
  };

  return { add, change, clientOf, find, held, read, remove, statsOf, withRoom };
};
export type Connection = ReturnType<typeof connect>;
