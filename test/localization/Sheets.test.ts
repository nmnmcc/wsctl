import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Stream } from "effect";

import { asWritten, type Field, forPrograms, forSpreadsheets, type Target, written } from "#localization/Sheets";

const textOf = (target: Target, ...rows: ReadonlyArray<ReadonlyArray<Field>>) =>
  Effect.map(Stream.mkUint8Array(written(Stream.fromIterable(rows), target)), (bytes) =>
    new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes),
  );

describe("Tables as files", () => {
  const formulas = ["=1+1", "+A1", "-A1", "@SUM(1)", "\t=1", "＝1", "＋1", "－1", "＠1"];

  it.effect("have no text that a spreadsheet reckons with, whoever they are for", () =>
    Effect.gen(function* () {
      const plain: Target = { delimiter: ";", mark: null, encode: forPrograms.encode };
      yield* Effect.forEach([forPrograms, forSpreadsheets("."), forSpreadsheets(","), plain], (target) =>
        Effect.gen(function* () {
          const quoted = Array.map(formulas, (text) => ({ text, isQuoted: true }));
          const text = yield* textOf(target, formulas, quoted);
          const fields = Array.map(formulas, (formula) => `'${formula}`);
          const inQuotes = Array.map(fields, (field) => `"${field}"`);
          const lines = Array.map([fields, inQuotes], (line) => `${Array.join(line, target.delimiter)}\r\n`);
          assert.strictEqual(text, `${target.mark === null ? "" : "\uFEFF"}${Array.join(lines, "")}`);
          assert.deepStrictEqual(Array.map(fields, asWritten), formulas);
        }),
      );
    }),
  );

  it.effect("leave numbers as they are", () =>
    Effect.gen(function* () {
      const numbers = ["-5", "-5.00", "-5٫00", "-19%", "12"];
      assert.strictEqual(yield* textOf(forPrograms, numbers), `\uFEFF${Array.join(numbers, ",")}\r\n`);
      assert.strictEqual(yield* textOf(forSpreadsheets(","), ["-5,00", "-1+1"]), "\uFEFF-5,00;'-1+1\r\n");
    }),
  );

  it.effect("quote what would be read as something else", () =>
    Effect.gen(function* () {
      assert.strictEqual(
        yield* textOf(forPrograms, ["a,b", 'a"b', "a\nb", "a;b", ""], [""], ["", ""]),
        '\uFEFF"a,b","a""b","a\nb",a;b,\r\n""\r\n,\r\n',
      );
      assert.strictEqual(yield* textOf(forSpreadsheets(","), ["a,b", "a;b"]), '\uFEFFa,b;"a;b"\r\n');
    }),
  );

  it.effect("are cut to what a program takes once they are harmless, and not before", () =>
    Effect.gen(function* () {
      const fields = [
        { text: "=12345", isQuoted: true, longest: 5 },
        { text: '12"45', isQuoted: true, longest: 3 },
      ];
      assert.strictEqual(yield* textOf(forPrograms, fields), `\uFEFF"'=123","12"""\r\n`);
    }),
  );
});
