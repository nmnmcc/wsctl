/** The checks of a schema, for whoever wants to know that each of them has words for what is wrong. */
import { Array, HashSet, pipe, type SchemaAST } from "effect";

/** Parts that have no name of their own. */
const unnamed = (parts: ReadonlyArray<SchemaAST.AST>) => Array.map(parts, (part) => ["", part] as const);

/** What a schema is made of, with the way to it where it is a field. */
const partsOf = (ast: SchemaAST.AST): ReadonlyArray<readonly [string, SchemaAST.AST]> => {
  switch (ast._tag) {
    case "Arrays":
      return unnamed([...ast.elements, ...ast.rest]);
    case "Objects":
      return [
        ...Array.map(ast.propertySignatures, ({ name, type }) => [`.${globalThis.String(name)}`, type] as const),
        ...unnamed(Array.flatMap(ast.indexSignatures, ({ parameter, type }) => [parameter, type])),
      ];
    case "Union":
      return unnamed(ast.types);
    case "Declaration":
      return unnamed(ast.typeParameters);
    case "Suspend":
      return unnamed([ast.thunk()]);
    default:
      return [];
  }
};

const filtersOf = (check: SchemaAST.Check<unknown>): ReadonlyArray<SchemaAST.Filter<unknown>> =>
  check._tag === "Filter" ? [check] : Array.flatMap(check.checks, filtersOf);

/** Every check in a schema, with the path to it. */
export const checksIn = (
  ast: SchemaAST.AST,
  path: string,
  above: HashSet.HashSet<SchemaAST.AST> = HashSet.empty(),
): ReadonlyArray<{ readonly path: string; readonly check: SchemaAST.Filter<unknown> }> =>
  HashSet.has(above, ast)
    ? []
    : [
        ...pipe(
          ast.checks ?? [],
          Array.flatMap(filtersOf),
          Array.map((check) => ({ path, check })),
        ),
        ...Array.flatMap(partsOf(ast), ([way, part]) => checksIn(part, path + way, HashSet.add(above, ast))),
        ...Array.flatMap(ast.encoding ?? [], ({ to }) => checksIn(to, path, HashSet.add(above, ast))),
      ];
