/**
 * The texts of the languages that plugins bring, as browsers load them. Each language has an address that changes with
 * its texts, so that browsers keep them for as long as they like.
 */
import { Array, Context, Effect, Layer, String, Struct } from "effect";
import { Digest } from "effect/crypto";
import { Hex } from "effect/encoding";
import { HttpRouter, HttpServerResponse } from "effect/http";

import { type CatalogPlace, isOwn, type Language } from "#domain/Language";

import type { LanguageModule } from "../modules/Language.ts";
import * as CatalogFiles from "../plugins/CatalogFiles.ts";
import { Registry } from "../plugins/Registry.ts";
import { Assets } from "./Assets.ts";

/** What a page loads for its texts. */
interface Place extends CatalogPlace {
  /** All the scripts behind it, so that a browser need not find out about one after the other. */
  readonly scripts: ReadonlyArray<CatalogPlace["path"]>;
}

interface Served {
  /** Where the texts of a side are, or nothing if they come with the pages or are not there. */
  readonly placeOf: (language: Language, side: CatalogFiles.Side) => Effect.Effect<Place | null>;
  readonly scripts: Effect.Effect<ReadonlyMap<string, string>>;
}

/** What there is of them. Without it all languages are those of wsctl. */
export const Catalogs = Context.Reference<Served>("wsctl/server/http/Catalogs", {
  defaultValue: () => ({ placeOf: () => Effect.succeed(null), scripts: Effect.succeed(new Map()) }),
});

/** Reads them, now that it is known where the scripts of wsctl are that they import. */
const read = Effect.gen(function* () {
  const { language: modules } = yield* Registry;
  const { catalog: helper } = yield* Assets;
  const digest = yield* Digest.Digest;
  const scripts = new Map<string, string>();
  const places = new Map<string, Place>();
  const serve = Effect.fnUntraced(function* (
    { name, nature: { lacks, language } }: LanguageModule,
    folder: string,
    side: CatalogFiles.Side,
  ) {
    if (helper === null) return;
    const { all, entry } = yield* CatalogFiles.scriptsOf(folder, side);
    const served = Array.map([...all], ([path, script]) => [path, CatalogFiles.importingFrom(script, helper)] as const);
    const whole = new TextEncoder().encode(Array.join(Array.flatten(served), "\n"));
    const version = Hex.encode(yield* digest.digest(Digest.sha256, whole));
    const below = `/languages/${name}/${String.slice(0, 16)(version)}/` as const;
    for (const [path, script] of served) scripts.set(`${below}${path}`, script);
    places.set(`${side} ${language}`, {
      path: `${below}${entry}`,
      isWhole: !Array.some(lacks, String.startsWith(`${side}.`)),
      scripts: Array.map(served, ([path]) => `${below}${path}` as const),
    });
  });
  for (const module of modules.values()) {
    if (module.folder === null) continue;
    yield* serve(module, module.folder, "customer");
    if (module.nature.catalog.staff !== null) yield* serve(module, module.folder, "staff");
  }
  return { places, scripts };
}).pipe(Effect.orDie);

/** They are read once somebody reads one of these languages. Most installations have nobody who does. */
export const layer = Layer.effect(
  Catalogs,
  Effect.gen(function* () {
    const context = yield* Effect.context<Effect.Services<typeof read>>();
    const once = yield* Effect.cached(Effect.provideContext(read, context));
    return {
      placeOf: (language, side) =>
        isOwn(language)
          ? Effect.succeed(null)
          : Effect.map(once, ({ places }) => places.get(`${side} ${language}`) ?? null),
      scripts: Effect.map(once, Struct.get("scripts")),
    } satisfies Served;
  }),
);

export const files = HttpRouter.add("GET", "/languages/*", ({ url }) =>
  Effect.gen(function* () {
    const script = (yield* (yield* Catalogs).scripts).get(url);
    return script === undefined
      ? HttpServerResponse.empty({ status: 404 })
      : HttpServerResponse.text(script, {
          contentType: "text/javascript; charset=utf-8",
          headers: { "cache-control": "public, max-age=31536000, immutable" },
        });
  }),
);
