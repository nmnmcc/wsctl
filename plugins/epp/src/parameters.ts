/**
 * What only the operator asks, for a registry that has an extension of its own for it. They name each element by the end of the
 * name of the extension, and by the way to it in brackets: `idn-1.0[create][table]` is the element `table` in `create`. With
 * `contact.` in front it goes with the contact of the registrant, and else with the domain.
 *
 * Only an extension is spoken that the server offers, only names become names, and an answer never is anything but text. So
 * nobody can say more with it than the operator has asked. Attributes cannot be told.
 */
import { Failure, type Registrar } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, pipe, Record, Result, String } from "effect";

import { type Element, element, having } from "./Elements.ts";
import type { Session } from "./Session.ts";

type Path = Array.NonEmptyReadonlyArray<string>;

/** The way to an element, and what stands there. */
type Way = readonly [path: Path, text: string];

export interface Told {
  readonly isOfContact: boolean;
  readonly extension: string;
  readonly path: Path;
  readonly text: string;
}

const shape = /^(?<contact>contact\.)?(?<extension>[\w.-]+)(?<path>(?:\[[A-Za-z_][\w.-]*\])+)$/;

const commands = ["create", "transfer", "update"] as const;
type Command = (typeof commands)[number];

export const toldOf = (
  parameters: Registrar.Answers["parameters"],
): Effect.Effect<ReadonlyArray<Told>, Failure.ModuleError> =>
  Effect.forEach(Record.toEntries(parameters), ([name, text]) => {
    const { contact, extension, path = "" } = shape.exec(name)?.groups ?? {};
    const names = pipe(String.split(/[[\]]+/)(path), Array.filter(String.isNonEmpty));
    return extension !== undefined && Array.isReadonlyArrayNonEmpty(names)
      ? Effect.succeed({ isOfContact: contact !== undefined, extension, path: names, text })
      : Failure.refused(`The parameter ${name} names no element of an extension, as idn-1.0[create][table] does.`);
  });

/** The prefix of all such elements. Each of them says for itself what it stands for. */
const prefix = "own";

/** The elements at the ends of the ways, where ways that begin alike share what they have in common. */
const elementsAt = (ways: ReadonlyArray<Way>): ReadonlyArray<Element> =>
  Array.flatMap(Array.dedupe(Array.map(ways, ([[first]]) => first)), (name) => {
    const [deeper, texts] = Array.partition(
      Array.filter(ways, ([[first]]) => first === name),
      ([[, ...rest], text]): Result.Result<Way, string> =>
        Array.isReadonlyArrayNonEmpty(rest) ? Result.succeed([rest, text]) : Result.fail(text),
    );
    return [
      ...Array.map(texts, (text) => element(`${prefix}:${name}`, text)),
      ...(Array.isReadonlyArrayNonEmpty(deeper) ? [element(`${prefix}:${name}`, ...elementsAt(deeper))] : []),
    ];
  });

/** Whether something goes with a command: the one that its way names, or each if it names none. */
const isFor =
  (command: Command) =>
  ({ path }: Told): boolean => {
    const named = Array.intersection(commands, path);
    return Array.isReadonlyArrayEmpty(named) || Array.contains(named, command);
  };

/** What goes along with a command for a domain or for a contact. */
export const extending = (
  { namespaceOf }: Session,
  told: ReadonlyArray<Told>,
  { command, isOfContact }: { readonly command: Command; readonly isOfContact: boolean },
): Effect.Effect<ReadonlyArray<Element>, Failure.ModuleError> => {
  const meant = Array.filter(told, (one) => one.isOfContact === isOfContact && isFor(command)(one));
  return Effect.map(
    Effect.forEach(Array.dedupe(Array.map(meant, ({ extension }) => extension)), (extension) =>
      Effect.map(namespaceOf(extension), (uri) =>
        pipe(
          Array.filter(meant, (one) => one.extension === extension),
          Array.map(({ path, text }): Way => [path, text]),
          elementsAt,
          Array.map((root) => having({ [`xmlns:${prefix}`]: uri }, root)),
        ),
      ),
    ),
    Array.flatten,
  );
};
