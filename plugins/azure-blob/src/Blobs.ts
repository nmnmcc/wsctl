/**
 * Blobs in a container of an account of Azure Storage: Put Block, Put Block List, Get Blob, Delete Blob and List Blobs,
 * each signed with the key of the account.
 *
 * @see https://learn.microsoft.com/en-us/rest/api/storageservices/blob-service-rest-api
 * @see https://learn.microsoft.com/en-us/rest/api/storageservices/authorize-with-shared-key
 */
import { Failure, FileStore, Http, Setting, Xml } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Option, Order, pipe, Redacted, Result, Schema, Stream, String } from "effect";
import { Mac } from "effect/crypto";
import { Base64 } from "effect/encoding";
import { HttpClientRequest } from "effect/http";

const settings = Schema.Struct({
  /** Such as `https://example.blob.core.windows.net`. Azure has others in China and for governments. */
  endpoint: Setting.Address,
  account: Setting.Line,
  key: Setting.Secret,
  container: Setting.Line.check(
    Schema.isPattern(/^[a-z0-9](?:-?[a-z0-9]){2,62}$/u, { expected: "the name of a container" }),
  ),
  /** What the names of its blobs begin with, so that a container can hold other things beside them. */
  prefix: Setting.OptionalLine,
});
type Container = typeof settings.Type;

type Method = "DELETE" | "GET" | "PUT";
type Query = ReadonlyArray<readonly [string, string]>;

/** The version of the API that this was written after. */
const version = "2021-12-02";

/** Each block is held in the memory until it is sent. */
const blockSize = 8 * 1024 * 1024;

const utf8 = (text: string) => new TextEncoder().encode(text);

/** The IDs of the blocks of a blob are of one length. */
const blockId = (index: number) => Base64.encode(utf8(String.padStart(8, "0")(`${index}`)));

/** What every body is said to be. What a file is, only wsctl knows. */
const bodyType = "application/octet-stream";

/** What is signed of a request. Of the headers of HTTP that the service asks for, only those of a body are ever sent. */
const toSign = (
  account: string,
  {
    headers,
    length,
    method,
    path,
    query,
  }: Record<"method" | "path", string> & {
    readonly length: number;
    readonly query: Query;
    readonly headers: Query;
  },
) =>
  Array.join(
    [
      method,
      "",
      "",
      length === 0 ? "" : `${length}`,
      "",
      length === 0 ? "" : bodyType,
      ...Array.replicate("", 6),
      ...Array.map(headers, ([name, value]) => `${name}:${value}`),
      `/${account}${path}`,
      ...Array.map(
        Array.sort(
          query,
          Order.mapInput(Order.String, ([name]: Query[number]) => name),
        ),
        ([name, value]) => `${name}:${value}`,
      ),
    ],
    "\n",
  );

const Told = Schema.Struct({ Code: Schema.String, Message: Schema.optionalKey(Schema.String) });

/** Says what the service said, but for the lines that name the request and the time. */
const failed = (answer: Http.Answer) =>
  Xml.elementsAt(["Error"], answer.text).pipe(
    Effect.map(Array.head),
    Effect.flatMap(Effect.fromOption),
    Effect.flatMap((error) => Schema.decodeUnknownEffect(Told)(Xml.contentOf(error))),
    Effect.matchEffect({
      onFailure: () => Http.unreadable("XML")(answer),
      onSuccess: ({ Code, Message = "" }) => {
        const [said] = String.split(Message, "\n");
        const detail = said === "" ? Code : `${Code}: ${said}`;
        return answer.status >= 500 || answer.status === 429 ? Failure.unreachable(detail) : Failure.refused(detail);
      },
    }),
  );

const senseless = () =>
  Failure.unreachable(
    "The service did not answer as Azure Storage does. Check its address and the name of the container.",
  );

const Entry = Schema.Struct({
  Name: Schema.String,
  Properties: Schema.Struct({
    "Last-Modified": Schema.DateTimeUtcFromHttpDate,
    "Content-Length": Schema.FiniteFromString,
  }),
});

const withoutEnd = String.replace(/\/+$/u, "");

const open = Effect.fnUntraced(function* ({ account, container, endpoint, key, prefix: chosen }: Container) {
  const { verifying: client } = yield* Http.Http;
  const mac = yield* Mac.Mac;
  const secret = yield* Result.match(Base64.decode(Redacted.value(key)), {
    onFailure: () => Failure.refused("The key of the account is not in Base64."),
    onSuccess: Effect.succeed,
  });
  const signing = yield* Effect.orDie(Mac.key(Mac.hmacSha256, secret));
  const root = `${withoutEnd(endpoint.pathname)}/${container}`;

  const requestOf = Effect.fnUntraced(function* (method: Method, path: string, query: Query, body?: Uint8Array) {
    // In the order in which they are signed.
    const headers = [
      ["x-ms-date", DateTime.toDateUtc(yield* DateTime.now).toUTCString()],
      ["x-ms-version", version],
    ] as const;
    const signed = toSign(account, { method, path, query, headers, length: body?.length ?? 0 });
    const signature = Base64.encode(yield* Effect.orDie(mac.sign(signing, utf8(signed))));
    const asked = HttpClientRequest.make(method)(`${endpoint.origin}${path}`).pipe(
      HttpClientRequest.setUrlParams(query),
      HttpClientRequest.setHeaders([...headers, ["authorization", `SharedKey ${account}:${signature}`]]),
    );
    return body === undefined ? asked : HttpClientRequest.bodyUint8Array(asked, body, bodyType);
  });

  /** Asks for something whose answer is short. */
  const ask = (method: Method, path: string, query: Query, body?: Uint8Array) =>
    requestOf(method, path, query, body).pipe(
      Effect.flatMap((request) => Http.exchange(client, request)),
      Effect.filterOrElse(Http.isSuccess, failed),
    );

  /** What lies below a prefix, which is empty or ends with a slash. */
  const below = (prefix: string): FileStore.Place => {
    const pathOf = (name: string) =>
      `${root}/${pipe(`${prefix}${name}`, String.split("/"), Array.map(encodeURIComponent), Array.join("/"))}`;

    const page = (marker: Option.Option<string>) =>
      ask("GET", root, [
        ["restype", "container"],
        ["comp", "list"],
        // What lies deeper belongs to something else.
        ["delimiter", "/"],
        ["prefix", prefix],
        ...Option.toArray(Option.map(marker, (next): Query[number] => ["marker", next])),
      ]).pipe(
        Effect.flatMap(({ text }) =>
          Effect.gen(function* () {
            const [found, [marked]] = yield* Effect.all([
              Xml.elementsAt(["EnumerationResults", "Blobs", "Blob"], text),
              Xml.elementsAt(["EnumerationResults", "NextMarker"], text),
            ]);
            const next = marked === undefined ? yield* Effect.fail("none") : Xml.contentOf(marked);
            const entries = yield* Schema.decodeUnknownEffect(Schema.Array(Entry))(Array.map(found, Xml.contentOf));
            const listed = Array.map(entries, ({ Name, Properties }): FileStore.Listed => ({
              name: String.slice(prefix.length)(Name),
              size: Properties["Content-Length"],
              modified: Properties["Last-Modified"],
            }));
            return [
              listed,
              typeof next === "string" && next !== "" ? Option.some(Option.some(next)) : Option.none(),
            ] as const;
          }).pipe(Effect.catch(senseless)),
        ),
      );
    const list = Stream.paginate(Option.none<string>(), page);

    return {
      title: `The container ${container} at ${endpoint.host}`,
      look: Stream.runDrain(Stream.take(list, 1)),
      // A blob is there once its blocks are named, all at once. Those that nobody names, the service forgets after a week.
      write: Effect.fnUntraced(function* (name, content) {
        const path = pathOf(name);
        const blocks = yield* FileStore.inParts(content, blockSize).pipe(
          Stream.zipWithIndex,
          Stream.mapEffect(([bytes, index]) => {
            const id = blockId(index);
            return Effect.as(
              ask(
                "PUT",
                path,
                [
                  ["comp", "block"],
                  ["blockid", id],
                ],
                bytes,
              ),
              { id, size: bytes.length },
            );
          }),
          Stream.runCollect,
        );
        const named = Xml.element("BlockList", ...Array.map(blocks, ({ id }) => Xml.element("Uncommitted", id)));
        // A document of its own making is always well-formed.
        yield* ask("PUT", path, [["comp", "blocklist"]], utf8(yield* Effect.orDie(Xml.write(named))));
        return Array.reduce(blocks, 0, (sum, { size }) => sum + size);
      }),
      read: (name) =>
        requestOf("GET", pathOf(name), []).pipe(
          Effect.flatMap((request) => Http.opened(client, request)),
          Effect.flatMap((answer) =>
            Result.isSuccess(answer) ? Effect.succeed(answer.success) : failed(answer.failure),
          ),
          Stream.unwrap,
        ),
      remove: (name) =>
        requestOf("DELETE", pathOf(name), []).pipe(
          Effect.flatMap((request) => Http.exchange(client, request)),
          Effect.filterOrElse((answer) => Http.isSuccess(answer) || answer.status === 404, failed),
          Effect.asVoid,
        ),
      list,
    };
  };

  const start = chosen === "" ? "" : `${withoutEnd(chosen)}/`;
  return { ...below(start), folder: (name) => below(`${start}${name}/`) } satisfies FileStore.FileStore;
});

export const azureBlob = FileStore.make({ settings, where: ["container", "prefix"], open });
