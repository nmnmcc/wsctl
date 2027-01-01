import { Answers } from "@nmnmcc/wsctl/plugin";
/** What the staff of a WISECP have written for many to read, in the language of the installation. */
import { Array, Effect, Record } from "effect";

import { type Ask, entryIn, listed, one, spokenIn } from "./Asking.ts";

const { idIn, isYes, plainly, politely, text } = Answers;

const isOn = (entry: Answers.Entry): boolean => text(entry, "status") === "active";

/** Where articles stand that are in no category, as each has one here. */
const top = { id: "top", within: "", name: "General", readers: "everyone" };

export const helpOf = Effect.fnUntraced(function* (ask: Ask, language: string) {
  // Only by itself a category says in which other one it is.
  const categories = yield* Effect.forEach(
    yield* listed(ask, "knowledgebase/categories"),
    (entry) =>
      Effect.map(one(ask, `knowledgebase/categories/${text(entry, "id")}`), (category) => ({
        id: text(entry, "id"),
        within: idIn(category, "parent_id"),
        name: text(spokenIn(category, "translations", language), "title") || text(entry, "title"),
        readers: isOn(category) ? "everyone" : "nobody",
      })),
    politely,
  );
  const known = new Set(Array.map(categories, ({ id }) => id));
  const articles = yield* Effect.forEach(
    yield* listed(ask, "knowledgebase/articles"),
    Effect.fnUntraced(function* (entry) {
      const article = yield* one(ask, `knowledgebase/articles/${text(entry, "id")}`);
      const words = spokenIn(article, "translations", language);
      const category = text(article, "category_id");
      return {
        id: text(entry, "id"),
        category: known.has(category) ? category : top.id,
        title: text(words, "title") || text(entry, "title"),
        slug: text(words, "route"),
        body: (yield* plainly(text(words, "content"))) || "-",
        readers: isYes(article, "private") ? "customers" : "everyone",
        publishedAt: text(article, "status") === "published" ? text(article, "created_at") : "",
        views: text(article, "views"),
        useful: text(article, "useful"),
        useless: text(article, "useless"),
      };
    }),
    politely,
  );
  return {
    categories: [...categories, ...(Array.some(articles, ({ category }) => category === top.id) ? [top] : [])],
    articles,
  };
});

/** The news are pages of the website there. */
export const newsOf = Effect.fnUntraced(function* (ask: Ask, language: string) {
  const pages = yield* Effect.forEach(
    yield* listed(ask, "website/pages", { type: "news" }),
    (entry) => one(ask, `website/pages/${text(entry, "id")}`),
    politely,
  );
  return {
    rows: yield* Effect.forEach(pages, (page) => {
      const words = spokenIn(page, "languages", language);
      return Effect.map(plainly(text(words, "content")), (body) => ({
        id: text(page, "id"),
        title: text(words, "title"),
        body: body || "-",
        publishedAt: isOn(page) ? text(page, "created_at") : "",
      }));
    }),
    translations: Answers.count(pages, (page) => Math.max(0, Record.size(entryIn(page, "languages")) - 1)),
  };
});
