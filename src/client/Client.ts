/**
 * Calls wsctl from other programs. It has every call of the contract with its
 * types, sends again what did not arrive without anything being done twice,
 * and solves the puzzle where wsctl wants to be sure that nobody floods it.
 */
import {
  Array,
  type Brand,
  Context,
  Effect,
  Function,
  Option,
  Predicate,
  Record,
  type Redacted,
  Schedule,
  Schema,
  String,
} from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { FetchHttpClient, HttpClient, HttpClientError, HttpClientRequest, type HttpClientResponse } from "effect/http";
import { HttpApi, HttpApiClient, type HttpApiEndpoint, type HttpApiGroup, type HttpApiSchema } from "effect/http-api";

import { proving, work } from "#components/Proving";
import { Api } from "#domain/api/Api";
import type { GroupsOf } from "#domain/api/Side";

type Groups = GroupsOf<typeof Api>;

type Multipart = Brand.Brand<HttpApiSchema.MultipartTypeId> | Brand.Brand<HttpApiSchema.MultipartStreamTypeId>;

/** What is sent, of which everything can be left out that has a usual value. A form with files stays one. */
type Leaving<Payload> = Payload extends Schema.Constraint & { readonly "~type.make.in": infer Input }
  ? Omit<Payload, "Type"> & {
      readonly Type:
        | Extract<Payload["Type"], Multipart>
        | ([Exclude<Payload["Type"], Multipart>] extends [never] ? never : Exclude<Input, Multipart>);
    }
  : Payload;

type Call<Endpoint extends HttpApiEndpoint.ConstraintRequest> = Omit<Endpoint, "~Payload"> & {
  readonly "~Payload": Leaving<Endpoint["~Payload"]>;
} extends infer Asked extends HttpApiEndpoint.ConstraintRequest
  ? HttpApiClient.Client.Method<Asked, never, never>
  : never;

type Calls<Endpoints> = {
  readonly [Name in keyof Endpoints]: Endpoints[Name] extends HttpApiEndpoint.ConstraintRequest
    ? Call<Endpoints[Name]>
    : never;
};

/** Every call, by its group and its name, as the reference has them. */
export type Client = { readonly [Group in Groups as HttpApiGroup.Identifier<Group>]: Calls<Group["endpoints"]> };

/** Where wsctl is, and as whom to call it. */
export interface Options {
  /** What `WSCTL_URL` says there. */
  readonly url: string | URL;
  /** The key of an administrator, for all that is for staff. */
  readonly key?: Redacted.Redacted | undefined;
  /**
   * A key that a customer has made for their account, for all that customers do there. With neither, only what is open to
   * everybody can be called.
   */
  readonly accountKey?: Redacted.Redacted | undefined;
}

/** What the caller itself knows a call by, if it does. */
const OwnKey = Context.Reference<string | null>("wsctl/client/OwnKey", { defaultValue: () => null });

/**
 * Has wsctl do a call once, however often a program makes it with this key,
 * even if the program was stopped in between. The number of an order in your
 * shop is a good key for the invoice that belongs to it. A call without a key
 * of yours gets a new one.
 */
export const once = (key: string) => Effect.provideService(OwnKey, key);

/** The version of what the caller has read and is about to change, if it says so. */
const Basis = Context.Reference<string | null>("wsctl/client/Basis", { defaultValue: () => null });

/**
 * Has a call change something only if that is still as the program has read it, and fail with `Outdated` otherwise. It takes the
 * answer with which that was read. A call gives it beside the value with `responseMode: "decoded-and-response"`.
 */
export const unlessChangedSince = ({ headers }: HttpClientResponse.HttpClientResponse) =>
  // An answer without a version is none that could be compared. The empty one is that of nothing.
  Effect.provideService(Basis, headers["etag"] ?? '""');

const repeatable = "idempotency-key";

const replacing = ["PUT", "PATCH", "DELETE"];

/** Shows each key to the part of wsctl that knows it, and has each change done once, and on what it is based on. */
const showing = ({ accountKey, key: staffKey }: Pick<Options, "accountKey" | "key">, newKey: Effect.Effect<string>) =>
  HttpClient.mapRequestEffect((request) =>
    Effect.gen(function* () {
      const key = String.startsWith("/api/staff/")(request.url) ? staffKey : accountKey;
      if (key === undefined) return request;
      const known = HttpClientRequest.bearerToken(request, key);
      const basis = Array.contains(replacing, request.method) ? yield* Basis : null;
      if (request.method !== "POST" && basis === null) return known;
      const id = (yield* OwnKey) ?? (yield* newKey);
      return HttpClientRequest.setHeaders(known, {
        [repeatable]: id,
        // Sent again, it would meet its own change. The key says that it is the same one.
        ...(basis === null ? {} : { "if-match": basis }),
      });
    }),
  );

const isRepeatable = ({ headers, method }: HttpClientRequest.HttpClientRequest): boolean =>
  method !== "POST" || headers[repeatable] !== undefined;

/** Whoever has to wait for longer than a minute learns that, and decides for themselves. */
const patience = {
  times: 4,
  schedule: Schedule.exponential("250 millis").pipe(
    Schedule.jittered,
    Schedule.while(HttpClient.retryAfterAtMost("1 minute")),
  ),
};

/** Sends again what got no answer, or none but that it goes later, if it can be done twice. */
const patiently = (client: HttpClient.HttpClient): HttpClient.HttpClient => {
  const patient = HttpClient.retryTransient(client, patience);
  return HttpClient.transform(client, (sent, request) => (isRepeatable(request) ? patient.execute(request) : sent));
};

/**
 * Whether it may be wsctl that has answered. It never answers with a page, and says in JSON what it does not do. Whoever stands
 * in front of it and says that it is away for a moment is no other address.
 */
const isFromWsctl = ({ headers, status }: HttpClientResponse.HttpClientResponse): boolean => {
  const type = headers["content-type"] ?? "";
  return (
    status >= 500 || (status < 300 ? !String.startsWith("text/html")(type) : /^application\/(?:\S+\+)?json/.test(type))
  );
};

/** Says so where another program than wsctl has answered, as the address is the first thing that goes wrong. */
const onlyFrom = (url: string) =>
  HttpClient.filterOrFail(isFromWsctl, (response) => {
    const description = `No wsctl answers at ${url}. The address has to be what WSCTL_URL says there, with its path.`;
    const reason = new HttpClientError.StatusCodeError({ request: response.request, response, description });
    return new HttpClientError.HttpClientError({ reason });
  });

/** wsctl gives its own puzzles to programs. Those of other services are for people. */
const solving = (digest: Digest.Digest["Service"]) =>
  proving((puzzle) => (puzzle._tag === "Work" ? Effect.asSome(work(digest)(puzzle)) : Effect.succeedNone));

type Body = Schema.Codec<unknown>;

/** What calls take as JSON, by their group and their name. */
const bodies = (): ReadonlyMap<string, Body> => {
  const found = new Map<string, Body>();
  HttpApi.reflect(Api, {
    onGroup: Function.constVoid,
    onEndpoint: ({ endpoint, group }) => {
      const schemas = endpoint.payload.get("application/json")?.schemas ?? [];
      if (Array.isReadonlyArrayNonEmpty(schemas)) {
        found.set(`${group.identifier}.${endpoint.identifier}`, Schema.make<Body>(Schema.Union(schemas).ast));
      }
    },
  });
  return found;
};

/** Puts usual values where something was left out. What does not fit stays as it is, as the call says best what is wrong. */
const filled = (body: Body | undefined, payload: unknown): Effect.Effect<unknown> =>
  body === undefined || payload instanceof FormData
    ? Effect.succeed(payload)
    : Effect.orElseSucceed(body.makeEffect(payload), () => payload);

/* oxlint-disable effecttsgo/any-unknown-in-error-context -- Each call has types of its own, which its caller sees and this does not. */
/**
 * A group of calls that take what may be left out. Each stands in what goes wrong with its name and with the line of the program
 * that has made it: what does not fit is found before anything is sent, and nothing else would say which call it was meant for.
 */
const callsOf = (group: object, name: string, known: ReadonlyMap<string, Body>): object =>
  new Proxy(group, {
    get: (target, key) => {
      const member: unknown = Reflect.get(target, key);
      if (!Predicate.isFunction(member)) return member;
      const whole = `${name}.${globalThis.String(key)}`;
      const send = (request: unknown): Effect.Effect<unknown, unknown, unknown> => {
        const sent: unknown = Reflect.apply(member, undefined, [request]);
        return Effect.isEffect(sent) ? sent : Effect.succeed(sent);
      };
      return (request: unknown) => {
        const { stack = "" } = new Error("Called");
        const sending = Predicate.hasProperty(request, "payload")
          ? Effect.flatMap(filled(known.get(whole), request.payload), (payload) => send({ ...request, payload }))
          : send(request);
        return Effect.withSpan(sending, `wsctl.${whole}`, {
          // The first two lines are what this error says and where it was made.
          captureStackTrace: () => String.split("\n")(stack)[2],
        });
      };
    },
  });

/* oxlint-enable effecttsgo/any-unknown-in-error-context */

/** The calls as this client has them, which take less than those that they lead to. */
function lenient(calls: HttpApiClient.ForApi<typeof Api>): Client;
function lenient(calls: object): object {
  const known = bodies();
  return Record.map({ ...calls }, (group: unknown, name) =>
    Predicate.isObject(group) ? callsOf(group, name, known) : group,
  );
}

type Called<G extends string, E extends string> = Extract<
  HttpApiEndpoint.WithIdentifier<HttpApiGroup.EndpointsWithIdentifier<Groups, G>, E>,
  HttpApiEndpoint.ConstraintRequest
>;
/** What a call takes beside files. */
type InputOf<G extends string, E extends string> = Extract<
  Leaving<Called<G, E>["~Payload"]>["Type"],
  { readonly input: unknown }
>["input"];

const Input = Schema.Struct({ input: Schema.Unknown });

/**
 * The payload of a call that takes files, with some. Without files, such a call takes `{ input }` as any other. It is
 * `yield* Client.form("staffTickets", "openFor", { input, files })`, where `input` has the type that the call wants.
 */
export const form = <G extends string, E extends string>(
  group: G,
  call: E,
  { files, input }: { readonly input: InputOf<G, E>; readonly files: ReadonlyArray<File> },
): Effect.Effect<FormData, Schema.SchemaError> =>
  Effect.gen(function* () {
    const body = bodies().get(`${group}.${call}`);
    const { input: json } = yield* filled(body, { input }).pipe(
      Effect.flatMap(Schema.encodeUnknownEffect(body ?? Schema.Unknown)),
      Effect.flatMap(Schema.decodeUnknownEffect(Input)),
    );
    const data = new FormData();
    data.append("input", yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(json));
    Array.forEach(files, (file) => {
      data.append("files", file);
    });
    return data;
  });

/** A part of a list, which says where the next one begins, or that it is the last. */
interface Part<Entry, Place> {
  readonly entries: ReadonlyArray<Entry>;
  readonly next: Place | null;
}

/**
 * Reads a part of a list for `Stream.paginate`: its entries, and what the query for the next part has besides, if there is one.
 *
 * **Example** (A list to its end)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 * import { Effect, Stream } from "effect";
 *
 * import * as Client from "#client/Client";
 *
 * // Two parts of a list, as a call answers with them.
 * const ask = ({ before }: { readonly before?: string }) =>
 *   Effect.succeed(
 *     before === undefined ? { entries: ["INV-3", "INV-2"], next: "INV-2" } : { entries: ["INV-1"], next: null },
 *   );
 *
 * const all = Stream.paginate({}, (from: { readonly before?: string }) => Effect.map(ask(from), Client.part));
 *
 * deepStrictEqual(Effect.runSync(Stream.runCollect(all)), ["INV-3", "INV-2", "INV-1"]);
 * ```
 */
export const part = <Entry, Place>({
  entries,
  next,
}: Part<Entry, Place>): readonly [ReadonlyArray<Entry>, Option.Option<{ readonly before: Place }>] => [
  entries,
  Option.map(Option.fromNullOr(next), (before) => ({ before })),
];

/** A client that sends with `fetch`. */
export const make = ({ url, ...keys }: Options): Effect.Effect<Client> =>
  Effect.gen(function* () {
    const { uuidV4 } = yield* SecureRandom.SecureRandom;
    const client = (yield* HttpClient.HttpClient).pipe(patiently, onlyFrom(`${url}`), solving(yield* Digest.Digest));
    const calls = yield* HttpApiClient.makeWith(Api, {
      httpClient: showing(keys, uuidV4())(client).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl(`${url}`))),
    });
    return lenient(calls);
  }).pipe(Effect.provide([FetchHttpClient.layer, Digest.layerWebCrypto, SecureRandom.layerWebCrypto]));
