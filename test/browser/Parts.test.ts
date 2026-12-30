/** Every list of the API gives as many entries as are asked for, and goes on where a part of it has ended. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Equal, Function, Option, pipe, Schema, SchemaAST, Stream, String, Struct } from "effect";
import { HttpApi } from "effect/http-api";
import type { BrowserContext } from "playwright-core";

import * as Client from "#client/Client";
import { lena } from "#demo/Sample";
import { Api } from "#domain/api/Api";

import { Installation } from "./installation.ts";
import { asked, browsers, signIn, visitor } from "./person.ts";
import { at, Office, services } from "./walk.ts";

/** The addresses of all lists that come in parts. */
const lists = Array.empty<string>();
HttpApi.reflect(Api, {
  onGroup: Function.constVoid,
  onEndpoint: ({ endpoint: { method, path, query } }) => {
    const filters = query !== undefined && SchemaAST.isObjects(query.ast) ? query.ast.propertySignatures : [];
    if (method === "GET" && Array.some(filters, ({ name }) => name === "before")) lists.push(path);
  },
});

const Part = Schema.Struct({
  entries: Schema.Array(Schema.Json),
  next: Schema.NullOr(Schema.Union([Schema.String, Schema.Int])),
});
const Named = Schema.Struct({ id: Schema.String });

const answered = <S extends Schema.ConstraintDecoder<unknown>>(by: BrowserContext, address: string, schema: S) =>
  Effect.gen(function* () {
    const answer = yield* asked(() => by.request.get(at(address)));
    return answer.ok()
      ? Schema.decodeUnknownOption(schema)(yield* asked(() => answer.json()))
      : Option.none<S["Type"]>();
  });

/** Where a list is. One about something, such as a customer, is about the first of those. */
const placeOf = Effect.fnUntraced(function* (by: BrowserContext, path: string) {
  const [owners, ...rest] = String.split("/:id")(path);
  if (Array.isReadonlyArrayEmpty(rest)) return Option.some(path);
  const found = yield* answered(by, `${owners}?limit=1`, Part);
  return pipe(
    Option.flatMap(found, ({ entries }) => Array.head(entries)),
    Option.flatMap(Schema.decodeUnknownOption(Named)),
    Option.map(({ id }) => `${owners}/${id}${Array.join(rest, "")}`),
  );
});

/** As many entries as are compared. */
const several = 3;

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The lists of the API", (it) => {
  it.effect(
    "are as long as a program asks, and leave nothing out between two parts",
    () =>
      Effect.gen(function* () {
        const { url } = yield* Installation;
        const customer = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
        yield* signIn(customer, url, "customer", lena);
        const staff = yield* Office;
        const compared = yield* Effect.forEach(lists, (path) =>
          Effect.gen(function* () {
            const by = String.startsWith("/api/staff/")(path) ? staff : customer;
            const address = yield* Effect.flatMap(placeOf(by, path), Effect.fromOption);
            const part = (query: string) =>
              Effect.flatMap(answered(by, `${address}?${query}`, Part), Effect.fromOption);
            const whole = yield* part(`limit=${several}`);
            const walked = yield* Stream.paginate({}, ({ before }: { readonly before?: string | number }) =>
              Effect.map(
                part(`limit=1${before === undefined ? "" : `&before=${encodeURIComponent(before)}`}`),
                Client.part,
              ),
            ).pipe(Stream.take(several), Stream.runCollect, Effect.option);
            return { path, whole: whole.entries, walked: Option.getOrNull(walked) };
          }).pipe(Effect.option),
        );
        // A list of what the sample has not cannot be asked for.
        const seen = Array.getSomes(compared);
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
});
