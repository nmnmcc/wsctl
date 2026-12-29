/**
 * Chinese and Japanese are written without spaces, but with one beside Latin letters and digits. A text is written before
 * anybody knows what will be filled in, so its places have spaces around them, and those go where a name in letters of
 * the language comes. The whole catalog of such a language passes through here, so that no text has to see to it.
 */
import { Array, Predicate } from "effect";

import { filledIn, settled } from "#domain/Dense";
import { hasParts } from "#domain/Parts";

type Rewritten = (text: string) => string;

/** Rewrites all texts that come out of something, however deep, and by `told` what its functions are given. */
const passing = (rewritten: Rewritten, told: () => (value: unknown) => unknown) => {
  const within = (value: unknown): unknown => {
    if (Predicate.isString(value)) return rewritten(value);
    if (Array.isArray(value)) return Array.map(value, within);
    if (Predicate.isFunction(value)) {
      // It still tells how much it wants to be told, which `OwnWords.ts` asks it.
      return new Proxy(value, {
        apply: (text, self, given: ReadonlyArray<unknown>) =>
          within(Reflect.apply(text, self, Array.map(given, told()))),
      });
    }
    return hasParts(value) ? around(value) : value;
  };
  /** Each part is made once, when it is first asked for: a catalog has thousands, and a page compares what it was given. */
  const around = <A extends object>(whole: A): A => {
    const made = new Map<PropertyKey, unknown>();
    return new Proxy(whole, {
      get: (parts, name) => {
        if (!made.has(name)) made.set(name, within(Reflect.get(parts, name)));
        return made.get(name);
      },
    });
  };
  return { around, within };
};

const outwards = passing(settled, () => inwards.within);
/** A text can be given functions as well, such as how a day is written. What they say is filled in, too. */
const inwards = passing(filledIn, () => outwards.within);

/** The same texts, with names that stand close to the words around them. */
export const closely = outwards.around;
