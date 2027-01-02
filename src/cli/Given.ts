/** What somebody gives a command with `--with`, for what a plugin asks. */
import { Array, Number, Option, Record, Result, Schema, SchemaIssue, Struct } from "effect";

import type { Field, SettingsSchema } from "#domain/Modules";

/** As settings are written down. What is no number stays what it is, and is refused. */
export const writtenAs = ({ input }: Field, given: string): boolean | number | string =>
  input._tag === "Flag"
    ? given === "yes" || (given === "no" ? false : given)
    : input._tag === "Number"
      ? Option.getOrElse(Number.parse(given), () => given)
      : given;

/** What nobody has asked for, such as a name with a mistake in it. */
export const strangeIn = (
  fields: ReadonlyArray<Field>,
  given: Readonly<Record<string, string>>,
): ReadonlyArray<string> => Array.difference(Record.keys(given), Array.map(fields, Struct.get("name")));

const issuesOf = SchemaIssue.makeFormatterStandardSchemaV1();

/** Of what somebody gives, what is not as the plugin asks for it, with what it expects. */
export const unfitIn = (
  { fields }: SettingsSchema,
  told: Readonly<Record<string, Schema.Json>>,
): ReadonlyArray<{ readonly name: string; readonly expected: string }> =>
  Array.flatMap(Record.toEntries(told), ([name, value]) =>
    Option.match(Option.fromNullishOr(fields[name]), {
      onNone: () => [],
      onSome: (setting) =>
        Result.match(Schema.decodeResult(Schema.toCodecJson(setting))(value), {
          onFailure: ({ issue }) => [
            { name, expected: Array.join(Array.map(issuesOf(issue).issues, Struct.get("message")), ". ") },
          ],
          onSuccess: () => [],
        }),
    }),
  );
