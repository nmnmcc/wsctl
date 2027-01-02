/** Writes a plugin for someone to go on from: a package that compiles, passes its own tests, and loads. */
import { Effect, FileSystem, flow, Path, Record, Schema, String } from "effect";

import type { ModuleName } from "#domain/Modules";
import { schemaOf } from "#domain/Plugins";

import packageJson from "../../../package.json" with { type: "json" };

/** What a new plugin brings. There is a template for each. */
export const kinds = ["authority", "connector", "gateway", "page", "panel", "registrar"] as const;
/** A bare one brings nothing yet. */
export type Kind = (typeof kinds)[number] | "bare";

const Dependencies = Schema.Record(Schema.String, Schema.String);

const Needed = Schema.fromJsonString(Schema.Struct({ devDependencies: Dependencies, peerDependencies: Dependencies }));
/** All of a `package.json`, whose order stays as it is. */
const Manifest = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json), { space: 2 });

const Versioned = Schema.fromJsonString(Schema.Struct({ version: Schema.String }));

/** Is read by whoever opens the file. */
const places =
  "# Where wsctl and its packages are on this machine. On another one, wsctl plugins new writes other places.";

/** What pnpm takes from elsewhere than its registry. JSON is YAML as well. */
const Workspace = Schema.fromJsonString(Schema.Struct({ overrides: Dependencies }), { space: 2 });

/**
 * Makes a plugin in a new folder of its name, and answers with where that is.
 * It is developed with the wsctl that made it and the packages of that, so
 * nothing has to be fetched, and there is one Effect in its tests. Where they
 * are on this machine stands beside the package and not in it, as others read
 * that once it is published.
 */
export const make = Effect.fn("Scaffold.make")(function* (name: ModuleName, kind: Kind, parent: string) {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const own = path.join(import.meta.dirname, "../../..");
  const template = path.join(own, "plugins/templates", kind);
  const into = path.join(parent, name);

  const rooted = (dependency: string) =>
    dependency === packageJson.name ? own : path.join(own, "node_modules", dependency);
  const rangeOf = (dependency: string) =>
    files.readFileString(path.join(rooted(dependency), "package.json")).pipe(
      Effect.flatMap(Schema.decodeEffect(Versioned)),
      Effect.map(({ version }) => `^${version}`),
    );
  const ranged = (dependencies: typeof Dependencies.Type) =>
    Effect.all(Record.map(dependencies, (_, dependency) => rangeOf(dependency)));
  const withDependencies = Effect.fnUntraced(function* (text: string) {
    const { devDependencies, peerDependencies } = yield* Schema.decodeEffect(Needed)(text);
    const overrides = Record.map(devDependencies, (_, dependency) => `link:${rooted(dependency)}`);
    const workspace = yield* Schema.encodeEffect(Workspace)({ overrides });
    yield* files.writeFileString(path.join(into, "pnpm-workspace.yaml"), `${places}\n${workspace}\n`);
    return yield* Schema.encodeEffect(Manifest)({
      ...(yield* Schema.decodeEffect(Manifest)(text)),
      devDependencies: yield* ranged(devDependencies),
      peerDependencies: yield* ranged(peerDependencies),
    });
  });
  const renamed = flow(
    String.replaceAll("acme", name),
    String.replaceAll("Acme", String.capitalize(String.replaceAll(name, "-", " "))),
  );

  yield* files.makeDirectory(into);
  yield* Effect.forEach(
    yield* files.glob(["*.json", "{src,test}/**/*.ts", "drizzle/**/*.{json,sql}"], { root: template }),
    Effect.fnUntraced(function* (file) {
      const found = yield* files.readFileString(path.join(template, file));
      // Migrations know the plugin by the schema of its tables alone.
      const text = String.startsWith("drizzle")(file)
        ? String.replaceAll(found, "acme", schemaOf(name))
        : renamed(found);
      const to = path.join(into, file);
      yield* files.makeDirectory(path.dirname(to), { recursive: true });
      yield* files.writeFileString(to, file === "package.json" ? `${yield* withDependencies(text)}\n` : text);
    }),
    { discard: true },
  );
  return into;
});
