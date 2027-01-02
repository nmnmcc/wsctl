/**
 * How something looks to a program that sends or gets it: the type of its JSON
 * as TypeScript writes it, with what the comments of the source say of its
 * fields beside them, and what the checks of its schema expect.
 */
import { Array, Option, pipe, Predicate, Schema, SchemaAST, SchemaRepresentation, String, Struct } from "effect";
import { Multipart } from "effect/http";

import type { Dictionary } from "#server/http/Contract";
import { type Comments, silent } from "#server/http/Remarks";

type Representation = SchemaRepresentation.Representation;

const widest = 96;

/** What a form takes along. wsctl keeps it in a file of its own, of which nobody else has to know. */
const file = SchemaAST.toEncoded(Schema.toCodecJson(Multipart.PersistedFileSchema).ast);
const fileName = "File";

/** What the parts of a type refer to. */
interface Around extends Pick<Dictionary, "fieldsOf"> {
  readonly references: SchemaRepresentation.References;
  /** The names of those that contain themselves, which are written once. All others are written where they are. */
  readonly endless: ReadonlySet<string>;
}

/** What goes without saying, and what only a program would say. */
const untold = /^a finite number|^well-formed|^a string matching/;

const expected = ({ checks }: { readonly checks: ReadonlyArray<SchemaRepresentation.Check> }): ReadonlyArray<string> =>
  pipe(
    Array.flatMap(checks, ({ annotations }) => [annotations?.["expected"], annotations?.["description"]]),
    Array.filter(Predicate.isString),
    Array.filter((words) => !untold.test(words)),
    Array.map(String.replace(/^a value (?:with a )?/, "")),
  );

/** What is expected of a value as a whole, in words. What is expected of its properties stands beside them. */
const expectations = (self: Representation, around: Around): ReadonlyArray<string> => {
  const within = Array.flatMap((part: Representation) => expectations(part, around));
  switch (self._tag) {
    case "Reference": {
      const named = around.references[self.$ref];
      return named === undefined || around.endless.has(self.$ref) ? [] : expectations(named, around);
    }
    case "Suspend":
      return [];
    case "Union":
      return Array.dedupe([...expected(self), ...within(self.types)]);
    case "Arrays":
      return Array.dedupe([...expected(self), ...within(self.rest)]);
    default:
      return expected(self);
  }
};

/** Words behind the marks of a comment, on as many lines as they need. */
const commented = (words: string): string =>
  pipe(
    Array.reduce(String.split(" ")(words), Array.empty<string>(), (lines, word) => {
      const last = lines.at(-1);
      return last === undefined || last.length + word.length > widest
        ? [...lines, word]
        : [...Array.dropRight(lines, 1), `${last} ${word}`];
    }),
    Array.map((line) => `// ${line}`),
    Array.join("\n"),
  );

const isLong = (text: string): boolean => text.length > widest || String.includes("\n")(text);

const indented = String.replaceAll("\n", "\n  ");

/** One of several types, with what is said of it. */
interface Alternative {
  readonly type: string;
  readonly words: string;
}

/** A choice stays on its line if that is short and nothing is said of it, or if there is a single long one, such as something or nothing. */
const listed = (alternatives: ReadonlyArray<Alternative>): string => {
  const types = Array.map(alternatives, ({ type }) => type);
  const line = Array.join(types, " | ");
  const isSaid = Array.some(alternatives, ({ words }) => words !== "");
  return isSaid || (isLong(line) && Array.filter(types, isLong).length !== 1)
    ? Array.join(
        Array.map(alternatives, ({ type, words }) =>
          indented(`${words === "" ? "" : `\n${commented(words)}`}\n| ${type}`),
        ),
        "",
      )
    : line;
};

/** The tag of something that says itself which of several it is. */
const tagOf = (self: Representation): string | undefined =>
  self._tag === "Objects"
    ? Option.getOrUndefined(
        Array.findFirst(self.propertySignatures, ({ name, type }) =>
          name === "_tag" && type._tag === "Literal" && Predicate.isString(type.literal)
            ? Option.some(type.literal)
            : Option.none(),
        ),
      )
    : undefined;

const property =
  (comments: Comments, around: Around) =>
  ({ isOptional, name, type }: SchemaRepresentation.PropertySignature): string => {
    const field = globalThis.String(name);
    const written = write(type, around, comments.within(field));
    const line = `${field}${isOptional ? "?" : ""}:${String.startsWith("\n")(written) ? "" : " "}${written};`;
    const expects = Array.join(expectations(type, around), "; ");
    const notes = Array.filter([comments.of(field) ?? "", expects], String.isNonEmpty);
    return Array.isReadonlyArrayEmpty(notes)
      ? line
      : isLong(written) || isLong(`${line}${Array.join(notes, " ")}`)
        ? Array.join([...Array.map(notes, commented), line], "\n")
        : `${line} // ${Array.join(notes, " ")}`;
  };

const write = (self: Representation, around: Around, comments: Comments): string => {
  const within = (part: Representation) => write(part, around, comments);
  switch (self._tag) {
    case "String":
      return "string";
    case "Number":
      return "number";
    case "Boolean":
      return "boolean";
    case "Null":
      return "null";
    case "Void":
    case "Undefined":
      return "undefined";
    case "Literal":
      return Predicate.isString(self.literal) ? `"${self.literal}"` : `${self.literal}`;
    case "TemplateLiteral":
      return `\`${Array.join(
        Array.map(self.parts, (part) =>
          part._tag === "Literal" ? globalThis.String(part.literal) : `\${${within(part)}}`,
        ),
        "",
      )}\``;
    case "Reference": {
      const named = around.references[self.$ref];
      return named === undefined || around.endless.has(self.$ref) || self.$ref === fileName
        ? self.$ref
        : write(named, around, around.fieldsOf(self.$ref));
    }
    case "Suspend":
      return within(self.thunk);
    case "Union":
      return listed(
        Array.map(self.types, (type) => {
          const tag = tagOf(type);
          return { type: within(type), words: (tag === undefined ? undefined : comments.of(tag)) ?? "" };
        }),
      );
    case "Arrays": {
      const all = [
        ...Array.map(self.elements, ({ isOptional, type }) => `${within(type)}${isOptional ? "?" : ""}`),
        ...Array.map(self.rest, (type) => `...Array<${within(type)}>`),
      ];
      const [rest] = self.rest;
      return self.elements.length === 0 && rest !== undefined ? `Array<${within(rest)}>` : `[${Array.join(all, ", ")}]`;
    }
    case "Objects": {
      const lines = [
        ...Array.map(self.propertySignatures, property(comments.tagged(tagOf(self)), around)),
        ...Array.map(self.indexSignatures, ({ parameter, type }) => `[name: ${within(parameter)}]: ${within(type)};`),
      ];
      return lines.length === 0
        ? "{}"
        : `{${Array.join(
            Array.map(lines, (line) => `\n  ${indented(line)}`),
            "",
          )}\n}`;
    }
    // JSON has no other values, and schemas that hold some have a form for them in it.
    default:
      return "unknown";
  }
};

/** What a type refers to itself. */
const namedIn = (self: Representation): ReadonlyArray<string> => {
  switch (self._tag) {
    case "Reference":
      return [self.$ref];
    case "Suspend":
      return namedIn(self.thunk);
    case "Union":
      return Array.flatMap(self.types, namedIn);
    case "Arrays":
      return Array.flatMap([...Array.map(self.elements, ({ type }) => type), ...self.rest], namedIn);
    case "Objects":
      return Array.flatMap([...self.propertySignatures, ...self.indexSignatures], ({ type }) => namedIn(type));
    default:
      return [];
  }
};

/** What it refers to by way of others as well. */
const reachedFrom = (self: Representation, references: SchemaRepresentation.References): ReadonlySet<string> => {
  const reached = new Set<string>();
  const open = [...namedIn(self)];
  for (let name = open.pop(); name !== undefined; name = open.pop()) {
    const named = references[name];
    if (reached.has(name) || named === undefined) continue;
    reached.add(name);
    open.push(...namedIn(named));
  }
  return reached;
};

/** The type of the JSON that stands for a schema, with what is said of it where it has no name. Nothing if it has none. */
export const of =
  ({ fieldsOf, labelled }: Dictionary) =>
  (schema: Schema.Constraint, comments: Comments = silent): Option.Option<string> => {
    const { references, representation } = SchemaRepresentation.toRepresentation(Schema.toCodecJson(schema).ast, {
      referencePolicy: (given) => (SchemaAST.toEncoded(given.ast) === file ? fileName : labelled(given)),
    });
    const endless = new Set(
      Array.filter(Struct.keys(references), (name) => {
        const named = references[name];
        return named !== undefined && reachedFrom(named, references).has(name);
      }),
    );
    const around = { references, endless, fieldsOf };
    return pipe(
      representation,
      Option.liftPredicate(({ _tag }) => _tag !== "Void"),
      Option.map((root) => {
        const needed = Array.intersection([...endless], [...reachedFrom(root, references)]);
        return Array.join(
          [
            write(root, around, comments),
            ...Array.flatMap(needed, (name) => {
              const named = references[name];
              return named === undefined ? [] : [`type ${name} = ${write(named, around, fieldsOf(name))};`];
            }),
          ],
          "\n\n",
        );
      }),
    );
  };
