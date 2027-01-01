/**
 * What a catalog lacks that was made for another version of wsctl, by a plugin. The English one has all texts there are,
 * so it says what is missing.
 */
import { Array, Predicate, Record } from "effect";

/** Whether both are of a kind: a text, a text that is told something, or texts that belong together. */
const isLike = (english: unknown, other: unknown): boolean => {
  if (Predicate.isFunction(english)) return Predicate.isFunction(other);
  if (Predicate.isString(english)) return Predicate.isString(other) && (other !== "" || english === "");
  return Array.isArray(english) ? Array.isArray(other) : Predicate.isObject(other);
};

const branchesOf = (catalog: unknown): ReadonlyArray<readonly [string, unknown]> =>
  Predicate.isObject(catalog) ? Record.toEntries({ ...catalog }) : [];

const at = (catalog: unknown, name: string): unknown =>
  Predicate.hasProperty(catalog, name) ? catalog[name] : undefined;

/**
 * The places of the texts that the English catalog has and another one lacks.
 *
 * **Example** (A text was added, and another one takes a name by now)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { lackingIn } from "#localization/Filling";
 *
 * const english = { home: { title: "Home", hello: (name: string) => `Hello, ${name}` }, news: "News" };
 * const spanish = { home: { title: "Inicio", hello: "Hola" } };
 *
 * deepStrictEqual(lackingIn(english, spanish), ["home.hello", "news"]);
 * ```
 */
export const lackingIn = (english: unknown, other: unknown, path = ""): ReadonlyArray<string> =>
  Array.flatMap(branchesOf(english), ([name, text]) => {
    const here = path === "" ? name : `${path}.${name}`;
    const said = at(other, name);
    return isLike(text, said) ? lackingIn(text, said, here) : [here];
  });

/** A catalog with the English texts where it lacks some. */
export const filledFrom = <A extends object>(english: A, other: unknown): A =>
  new Proxy(english, {
    get: (target, name) => {
      const text: unknown = Reflect.get(target, name);
      if (!Predicate.isString(name)) return text;
      const said = at(other, name);
      if (!isLike(text, said)) return text;
      return Predicate.isObject(text) ? filledFrom(text, said) : said;
    },
  });

/** A catalog with the English texts where it lacks some, and the places of these. One that has all is as it was given. */
export const completed = <A extends object>(english: A, catalog: A, place = "") => {
  const lacks = lackingIn(english, catalog, place);
  return { lacks, catalog: Array.isReadonlyArrayEmpty(lacks) ? catalog : filledFrom(english, catalog) };
};
