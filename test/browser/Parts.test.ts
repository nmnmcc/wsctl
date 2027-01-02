/**
 * Every list of the API gives as many entries as are asked for, and goes on where a part of it has ended. What a program can
 * change has a version that stays the same until it is changed.
 */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Equal, Function, Option, pipe, Schema, SchemaAST, Stream, String, Struct } from "effect";
import { HttpApi } from "effect/http-api";
import type { BrowserContext } from "playwright-core";

import * as Client from "#client/Client";
import { lena } from "#demo/Sample";
import { Api } from "#domain/api/Api";
import { proofHeader } from "#domain/Captcha";
import { readAt } from "#server/http/Unchanged";

import { Installation } from "./installation.ts";
import { asked, browsers, signIn, visitor } from "./person.ts";
import { answerTo, at, Office, services } from "./walk.ts";

/** The addresses of all lists that come in parts, and of all that is compared before it is changed. */
const lists = Array.empty<string>();
const compared = new Set<string>();
HttpApi.reflect(Api, {
  onGroup: Function.constVoid,
  onEndpoint: ({ endpoint }) => {
    Option.map(readAt(endpoint), (path) => compared.add(path));
    const { method, path, query } = endpoint;
    const filters = query !== undefined && SchemaAST.isObjects(query.ast) ? query.ast.propertySignatures : [];
    if (method === "GET" && Array.some(filters, ({ name }) => name === "before")) lists.push(path);
  },
});

const Part = Schema.Struct({
  entries: Schema.Array(Schema.Json),
  next: Schema.NullOr(Schema.Union([Schema.String, Schema.Int])),
});
const Named = Schema.Struct({ id: Schema.String });
const Entries = Schema.Array(Schema.Json);
/** What a list has, whether or not it comes in parts. */
const entriesIn = (list: Schema.Json) =>
  Option.orElse(Schema.decodeUnknownOption(Entries)(list), () =>
    Option.map(Schema.decodeUnknownOption(Schema.Struct({ entries: Entries }))(list), Struct.get("entries")),
  );

const answered = <S extends Schema.ConstraintDecoder<unknown>>(by: BrowserContext, address: string, schema: S) =>
  Effect.gen(function* () {
    const answer = yield* answerTo(by, at(address));
    return answer.ok()
      ? Schema.decodeUnknownOption(schema)(yield* asked(() => answer.json()))
      : Option.none<S["Type"]>();
  });

/** Where a list is. One about something, such as a customer, is about the first of those. */
const placeOf = Effect.fnUntraced(function* (by: BrowserContext, path: string) {
  const [owners, ...rest] = String.split("/:id")(path);
  if (Array.isReadonlyArrayEmpty(rest)) return Option.some(path);
  const found = yield* answered(by, owners ?? "", Schema.Json);
  return pipe(
    Option.flatMap(found, entriesIn),
    Option.flatMap(Array.head),
    Option.flatMap(Schema.decodeUnknownOption(Named)),
    Option.map(({ id }) => `${owners}/${id}${Array.join(rest, "")}`),
  );
});

/** Both sides of the installation, and who asks for an address. */
const callers = Effect.gen(function* () {
  const { url } = yield* Installation;
  const customer = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
  yield* signIn(customer, url, "customer", lena);
  const staff = yield* Office;
  return (path: string) => (String.startsWith("/api/staff/")(path) ? staff : customer);
});

/** As many entries as are compared. */
const several = 3;

/** Which entry it is. What it says may change while a list is read, as what the daily work has done so far does. */
const nameOf = (entry: Schema.Json) =>
  Option.match(Schema.decodeUnknownOption(Named)(entry), { onNone: () => entry, onSome: Struct.get("id") });

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The lists of the API", (it) => {
  it.effect(
    "are as long as a program asks, and leave nothing out between two parts",
    () =>
      Effect.gen(function* () {
        const callerOf = yield* callers;
        const read = yield* Effect.forEach(lists, (path) =>
          Effect.gen(function* () {
            const by = callerOf(path);
            const address = yield* Effect.flatMap(placeOf(by, path), Effect.fromOption);
            const part = (query: string) =>
              Effect.flatMap(answered(by, `${address}?${query}`, Part), Effect.fromOption);
            const whole = Array.map((yield* part(`limit=${several}`)).entries, nameOf);
            const walked = yield* Stream.paginate({}, ({ before }: { readonly before?: string | number }) =>
              Effect.map(
                part(`limit=1${before === undefined ? "" : `&before=${encodeURIComponent(before)}`}`),
                Client.part,
              ),
            ).pipe(
              Stream.map(nameOf),
              // What has come since then stands before the first of them.
              Stream.dropWhile((name) => !Equal.equals(name, whole[0])),
              Stream.take(several),
              Stream.runCollect,
              Effect.option,
            );
            return { path, whole, walked: Option.getOrNull(walked) };
          }).pipe(Effect.option),
        );
        // A list of what the sample has not cannot be asked for.
        const seen = Array.getSomes(read);
        assert.deepStrictEqual(
          Array.map(
            Array.filter(seen, ({ walked, whole }) => whole.length > several || !Equal.equals(walked, whole)),
            Struct.get("path"),
          ),
          [],
        );
        const long = Array.filter(seen, ({ whole }) => whole.length > 1);
        assert.isAbove(long.length, lists.length / 3, "the sample has too little to tell");
      }).pipe(Effect.scoped),
    240_000,
  );

  it.effect(
    "have a version that is the same as long as nothing changes",
    () =>
      Effect.gen(function* () {
        const callerOf = yield* callers;
        const versions = yield* Effect.forEach(compared, (path) =>
          Effect.gen(function* () {
            const by = callerOf(path);
            const address = yield* Effect.flatMap(placeOf(by, path), Effect.fromOption);
            // An answer that is kept comes again as it was. This header has it made anew.
            const version = (attempt: string) =>
              Effect.map(answerTo(by, at(address), { headers: { [proofHeader]: attempt } }), (answer) =>
                answer.ok() ? (answer.headers()["etag"] ?? "none") : null,
              );
            const first = yield* Effect.flatMap(version("1"), Effect.fromNullishOr);
            return { path, isStable: first !== "none" && first === (yield* version("2")) };
          }).pipe(Effect.option),
        );
        const seen = Array.getSomes(versions);
        assert.deepStrictEqual(
          Array.map(
            Array.filter(seen, ({ isStable }) => !isStable),
            Struct.get("path"),
          ),
          [],
        );
        assert.isAbove(seen.length, compared.size / 2, "the sample has too little to tell");
      }).pipe(Effect.scoped),
    240_000,
  );
});
