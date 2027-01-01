/**
 * Writes what the comments and the types of the source say as Markdown, a file for each module:
 * `node src/website/source.ts <directory>`. What was in the directory is gone then. It waits for the compiler most of the
 * time, so a process of its own does it, beside which the rest of the site is made.
 */
import { Configuration, Domain, Parser, Printer } from "@effect/docgen";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Array, Effect, FileSystem, Layer, Option, Path, Schema, Stdio, String, Struct } from "effect";

import { fileAt, name, site } from "./Project.ts";
import { typesIn } from "./Types.ts";

/** What another program can call. The rest is pages, words, the demo, this site, and what begins a process. */
const sources = [
  "src/**/*.ts",
  "!src/main.ts",
  // To write down its type, that of the whole server would have to be found out, which takes minutes.
  "!src/cli/Serving.ts",
  "!src/{demo,website,components,customer,staff,entrance}/**",
  "!src/localization/catalogs/**",
  "!src/server/database/schema/**",
  "!src/server/documents/worker.ts",
  "!src/server/http/**",
];

/**
 * `docgen` wants to be told all of this. Of what is used of it here, only the options and the links make a difference. It reads
 * comments and names with a compiler written in JavaScript, which would take minutes and gigabytes to know the types of the whole
 * source. So it sees nothing but the modules themselves, and `Types.ts` says what the types are.
 */
const configuration = Configuration.Configuration.of({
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
  parseCompilerOptions: {
    allowImportingTsExtensions: true,
    module: "esnext",
    moduleResolution: "bundler",
    noLib: true,
    noResolve: true,
    target: "esnext",
    types: [],
  },
  examplesCompilerOptions: {},
});

type TypeAt = Effect.Success<ReturnType<typeof typesIn>>;

/** Puts the types in place of those that `docgen` could not know. */
const typed = Effect.fnUntraced(function* (module: Domain.Module, typeAt: TypeAt) {
  const file = module.source.sourceFile.getFilePath();
  /** Such as `declare const make: any`, of which all but the type is right. */
  const signatureOf = ({ position, signature }: Domain.DocEntry) => {
    const [before] = String.split(": ")(signature);
    return Effect.map(typeAt(file, position), (type) => `${before}: ${type}`);
  };
  const entries = Effect.forEach((one: Domain.DocEntry) =>
    Effect.map(signatureOf(one), (signature) => new Domain.DocEntry(one.name, one.doc, signature, one.position)),
  );
  return new Domain.Module(
    module.source,
    module.name,
    module.doc,
    module.path,
    yield* Effect.forEach(
      module.classes,
      Effect.fnUntraced(function* ({ doc, methods, name: own, position, properties, signature, staticMethods }) {
        return new Domain.Class(
          own,
          doc,
          signature,
          position,
          yield* entries(methods),
          yield* entries(staticMethods),
          yield* entries(properties),
        );
      }),
    ),
    module.interfaces,
    yield* Effect.forEach(module.functions, (one) =>
      Effect.map(signatureOf(one), (signature) => new Domain.Function(one.name, one.doc, signature, one.position)),
    ),
    module.typeAliases,
    yield* Effect.forEach(module.constants, (one) =>
      Effect.map(signatureOf(one), (signature) => new Domain.Constant(one.name, one.doc, signature, one.position)),
    ),
    yield* Effect.forEach(module.exports, (one) =>
      one.isNamespaceExport
        ? Effect.succeed(one)
        : Effect.map(
            signatureOf(one),
            (signature) => new Domain.Export(one.name, one.doc, signature, one.position, false),
          ),
    ),
    module.namespaces,
  );
});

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
  const files = yield* fs.glob(sources);
  const typeAt = yield* typesIn(files);
  const read = yield* Parser.parseFiles(Array.map(files, (file) => new Domain.File(file, ""))).pipe(
    Effect.provideService(Configuration.Configuration, configuration),
  );
  const modules = yield* Effect.forEach(read, (module) => typed(module, typeAt));
  yield* fs.remove(directory, { recursive: true, force: true });
  yield* Effect.forEach(
    Array.map(modules, defining(modules)),
    Effect.fnUntraced(function* (module) {
      const file = path.join(...module.path);
      const written = path.join(directory, `${path.relative("src", file)}.md`);
      const words = yield* Effect.provideService(Printer.printModule(module), Configuration.Configuration, {
        ...configuration,
        // It links to files by their names alone.
        srcLink: fileAt(`${path.dirname(file)}/`),
      });
      yield* fs.makeDirectory(path.dirname(written), { recursive: true });
      yield* fs.writeFileString(written, words);
    }),
    { discard: true },
  );
}).pipe(Effect.scoped, Effect.provide(Layer.merge(NodeServices.layer, Domain.Process.layer)), NodeRuntime.runMain);
