/**
 * What the registries of some extensions ask, together with the parameters in
 * which a registrar is told of it, so that a registrar asks for nothing that it
 * does not pass on.
 */
import { Array, Option, pipe, Predicate, Record, String } from "effect";

import type { RegistryField, RegistryValues } from "#domain/RegistryFields";
import { extensionOf, type HostName } from "#domain/Text";

import type { Answers, Asked } from "../Registrar.ts";

/** A field, and the parameters that tell its value. */
export interface Attribute {
  readonly field: RegistryField;
  readonly told: (value: string | boolean) => Readonly<Record<string, string>>;
}

/** The attributes by the extension, such as `.co.uk`. */
export type Attributes = Readonly<Record<string, ReadonlyArray<Attribute>>>;

/** A text, as it was filled in or chosen. */
export const text = (field: RegistryField, parameter: string): Attribute => ({
  field,
  told: (value) => (Predicate.isString(value) ? { [parameter]: value } : {}),
});

/** A choice, in the words that the registrar has for what there is to choose from. */
export const coded = (field: RegistryField, parameter: string, codes: Readonly<Record<string, string>>): Attribute => ({
  field,
  told: (value) =>
    pipe(
      Option.liftPredicate(value, Predicate.isString),
      Option.flatMap((chosen) => Record.get(codes, chosen)),
      Option.match({ onNone: () => ({}), onSome: (code) => ({ [parameter]: code }) }),
    ),
});

/** A tick, in the words that the registrar has for yes and no. */
export const answer = (field: RegistryField, parameter: string, yes: string, no: string): Attribute => ({
  field,
  told: (value) => ({ [parameter]: value === true ? yes : no }),
});

/** A consent, without which there is nothing to tell. */
export const consent = (field: RegistryField, parameters: Readonly<Record<string, string>>): Attribute => ({
  field,
  told: (value) => (value === true ? parameters : {}),
});

/** What is asked for each extension, which is what the registrar tells wsctl. */
export const askedIn = (attributes: Attributes): Asked =>
  Record.map(attributes, (some) => Array.map(some, ({ field }) => field));

/** The values of a domain in the parameters of its registrar. Nothing is told of what is not known. */
export const toldOf = (attributes: Attributes, name: HostName, values: RegistryValues) =>
  Record.fromEntries(
    pipe(
      extensionOf(name),
      Option.flatMap((extension) => Record.get(attributes, extension)),
      Option.getOrElse((): ReadonlyArray<Attribute> => []),
      Array.flatMap(({ field, told }) => {
        const value = values[field.key];
        return value === undefined ? [] : Record.toEntries(told(value));
      }),
    ),
  );

/**
 * Parameters from several places. What comes later counts where a name is there again, in whatever capitals: many registrars
 * do not tell these apart, and it is up to them which of two they take.
 */
export const together = <A>(...parts: ReadonlyArray<Readonly<Record<string, A>>>): Readonly<Record<string, A>> =>
  pipe(
    Array.flatMap(parts, (part) => Record.toEntries(part)),
    Array.map((entry) => [String.toLowerCase(entry[0]), entry] as const),
    Record.fromEntries,
    Record.values,
    Record.fromEntries,
  );

/** The same together with what only the operator asks, for a registrar that takes all of it in one place. */
export const answersOf = (
  attributes: Attributes,
  name: HostName,
  { fields, parameters }: Answers,
): Readonly<Record<string, string>> => together(parameters, toldOf(attributes, name, fields));
