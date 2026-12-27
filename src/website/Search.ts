/**
 * Makes the indices in which browsers look things up, as behind the site is
 * nothing that could. What is found is a call, an event or a part of a guide, as
 * whole pages are so long that each has every word somewhere. One index is of the guides, the API and the plugin API. The
 * other modules of the source are for whoever works on wsctl, so they are in an
 * index of their own, in which only the pages about the source look.
 */
import { Array, Effect, Path, Schema } from "effect";
import { close, createIndex, type PagefindIndex } from "pagefind";

import { chaptersOf, plainIn } from "#domain/Markdown";

import type { Entry, Page } from "./Page.ts";

class NotIndexed extends Schema.TaggedError<NotIndexed, { readonly brand: unique symbol }>()("NotIndexed", {
  errors: Schema.Array(Schema.String),
}) {}

/** The program that makes it says what went wrong instead of failing. */
const asked = <A extends { readonly errors: ReadonlyArray<string> }>(ask: () => Promise<A>) =>
  Effect.filterOrFail(
    Effect.promise(ask),
    ({ errors }) => Array.isReadonlyArrayEmpty(errors),
    ({ errors }) => new NotIndexed({ errors }),
  );

/** The folders of the indices, below the site. */
export const folders = { manual: "pagefind", source: "pagefind-source" } as const;

/** Whether a page is one about the source that a plugin has nothing to do with. */
export const isInside = ({ group, part }: Pick<Page, "group" | "part">): boolean =>
  part === "modules" && group !== "plugin";

/** The parts of a guide below their headings, and first what stands before them. Each is as long as an answer should be. */
const sectionsOf = ({ description, document, title }: Page): ReadonlyArray<Entry> => {
  const chapters = chaptersOf(document);
  return Array.reduce(
    document.blocks,
    Array.of<Entry>({ title, id: "", within: title, names: [], said: [description] }),
    (sections, block): Array.NonEmptyArray<Entry> => {
      const chapter = block._tag === "Heading" ? chapters.get(block) : undefined;
      if (chapter !== undefined)
        return [...sections, { title: chapter.text, id: chapter.id, within: title, names: [], said: [] }];
      return Array.modifyLastNonEmpty(sections, (last) => ({ ...last, said: [...last.said, plainIn([block], " ")] }));
    },
  );
};

const made = Effect.fnUntraced(function* <E, R>(
  directory: string,
  folder: string,
  fill: (index: PagefindIndex) => Effect.Effect<unknown, E, R>,
) {
  const path = yield* Path.Path;
  const { index } = yield* asked(() => createIndex());
  const all = yield* Effect.fromNullishOr(index);
  yield* fill(all);
  yield* asked(() => all.writeFiles({ outputPath: path.join(directory, folder) }));
});

export const index = Effect.fn("Search.index")(
  function* (directory: string, pages: ReadonlyArray<Page>) {
    yield* made(directory, folders.manual, (all) =>
      Effect.andThen(
        asked(() => all.addDirectory({ path: directory, glob: "docs/modules/plugin/**/*.html" })),
        Effect.forEach(
          Array.flatMap(pages, (page) =>
            Array.map(page.part === "guides" ? sectionsOf(page) : (page.entries ?? []), (entry) => ({ entry, page })),
          ),
          ({ entry, page }) => {
            const called = [entry.title, ...entry.names];
            return asked(() =>
              all.addCustomRecord({
                url: `/${page.path}${entry.id === "" ? "" : `#${entry.id}`}`,
                language: "en",
                // What it is called says most of what it is, so that stands there twice.
                content: Array.join([...called, ...called, ...entry.said], ". "),
                meta: {
                  title: entry.id === "" ? entry.title : `${entry.title} · ${entry.within}`,
                  names: Array.join(entry.names, ", "),
                },
              }),
            );
          },
          { discard: true },
        ),
      ),
    );
    yield* made(directory, folders.source, (all) =>
      asked(() => all.addDirectory({ path: directory, glob: "docs/modules/**/*.html" })),
    );
  },
  Effect.ensuring(Effect.promise(() => close())),
);
