/** What an import says to staff, in every language. */
import { assert, it } from "@effect/vitest";
import { Array, Effect, Option, Record } from "effect";

import { choiceIn, columnsOf, ImportFile } from "#domain/Imports";
import { OwnLanguage } from "#domain/Language";
import { importWordText } from "#localization/ImportReports";
import * as StaffTexts from "#staff/Texts";

/** Every word that a column of any file can have. */
const words = Array.flatMap(ImportFile.literals, (file) =>
  Array.flatMap(columnsOf(file), (column) =>
    Option.match(choiceIn(file, column), {
      onNone: () => [],
      onSome: (choice) => (choice._tag === "Words" ? Array.map(choice.words, (word) => ({ file, column, word })) : []),
    }),
  ),
);

it.effect("The words of the files are called on the page as they are everywhere else", () =>
  Effect.gen(function* () {
    assert.isNotEmpty(words);
    for (const language of OwnLanguage.literals) {
      const { shared: messages, texts } = yield* Effect.promise(StaffTexts.load[language]);
      const said = Array.map(words, ({ column, file, word }) => importWordText(file, column, word, messages, texts));
      assert.deepStrictEqual(
        Array.filter(words, ({ word }, index) => said[index] === word),
        [],
        language,
      );
      const of = Record.fromEntries(
        Array.map(words, ({ column, file, word }, index) => [`${file}.${column}.${word}`, said[index]] as const),
      );
      assert.strictEqual(of["customers.status.closed"], messages.vocabulary.customerStatus.closed);
      assert.strictEqual(of["services.cycle.annually"], messages.vocabulary.cycle.annually);
      assert.strictEqual(of["customers.verified.yes"], messages.common.yes);
    }
  }),
);
