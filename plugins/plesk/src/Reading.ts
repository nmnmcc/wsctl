/** What the packets of Plesk hold, by the names of their elements. */
import { Xml as Elements } from "@nmnmcc/wsctl/plugin";
import { Array, Predicate, Record } from "effect";
import type { Xml } from "effect/encoding";

/** The elements at a path within another one. */
export const within = (parent: Xml.Element, ...path: ReadonlyArray<string>): ReadonlyArray<Xml.Element> =>
  Array.reduce(path, Array.of(parent), (parents: ReadonlyArray<Xml.Element>, name) =>
    Array.flatMap(parents, (one) => Array.filter(Elements.elementsIn(one), (child) => child.name === name)),
  );

/** The texts within an element by their names, such as everything in `gen_info`. What has elements within is left out. */
export const textsAt = (parent: Xml.Element, ...path: ReadonlyArray<string>): Readonly<Record<string, string>> =>
  Record.fromEntries(
    Array.flatMap(Array.take(within(parent, ...path), 1), (found) =>
      Array.flatMap(Elements.elementsIn(found), (child) => {
        const content = Elements.contentOf(child);
        return Predicate.isString(content) ? [[child.name, content] as const] : [];
      }),
    ),
  );
