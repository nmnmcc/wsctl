/** The site as a directory of files. Any host can serve them, below any path. */
import { Array, Effect, Fiber, FileSystem, HashSet, Path, Schema } from "effect";

import * as Demo from "#demo/Demo";
import { contract, sideOf } from "#server/http/Contract";
import { sheetOf, usual } from "#style/Colors";

import * as Colours from "./Colours.ts";
import * as Comparison from "./Comparison.ts";
import { guides } from "./Guides.ts";
import { indices } from "./Indices.ts";
import { landings, missingPage } from "./Landing.ts";
import { check } from "./Links.ts";
import { manual } from "./Manual.ts";
import { modules, tryOut } from "./Modules.ts";
import { site } from "./Project.ts";
import * as Reference from "./Reference.ts";
import { rules } from "./Rules.ts";
import { index } from "./Search.ts";
import { fileOf, missing, render, type Sheet } from "./Sheet.ts";
import { classesOf, style } from "./Style.ts";

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

/** Tells search engines what there is. */
const sitemap = (sheets: ReadonlyArray<Sheet>): string =>
  Array.join(
    [
      `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
      ...Array.map(
        Array.filter(sheets, ({ path }) => path !== missing),
        ({ path }) => `<url><loc>${new URL(path, site).href}</loc></url>`,
      ),
      `</urlset>`,
    ],
    "",
  );

/** Everything but the demo. */
export const pages = Effect.fn("Website.pages")(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const write = Effect.fnUntraced(function* (name: string, content: string) {
    const file = path.join(directory, name);
    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(file, content);
  });
  const results = yield* Comparison.latest;
  /** What is said of the API, for people and for programs. */
  const described = Effect.gen(function* () {
    const rulesOf = yield* rules;
    const whole = yield* contract(
      { url: "https://my.example.com", description: "Yours, as WSCTL_URL names it" },
      rulesOf,
    );
    yield* write("docs/api/openapi.json", yield* encode(whole));
    yield* write("docs/api/openapi/staff.json", yield* encode(sideOf("staff", whole)));
    yield* write("docs/api/openapi/customers.json", yield* encode(sideOf("customers", whole)));
    return yield* Reference.reference(rulesOf);
  });
  // Another process reads the source, which takes longer than all else together. So the rest is made beside it.
  const [source, written, reference] = yield* Effect.all([modules, guides, described], { concurrency: "unbounded" });
  const trial = yield* Effect.forkChild(tryOut(source.examples));
  const own = [...written, ...reference, ...source.pages];
  const sheets = [
    ...(yield* landings(yield* Comparison.race(results))),
    missingPage,
    ...manual([...own, ...indices(own)], yield* Colours.paint, {
      ...Comparison.views<never>(results),
      ...Reference.views<never>(),
    }),
  ];

  // All pages together take gigabytes, so each is written before the next one is made, and only its classes are kept.
  const classes = yield* Effect.forEach(
    sheets,
    Effect.fnUntraced(function* (sheet) {
      const html = yield* render(sheet);
      yield* write(fileOf(sheet.path), html);
      return classesOf(html);
    }),
  );
  yield* style(directory, HashSet.fromIterable(Array.flatMap(classes, Array.fromIterable)));
  yield* write("colors.css", sheetOf(usual));
  yield* write("sitemap.xml", sitemap(sheets));
  yield* index(directory, own);
  yield* Fiber.join(trial);
});

export const make = Effect.fn("Website.make")(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.remove(directory, { recursive: true, force: true });
  yield* Effect.all([pages(directory), Demo.make(path.join(directory, "demo"))], {
    concurrency: "unbounded",
    discard: true,
  });
  yield* check(directory);
});
