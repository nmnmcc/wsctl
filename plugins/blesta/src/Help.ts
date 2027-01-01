import { Answers, type Failure, type Http } from "@nmnmcc/wsctl/plugin";
/** What the staff of a Blesta have written for many to read, which its plugin for support keeps. */
import { Array, Effect, Option, Record, String } from "effect";

import { type Ask, listIn } from "./Asking.ts";

const { idIn, plainly, politely, text } = Answers;

/** Whoever may read something. What is hidden or for the staff is for nobody else. */
const readers: Readonly<Record<string, string>> = { public: "everyone", private: "customers" };
const readersOf = (entry: Answers.Entry): string => readers[text(entry, "access")] ?? "nobody";

/** Where articles stand that are in no category, as each has one here. */
const top = { id: "top", within: "", name: "General", readers: "everyone" };

/** The help in the language of the company. An article in several categories comes in the first of them. */
export const helpOf = Effect.fnUntraced(function* (ask: Ask, company: string, language: string) {
  const categories = Array.map(
    listIn(yield* ask("support_manager.support_manager_kb_categories/getAll", { company_id: company })),
    (category) => ({
      id: text(category, "id"),
      within: idIn(category, "parent_id"),
      name: text(category, "name"),
      readers: readersOf(category),
    }),
  );
  const found = yield* Effect.forEach(
    [...categories, top],
    (category) =>
      Effect.map(
        ask("support_manager.support_manager_kb_articles/getAll", {
          company_id: company,
          ...(category === top ? {} : { category_id: category.id }),
        }),
        (articles) => Array.map(listIn(articles), (article) => ({ article, category: category.id })),
      ),
    politely,
  );
  const first = Array.map(
    Record.values(Array.groupBy(Array.flatten(found), ({ article }) => text(article, "id"))),
    Array.headNonEmpty,
  );
  const articles = yield* Effect.forEach(
    first,
    Effect.fnUntraced(function* ({ article, category }) {
      const written = listIn(
        yield* ask("support_manager.support_manager_kb_articles/getContent", { article_id: text(article, "id") }),
      );
      const content = Option.getOrElse(
        Option.orElse(
          Array.findFirst(written, (one) => text(one, "lang") === language),
          () => Array.head(written),
        ),
        (): Answers.Entry => ({}),
      );
      return {
        id: text(article, "id"),
        category,
        title: text(content, "title"),
        body: (yield* plainly(text(content, "body"))) || "-",
        readers: readersOf(article),
      };
    }),
    politely,
  );
  return {
    categories: [...categories, ...(Array.some(articles, ({ category }) => category === top.id) ? [top] : [])],
    articles,
  };
});

/** The categories of replies below one of them, or all of them. */
const categoriesIn: (
  ask: Ask,
  given: Readonly<Record<string, string>>,
) => Effect.Effect<ReadonlyArray<Answers.Entry>, Failure.ModuleError, Http.Http> = Effect.fnUntraced(
  function* (ask, given) {
    const own = listIn(yield* ask("support_manager.support_manager_responses/getAllCategories", given));
    const below = yield* Effect.forEach(own, (category) =>
      categoriesIn(ask, { ...given, category_id: text(category, "id") }),
    );
    return [...own, ...Array.flatten(below)];
  },
);

/** The replies that staff have ready. Each has a name of its own here. */
export const repliesOf = Effect.fnUntraced(function* (ask: Ask, company: string) {
  const found = yield* Effect.forEach(yield* categoriesIn(ask, { company_id: company }), (category) =>
    Effect.map(
      ask("support_manager.support_manager_responses/getAll", {
        company_id: company,
        category_id: text(category, "id"),
      }),
      (replies) =>
        Array.map(listIn(replies), (reply) => ({
          name: text(reply, "name"),
          category: text(category, "name"),
          message: String.trim(text(reply, "details")) || "-",
        })),
    ),
  );
  return Answers.namedApart(Array.flatten(found));
});
