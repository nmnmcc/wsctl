/** The pages that the operator writes: what staff do with them, and what of them readers see where. */
import { eq, sql } from "drizzle-orm";
import { Array, Context, Effect, Equal, Option, Result, Struct } from "effect";

import type { Activity } from "#domain/Activity";
import { NotFound } from "#domain/Errors";
import type { OwnPageId, PageVersionId, ProductGroupId } from "#domain/Ids";
import {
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
import { ownPage } from "./Site.ts";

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

/** What a page is for that everyone reads in each of its versions. */
const keepsVersions = ({ _tag }: PageUse): boolean => _tag !== "Ordinary";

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
    versions: Array.map(versions, ({ admin, ...version }, index) => ({
      ...Struct.pick(version, ["number", "publishedAt", "acceptances"]),
      author: admin,
      isOpen: isOpen(page, version, { isAccepted: version.acceptances > 0, isNewest: index === 0 }),
    })),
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
  return {
    ...(yield* asRead(texts, reader)),
    slug,
    version: version.number,
    publishedAt: version.publishedAt,
    versions:
      keepsVersions(page.use) && page.isShown
        ? Array.map(
            Array.filter(page.versions, ({ isKept }) => isKept),
            Struct.pick(["number", "publishedAt"]),
          )
        : [],
  } satisfies OwnPageView;
});

/** What pages link to everywhere: the pages that a reader sees, by what each is for, with the title of what it says now. */
const inUse = Effect.fnUntraced(function* (reader: Reader) {
  const { read } = yield* Database;
  const textOf = yield* reading(reader.language);
  const pages = yield* read.query.ownPages.findMany({
    columns: { slug: true, use: true },
    where: { isShown: true },
    orderBy: { id: "asc" },
    with: { versions: { columns: { id: true, title: true, publishedAt: true }, orderBy: newestFirst, limit: 1 } },
  });
  return Array.flatMap(pages, ({ slug, use, versions }) =>
    Result.isFailure(admission(readersOf(use), reader))
      ? []
      : Array.map(versions, ({ id, publishedAt, title }) => ({
          slug,
          use,
          version: id,
          label: textOf(title),
          publishedAt,
        })),
  );
});

export interface PageLink {
  readonly label: Found;
  readonly url: string;
}

/** The pages that stand around every page for a reader. */
export interface Linked extends Readonly<Record<PagePlace, ReadonlyArray<PageLink>>> {
  readonly terms: (PageLink & { readonly version: PageVersionId }) | null;
  readonly privacy: PageLink | null;
}

export const linked = Effect.fn("OwnPages.linked")(function* (reader: Reader) {
  const pages = yield* Effect.forEach(yield* inUse(reader), ({ label, slug, use, version }) =>
    Effect.map(ownPage(slug), ({ href: url }) => ({ label, url, use, version })),
  );
  const placed = (where: PagePlace) =>
    Array.filter(pages, ({ use }) => use._tag === "Ordinary" && Array.contains(use.places, where));
  const only = (tag: PageUse["_tag"]) => Option.getOrNull(Array.findFirst(pages, ({ use }) => use._tag === tag));
  return {
    menu: placed("menu"),
    footer: placed("footer"),
    terms: only("Terms"),
    privacy: only("Privacy"),
  } satisfies Linked;
});

/** The pages that everyone can read, for search engines. */
export const listed = Effect.gen(function* () {
  const { settings } = yield* Office;
  return yield* inUse({ language: settings.language, customer: null });
});
