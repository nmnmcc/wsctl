/**
 * Leaves out of a type what nobody would read. The compiler writes down everything that is in it, however deep, so that three
 * lines of the source can become four hundred thousand letters.
 */
import { Array, Iterable, Option, pipe, String } from "effect";

/** So many letters of a type fill about a screen. */
export const screen = 2000;

/** Stands for what is in an object. It is a comment, so that what is left is a type as well. */
const omitted = "{ /* … */ }";

/** Alternatives of which nothing is to be seen. */
const alike = /(\{ \/\* … \*\/ \})(?: \| \1)+/g;

/** Texts, in which a brace means nothing, objects with nothing in them, braces, and what is between all of these. */
const parts = /"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|\{\}|[{}]|[^"`{}]+/g;

/** A type with so many levels of objects in it, and no more. */
const cut = (type: string, levels: number): string => {
  let level = 0;
  return pipe(
    Array.fromIterable(String.matchAll(parts)(type)),
    Array.flatMap(([part]) => {
      if (part === "}") level -= 1;
      const at = level;
      if (part === "{") level += 1;
      if (at < levels || (at === levels && part !== "{" && part !== "}")) return [part];
      return at === levels && part === "{" ? [omitted] : [];
    }),
    Array.join(""),
    String.replaceAll(alike, omitted),
  );
};

/** As many levels of a type as a screen has room for. What is in no object always stays. */
export const shortened = (type: string): string =>
  type.length <= screen
    ? type
    : pipe(
        Iterable.range(1),
        Iterable.map((levels) => cut(type, levels)),
        Iterable.takeWhile((short) => short.length <= screen),
        Array.fromIterable,
        Array.last,
        Option.getOrElse(() => cut(type, 0)),
      );
