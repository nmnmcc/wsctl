/** What readers find in the help: its categories, with their articles and the files that can be downloaded there. */
import { Array, Effect, Function, Result, String } from "effect";

import { isBefore } from "#domain/CalendarDate";
import type { DownloadAccess, NewDownload } from "#domain/Downloads";
import { type ArticleId, CategoryId, type DownloadId, type ProductId } from "#domain/Ids";
import type { ImportFault } from "#domain/Imports";
import type { Readers } from "#domain/Vocabulary";

import * as Articles from "../Articles.ts";
import { cleanName, type StoredFile } from "../Attachments.ts";
import { freeSlug } from "../Catalog.ts";
import * as Categories from "../Categories.ts";
import { Database } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import * as Downloads from "../Downloads.ts";
import { Office } from "../Operation.ts";
import type { FileOf, Wanted } from "./Enclosures.ts";
import type { Before } from "./Ground.ts";
import {
  all,
  both,
  type Candidate,
  candidates,
  type Coming,
  every,
  finder,
  judging,
  pass,
  type Passed,
  put,
  unless,
} from "./Passing.ts";
import type { Tables } from "./Reading.ts";
import type { Goods } from "./Wares.ts";

/** A category as it comes. The one around it is here already, or comes as well. */
interface Section {
  readonly name: string;
  readonly readers: Readers;
  readonly within: { readonly foreignId: string; readonly id: CategoryId | null } | null;
}

/** Writes what comes, one after the other, as each can need what came before it. */
const inTurn =
  <A, Id, E, R>(write: (value: A, written: ReadonlyMap<string, Id>) => Effect.Effect<Id, E, R>) =>
  (coming: ReadonlyArray<Coming<A>>) =>
    Effect.reduce(
      coming,
      (): ReadonlyMap<string, Id> => new Map(),
      (written, { id, value }) => Effect.map(write(value, written), (here) => new Map([...written, [id, here]])),
    );

/** What the category is called in the file that is around this one. */
const around = ({ row }: Candidate<"categories">): string => String.trim(row.cells["within"] ?? "");

const categories = Effect.fnUntraced(function* (files: Tables, before: Before) {
  const { settings } = yield* Office;
  const { read } = yield* Database;
  const here = new Set<string>(
    Array.map(yield* read.query.categories.findMany({ columns: { id: true } }), ({ id }) => id),
  );
  const ofHere = ({ recordId }: { readonly recordId: string }) =>
    here.has(recordId) ? CategoryId.make(recordId) : undefined;
  /** Judges those within others after these. Where each waits for another one, none of them is in any. */
  const settle = (waiting: ReadonlyArray<Candidate<"categories">>, done: Passed<Section>): Passed<Section> => {
    if (Array.isReadonlyArrayEmpty(waiting)) return done;
    const coming = new Set(Array.map(waiting, ({ id }) => id));
    const [ready, later] = Array.partition(waiting, (one) =>
      coming.has(around(one)) ? Result.fail(one) : Result.succeed(one),
    );
    const isCircle = Array.isReadonlyArrayEmpty(ready);
    const find = finder<Section, CategoryId | null>({ before }, "categories", done, Function.constNull, ofHere);
    const passed = pass("categories", isCircle ? waiting : ready, ({ name, readers = "everyone", within }, { row }) => {
      const { may } = judging("categories", row.line);
      const circle: ImportFault = { _tag: "Rule", rule: "categories_tree" };
      return Result.map(
        may("within", within, (foreignId) =>
          isCircle ? Result.fail(circle) : Result.map(find(foreignId), (id) => ({ foreignId, id })),
        ),
        (found) => ({ value: { name, readers, within: found }, remarks: [] }),
      );
    });
    return settle(isCircle ? [] : later, both(done, passed));
  };

  const given = yield* candidates({ before, same: new Map() }, "categories", files.categories, () => "");
  const passed = yield* put(
    settle(
      given,
      pass("categories", [], () => Result.fail([])),
    ),
    inTurn(({ name, readers, within }: Section, written: ReadonlyMap<string, CategoryId>) =>
      Categories.add({
        name: { [settings.language]: name },
        readers,
        parentId: within === null ? null : (within.id ?? written.get(within.foreignId) ?? null),
        position: 0,
      }),
    ),
  );
  return { ...passed, find: finder({ before }, "categories", passed, Function.identity<CategoryId>, ofHere) };
});
type Sections = Effect.Success<ReturnType<typeof categories>>;

const articles = Effect.fnUntraced(function* (files: Tables, before: Before, { find }: Sections) {
  const { settings } = yield* Office;
  const given = yield* candidates({ before, same: new Map() }, "articles", files.articles, () => "");
  return yield* put(
    pass(
      "articles",
      given,
      (
        { body, category, publishedAt = null, readers = "everyone", slug, title, useful = 0, useless = 0, views = 0 },
        { row },
      ) =>
        Result.map(judging("articles", row.line).must("category", find(category)), (categoryId) => ({
          value: {
            input: {
              categoryId,
              title: { [settings.language]: title },
              body: { [settings.language]: body },
              readers,
              publishedAt,
              position: 0,
              tags: [],
            },
            counts: { views, useful, useless },
            address: slug ?? title,
          },
          remarks: [],
        })),
    ),
    (coming) =>
      Effect.map(
        Effect.forEach(coming, ({ id, value: { address, counts, input } }) =>
          Effect.gen(function* () {
            const article = yield* Articles.add({ ...input, slug: yield* freeSlug(tables.articles, address) });
            if (counts.views + counts.useful + counts.useless > 0) yield* Articles.setCounts(article, counts);
            return [id, article] as const;
          }),
        ),
        (written): ReadonlyMap<string, ArticleId> => new Map(written),
      ),
  );
});

/** Who can have a file. Nobody can before staff have looked at it, if nothing is said of that. */
const accessOf = (readers: Readers, products: ReadonlyArray<ProductId>): DownloadAccess =>
  readers === "nobody"
    ? { _tag: "Nobody" }
    : Array.isReadonlyArrayNonEmpty(products)
      ? { _tag: "Owners", products: Array.dedupe(products) }
      : { _tag: readers === "everyone" ? "Everyone" : "Customers" };

/** A file as it comes, with what it is here if it came along. */
interface Offered {
  readonly input: NewDownload;
  readonly file: StoredFile | undefined;
  readonly wanted: Wanted | undefined;
}

const downloads = Effect.fnUntraced(function* (
  files: Tables,
  before: Before,
  { find }: Sections,
  goods: Goods,
  fileOf: FileOf,
) {
  const { settings, today } = yield* Office;
  const say = (text: string | undefined) => (text === undefined ? {} : { [settings.language]: text });
  const given = yield* candidates({ before, same: new Map() }, "downloads", files.downloads, () => "");
  const passed = pass("downloads", given, (record, { id, recordId, row }) => {
    const { must, problem } = judging("downloads", row.line);
    const { category, description, file, products = [], publishedOn = today, title, url, version = null } = record;
    const readers = record.readers ?? (Array.isReadonlyArrayEmpty(products) ? "nobody" : "customers");
    const wanted = file === undefined ? undefined : ({ purpose: "downloads", id, file } as const);
    return Result.map(
      all({
        categoryId: must("category", find(category)),
        place: wanted === undefined ? Result.succeed(null) : must("file", fileOf(wanted, recordId)),
        // It is in one place.
        isOne:
          (file === undefined) === (url === undefined)
            ? Result.fail([
                problem("file", { _tag: "Field", problem: { _tag: file === undefined ? "Missing" : "Unknown" } }),
              ])
            : Result.void,
        isOut: unless(isBefore(today, publishedOn), () =>
          problem("publishedOn", { _tag: "Rule", rule: "version_in_future" }),
        ),
        products: every(Array.map(products, (product) => must("products", goods.find(product)))),
      }),
      ({ categoryId, place, products: own }): { readonly value: Offered; readonly remarks: [] } => ({
        value: {
          input: {
            categoryId,
            title: say(title),
            body: say(description),
            access: accessOf(readers, own),
            position: 0,
            version: { number: version, publishedOn, notes: {}, isAnnounced: false, url: url ?? null },
          },
          file: place === null || file === undefined ? undefined : { ...place, name: cleanName(file) },
          wanted,
        },
        remarks: [],
      }),
    );
  });
  const done = yield* put(passed, (coming) =>
    Effect.map(
      Effect.forEach(coming, ({ id, value: { file, input } }) =>
        Effect.map(Downloads.add(input, file), (download) => [id, download] as const),
      ),
      (written): ReadonlyMap<string, DownloadId> => new Map(written),
    ),
  );
  return { ...done, wanted: Array.flatMap(passed.coming, ({ value: { wanted } }) => Array.fromNullishOr(wanted)) };
});

export const help = Effect.fn("Help.help")(function* (files: Tables, before: Before, goods: Goods, fileOf: FileOf) {
  const sections = yield* categories(files, before);
  const written = yield* articles(files, before, sections);
  const offered = yield* downloads(files, before, sections, goods, fileOf);
  return {
    entries: [...sections.entries, ...written.entries, ...offered.entries],
    origins: [
      ...Array.map(sections.origins, (origin) => ({ kind: "categories" as const, ...origin })),
      ...Array.map(written.origins, (origin) => ({ kind: "articles" as const, ...origin })),
      ...Array.map(offered.origins, (origin) => ({ kind: "downloads" as const, ...origin })),
    ],
    wanted: offered.wanted,
  };
});
