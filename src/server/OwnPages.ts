/** The pages that the operator writes: what staff do with them, and what of them readers see where. */
import { eq, sql } from "drizzle-orm";
import { Array, Context, Effect, Equal, Option, Result, Stream, Struct } from "effect";

import { CustomerRoute } from "#customer/routes";
import type { Activity } from "#domain/Activity";
import { NotFound } from "#domain/Errors";
import type { OwnPageId, PageVersionId, ProductGroupId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import {
  keepsVersions,
  languagesIn,
  type NewPage,
  type OwnPageEntry,
  type OwnPageRecord,
  type OwnPageView,
  PageBlock,
  PageBlockView,
  type PageChoices,
  type PagePlace,
  type PagePlacement,
  type PageTexts,
  PageUse,
} from "#domain/OwnPages";
import { noSearchTexts } from "#domain/SearchTexts";
import type { Slug } from "#domain/Text";
import type { Found, Translated } from "#domain/Translated";

import { actingAdmin } from "./Actor.ts";
import { freeSlug } from "./Catalog.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import { asked, audit, first, known, Office, officeWording } from "./Operation.ts";
import { admission, type Reader, reading } from "./Readers.ts";

const { ownPages, pageVersions } = tables;

/** Writes into the log what was done to a page, by its title in the operator's own language. */
const log = Effect.fnUntraced(function* (title: Translated, done: (name: string) => Activity) {
  const { translate } = yield* officeWording;
  yield* audit(done(translate(title)));
});

const textsOf = (row: PageTexts): PageTexts => Struct.pick(row, ["title", "blocks", "searchTexts"]);

const textColumns = { title: true, blocks: true, searchTexts: true } as const;
const newestFirst = { number: "desc" } as const;

const stateOf = ({ isShown }: Pick<typeof ownPages.$inferSelect, "isShown">) => (isShown ? "published" : "draft");

/**
 * Whether readers of a page can open one of its versions. What it said before it became the terms of service or the page
 * about privacy was written for others, so that is not among them.
 */
const isOpen = (
  { isShown, use }: Pick<typeof ownPages.$inferSelect, "isShown" | "use">,
  { isKept }: Pick<typeof pageVersions.$inferSelect, "isKept">,
  { isAccepted, isNewest }: { readonly isAccepted: boolean; readonly isNewest: boolean },
): boolean => isAccepted || (isShown && (isNewest || (isKept && keepsVersions(use))));

/** Whether the draft says something else than what was published last. */
const differs = (draft: PageTexts, newest: PageTexts | undefined): boolean =>
  newest === undefined || !Equal.equals(textsOf(draft), textsOf(newest));

/** What of a page somebody reads, apart from what wsctl fills in at the moment. */
type Words = Pick<PageTexts, "blocks" | "title">;
type Chosen = (text: Translated) => Found;

const wordsFor = ({ blocks, title }: Words, textOf: Chosen) => [
  textOf(title),
  ...Array.map(blocks, (block) => (block._tag === "Text" ? textOf(block.text) : block)),
];

/** Whether two versions are the same to somebody, as they have read both in their language. */
const saysSame = (one: Words, other: Words, textOf: Chosen): boolean =>
  Equal.equals(wordsFor(one, textOf), wordsFor(other, textOf));

/** The languages in which a page says something else than it did before. */
const changedIn = Effect.fnUntraced(function* (texts: Words, before: Words | undefined) {
  const languages = languagesIn(texts);
  if (before === undefined) return languages;
  return yield* Effect.filter(languages, (language) =>
    Effect.map(reading(language), (textOf) => !saysSame(texts, before, textOf)),
  );
});

/** The versions that somebody tells apart in their language, out of all with the newest first. */
const toldApart = <Version extends Words>(versions: ReadonlyArray<Version>, textOf: Chosen): ReadonlyArray<Version> =>
  Array.filter(versions, (version, index) => {
    const before = versions[index + 1];
    return before === undefined || !saysSame(version, before, textOf);
  });

/** Every page, those that are linked everywhere first. */
export const list = Effect.gen(function* () {
  const { read } = yield* Database;
  const found = yield* read.query.ownPages.findMany({
    orderBy: { id: "asc" },
    with: { versions: { columns: { ...textColumns, publishedAt: true }, orderBy: newestFirst, limit: 1 } },
  });
  return Array.map(found, ({ versions: [newest], ...page }): OwnPageEntry => ({
    ...Struct.pick(page, ["id", "slug", "use", "title"]),
    state: stateOf(page),
    isChanged: differs(page, newest),
    publishedAt: newest?.publishedAt ?? null,
  }));
}).pipe(Effect.withSpan("OwnPages.list"));

export const view = Effect.fn("OwnPages.view")(function* (id: OwnPageId) {
  const { read } = yield* Database;
  const { versions, ...page } = yield* asked(
    read.query.ownPages.findFirst({
      where: { id },
      with: {
        versions: {
          orderBy: newestFirst,
          with: { admin: { columns: { id: true, name: true } } },
          extras: {
            acceptances: ({ id: version }) =>
              sql<number>`(select count(*)::int from ${tables.acceptances} where ${tables.acceptances.pageVersionId} = ${version})`,
          },
        },
      },
    }),
  );
  return {
    ...Struct.pick(page, ["id", "slug", "use", "savedAt"]),
    state: stateOf(page),
    draft: textsOf(page),
    isChanged: differs(page, versions[0]),
    changedIn: yield* changedIn(page, versions[0]),
    versions: yield* Effect.forEach(versions, ({ admin, ...version }, index) =>
      Effect.map(changedIn(version, versions[index + 1]), (languages) => ({
        ...Struct.pick(version, ["number", "publishedAt", "acceptances"]),
        author: admin,
        changedIn: languages,
        isOpen: isOpen(page, version, { isAccepted: version.acceptances > 0, isNewest: index === 0 }),
      })),
    ),
  } satisfies OwnPageRecord;
});

/** What a page can show besides texts, in the order of the store and of the departments. */
export const choices = Effect.gen(function* () {
  const { read } = yield* Database;
  const named = { columns: { id: true, name: true }, orderBy: { position: "asc", id: "asc" } } as const;
  return {
    groups: yield* read.query.productGroups.findMany(named),
    departments: yield* read.query.departments.findMany(named),
  } satisfies PageChoices;
}).pipe(Effect.withSpan("OwnPages.choices"));

/** Begins a page, which nobody but staff sees before it is published. */
export const add = Effect.fn("OwnPages.add")(function* ({ title, use }: NewPage) {
  const writer = yield* Writer;
  const { translate } = yield* officeWording;
  const { now: savedAt } = yield* Office;
  const slug = yield* freeSlug(ownPages, translate(title));
  const { id } = yield* known(
    first(
      writer
        .insert(ownPages)
        .values({ slug, use, title, blocks: [], searchTexts: noSearchTexts, savedAt })
        .returning({ id: ownPages.id }),
    ),
  );
  yield* log(title, (name) => ({ _tag: "PageAdded", pageId: id, name }));
  return id;
});

const change = Effect.fnUntraced(function* (
  id: OwnPageId,
  values: Partial<typeof ownPages.$inferInsert>,
  done: (name: string) => Activity,
) {
  const writer = yield* Writer;
  const { title } = yield* asked(
    first(writer.update(ownPages).set(values).where(eq(ownPages.id, id)).returning({ title: ownPages.title })),
  );
  yield* log(title, done);
});

const saved = (name: string): Activity => ({ _tag: "RecordSaved", record: "ownPage", name });
const published =
  (pageId: OwnPageId, number: number) =>
  (name: string): Activity => ({ _tag: "PagePublished", pageId, name, number });

/** A page that nobody else changes meanwhile, with what was published of it last. */
const locked = Effect.fnUntraced(function* (id: OwnPageId) {
  const writer = yield* Writer;
  const page = yield* asked(first(writer.select().from(ownPages).where(eq(ownPages.id, id)).for("update")));
  const newest = yield* writer.query.pageVersions.findFirst({ where: { pageId: id }, orderBy: newestFirst });
  return { page, newest };
});

/**
 * Adds a version to a page, unless the last one says the same and can be read for as long as what it is for asks. Says
 * which of them is read from now on.
 */
const release = Effect.fnUntraced(function* (
  { id, use }: Pick<typeof ownPages.$inferSelect, "id" | "use">,
  texts: PageTexts,
  newest: typeof pageVersions.$inferSelect | undefined,
) {
  const isKept = keepsVersions(use);
  if (newest !== undefined && !differs(texts, newest) && (newest.isKept || !isKept)) return newest.number;
  const writer = yield* Writer;
  const { now: publishedAt } = yield* Office;
  const number = (newest?.number ?? 0) + 1;
  yield* writer.insert(pageVersions).values({
    ...textsOf(texts),
    pageId: id,
    number,
    publishedAt,
    adminId: yield* actingAdmin,
    isKept,
  });
  return number;
});

/** For whom a page is. What somebody has to accept or may want to know before, everyone can read. */
const readersOf = PageUse.match({
  Ordinary: ({ readers }) => readers,
  Terms: () => "everyone" as const,
  Privacy: () => "everyone" as const,
});

/**
 * Changes where a page is and for whom, which holds at once. What a page is for does not say that everyone reads it from
 * now on, so whatever was written for customers alone waits for somebody to publish it as the terms or about privacy.
 */
export const place = Effect.fn("OwnPages.place")(function* (id: OwnPageId, { slug, use }: PagePlacement) {
  const { newest, page } = yield* locked(id);
  const isShown = page.isShown && !(keepsVersions(use) && readersOf(page.use) !== "everyone");
  yield* change(id, { slug, use, isShown }, saved);
  if (!isShown || newest === undefined) return;
  // What everyone reads already is from now on what it has become, and is kept as that.
  const number = yield* release({ id, use }, newest, newest);
  if (number !== newest.number) yield* log(newest.title, published(id, number));
});

/** Keeps what is written of a page. Readers see it once it is published. */
export const write = Effect.fn("OwnPages.write")(function* (id: OwnPageId, texts: PageTexts) {
  const { now: savedAt } = yield* Office;
  yield* change(id, { ...texts, savedAt }, saved);
});

/**
 * Has readers see what is written of a page, as a version of its own if it is something else than the last one. A page that
 * says nothing yet is not published, as a version stays for good if everyone may want to know what it has said.
 */
export const publish = Effect.fn("OwnPages.publish")(function* (id: OwnPageId) {
  const { newest, page } = yield* locked(id);
  if (Array.isReadonlyArrayEmpty(page.blocks)) return yield* refuse("page_empty");
  const number = yield* release(page, page, newest);
  return yield* change(id, { isShown: true }, published(id, number));
});

/** Takes a page away from readers. What was accepted of it as terms of service can still be read by its version. */
export const withdraw = Effect.fn("OwnPages.withdraw")(function* (id: OwnPageId) {
  yield* change(id, { isShown: false }, (name) => ({ _tag: "PageWithdrawn", pageId: id, name }));
});

/** Deletes a page, unless somebody has accepted it. */
export const remove = Effect.fn("OwnPages.remove")(function* (id: OwnPageId) {
  const writer = yield* Writer;
  const { title } = yield* asked(
    first(writer.delete(ownPages).where(eq(ownPages.id, id)).returning({ title: ownPages.title })),
  );
  yield* log(title, (name) => ({ _tag: "RecordDeleted", record: "ownPage", name }));
});

/** The parts of a page for a reader. One whose products are gone is not there. */
const shownBlocks = Effect.fnUntraced(function* (
  blocks: ReadonlyArray<PageBlock>,
  textOf: (text: Translated) => Found,
) {
  const { read } = yield* Database;
  const ids = Array.flatMap(blocks, (block) => ("groupId" in block ? [block.groupId] : []));
  const groups = Array.isReadonlyArrayEmpty(ids)
    ? []
    : yield* read.query.productGroups.findMany({ columns: { id: true, slug: true }, where: { id: { in: ids } } });
  const inGroup = (groupId: ProductGroupId, shown: (group: Slug) => PageBlockView): ReadonlyArray<PageBlockView> =>
    Array.flatMap(groups, ({ id, slug }) => (id === groupId ? [shown(slug)] : []));
  const { cases } = PageBlockView;
  return Array.flatMap(blocks, (block): ReadonlyArray<PageBlockView> =>
    PageBlock.match(block, {
      Text: ({ text }) => [cases.Text.make({ text: textOf(text) })],
      Products: ({ groupId }) => inGroup(groupId, (group) => cases.Products.make({ group })),
      Comparison: ({ groupId }) => inGroup(groupId, (group) => cases.Comparison.make({ group })),
      Domains: () => [cases.Domains.make({})],
      Status: () => [cases.Status.make({})],
      Contact: ({ departmentId }) => [cases.Contact.make({ departmentId })],
    }),
  );
});

const asRead = Effect.fnUntraced(function* (texts: PageTexts, reader: Reader) {
  const textOf = yield* reading(reader.language);
  const { description, title } = texts.searchTexts;
  return {
    title: textOf(texts.title),
    blocks: yield* shownBlocks(texts.blocks, textOf),
    searchTexts: { title: textOf(title).text || null, description: textOf(description).text || null },
  };
});

/** The page whose draft somebody of the staff looks at, which is as readers will find it. */
export const Drafted = Context.Reference<OwnPageId | null>("wsctl/server/OwnPages/Drafted", {
  defaultValue: () => null,
});

/** What was published of a page as the terms of service or as the one about privacy, the newest first. */
const keptOf = Effect.fnUntraced(function* (pageId: OwnPageId) {
  const { read } = yield* Database;
  return yield* read.query.pageVersions.findMany({
    columns: { number: true, publishedAt: true, title: true, blocks: true },
    where: { pageId, isKept: true },
    orderBy: newestFirst,
  });
});

/**
 * A page as a reader finds it: what was published last, or a certain version of it. The terms of service and the page about
 * privacy can be read as they were, and so can everything that somebody has accepted, whatever became of the page.
 */
export const shown = Effect.fn("OwnPages.shown")(function* (slug: Slug, reader: Reader, wanted?: number) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const page = yield* asked(
    read.query.ownPages.findFirst({
      where: { slug },
      with: {
        versions: { columns: { id: true, number: true, publishedAt: true, isKept: true }, orderBy: newestFirst },
      },
    }),
  );
  const [newest] = page.versions;
  if ((yield* Drafted) === page.id) {
    return {
      ...(yield* asRead(page, reader)),
      slug,
      version: (newest?.number ?? 0) + 1,
      publishedAt: now,
      versions: [],
    } satisfies OwnPageView;
  }
  const version = yield* asked(
    Effect.succeed(
      wanted === undefined
        ? newest
        : Option.getOrUndefined(Array.findFirst(page.versions, ({ number }) => number === wanted)),
    ),
  );
  const accepted =
    wanted === undefined
      ? undefined
      : yield* read.query.acceptances.findFirst({ columns: { id: true }, where: { pageVersionId: version.id } });
  if (accepted === undefined) {
    if (!isOpen(page, version, { isAccepted: false, isNewest: version.id === newest?.id }))
      return yield* new NotFound();
    yield* Effect.fromResult(admission(readersOf(page.use), reader));
  }
  const texts = yield* asked(read.query.pageVersions.findFirst({ columns: textColumns, where: { id: version.id } }));
  const versions =
    keepsVersions(page.use) && page.isShown ? toldApart(yield* keptOf(page.id), yield* reading(reader.language)) : [];
  // One that said nothing new to this reader is to them still the one before it.
  const since = Option.getOrElse(
    Array.findFirst(versions, ({ number }) => number <= version.number),
    () => version,
  );
  return {
    ...(yield* asRead(texts, reader)),
    slug,
    version: since.number,
    publishedAt: since.publishedAt,
    versions: Array.map(versions, Struct.pick(["number", "publishedAt"])),
  } satisfies OwnPageView;
});

const pathOf = (slug: Slug) => CustomerRoute.OwnPage.href({ params: { slug } });

/** What pages link to everywhere: the pages that a reader sees, by what each is for, with the title of what it says now. */
const inUse = Effect.fnUntraced(function* (reader: Reader) {
  const { read } = yield* Database;
  const textOf = yield* reading(reader.language);
  const pages = yield* read.query.ownPages.findMany({
    columns: { id: true, slug: true, use: true },
    where: { isShown: true },
    orderBy: { id: "asc" },
    with: { versions: { columns: { title: true, publishedAt: true }, orderBy: newestFirst, limit: 1 } },
  });
  return Array.flatMap(pages, ({ id, slug, use, versions }) =>
    Result.isFailure(admission(readersOf(use), reader))
      ? []
      : Array.map(versions, ({ publishedAt, title }) => ({
          id,
          path: pathOf(slug),
          use,
          label: textOf(title),
          publishedAt,
        })),
  );
});

export interface PageLink {
  readonly label: Found;
  readonly path: string;
}

/** What somebody agrees to: the version since which the terms say what they do in the language that they read them in. */
interface Agreed {
  readonly version: PageVersionId;
  readonly language: Language;
}

/** The pages that stand around every page for a reader. */
export interface Linked extends Readonly<Record<PagePlace, ReadonlyArray<PageLink>>> {
  readonly terms: (PageLink & Agreed) | null;
  readonly privacy: PageLink | null;
}

/** What was published last of a page as the terms of service, or before a certain version. */
const lastKept = Effect.fnUntraced(function* (pageId: OwnPageId, before?: number) {
  const { read } = yield* Database;
  return yield* read.query.pageVersions.findFirst({
    columns: { id: true, number: true, title: true, blocks: true },
    where: { pageId, isKept: true, ...(before === undefined ? {} : { number: { lt: before } }) },
    orderBy: newestFirst,
  });
});

/** What a reader agrees to with the terms as they are now. They are read version by version, as most say something new. */
const agreed = Effect.fnUntraced(function* (pageId: OwnPageId, reader: Reader) {
  const newest = yield* known(lastKept(pageId));
  // Where nothing is in their language, they read all of it in that of the title.
  const language = Array.contains(languagesIn(newest), reader.language)
    ? reader.language
    : (yield* reading(reader.language))(newest.title).language;
  const textOf = yield* reading(language);
  const since = yield* Stream.paginate(newest, (version) =>
    Effect.map(lastKept(pageId, version.number), (before) => [
      [version.id],
      before !== undefined && saysSame(version, before, textOf) ? Option.some(before) : Option.none(),
    ]),
  ).pipe(Stream.runLast);
  return { version: Option.getOrElse(since, () => newest.id), language } satisfies Agreed;
});

export const linked = Effect.fn("OwnPages.linked")(function* (reader: Reader) {
  const pages = yield* inUse(reader);
  const placed = (where: PagePlace) =>
    Array.filter(pages, ({ use }) => use._tag === "Ordinary" && Array.contains(use.places, where));
  const only = (tag: PageUse["_tag"]) => Option.getOrNull(Array.findFirst(pages, ({ use }) => use._tag === tag));
  const terms = only("Terms");
  return {
    menu: placed("menu"),
    footer: placed("footer"),
    terms: terms === null ? null : { ...terms, ...(yield* agreed(terms.id, reader)) },
    privacy: only("Privacy"),
  } satisfies Linked;
});

/** The pages that everyone can read, for search engines. */
export const listed = Effect.gen(function* () {
  const { settings } = yield* Office;
  return yield* inUse({ language: settings.language, customer: null });
});
