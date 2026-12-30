/**
 * Objects in a bucket of a service that speaks the API of Amazon S3: what AWS
 * documents for PutObject, GetObject, DeleteObject, ListObjectsV2 and uploads
 * in several parts, and nothing else, so that other services understand it too.
 *
 * @see https://docs.aws.amazon.com/AmazonS3/latest/API/API_Operations_Amazon_Simple_Storage_Service.html
 */
import { Failure, FileStore, Http, Setting, Xml } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Option, pipe, Ref, Result, Schema, Stream, String } from "effect";
import { Digest, type Mac } from "effect/crypto";
import type { Xml as Document } from "effect/encoding";
import { HttpClientRequest } from "effect/http";

import { emptyPayload, encoded, queryOf, sign } from "./Signature.ts";

const settings = Schema.Struct({
  /** Such as `https://s3.eu-central-1.amazonaws.com`. */
  endpoint: Setting.Address,
  region: Setting.Line,
  bucket: Setting.Line.check(
    Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]{2,254}$/u, { expected: "the name of a bucket" }),
  ),
  /** What the names of its objects begin with, so that a bucket can hold other things beside them. */
  prefix: Setting.OptionalLine,
  /** Whether the bucket is named in the path of an address and not in its host, as many services other than AWS want. */
  pathStyle: Setting.Flag,
  accessKey: Setting.Line,
  secretKey: Setting.Secret,
});
type Bucket = typeof settings.Type;

/** S3 wants at least 5 MiB in each part but the last. More would only take more memory. */
export const partSize = 8 * 1024 * 1024;

type Method = "DELETE" | "GET" | "POST" | "PUT";
type Query = ReadonlyArray<readonly [string, string]>;

const Told = Schema.Struct({ Code: Schema.String, Message: Schema.optionalKey(Schema.String) });

/** Says what the service said, in its own words, which hold no secret. */
const failed = (answer: Http.Answer) =>
  Xml.elementsAt(["Error"], answer.text).pipe(
    Effect.map(Array.head),
    Effect.flatMap(Effect.fromOption),
    Effect.flatMap((error) => Schema.decodeUnknownEffect(Told)(Xml.contentOf(error))),
    Effect.matchEffect({
      onFailure: () => Http.unreadable("XML")(answer),
      onSuccess: ({ Code, Message }) => {
        const detail = Message === undefined ? Code : `${Code}: ${Message}`;
        return answer.status >= 500 || answer.status === 429 ? Failure.unreachable(detail) : Failure.refused(detail);
      },
    }),
  );

const senseless = () =>
  Failure.unreachable("The store did not answer as S3 does. Check its address and the name of the bucket.");

/** The root of an answer in XML. */
const rootOf = (name: string, { text }: Http.Answer) =>
  Effect.flatMap(Xml.elementsAt([name], text), (found) => Effect.fromOption(Array.head(found)));

const Started = Schema.Struct({ UploadId: Schema.String });

const Page = Schema.Struct({
  IsTruncated: Schema.Literals(["true", "false"]),
  NextContinuationToken: Schema.optionalKey(Schema.String),
});

const Entry = Schema.Struct({
  Key: Schema.String,
  LastModified: Schema.DateTimeUtcFromString,
  Size: Schema.FiniteFromString,
});

/** How far an object has been written. A part waits until the next one is there, as the last one may be the only one. */
interface Writing {
  readonly held: Option.Option<Uint8Array>;
  readonly sent: ReadonlyArray<Document.Element>;
  readonly size: number;
}

const utf8 = (text: string) => new TextEncoder().encode(text);

const withoutEnd = String.replace(/\/+$/u, "");

const open = Effect.fnUntraced(function* (bucket: Bucket) {
  const { verifying: client } = yield* Http.Http;
  const crypto = yield* Effect.context<Digest.Digest | Mac.Mac>();
  const { endpoint } = bucket;
  const base = withoutEnd(endpoint.pathname);
  const host = bucket.pathStyle ? endpoint.host : `${bucket.bucket}.${endpoint.host}`;
  const root = bucket.pathStyle ? `${base}/${encoded(bucket.bucket)}` : base;

  /** What lies below a prefix, which is empty or ends with a slash. */
  const below = (prefix: string): FileStore.Place => {
    const pathOf = (name: string) =>
      `${root}/${pipe(`${prefix}${name}`, String.split("/"), Array.map(encoded), Array.join("/"))}`;

    const requestOf = (method: Method, path: string, query: Query, body?: Uint8Array) =>
      Effect.gen(function* () {
        const digest = yield* Digest.Digest;
        const payload = body === undefined ? emptyPayload : yield* digest.digestHex(Digest.sha256, body);
        const headers = yield* sign(bucket, bucket.region, yield* DateTime.now, {
          method,
          host,
          path,
          query,
          headers: {},
          payload,
        });
        const search = Array.isReadonlyArrayNonEmpty(query) ? `?${queryOf(query)}` : "";
        const request = HttpClientRequest.setHeaders(
          HttpClientRequest.make(method)(`${endpoint.protocol}//${host}${path}${search}`),
          headers,
        );
        return body === undefined
          ? request
          : HttpClientRequest.bodyUint8Array(request, body, "application/octet-stream");
      }).pipe(Effect.provideContext(crypto));

    /** Asks for something whose answer is short. */
    const ask = (method: Method, path: string, query: Query, body?: Uint8Array) =>
      requestOf(method, path, query, body).pipe(
        Effect.flatMap((request) => Http.exchange(client, request)),
        Effect.filterOrElse(Http.isSuccess, failed),
      );

    const begin = (path: string) =>
      Effect.flatMap(ask("POST", path, [["uploads", ""]]), (answer) =>
        rootOf("InitiateMultipartUploadResult", answer).pipe(
          Effect.flatMap((started) => Schema.decodeUnknownEffect(Started)(Xml.contentOf(started))),
          Effect.map(({ UploadId }) => UploadId),
          Effect.catch(senseless),
        ),
      );

    const send = (path: string, uploadId: string, number: number, bytes: Uint8Array) =>
      ask(
        "PUT",
        path,
        [
          ["partNumber", `${number}`],
          ["uploadId", uploadId],
        ],
        bytes,
      ).pipe(
        Effect.flatMap(({ headers }) =>
          Option.match(Option.fromNullishOr(headers["etag"]), {
            onNone: senseless,
            onSome: (tag) =>
              Effect.succeed(Xml.element("Part", Xml.element("PartNumber", `${number}`), Xml.element("ETag", tag))),
          }),
        ),
      );

    const complete = (path: string, uploadId: string, sent: ReadonlyArray<Document.Element>) =>
      // A document of its own making is always well-formed.
      Effect.orDie(Xml.write(Xml.element("CompleteMultipartUpload", ...sent))).pipe(
        Effect.flatMap((document) => ask("POST", path, [["uploadId", uploadId]], utf8(document))),
        // The service may fail after it has begun to answer, and then says so in an answer of success.
        Effect.flatMap((finished) =>
          Effect.matchEffect(rootOf("Error", finished), {
            onSuccess: () => failed(finished),
            onFailure: () => Effect.void,
          }),
        ),
      );

    const put: FileStore.Place["write"] = (name, content) =>
      Effect.gen(function* () {
        const path = pathOf(name);
        const upload = yield* Ref.make(Option.none<string>());
        const begun = Effect.flatMap(
          Ref.get(upload),
          Option.match({
            onSome: Effect.succeed,
            onNone: () => Effect.tap(begin(path), (uploadId) => Ref.set(upload, Option.some(uploadId))),
          }),
        );
        const flushed = ({ held, sent }: Writing) =>
          Option.match(held, {
            onNone: () => Effect.succeed(sent),
            onSome: (bytes) =>
              begun.pipe(
                Effect.flatMap((uploadId) => send(path, uploadId, sent.length + 1, bytes)),
                Effect.map((part) => [...sent, part]),
              ),
          });
        const writing = Effect.gen(function* () {
          const last = yield* Stream.runFoldEffect(
            FileStore.inParts(content, partSize),
            (): Writing => ({ held: Option.none(), sent: [], size: 0 }),
            (before, bytes) =>
              Effect.map(flushed(before), (sent) => ({
                held: Option.some(bytes),
                sent,
                size: before.size + bytes.length,
              })),
          );
          const uploadId = yield* Ref.get(upload);
          if (Option.isNone(uploadId)) {
            yield* ask(
              "PUT",
              path,
              [],
              Option.getOrElse(last.held, () => new Uint8Array()),
            );
          } else {
            yield* complete(path, uploadId.value, yield* flushed(last));
          }
          return last.size;
        });
        return yield* writing.pipe(
          Effect.onError(() =>
            Effect.flatMap(Ref.get(upload), (uploadId) =>
              Option.match(uploadId, {
                onNone: () => Effect.void,
                // Parts that stay take room in the bucket, but there is nothing else to do if this fails as well.
                onSome: (id) => Effect.ignore(ask("DELETE", path, [["uploadId", id]])),
              }),
            ),
          ),
        );
      });

    const page = (token: Option.Option<string>) =>
      ask("GET", root === "" ? "/" : root, [
        ["list-type", "2"],
        ["prefix", prefix],
        ...Option.toArray(Option.map(token, (next): readonly [string, string] => ["continuation-token", next])),
      ]).pipe(
        Effect.flatMap((answer) =>
          Effect.gen(function* () {
            const result = yield* rootOf("ListBucketResult", answer);
            const { IsTruncated, NextContinuationToken } = yield* Schema.decodeUnknownEffect(Page)(
              Xml.contentOf(result),
            );
            const entries = yield* Schema.decodeUnknownEffect(Schema.Array(Entry))(
              Array.map(
                Array.filter(Xml.elementsIn(result), ({ name }) => name === "Contents"),
                Xml.contentOf,
              ),
            );
            const listed = Array.flatMap(entries, ({ Key, LastModified, Size }): ReadonlyArray<FileStore.Listed> => {
              const name = String.slice(prefix.length)(Key);
              // What lies deeper belongs to something else.
              return String.startsWith(prefix)(Key) && !String.includes("/")(name)
                ? [{ name, size: Size, modified: LastModified }]
                : [];
            });
            const next = IsTruncated === "true" ? Option.fromUndefinedOr(NextContinuationToken) : Option.none<string>();
            return [listed, Option.map(next, Option.some)] as const;
          }).pipe(Effect.catch(senseless)),
        ),
      );

    const list = Stream.paginate(Option.none<string>(), page);
    return {
      title: `The bucket ${bucket.bucket} at ${endpoint.host}`,
      look: Stream.runDrain(Stream.take(list, 1)),
      write: put,
      read: (name) =>
        requestOf("GET", pathOf(name), []).pipe(
          Effect.flatMap((request) => Http.opened(client, request)),
          Effect.flatMap((answer) =>
            Result.isSuccess(answer) ? Effect.succeed(answer.success) : failed(answer.failure),
          ),
          Stream.unwrap,
        ),
      remove: (name) => Effect.asVoid(ask("DELETE", pathOf(name), [])),
      list,
      rights: { write: "s3:PutObject", read: "s3:GetObject", list: "s3:ListBucket", remove: "s3:DeleteObject" },
    };
  };

  const start = bucket.prefix === "" ? "" : `${withoutEnd(bucket.prefix)}/`;
  return { ...below(start), folder: (name) => below(`${start}${name}/`) } satisfies FileStore.FileStore;
});

export const s3 = FileStore.make({ settings, where: ["bucket", "prefix"], open });
