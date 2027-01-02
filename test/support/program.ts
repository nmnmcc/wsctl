/** The program `wsctl`, run as a process of its own on an installation of its own. */
import * as NodeSocketServer from "@effect/platform-node/NodeSocketServer";
import { assert } from "@effect/vitest";
import {
  Array,
  Cause,
  Config,
  Context,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Path,
  Record,
  Schedule,
  Schema,
  Stream,
  String,
} from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { SqlClient, type SqlError } from "effect/sql";

import packageJson from "../../package.json" with { type: "json" };
import * as TestDatabase from "./database.ts";
import { leash } from "./leash.ts";

export type Environment = Readonly<Record<string, string>>;

/**
 * Starts a command in an environment that has nothing else but where Node.js keeps what it has compiled, as most of a
 * command would be compiling. It ends with the scope, and a server also with a run that is killed.
 */
export const start = Effect.fnUntraced(function* (args: ReadonlyArray<string>, env: Environment, directory = ".") {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const isServer = args[0] === "serve";
  return yield* spawner.spawn(
    ChildProcess.make("node", [...(isServer ? leash : []), "src/main.ts", ...args], {
      cwd: directory,
      env: {
        PATH: yield* Config.String("PATH"),
        NODE_COMPILE_CACHE: yield* Config.String("NODE_COMPILE_CACHE"),
        ...env,
      },
      extendEnv: false,
      stdin: isServer ? "pipe" : "ignore",
    }),
  );
});

type Running = Effect.Success<ReturnType<typeof start>>;

/** Waits until a command has ended, and answers what it said. */
export const ended = Effect.fnUntraced(function* (running: Running) {
  const textOf = (bytes: Running["stdout"]) => Stream.mkString(Stream.decodeText(bytes));
  const [out, err, code] = yield* Effect.all([textOf(running.stdout), textOf(running.stderr), running.exitCode], {
    concurrency: 3,
  });
  return { out, err, code: Number(code) };
});

/** Runs a command to its end. */
export const run = (args: ReadonlyArray<string>, env: Environment, directory?: string) =>
  Effect.scoped(Effect.flatMap(start(args, env, directory), ended));

/** A port that nothing listens on: the system has just given it to a server that is closed again. */
export const freePort = Effect.scoped(
  Effect.gen(function* () {
    const { address } = yield* NodeSocketServer.make({ port: 0, host: "127.0.0.1" });
    assert(address._tag === "InetAddressV4");
    return address.port;
  }),
);

/** Everything that wsctl needs but a database, and scripts that nobody asks for. */
export const complete = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  return {
    WSCTL_SECRET_KEY: "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
    WSCTL_URL: "https://my.example.com",
    WSCTL_TRUSTED_PROXIES: "127.0.0.1/32",
    WSCTL_DATA_DIR: yield* files.makeTempDirectoryScoped(),
    WSCTL_FONTS: yield* Config.String("WSCTL_FONTS"),
    WSCTL_VITE_URL: "http://localhost:1",
  };
});

/** The environment of an installation with a database. */
export const withDatabase = Effect.fnUntraced(function* (name: string) {
  const url = new URL(yield* Config.String("WSCTL_TEST_DATABASE_URL"));
  url.pathname = name;
  // Without a name in its address, the database is used as who runs wsctl.
  return { ...(yield* complete), USER: yield* Config.String("USER"), WSCTL_DATABASE_URL: url.href };
});

/** Looks into the database of an installation, or changes it, behind its back. */
export const meddle = <A extends object>(
  env: Environment,
  change: (sql: SqlClient.SqlClient) => Effect.Effect<ReadonlyArray<A>, SqlError.SqlError>,
) =>
  Effect.scoped(
    Effect.flatMap(
      Layer.build(TestDatabase.layerOf(String.slice(1)(new URL(env["WSCTL_DATABASE_URL"] ?? "").pathname))),
      (context) => change(Context.get(context, SqlClient.SqlClient)),
    ),
  );

/** The environment of an installation of its own, whose tables are up to date. */
export const installed = Effect.gen(function* () {
  const env = yield* withDatabase(yield* TestDatabase.copy);
  yield* meddle(env, (sql) => sql`insert into versions (version) values (${packageJson.version})`);
  return env;
});

const Package = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json));

/** What another version has more than this one. */
interface More {
  /** Statements by the names of migrations. */
  readonly migrations?: Readonly<Record<string, string>>;
  /** What stands at the end of files of the source, by their paths. */
  readonly source?: Readonly<Record<string, string>>;
}

/** A directory with wsctl as it would be with some version, but the pages of it. */
export const release = Effect.fnUntraced(function* (version: string, { migrations = {}, source = {} }: More = {}) {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* files.makeTempDirectoryScoped();
  yield* Effect.forEach(["src", "drizzle", "vite.config.ts", "tsconfig.json"], (name) =>
    files.copy(name, path.join(directory, name)),
  );
  yield* files.symlink(path.resolve("node_modules"), path.join(directory, "node_modules"));
  const about = yield* Effect.flatMap(files.readFileString("package.json"), Schema.decodeEffect(Package));
  const changed = yield* Schema.encodeEffect(Package)({ ...about, version });
  yield* files.writeFileString(path.join(directory, "package.json"), changed);
  yield* Effect.forEach(
    Record.toEntries(migrations),
    Effect.fnUntraced(function* ([name, statements]) {
      const folder = path.join(directory, "drizzle", name);
      yield* files.makeDirectory(folder);
      yield* files.writeFileString(path.join(folder, "migration.sql"), statements);
    }),
  );
  yield* Effect.forEach(Record.toEntries(source), ([name, end]) =>
    files.writeFileString(path.join(directory, name), end, { flag: "a" }),
  );
  return directory;
});

/** Builds the pages of a version. They go into its own directory. */
export const build = Effect.fnUntraced(function* (directory: string) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const code = yield* spawner.exitCode(
    ChildProcess.make("node", ["node_modules/vite/bin/vite.js", "build", "--logLevel=warn"], {
      cwd: directory,
      stdout: "ignore",
      stderr: "inherit",
    }),
  );
  assert.strictEqual(Number(code), 0);
});

/** Who may do everything in it. */
export const administrator = { email: "ada@example.com", password: "correct horse battery" };

/** The environment of an installation that is still to be made, in an empty database. */
export const untouched = Effect.gen(function* () {
  return { ...(yield* withDatabase(yield* TestDatabase.empty)), WSCTL_PORT: `${yield* freePort}` };
});

/** An installation that some version has made in an empty database. */
export const installedBy = Effect.fnUntraced(function* (directory: string) {
  const env = yield* untouched;
  const { code, err } = yield* run(
    [
      "install",
      "--company=Example Hosting",
      "--language=en",
      "--time-zone=Asia/Tokyo",
      "--currency=EUR",
      "--name=Ada",
      `--email=${administrator.email}`,
    ],
    { ...env, WSCTL_ADMIN_PASSWORD: administrator.password },
    directory,
  );
  assert.deepStrictEqual({ code, err }, { code: 0, err: "" });
  return env;
});

export const isServing = (env: Environment) =>
  HttpClient.get(`http://127.0.0.1:${env["WSCTL_PORT"]}/healthz`).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.asVoid,
  );

/** Listens to a server, which would stop at some time if nobody read what it says. */
export const attended = Effect.fnUntraced(function* (running: Running) {
  const log = Array.empty<string>();
  const complaints = Array.empty<string>();
  const end = yield* Effect.forkScoped(
    Effect.all(
      [
        running.exitCode,
        running.stdout.pipe(
          Stream.decodeText,
          Stream.splitLines,
          Stream.runForEach((line) => Effect.sync(() => log.push(line))),
        ),
        running.stderr.pipe(
          Stream.decodeText,
          Stream.runForEach((text) => Effect.sync(() => complaints.push(text))),
        ),
      ],
      { concurrency: 3 },
    ).pipe(Effect.map(([code]) => ({ code: Number(code), err: Array.join(complaints, "") }))),
  );
  return {
    running,
    /** The lines of its log until now. */
    log,
    /** How it ends, and what it says to whoever has started it. */
    end,
    /** All that it has said until now. */
    said: Effect.sync(() => Array.join([...log, ...complaints], "\n")),
  };
});

/**
 * Waits for something that a server does. How long that takes is up to the machine, so only the test that waits has a
 * limit. But a server that has ended does nothing any more. Then, and when the test has no time left, one reads what the
 * server has said.
 */
export const awaited = <A, E, R>(
  { end, said }: Effect.Success<ReturnType<typeof attended>>,
  done: Effect.Effect<A, E, R>,
) =>
  Effect.raceFirst(
    done,
    Effect.flatMap(Effect.all([Fiber.join(end), said]), ([{ code }, text]) =>
      Effect.die(new Cause.IllegalArgumentError(`The server ended with ${code}, and has said:\n${text}`)),
    ),
  ).pipe(
    Effect.onInterrupt(() => Effect.flatMap(said, (text) => Effect.logError("The server has said until now", text))),
  );

/** Tries again until it succeeds. */
export const eventually = <A, E, R>(attempt: Effect.Effect<A, E, R>) =>
  Effect.retry(attempt, Schedule.spaced("100 millis"));

/** Serves with a version, and comes back as soon as it answers. */
export const serving = Effect.fnUntraced(function* (env: Environment, directory: string) {
  const server = yield* Effect.flatMap(start(["serve"], env, directory), attended);
  yield* awaited(server, eventually(isServing(env)));
  return server;
});

/** The one thing that there is. */
export const only = <A>(all: ReadonlyArray<A>): A => {
  assert(Array.isReadonlyArrayNonEmpty(all));
  assert.strictEqual(all.length, 1);
  return all[0];
};
