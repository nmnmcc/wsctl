/**
 * What a registry asks of a domain beside its contacts, such as the legal form
 * of the registrant or why they may have a name below the extension. The
 * registrar says what is asked for each of its extensions, and what is filled
 * in is kept with the domain. They are custom fields, so the same rules hold
 * in every form and at the server.
 */
import { Array, Option, Predicate, Record, Redacted, Schema, Struct } from "effect";

import {
  AskedField,
  FieldKey,
  type Kept,
  type Printed,
  printedOf,
  type Question,
  questionOf,
  Shape,
} from "./CustomFields.ts";
import { expects } from "./Problem.ts";
import { Line } from "./Text.ts";

/** What a registry may ask. None of it is a secret, as registries publish much of what they are given. */
export const RegistryShape = Schema.Union([
  Shape.cases.Line,
  Shape.cases.Choice,
  Shape.cases.Tick,
  Shape.cases.Country,
]);
export type RegistryShape = typeof RegistryShape.Type;

export const RegistryField = Schema.Struct({
  ...AskedField.fields,
  shape: RegistryShape,
  /** Whether a change reaches the registry while the domain is registered. Otherwise it keeps what it was told first. */
  isChangeable: Schema.Boolean,
});
export type RegistryField = typeof RegistryField.Type;

/** What a registrar reads of an answer, such as a code of its registry. */
const Told = Line.check(Schema.isMaxLength(200));

/** What an answer to a question of the operator is. Registrars have different words for yes and no, so a box has them too. */
export const OwnShape = Schema.Union([
  Shape.cases.Line,
  Shape.cases.Choice,
  Schema.TaggedStruct("Tick", {
    yes: Told,
    /** Nothing if the registrar is only told of a box that is ticked. */
    no: Schema.NullOr(Told),
  }),
  Shape.cases.Country,
]);
export type OwnShape = typeof OwnShape.Type;

/**
 * What the operator asks for an extension, because its registry wants to know
 * it and wsctl does not know that, or for themselves. One with the key of a
 * field of the registrar takes its place.
 */
export const OwnField = Schema.Struct({
  ...RegistryField.fields,
  shape: OwnShape,
  /** What the registrar calls it in its API. Without this, only staff read the answer. */
  parameter: Schema.NullOr(
    Schema.String.check(Schema.isPattern(/^[A-Za-z0-9][\w.:[\]-]{0,99}$/, expects("registrar_parameter"))),
  ),
});
export type OwnField = typeof OwnField.Type;

/** The questions of the operator for an extension, in the order in which they are asked. */
export const OwnFields = Schema.Array(OwnField).check(
  Schema.isMaxLength(50),
  Schema.makeFilter((fields: ReadonlyArray<OwnField>) => {
    const keys = Array.map(fields, Struct.get("key"));
    const again = Array.findFirstIndex(keys, (key, index) => Array.contains(Array.take(keys, index), key));
    return Option.match(again, {
      onNone: () => undefined,
      onSome: (index) => ({ path: [index, "key"], issue: "again" }),
    });
  }, expects("unique")),
);

/** What is asked for an extension, and by whom. */
export const ExtensionQuestions = Schema.Struct({
  /** What its registrar asks. Nothing if staff register its domains. */
  asked: Schema.Array(RegistryField),
  questions: OwnFields,
});
export type ExtensionQuestions = typeof ExtensionQuestions.Type;

/** All questions of the operator for an extension. Those that are left out are asked no more. */
export const ExtensionQuestionsInput = ExtensionQuestions.mapFields(Struct.pick(["questions"]));
export type ExtensionQuestionsInput = typeof ExtensionQuestionsInput.Type;

/** A question of the operator, as everybody else is asked it. */
const askedOf = ({ shape, ...field }: OwnField): RegistryField => ({
  ...Struct.omit(field, ["parameter"]),
  shape: shape._tag === "Tick" ? { _tag: "Tick" } : shape,
});

const isCalled =
  (key: FieldKey) =>
  (field: Pick<RegistryField, "key">): boolean =>
    field.key === key;

/** What is asked for an extension: what its registrar asks, and then what only the operator does. */
export const askedWith = (
  registrars: ReadonlyArray<RegistryField>,
  own: ReadonlyArray<OwnField>,
): ReadonlyArray<RegistryField> => [
  ...Array.map(registrars, (field) =>
    Option.match(Array.findFirst(own, isCalled(field.key)), { onNone: () => field, onSome: askedOf }),
  ),
  ...Array.map(
    Array.filter(own, ({ key }) => !Array.some(registrars, isCalled(key))),
    askedOf,
  ),
];

/**
 * What was filled in for a domain, by the keys of the fields. Nothing is kept
 * of an empty text, but a tick is kept either way: some registries take a no
 * as an answer, and what is not kept stays as the registry has it.
 */
export const RegistryValues = Schema.Record(FieldKey, Schema.Union([Schema.String, Schema.Boolean]));
export type RegistryValues = typeof RegistryValues.Type;

/** What a registrar is told of the questions of the operator, by what it calls them. */
export type Parameters = Readonly<Record<string, string>>;

const toldOf = (
  { key, parameter, shape }: OwnField,
  values: RegistryValues,
): ReadonlyArray<readonly [string, string]> => {
  const value = values[key];
  if (parameter === null || value === undefined) return [];
  if (Predicate.isString(value)) return [[parameter, value]];
  const word = shape._tag !== "Tick" ? null : value ? shape.yes : shape.no;
  return word === null ? [] : [[parameter, word]];
};

export const parametersOf = (own: ReadonlyArray<OwnField>, values: RegistryValues): Parameters =>
  Record.fromEntries(Array.flatMap(own, (field) => toldOf(field, values)));

/** A field with what a domain has of it. */
export const FilledRegistryField = Schema.Struct({
  ...RegistryField.fields,
  value: Schema.Union([Schema.String, Schema.Boolean]),
});
export type FilledRegistryField = typeof FilledRegistryField.Type;

type Given = string | boolean | Redacted.Redacted;

const keptOf = (given: Given | undefined): Kept | undefined =>
  Redacted.isRedacted(given) ? Redacted.value(given) : given;

/** What a form asks of the fields, with what was filled in already, whether it was kept or only answered. */
export const questionsWith = (
  fields: ReadonlyArray<AskedField>,
  given: Readonly<Record<string, Given>>,
): ReadonlyArray<Question> => Array.map(fields, (field) => questionOf(field, keptOf(given[field.key])));

/** What is kept of the answers to the questions. */
export const valuesOf = (questions: ReadonlyArray<Question>): RegistryValues =>
  Record.fromEntries(
    Array.flatMap(questions, (question): ReadonlyArray<readonly [FieldKey, string | boolean]> =>
      question._tag === "Secret" || question.value === "" ? [] : [[question.key, question.value]],
    ),
  );

/** What people read of answers that are not kept with anything yet. A password is not among it. */
export const answersIn = (
  fields: ReadonlyArray<AskedField>,
  given: Readonly<Record<string, Given>> = {},
): ReadonlyArray<Printed> => {
  const values = valuesOf(questionsWith(fields, given));
  return Array.getSomes(
    Array.map(fields, (field) => Option.flatMap(Record.get(values, field.key), (value) => printedOf(field, value))),
  );
};

/** The fields with the values of a domain. */
export const filledWith = (
  fields: ReadonlyArray<RegistryField>,
  values: RegistryValues,
): ReadonlyArray<FilledRegistryField> =>
  Array.map(fields, (field) => ({ ...field, value: values[field.key] ?? (field.shape._tag === "Tick" ? false : "") }));
