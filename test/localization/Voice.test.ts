/** Pages name things, show data and offer actions. Only mails and documents speak to whoever reads them. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, pipe, Record, String } from "effect";

import type { OwnLanguage } from "#domain/Language";

/** Words with which a text addresses its reader, asks for something, greets, thanks or is sorry. */
const spoken: Readonly<Record<OwnLanguage, RegExp>> = {
  en: /\b(?:you|yours?|we|us(?!-)|our|please|thanks?|sorry|welcome)\b/iu,
  de: /\b(?:Sie|Ihnen|Ihre?[mnrs]?|[Ww]ir|[Uu]ns|[Uu]nsere?[mnrs]?|[Bb]itte|[Dd]anke|[Ll]eider|[Ww]illkommen)\b/u,
  fr: /\b(?:vous|votre|vos|nous|notre|nos|merci|veuillez|bienvenue)\b/iu,
  "pt-BR": /\b(?:vocês?|noss[ao]s?|obrigad[ao]|desculpe|por favor|bem-vind\w*)\b/iu,
  ja: /ください|ましょう|あなた|ありがとう|申し訳|ようこそ/u,
  "zh-Hans": /您|你|我们|欢迎|谢谢|抱歉|(?<![申邀])请(?!求)/u,
  "zh-Hant": /您|你|我們|歡迎|謝謝|抱歉|(?<![申邀])請(?!求)/u,
};

/** Where the texts of each language are, with such words. */
const places = [
  ...Array.map(
    Record.toEntries(spoken),
    ([language, words]) => [`src/localization/catalogs/${language}`, words] as const,
  ),
  [
    "plugins/spanish/src/catalog",
    /\b(?:usted(?:es)?|nosotros|nuestr[ao]s?|gracias|por favor|bienvenid\w*|sentimos)\b/iu,
  ] as const,
];

/** A question, a call, or the end of a sentence. An abbreviation ends with a full stop, too. */
const sentence = /[!?](?:\s|$)|[！？]|。$|(?<!\b(?:Min|Std|Nr|IdNr|MwSt|No|etc|usw))(?<=[\p{L}\d)”»])\.$/u;

/** These are read by whoever gets a mail or a document, the ideas are parts of names, and by topics pages are looked for. */
const letters = /^(?:document|ideas|index|letters|mail|staff\/topics|statement|templates|withdrawal)\.ts$/u;

/** A mail is called so, and does not welcome whoever reads its name. */
const nameOfMail = /welcome e?mails?|e-mail de bienvenue|欢迎邮件|歡迎郵件/giu;

/** What stands between quotation marks or backticks, without what comments quote. What is put into it may hold texts again. */
const textsIn = (source: string) =>
  pipe(
    source,
    String.replaceAll(/\/\*\*[^]*?\*\/|^import .*$/gmu, ""),
    String.matchAll(/"((?:[^"\\]|\\.)*)"|`([^`]*)`/gu),
    Array.fromIterable,
    Array.map(([, quoted, made]) =>
      pipe(quoted ?? made ?? "", String.replaceAll(/\$\{[^}]*(?:\}|$)/gu, "0"), String.replaceAll(nameOfMail, "")),
    ),
  );

layer(NodeServices.layer)("The texts of pages", (it) => {
  it.effect("name, show and offer, and speak to nobody", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const found = yield* Effect.forEach(places, ([directory, words]) =>
        Effect.gen(function* () {
          const all = yield* files.readDirectory(directory, { recursive: true });
          const read = Array.filter(all, (file) => String.endsWith(".ts")(file) && !letters.test(file));
          return yield* Effect.forEach(read, (file) =>
            Effect.map(files.readFileString(`${directory}/${file}`), (source) =>
              pipe(
                textsIn(source),
                Array.filter((text) => words.test(text) || sentence.test(text)),
                Array.map((text) => `${directory}/${file}: ${text}`),
              ),
            ),
          );
        }),
      );
      assert.deepStrictEqual(Array.flatten(Array.flatten(found)), []);
    }),
  );
});
