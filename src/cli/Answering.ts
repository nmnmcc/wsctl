/** How commands answer that have something to tell: in lines for people, or in JSON for programs. */
import { Array, Console, DateTime, Effect, Schema, String } from "effect";

import * as Format from "#localization/Format";

/** The times are those of the machine, as in its log. */
export const format = Effect.sync(() =>
  Format.make({ language: "en", region: null, timeZone: DateTime.zoneMakeLocal() }),
);

/** Says something as JSON, in the form that its schema gives it. */
export const answer = <A, I>(schema: Schema.Codec<A, I>, value: A) =>
  Schema.encodeEffect(Schema.fromJsonString(Schema.toCodecJson(schema)))(value).pipe(
    Effect.orDie,
    Effect.flatMap((text) => Console.log(text)),
  );

/** Lines of a name and what there is to say of it, below each other. */
export const table = (rows: ReadonlyArray<readonly [name: string, value: string]>): string => {
  const width = Array.reduce(rows, 0, (widest, [name]) => Math.max(widest, name.length));
  return Array.join(
    Array.map(rows, ([name, value]) => `${String.padEnd(width)(name)}  ${value}`),
    "\n",
  );
};

/** How many there are of each, without those of which there are none. */
export const tally = (
  parts: ReadonlyArray<readonly [count: number, word: string]>,
  { number }: Format.Format,
  between: string,
): string =>
  Array.join(
    Array.flatMap(parts, ([count, word]) => (count === 0 ? [] : [`${number(count)} ${word}`])),
    between,
  );
