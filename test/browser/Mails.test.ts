/** What people see of a mail whose program shows its styles, on a small screen and in the dark as well. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect } from "effect";
import { TestClock } from "effect/testing";
import type { Page } from "playwright-core";

import { OwnLanguage } from "#domain/Language";
import { TemplateName } from "#domain/Templates";
import { catalogs } from "#localization/Catalogs";
import { costsOf, framed, lookOf } from "#server/mail/Frame";
import { inquiry, Office } from "#server/Operation";
import * as Previews from "#server/Previews";

import * as World from "../support/world.ts";
import { asked, browsers, narrow, obstacles, opened, visitor, wide } from "./person.ts";

/** What a finger hits without looking twice. */
const finger = 44;

/** The words and short numbers of a mail of which a line has only a part. */
const torn = (page: Page) =>
  asked(() =>
    page.evaluate(() => {
      const found = new globalThis.Array<string>();
      const range = document.createRange();
      const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
        // oxlint-disable-next-line effecttsgo/prefer-effect-string -- This runs in the page, which has nothing of Effect.
        for (const { 0: word, index } of (text.nodeValue ?? "").matchAll(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu)) {
          range.setStart(text, index);
          range.setEnd(text, index + word.length);
          const lines = new Set(globalThis.Array.from(range.getClientRects(), ({ top }) => Math.round(top)));
          if (word.length <= 16 && lines.size > 1) found.push(word);
        }
      }
      return found;
    }),
  );

layer(World.layer, { timeout: "3 minutes" })("Mails", (it) => {
  it.effect(
    "tear no word and no number apart on a telephone, whose language has the longest ones",
    () =>
      Effect.gen(function* () {
        const page = yield* opened(yield* visitor(yield* browsers, { viewport: narrow }));
        const found = yield* Effect.forEach(TemplateName.literals, (purpose) =>
          Effect.gen(function* () {
            const draft = catalogs.de.mail.draft[purpose];
            const { html } = yield* inquiry(Previews.preview({ purpose, language: "de", draft, specimen: null }));
            yield* asked(() => page.setContent(html));
            return Array.map(yield* torn(page), (word) => `${purpose}: ${word}`);
          }),
        );
        assert.deepStrictEqual(Array.flatten(found), []);
      }).pipe(Effect.scoped),
    { timeout: 180_000 },
  );

  it.effect("leave room for the words of a line beside the largest sum", () =>
    Effect.gen(function* () {
      const look = yield* inquiry(
        Effect.map(Office, ({ settings }) => lookOf(settings, new URL("https://my.example"), null)),
      );
      const value = "US$ 1.080.146,30";
      const total = { label: "Total", value, text: `Total: ${value}`, look: "total" } as const;
      const content = costsOf([{ label: "Manutenção trimestral do site", value }], total, look);
      const parts = { subject: "", preview: "", kind: "", title: "", border: "", header: "", footer: "" };
      const page = yield* opened(yield* visitor(yield* browsers, { viewport: narrow }));
      yield* asked(() => page.setContent(framed({ ...parts, content }, "pt-BR", look)));
      assert.deepStrictEqual(yield* torn(page), []);
      const [across, room] = yield* asked(() =>
        page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth] as const),
      );
      assert.isAtMost(across, room);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "can be read by everyone, and their button be pressed with a finger",
    () =>
      Effect.gen(function* () {
        const browser = yield* browsers;
        // Each stands for its kind in one language and one light, and all together for every one. Most of the time goes by
        // until a mail is still, so several are looked at side by side.
        const found = yield* Effect.forEach(
          TemplateName.literals,
          (purpose, index) =>
            Effect.gen(function* () {
              const language = OwnLanguage.literals[index % OwnLanguage.literals.length] ?? "en";
              const colorScheme = index % 2 === 0 ? "light" : "dark";
              const draft = catalogs[language].mail.draft[purpose];
              const { html } = yield* inquiry(Previews.preview({ purpose, language, draft, specimen: null }));
              const page = yield* opened(yield* visitor(browser, { viewport: wide, colorScheme }));
              yield* asked(() => page.setContent(html));
              const problems = yield* TestClock.withLive(obstacles(page, "mail"));
              const button = page.locator("a.button");
              const box = (yield* asked(() => button.count())) === 0 ? null : yield* asked(() => button.boundingBox());
              const isSmall = box !== null && (box.height < finger || box.width < finger);
              return Array.map(
                isSmall ? [...problems, "has a button that is too small"] : problems,
                (problem) => `${purpose} in ${language}, ${colorScheme}: ${problem}`,
              );
            }).pipe(Effect.scoped),
          { concurrency: 6 },
        );
        assert.deepStrictEqual(Array.flatten(found), []);
      }),
    { timeout: 180_000 },
  );
});
