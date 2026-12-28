/** What the operator says in place of the texts of wsctl, in several languages beside each other. */
import { assert, layer } from "@effect/vitest";
import { sql } from "drizzle-orm";
import { Array, Effect, Struct } from "effect";

import type { TextSearch, TextView } from "#domain/OwnWords";
import { Database } from "#server/database/Database";
import { inquiry, Office, operation } from "#server/Operation";
import * as OwnWords from "#server/OwnWords";
import * as Publishing from "#server/Publishing";
import * as Settings from "#server/Settings";

import { addAdmin, asAdmin } from "../support/desk.ts";
import * as World from "../support/world.ts";

const id = "pages.titles.ProductGroup";
const languages = ["en", "de"] as const;

const found = (search: Partial<typeof TextSearch.Type> = {}) => inquiry(OwnWords.list({ languages, ...search }));
const idsIn = (view: TextView) => Effect.map(found({ view }), ({ texts }) => Array.map(texts, (text) => text.id));

layer(World.layer, { buildPerTest: true })("Texts of the pages", (test) => {
  test.effect("are written in some languages at once, and say in which one they are missing", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual((yield* found()).texts, []);
      yield* operation(OwnWords.save({ id, words: { en: "Our offers" } }));
      assert.deepStrictEqual(yield* idsIn("own"), [id]);
      assert.deepStrictEqual(yield* idsIn("missing"), [id]);
      yield* operation(OwnWords.save({ id, words: { de: "Unsere Angebote" } }));
      assert.deepStrictEqual(yield* idsIn("missing"), []);
      const { counts, texts } = yield* found();
      World.isWith(counts, { own: 1, missing: 0, outdated: 0, wrong: 0 });
      assert.isAbove(counts.all, 400);
      assert.deepStrictEqual(
        Array.flatMap(texts, ({ words }) => Array.map(words, ({ language, own }) => [language, own])),
        [
          ["en", "Our offers"],
          ["de", "Unsere Angebote"],
        ],
      );
      // What is empty is said as wsctl does again, and the other language stays.
      yield* operation(OwnWords.save({ id, words: { en: "" } }));
      assert.deepStrictEqual(yield* idsIn("missing"), [id]);
      World.isWith((yield* found()).texts[0]?.words[0] ?? {}, { language: "en", own: null, state: "usual" });
    }),
  );

  test.effect("wait in the draft, and come back with an earlier version", () =>
    Effect.gen(function* () {
      const ann = yield* addAdmin("Ann");
      const inUse = Effect.map(inquiry(Office), ({ settings }) => settings.ownWords);
      const publish = operation(Effect.flatMap(Settings.drafted, ({ rules }) => Publishing.publish(rules))).pipe(
        asAdmin(ann),
      );
      yield* operation(OwnWords.save({ id, words: { en: "Our offers" } })).pipe(asAdmin(ann));
      assert.deepStrictEqual(yield* inUse, {});
      const { changes } = yield* inquiry(Settings.drafted);
      assert.deepStrictEqual(Array.map(changes, Struct.pick(["admin", "rule"])), [{ admin: "Ann", rule: "ownWords" }]);

      const first = yield* publish;
      const usual = "Products";
      assert.deepStrictEqual(yield* inUse, { en: { [id]: { text: "Our offers", usual } } });
      const said = yield* Database.use(({ read }) =>
        read.query.activities.findMany({
          where: { RAW: ({ activity }) => sql`${activity} ->> '_tag' = 'TextReworded'` },
        }),
      );
      assert.deepStrictEqual(Array.map(said, Struct.get("activity")), [
        { _tag: "TextReworded", language: "en", text: usual },
      ]);

      yield* operation(OwnWords.save({ id, words: { en: "" } })).pipe(asAdmin(ann));
      yield* publish;
      assert.deepStrictEqual(yield* inUse, {});
      const { ownWords } = (yield* inquiry(Settings.version(first))).values;
      yield* operation(Publishing.publish({ ownWords })).pipe(asAdmin(ann));
      assert.deepStrictEqual(yield* inUse, { en: { [id]: { text: "Our offers", usual } } });
    }),
  );

  test.effect("are told apart if wsctl says something else since, or has other places", () =>
    Effect.gen(function* () {
      const about = "pages.home.about";
      yield* World.setRules({
        ownWords: {
          en: {
            [id]: { text: "Our offers", usual: "What it said once" },
            "pages.titles.Home": { text: "Begin", usual: null },
            [about]: { text: "Everything", usual: null },
          },
        },
      });
      assert.deepStrictEqual(yield* idsIn("outdated"), [id]);
      assert.deepStrictEqual(yield* idsIn("wrong"), [about]);
      World.isWith((yield* found()).counts, { own: 3, outdated: 1, wrong: 1 });
      assert.deepStrictEqual(
        Array.map((yield* found({ area: "billing" })).texts, (text) => text.id),
        [],
      );
    }),
  );
});
