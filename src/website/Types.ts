/** What the types of the source are, as the compiler says that checks it. It is a program of its own, which runs beside this one. */
import type { Domain } from "@effect/docgen";
import { Array, type Cause, Effect, Option, Path, pipe } from "effect";
import * as Ast from "typescript/ast";
import { API, TypeFormatFlags } from "typescript/sync";

import { shortened } from "./Shortening.ts";

/** What can have a type that nobody has written down. */
const isDeclared = (node: Ast.Node): boolean =>
  Ast.isVariableDeclaration(node) ||
  Ast.isFunctionDeclaration(node) ||
  Ast.isExportSpecifier(node) ||
  Ast.isMethodDeclaration(node) ||
  Ast.isPropertyDeclaration(node);

/** Everything of a type, by the names that the module itself has for its parts. */
const whole: TypeFormatFlags =
  TypeFormatFlags.NoTruncation |
  TypeFormatFlags.WriteArrayAsGenericType |
  TypeFormatFlags.UseAliasDefinedOutsideCurrentScope |
  TypeFormatFlags.NoTypeReduction |
  TypeFormatFlags.AllowUniqueESSymbolType |
  TypeFormatFlags.WriteArrowStyleSignature;

/** Tells the type of what is declared at a place of some files, as far as somebody would read it. */
export const typesIn = Effect.fn("Types.typesIn")(function* (files: ReadonlyArray<string>) {
  const path = yield* Path.Path;
  const compiler = yield* Effect.acquireDisposable(Effect.sync(() => new API()));
  const { options } = compiler.parseConfigFile(path.resolve("tsconfig.json"));
  const rootFiles = Array.map(files, (file) => path.resolve(file));
  const snapshot = compiler.createSnapshot({ createPrograms: [{ rootFiles, compilerOptions: options }] });
  const { checker, program } = yield* Effect.fromOption(Array.head(snapshot.getProjects()));
  return (file: string, { column, line }: Domain.Position): Effect.Effect<string, Cause.NoSuchElementError> =>
    pipe(
      Option.fromUndefinedOr(program.getSourceFile(path.resolve(file))),
      Option.flatMap((source) =>
        Option.fromUndefinedOr(
          Ast.findAncestor(
            Ast.getTokenAtPosition(source, source.getPositionOfLineAndCharacter(line - 1, column - 1)),
            isDeclared,
          ),
        ),
      ),
      Option.map((node) => shortened(checker.typeToString(checker.getTypeAtLocation(node), node, whole))),
      Effect.fromOption,
    );
});
