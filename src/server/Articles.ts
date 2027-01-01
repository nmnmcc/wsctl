/**
 * The articles of the help, as staff write them. The article itself holds what readers see. What is written of it in the
 * meantime waits in a draft, language by language, until somebody publishes it.
 */
import { and, desc, eq, exists, gt, inArray, isNull, lt, lte, not, type SQL, sql } from "drizzle-orm";
import { Array, type DateTime, Effect, Option, pipe, Record, Struct } from "effect";

import type { Activity } from "#domain/Activity";
import {
  type ArticleSource,
  type ArticleText,
  type ArticleTextInput,
  inParagraphs,
  progressOf,
} from "#domain/ArticleTexts";
import type {
  ArticleCounts,
  ArticleFigures,
  ArticleFilter,
  ArticleInput,
  ArticleRecord,
  ArticleSettings,
  ArticleState,
  ArticleTranslation,
  NewArticle,
  StaffArticleEntry,
} from "#domain/Content";
import type { AdminId, ArticleId, TicketId } from "#domain/Ids";
import { inOrder, type Language } from "#domain/Language";
import { oneMore, pageOf } from "#domain/Page";
import type { TicketNumber } from "#domain/Support";
import * as InLanguages from "#domain/Translated";
import { resolve, type Translated } from "#domain/Translated";

import { actingAdmin } from "./Actor.ts";
import { freeSlug } from "./Catalog.ts";
import { Database, Writer } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import {
  admins,
  articleDrafts,
  articles,
  articleTexts,
  articleTickets,
  customers,
  tickets,
} from "./database/schema/index.ts";
import { matching, searchableOf } from "./database/Words.ts";
import { refuse } from "./Ledger.ts";
import { asked, audit, auditWork, first, known, Office, officeWording } from "./Operation.ts";
import { publicationOf } from "./Readers.ts";
import { ticketsSeen } from "./Sight.ts";
import { permitted } from "./Staff.ts";
import { languagesWritten } from "./Wording.ts";

interface Texts {
  readonly title: Translated;
  readonly body: Translated;
}

const languagesOf = ({ body, title }: Texts): ReadonlyArray<Language> =>
  inOrder([...InLanguages.languagesOf(title), ...InLanguages.languagesOf(body)]);

/** Texts with the one empty line between their paragraphs that comparing them asks for. */
const settled = <A extends Texts>(input: A): A => ({
  ...input,
  body: Array.reduce(languagesOf(input), input.body, (all, language) => {
    const text = all[language];
    return text === undefined ? all : { ...all, [language]: inParagraphs(text) };
  }),
});

type Origin = Pick<typeof articleTexts.$inferSelect, "language" | "source">;

/** The language that the others are translated from: that of the text that is no translation, or else that of the operator. */
const originalOf = (texts: Texts, origins: ReadonlyArray<Origin>, house: Language): Language => {
  const languages = languagesOf(texts);
  return pipe(
    Array.findFirst(origins, ({ language, source }) => source === null && Array.contains(languages, language)),
    Option.map(Struct.get("language")),
    Option.orElse(() => Array.findFirst(languages, (language) => language === house)),
    Option.orElse(() => Array.head(languages)),
    Option.getOrElse(() => house),
  );
};

const sourceIn = ({ body, title }: Texts, language: Language): ArticleSource => ({
  language,
  title: title[language] ?? "",
  body: body[language] ?? "",
});

/** An article as the log calls it, by its name in the operator's own language. */
const named = ({ id, title }: { readonly id: ArticleId; readonly title: Translated }) =>
  Effect.map(officeWording, ({ translate }) => ({ articleId: id, name: translate(title) }));

/** Writes into the log what was done to an article. */
const log = (
  article: Parameters<typeof named>[0],
  entry: (about: { readonly articleId: ArticleId; readonly name: string }) => Activity,
) => Effect.flatMap(named(article), (about) => audit(entry(about)));

/** An article that nobody else changes until the operation is over. */
const locked = Effect.fnUntraced(function* (id: ArticleId) {
  const writer = yield* Writer;
  const { settings } = yield* Office;
  const found = yield* asked(first(writer.select().from(articles).where(eq(articles.id, id)).for("update")));
  const origins = yield* writer.select().from(articleTexts).where(eq(articleTexts.articleId, id));
  return { ...found, original: originalOf(found, origins, settings.language) };
});

interface Written {
  readonly language: Language;
  readonly source: ArticleSource | null;
  readonly adminId: AdminId | null;
  readonly changedAt: DateTime.Utc;
}

/** Notes who has written some texts of an article, and from what. What was a draft of them is over. */
const note = Effect.fnUntraced(function* (articleId: ArticleId, texts: ReadonlyArray<Written>) {
  const writer = yield* Writer;
  if (Array.isReadonlyArrayEmpty(texts)) return;
  yield* writer
    .insert(articleTexts)
    .values(Array.map(texts, (text) => ({ articleId, ...text })))
    .onConflictDoUpdate({
      target: [articleTexts.articleId, articleTexts.language],
      set: { source: sql`excluded.source`, adminId: sql`excluded.admin_id`, changedAt: sql`excluded.changed_at` },
    });
  yield* writer
    .delete(articleDrafts)
    .where(
      and(
        eq(articleDrafts.articleId, articleId),
        inArray(articleDrafts.language, Array.map(texts, Struct.get("language"))),
      ),
    );
});

/** Drops what is known of languages in which there is no text any more. */
const forget = Effect.fnUntraced(function* (
  articleId: ArticleId,
  which: (language: typeof articleTexts.language | typeof articleDrafts.language) => SQL,
) {
  const writer = yield* Writer;
  yield* writer.delete(articleTexts).where(and(eq(articleTexts.articleId, articleId), which(articleTexts.language)));
  yield* writer.delete(articleDrafts).where(and(eq(articleDrafts.articleId, articleId), which(articleDrafts.language)));
});

/** Notes some languages of texts that were given together. Each is translated from the original as it is in them. */
const noteTogether = Effect.fnUntraced(function* (
  id: ArticleId,
  texts: Texts,
  original: Language,
  languages: ReadonlyArray<Language>,
) {
  const { now: changedAt } = yield* Office;
  const adminId = yield* actingAdmin;
  const source = sourceIn(texts, original);
  yield* note(
    id,
    Array.map(languages, (language) => ({
      language,
      adminId,
      changedAt,
      // Nobody has translated the text of one that has only a title.
      source: language === original ? null : texts.body[language] === undefined ? { ...source, body: "" } : source,
    })),
  );
});

/** Which tickets whoever acts may see, or nothing if they see none. */
const isTheirs = Effect.gen(function* () {
  const may = yield* permitted;
  return may("support") ? yield* ticketsSeen : sql`false`;
});

/** A ticket that whoever acts may see. */
const seen = Effect.fnUntraced(function* (isMeant: SQL) {
  const writer = yield* Writer;
  return yield* asked(
    first(
      writer
        .select({ id: tickets.id })
        .from(tickets)
        .where(and(isMeant, yield* isTheirs)),
    ),
  );
});

const link = Effect.fnUntraced(function* (articleId: ArticleId, isMeant: SQL) {
  const writer = yield* Writer;
  const { id: ticketId } = yield* seen(isMeant);
  yield* writer.insert(articleTickets).values({ articleId, ticketId }).onConflictDoNothing();
});

export const add = Effect.fn("Articles.add")(function* ({ ticketId, ...given }: NewArticle) {
  const writer = yield* Writer;
  const { now, settings } = yield* Office;
  const input = settled(given);
  const slug = input.slug ?? (yield* freeSlug(articles, resolve(input.title, [settings.language])));
  const { id } = yield* known(
    first(
      writer
        .insert(articles)
        .values({ ...input, slug, searchable: searchableOf(input), updatedAt: now })
        .returning({ id: articles.id }),
    ),
  );
  yield* noteTogether(id, input, originalOf(input, [], settings.language), languagesOf(input));
  if (ticketId !== undefined) yield* link(id, eq(tickets.id, ticketId));
  yield* log({ id, title: input.title }, (about) => ({ _tag: "ArticleSaved", ...about }));
  return id;
});

/** Notes that a ticket belongs to an article. */
export const linkTicket = Effect.fn("Articles.linkTicket")(function* (id: ArticleId, number: TicketNumber) {
  const article = yield* locked(id);
  yield* link(id, eq(tickets.number, number));
  yield* log(article, (about) => ({ _tag: "ArticleSaved", ...about }));
});

/** Forgets that a ticket belongs to an article. */
export const unlinkTicket = Effect.fn("Articles.unlinkTicket")(function* (id: ArticleId, ticketId: TicketId) {
  const writer = yield* Writer;
  const article = yield* locked(id);
  const ticket = yield* seen(eq(tickets.id, ticketId));
  yield* asked(
    first(
      writer
        .delete(articleTickets)
        .where(and(eq(articleTickets.articleId, id), eq(articleTickets.ticketId, ticket.id)))
        .returning(),
    ),
  );
  yield* log(article, (about) => ({ _tag: "ArticleSaved", ...about }));
});

/** Changes an article as a whole, as programs do that know all of its texts. Readers see it at once. */
export const edit = Effect.fn("Articles.edit")(function* (id: ArticleId, given: ArticleInput) {
  const writer = yield* Writer;
  const { now, settings } = yield* Office;
  const before = yield* locked(id);
  const input = settled(given);
  yield* writer
    .update(articles)
    .set({ ...input, searchable: searchableOf(input), updatedAt: now })
    .where(eq(articles.id, id));
  const languages = languagesOf(input);
  const original = originalOf(input, [{ language: before.original, source: null }], settings.language);
  yield* forget(id, (one) => not(inArray(one, [...languages])));
  yield* noteTogether(
    id,
    input,
    original,
    Array.filter(
      languages,
      (language) =>
        // Another original than before is no translation any more.
        (language === original && original !== before.original) ||
        input.title[language] !== before.title[language] ||
        input.body[language] !== before.body[language],
    ),
  );
  yield* log({ id, title: input.title }, (about) => ({ _tag: "ArticleSaved", ...about }));
});

/** Changes where an article stands, who sees it and from when on. Its texts stay. */
export const settle = Effect.fn("Articles.settle")(function* (id: ArticleId, settings: ArticleSettings) {
  const writer = yield* Writer;
  const found = yield* locked(id);
  yield* writer
    .update(articles)
    .set({ ...settings, searchable: searchableOf({ ...found, tags: settings.tags }) })
    .where(eq(articles.id, id));
  yield* log(found, (about) => ({ _tag: "ArticleSaved", ...about }));
});

/** Has the article itself have some texts, which readers see as soon as they see the article. */
const put = Effect.fnUntraced(function* (
  { id, ...found }: typeof articles.$inferSelect,
  texts: ReadonlyArray<Written & { readonly text: ArticleText }>,
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const title = Array.reduce(texts, found.title, (all, { language, text }) => ({ ...all, [language]: text.title }));
  const body = Array.reduce(texts, found.body, (all, { language, text }) => ({ ...all, [language]: text.body }));
  yield* writer
    .update(articles)
    .set({ title, body, searchable: searchableOf({ title, body, tags: found.tags }), updatedAt: now })
    .where(eq(articles.id, id));
  yield* note(id, Array.map(texts, Struct.pick(["adminId", "changedAt", "language", "source"])));
  return title;
});

/** Writes the text of one language. It is a draft if readers see the article, and stands in the article itself otherwise. */
export const write = Effect.fn("Articles.write")(function* (
  id: ArticleId,
  language: Language,
  { basis, body, title }: ArticleTextInput,
) {
  const writer = yield* Writer;
  const { now: changedAt } = yield* Office;
  const adminId = yield* actingAdmin;
  const found = yield* locked(id);
  const now = sourceIn(found, found.original);
  const source =
    language === found.original
      ? null
      : { ...now, ...(basis === undefined ? {} : { title: basis.title, body: inParagraphs(basis.body) }) };
  const text = { title, body: inParagraphs(body), source };
  if ((yield* publicationOf)(found) === "published") {
    yield* writer
      .insert(articleDrafts)
      .values({ articleId: id, language, text, adminId, changedAt })
      .onConflictDoUpdate({
        target: [articleDrafts.articleId, articleDrafts.language],
        set: { text, adminId, changedAt },
      });
  } else yield* put(found, [{ language, text, source, adminId, changedAt }]);
  yield* auditWork({ _tag: "ArticleWritten", ...(yield* named(found)), language });
});

/** Takes back what was written in one language and not published. */
export const undo = Effect.fn("Articles.undo")(function* (id: ArticleId, language: Language) {
  const writer = yield* Writer;
  yield* asked(
    first(
      writer
        .delete(articleDrafts)
        .where(and(eq(articleDrafts.articleId, id), eq(articleDrafts.language, language)))
        .returning({ articleId: articleDrafts.articleId }),
    ),
  );
});

/** Has readers see the article from now on, with all that was written of it. */
export const publish = Effect.fn("Articles.publish")(function* (id: ArticleId) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const found = yield* locked(id);
  const drafts = yield* writer.select().from(articleDrafts).where(eq(articleDrafts.articleId, id));
  const wasPublished = (yield* publicationOf)(found) === "published";
  if (wasPublished && Array.isReadonlyArrayEmpty(drafts)) return;
  const title = yield* put(
    found,
    Array.map(drafts, ({ text, ...draft }) => ({ ...draft, text, source: text.source })),
  );
  if (!wasPublished) yield* writer.update(articles).set({ publishedAt: now }).where(eq(articles.id, id));
  const languages = wasPublished ? Array.map(drafts, Struct.get("language")) : languagesOf({ title, body: found.body });
  yield* log({ id, title }, (about) => ({
    _tag: "ArticlePublished",
    ...about,
    languages: inOrder(languages),
  }));
});

/** Deletes a translation, with what was written of it since. */
export const removeText = Effect.fn("Articles.removeText")(function* (id: ArticleId, language: Language) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const found = yield* locked(id);
  if (language === found.original) return yield* refuse("article_original");
  const texts = { title: Struct.omit(found.title, [language]), body: Struct.omit(found.body, [language]) };
  yield* writer
    .update(articles)
    .set({ ...texts, searchable: searchableOf({ ...texts, tags: found.tags }), updatedAt: now })
    .where(eq(articles.id, id));
  yield* forget(id, (one) => eq(one, language));
  return yield* log(found, (about) => ({ _tag: "TranslationRemoved", ...about, language }));
});

export const remove = Effect.fn("Articles.remove")(function* (id: ArticleId) {
  const writer = yield* Writer;
  const { translate } = yield* officeWording;
  const { title } = yield* asked(
    first(writer.delete(articles).where(eq(articles.id, id)).returning({ title: articles.title })),
  );
  yield* audit({ _tag: "RecordDeleted", record: "article", name: translate(title) });
});

/** Sets how often an article was read and helped, such as after it came from elsewhere or has become another one. */
export const setCounts = Effect.fn("Articles.setCounts")(function* (id: ArticleId, counts: ArticleCounts) {
  const writer = yield* Writer;
  const found = yield* asked(
    first(
      writer
        .update(articles)
        .set(counts)
        .where(eq(articles.id, id))
        .returning(Struct.pick(articles, ["id", "title"])),
    ),
  );
  yield* log(found, (about) => ({ _tag: "ArticleSaved", ...about }));
});

/** Whether the original of a translation says something else by now than when it was translated. */
const isOutdated = sql<boolean>`(${sql.join(
  Array.map([articles.title, articles.body], (texts, index) => {
    const part = index === 0 ? sql`'title'` : sql`'body'`;
    // Without a text in that language any more there is nothing to compare with.
    return sql`coalesce(${articleTexts.source} ->> ${part} <> ${texts} ->> (${articleTexts.source} ->> 'language'), false)`;
  }),
  sql` or `,
)})`;

const hasOutdated = Effect.map(Database, ({ read }) =>
  exists(
    read
      .select({ one: sql`1` })
      .from(articleTexts)
      .where(and(eq(articleTexts.articleId, articles.id), isOutdated)),
  ),
);

/** What an article is in such a state by. */
const inState = Effect.gen(function* () {
  const { now } = yield* Office;
  return {
    draft: isNull(articles.publishedAt),
    planned: gt(articles.publishedAt, now),
    published: lte(articles.publishedAt, now),
    outdated: yield* hasOutdated,
  } satisfies { readonly [state in ArticleState]: unknown };
});

/** Which articles a filter asks for. */
const isMeant = Effect.fnUntraced(function* (filter: Omit<ArticleFilter, "before">) {
  const { read } = yield* Database;
  const states = yield* inState;
  const { categoryId, language, readers, search = "", state, ticketId, writer } = filter;
  const isOf = Effect.map(
    isTheirs,
    (areSeen) => (of: TicketId) =>
      exists(
        read
          .select({ one: sql`1` })
          .from(articleTickets)
          .innerJoin(tickets, eq(tickets.id, articleTickets.ticketId))
          .where(and(eq(articleTickets.articleId, articles.id), eq(tickets.id, of), areSeen)),
      ),
  );
  const isWrittenBy = (adminId: AdminId) =>
    exists(
      read
        .select({ one: sql`1` })
        .from(articleTexts)
        .where(
          and(eq(articleTexts.articleId, articles.id), isNull(articleTexts.source), eq(articleTexts.adminId, adminId)),
        ),
    );
  return and(
    narrowed(categoryId, (one) => eq(articles.categoryId, one)),
    narrowed(readers, (one) => eq(articles.readers, one)),
    narrowed(language, (one) => sql`${articles.title} ? ${one}`),
    state === undefined ? undefined : states[state],
    narrowed(writer, isWrittenBy),
    ticketId === undefined ? undefined : (yield* isOf)(ticketId),
    Option.getOrUndefined(matching(articles.searchable, search))?.where,
  );
});

/** So many of the newest that a filter asks for. */
export const newest = Effect.fn("Articles.newest")(function* (filter: Omit<ArticleFilter, "before">, most: number) {
  const { read } = yield* Database;
  return yield* read
    .select(Struct.pick(articles, ["id", "title"]))
    .from(articles)
    .where(yield* isMeant(filter))
    .orderBy(desc(articles.id))
    .limit(most);
});

/** The articles for staff, the newest first. */
export const list = Effect.fn("Articles.list")(function* ({ before, ...filter }: ArticleFilter) {
  const { read } = yield* Database;
  const found = yield* read
    .select(
      Struct.pick(articles, [
        "categoryId",
        "id",
        "publishedAt",
        "readers",
        "title",
        "updatedAt",
        "useful",
        "useless",
        "views",
      ]),
    )
    .from(articles)
    .where(and(before === undefined ? undefined : lt(articles.id, before), yield* isMeant(filter)))
    .orderBy(desc(articles.id))
    .limit(oneMore(filter));
  const page = pageOf(found, filter);
  const stateOf = yield* publicationOf;
  const outdated = yield* read
    .select({ articleId: articleTexts.articleId, language: articleTexts.language })
    .from(articleTexts)
    .innerJoin(articles, eq(articles.id, articleTexts.articleId))
    .where(and(inArray(articles.id, Array.map(page.entries, Struct.get("id"))), isOutdated));
  return {
    ...page,
    entries: Array.map(page.entries, (article): StaffArticleEntry => ({
      ...article,
      state: stateOf(article),
      languages: pipe(
        InLanguages.languagesOf(article.title),
        Array.map((one) => ({
          language: one,
          isOutdated: Array.some(outdated, (each) => each.articleId === article.id && each.language === one),
        })),
      ),
    })),
  };
});

/** How many articles there are in each state, and who has written them. */
export const figures = Effect.gen(function* () {
  const { read } = yield* Database;
  const states = yield* inState;
  const all = yield* read.$count(articles);
  const counted = yield* Effect.all(Record.map(states, (state) => read.$count(articles, state)));
  const writers = yield* read
    .selectDistinct({ id: admins.id, name: admins.name })
    .from(articleTexts)
    .innerJoin(admins, eq(admins.id, articleTexts.adminId))
    .where(isNull(articleTexts.source))
    .orderBy(admins.name);
  return { all, states: counted, writers } satisfies ArticleFigures;
}).pipe(Effect.withSpan("Articles.figures"));

/** An article with its texts in every language, and how far each of them has come, also with what readers do not see yet. */
export const view = Effect.fn("Articles.view")(function* (id: ArticleId) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const { drafts, texts, ...found } = yield* asked(
    read.query.articles.findFirst({
      where: { id },
      columns: { searchable: false },
      with: {
        texts: { with: { admin: { columns: { name: true } } } },
        drafts: { with: { admin: { columns: { name: true } } } },
      },
    }),
  );
  const original = originalOf(found, texts, settings.language);
  const written = Array.reduce(
    drafts,
    Struct.pick(found, ["body", "title"]),
    ({ body, title }, { language, text }): Texts => ({
      title: { ...title, [language]: text.title },
      body: { ...body, [language]: text.body },
    }),
  );
  const having = languagesOf(written);
  const wanted = inOrder([...(yield* languagesWritten(settings)), ...having]);
  const translations = Array.map(wanted, (language): ArticleTranslation => {
    const draft = Array.findFirst(drafts, (one) => one.language === language);
    const last = Option.orElse(
      Option.map(draft, ({ text, ...one }) => ({ ...one, source: text.source })),
      () => Array.findFirst(texts, (one) => one.language === language),
    );
    const source = Option.getOrNull(Option.flatMapNullishOr(last, Struct.get("source")));
    const from = source?.language ?? original;
    // Without a text in that language any more there is nothing to compare with.
    const now = Array.contains(having, from) ? sourceIn(written, from) : null;
    const { all, current, state } = progressOf(
      source ?? sourceIn(written, original),
      now ?? source ?? sourceIn(written, from),
    );
    const has = Array.contains(having, language);
    return {
      language,
      state: language === original ? "original" : has ? state : "missing",
      paragraphs: { current: has ? current : 0, all },
      source,
      written: Option.getOrNull(
        Option.map(last, ({ admin, changedAt }) => ({ admin: admin?.name ?? null, changedAt })),
      ),
      draft: Option.getOrNull(Option.map(draft, ({ text }) => Struct.pick(text, ["body", "title"]))),
    };
  });
  return {
    ...found,
    state: (yield* publicationOf)(found),
    translations,
    tickets: yield* read
      .select({
        ...Struct.pick(tickets, ["id", "number", "subject"]),
        requester: sql<string>`coalesce(${customers.name}, ${tickets.guestName}, '')`,
      })
      .from(articleTickets)
      .innerJoin(tickets, eq(tickets.id, articleTickets.ticketId))
      .leftJoin(customers, eq(customers.id, tickets.customerId))
      .where(and(eq(articleTickets.articleId, id), yield* isTheirs))
      .orderBy(desc(tickets.id)),
    whileOutdated: settings.outdatedArticles,
  } satisfies ArticleRecord;
});
