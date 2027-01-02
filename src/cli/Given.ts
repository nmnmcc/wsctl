/** What somebody gives a command with `--with`, for what a plugin asks. */
import { Array, Number, Option, Record, Struct } from "effect";

import type { Field } from "#domain/Modules";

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
