/**
 * What is said of a request that does not fit its schema: what belongs there, in the words of the API. Effect says much of
 * it in those of the schema that has read it, which whoever calls never sees.
 */
import { Array, Function, Option, Order, pipe, Predicate, SchemaAST, SchemaIssue, String, Struct } from "effect";

import { canLeaveOut } from "#domain/AllBut";

interface Misfit {
  readonly path: ReadonlyArray<PropertyKey>;
  readonly message: string;
}

/** A longer list is not told, and its length is. The reference has it. */
const mostNamed = 30;

/** A name that somebody has written wrongly differs from the one that is meant by so many letters at most. */
const slips = 2;

/** How many letters have to change, come or go before one word is another. */
const distance = (one: string, other: string): number =>
  Array.lastNonEmpty(
    Array.reduce(
      Array.fromIterable(one),
      Array.makeBy(other.length + 1, Function.identity),
      (above, letter): Array.NonEmptyArray<number> =>
        Array.scan(
          Array.zip(Array.fromIterable(other), Array.zip(above, Array.drop(above, 1))),
          Array.headNonEmpty(above) + 1,
          (left, [wanted, [diagonal, up]]) => Math.min(left + 1, up + 1, diagonal + (letter === wanted ? 0 : 1)),
        ),
    ),
  );

const nearest = (names: ReadonlyArray<string>, sent: string): Option.Option<string> =>
  pipe(
    names,
    Array.map((name) => ({ name, far: distance(String.toLowerCase(sent), String.toLowerCase(name)) })),
    Array.filter(({ far }) => far <= slips),
    Array.sortWith(({ far }) => far, Order.Number),
    Array.head,
    Option.map(Struct.get("name")),
  );

const oneOf = (names: ReadonlyArray<string>, sent: unknown): string => {
  const meant = Predicate.isString(sent) ? nearest(names, sent) : Option.none();
  const known =
    names.length > mostNamed
      ? `one of ${names.length} names, which the reference has`
      : names.length === 1
        ? Array.join(names, "")
        : `one of ${Array.join(names, ", ")}`;
  return `${known}${Option.match(meant, { onNone: () => "", onSome: (name) => `. Did you mean ${name}?` })}`;
};

const membersOf = ({ types }: SchemaAST.Union): ReadonlyArray<SchemaAST.AST> =>
  Array.flatMap(types, (member) => (SchemaAST.isUnion(member) ? membersOf(member) : [member]));

/** What tells a form from the others. */
const tagOf = (form: SchemaAST.AST): Option.Option<string> => {
  const written = SchemaAST.toEncoded(form);
  return SchemaAST.isObjects(written)
    ? pipe(
        Array.findFirst(written.propertySignatures, ({ name }) => name === "_tag"),
        Option.flatMap(({ type }) => (SchemaAST.isLiteral(type) ? Option.some(`${type.literal}`) : Option.none())),
      )
    : Option.none();
};

const partOf = (whole: unknown, key: PropertyKey): unknown =>
  Predicate.hasProperty(whole, key) ? whole[key] : undefined;

/** What belongs where something is that is none of several things. */
const choice = (issue: SchemaIssue.AnyOf, sent: unknown): string => {
  const members = membersOf(issue.ast);
  const others = Array.filter(members, Predicate.not(SchemaAST.isNull));
  const orNull = others.length < members.length ? " or null" : "";
  const values = Array.filter(others, SchemaAST.isLiteral);
  if (values.length === others.length) {
    return `Expected${orNull === "" ? "" : " null or"} ${oneOf(
      Array.map(values, ({ literal }) => `${literal}`),
      sent,
    )}`;
  }
  const tags = Array.getSomes(Array.map(others, tagOf));
  return tags.length === others.length
    ? `Expected an object${orNull}, whose _tag is ${oneOf(tags, partOf(sent, "_tag"))}`
    : SchemaIssue.defaultLeafHook(new SchemaIssue.InvalidType(issue.ast));
};

/** Whoever has sent a name that is not known learns which ones are. */
const problemsOf = SchemaIssue.makeFormatterStandardSchemaV1({
  leafHook: (issue) =>
    issue._tag === "MissingKey"
      ? "Required"
      : issue._tag === "UnexpectedKey" && SchemaAST.isObjects(issue.ast)
        ? `Unknown. Known are ${Array.join(Array.map(issue.ast.propertySignatures, Function.flow(Struct.get("name"), globalThis.String)), ", ")}`
        : SchemaIssue.defaultLeafHook(issue),
});

const keyOf = (segment: PropertyKey | { readonly key: PropertyKey }): PropertyKey =>
  Predicate.isObject(segment) ? segment.key : segment;

/** All that an issue says, each with where that is in what was sent. */
export const misfitsIn = (
  issue: SchemaIssue.Issue,
  sent: unknown,
  path: ReadonlyArray<PropertyKey> = [],
): ReadonlyArray<Misfit> => {
  switch (issue._tag) {
    case "Pointer":
      return misfitsIn(issue.issue, Array.reduce(issue.path, sent, partOf), [...path, ...issue.path]);
    case "Encoding":
      return misfitsIn(issue.issue, sent, path);
    case "Composite":
      return Array.flatMap(issue.issues, (each) => misfitsIn(each, sent, path));
    case "AnyOf": {
      if (Array.isReadonlyArrayEmpty(issue.issues)) return [{ path, message: choice(issue, sent) }];
      if (!canLeaveOut(issue.ast)) return Array.flatMap(issue.issues, (each) => misfitsIn(each, sent, path));
      // What is left out is the same as what is asked for, and is said of both at once.
      const value = Predicate.isString(sent) ? String.replace(/^-/u, "")(sent) : sent;
      return Array.map(
        Array.flatMap(Array.takeRight(issue.issues, 1), (each) => misfitsIn(each, value, path)),
        ({ message, ...misfit }) => ({
          ...misfit,
          message: `${message}${String.endsWith("?")(message) ? "" : "."} With - before it, it asks for all others`,
        }),
      );
    }
    default:
      return Array.map(problemsOf(issue).issues, ({ message, path: within = [] }) => ({
        path: [...path, ...Array.map(within, keyOf)],
        message,
      }));
  }
};
