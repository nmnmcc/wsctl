/**
 * Writes what the comments and the types of the source say as Markdown, a file for each module:
 * `node src/website/source.ts <directory>`. What was in the directory is gone then. To know the types takes most of the time
 * in which the site is made, and some gigabytes, so a process of its own does it.
 */
import { Configuration, Domain, Parser, Printer } from "@effect/docgen";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Array, Effect, FileSystem, Layer, Option, Path, Schema, Stdio, Struct } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { fileAt, name, site } from "./Project.ts";

/** What another program can call. The rest is pages, words, the demo, this site, and what begins a process. */
const sources = [
  "src/**/*.ts",
  "!src/main.ts",
  "!src/{demo,website,components,customer,staff,entrance}/**",
  "!src/localization/catalogs/**",
  "!src/server/database/schema/**",
  "!src/server/documents/worker.ts",
  "!src/server/http/**",
];

const Project = Schema.fromJsonString(Schema.Struct({ compilerOptions: Schema.Record(Schema.String, Schema.Unknown) }));

/** How the compiler sees the source. */
const compilerOptions = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const shown = yield* spawner.string(ChildProcess.make("pnpm", ["exec", "tsc", "--showConfig"]));
  return (yield* Schema.decodeEffect(Project)(shown)).compilerOptions;
});

/** `docgen` wants to be told all of this. Of what is used of it here, only the options and the links make a difference. */
const configuration = Effect.map(compilerOptions, (parseCompilerOptions) =>
  Configuration.Configuration.of({
    projectName: name,
    projectHomepage: site.href,
    srcLink: fileAt("src/"),
    srcDir: "src",
    outDir: "",
    theme: Configuration.DEFAULT_THEME,
    enableSearch: false,
    enforceDescriptions: false,
    enforceExamples: false,
    enforceVersion: false,
    tscExecutable: "tsc",
    runExamples: false,
    exclude: [],
    parseCompilerOptions,
    examplesCompilerOptions: {},
  }),
);

/**
 * Puts what a module exports from another one in place of the mere name of it, with its comment. `docgen` would only write that
 * `Event` is of the type `Event`. What comes from none of the modules, as from a package, stays a name.
 */
const defining = (modules: ReadonlyArray<Domain.Module>) => {
  const byFile = new Map(
    Array.map(modules, (module): [string, Domain.Module] => [module.source.sourceFile.getFilePath(), module]),
  );
  return (module: Domain.Module): Domain.Module => {
    const declared = module.source.sourceFile.getExportedDeclarations();
    /** The modules in which something is defined that this one exports from elsewhere. */
    const originsOf = ({ isNamespaceExport, name: own }: Domain.Export): ReadonlyArray<Domain.Module> => {
      const files = Array.map(declared.get(own) ?? [], (one): string => one.getSourceFile().getFilePath());
      return isNamespaceExport
        ? []
        : Array.getSomes(Array.map(Array.dedupe(files), (file) => Option.fromNullishOr(byFile.get(file))));
    };
    const from = <A extends { readonly name: string }>(entriesOf: (origin: Domain.Module) => ReadonlyArray<A>) =>
      Array.flatMap(module.exports, (one) =>
        Array.flatMap(originsOf(one), (origin) => Array.filter(entriesOf(origin), (entry) => entry.name === one.name)),
      );
    const classes = from(Struct.get("classes"));
    const interfaces = from(Struct.get("interfaces"));
    const functions = from(Struct.get("functions"));
    const typeAliases = from(Struct.get("typeAliases"));
    const constants = from(Struct.get("constants"));
    const found = Array.map(
      [...classes, ...interfaces, ...functions, ...typeAliases, ...constants],
      Struct.get("name"),
    );
    return new Domain.Module(
      module.source,
      module.name,
      module.doc,
      module.path,
      [...module.classes, ...classes],
      [...module.interfaces, ...interfaces],
      [...module.functions, ...functions],
      [...module.typeAliases, ...typeAliases],
      [...module.constants, ...constants],
      Array.filter(module.exports, (one) => !Array.contains(found, one.name)),
      module.namespaces,
    );
  };
};

Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { args } = yield* Stdio.Stdio;
  const [directory] = yield* Schema.decodeUnknownEffect(Schema.Tuple([Schema.String]))(yield* args);
  const usual = yield* configuration;
  const files = Array.map(yield* fs.glob(sources), (file) => new Domain.File(file, ""));
  const modules = yield* Effect.provideService(Parser.parseFiles(files), Configuration.Configuration, usual);
  yield* fs.remove(directory, { recursive: true, force: true });
  yield* Effect.forEach(
    Array.map(modules, defining(modules)),
    Effect.fnUntraced(function* (module) {
      const file = path.join(...module.path);
      const written = path.join(directory, `${path.relative("src", file)}.md`);
      const words = yield* Effect.provideService(Printer.printModule(module), Configuration.Configuration, {
        ...usual,
        // It links to files by their names alone.
        srcLink: fileAt(`${path.dirname(file)}/`),
      });
      yield* fs.makeDirectory(path.dirname(written), { recursive: true });
      yield* fs.writeFileString(written, words);
    }),
    { discard: true },
  );
}).pipe(Effect.provide(Layer.merge(NodeServices.layer, Domain.Process.layer)), NodeRuntime.runMain);
