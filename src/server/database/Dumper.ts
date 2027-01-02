/**
 * The whole database in one file, as `pg_dump` writes it in its custom format,
 * which `pg_restore` reads. These programs have to be on the machine, of the
 * version of the server or a newer one.
 */
import { Context, Effect, FileSystem, Layer, Redacted, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { type ModuleError, unreachable, unsupported } from "../modules/ModuleError.ts";
import * as Variables from "../Variables.ts";
import { announcement } from "./TableChanges.ts";

/** What is there instead of a backup is called so until it is gone. */
const replaced = "replaced_";

/**
 * Puts everything aside, and leaves the database as `createdb` makes one. To drop it here would take a lock for each table,
 * index and rule until the end, for which PostgreSQL has no room with its usual settings.
 */
const clearing = `
set client_min_messages = warning;
begin;
do $$
declare
  one record;
begin
  -- A database has each of them once, so none can stay with what is put aside.
  for one in
    select extname as name from pg_extension join pg_namespace on pg_namespace.oid = extnamespace
    where nspname !~ '^pg_'
  loop
    execute format('drop extension if exists %I cascade', one.name);
  end loop;
  for one in
    select oid, nspname as name from pg_namespace
    where nspname !~ '^(pg_|${replaced})' and nspname <> 'information_schema'
  loop
    execute format('alter schema %I rename to %I', one.name, '${replaced}' || one.oid);
  end loop;
end $$;
create schema public authorization pg_database_owner;
grant usage on schema public to public;
`;

/** Drops what was put aside, each table by itself. Whoever still works with one does not keep it up forever. */
const sweeping = `
set client_min_messages = warning;
set lock_timeout = '1min';
do $$
declare
  one record;
begin
  for one in
    select format('%I.%I', nspname, relname) as name from pg_class join pg_namespace on pg_namespace.oid = relnamespace
    where nspname ~ '^${replaced}' and relkind in ('r', 'p')
  loop
    execute 'drop table if exists ' || one.name || ' cascade';
    commit;
  end loop;
  for one in select nspname as name from pg_namespace where nspname ~ '^${replaced}' loop
    execute format('drop schema %I cascade', one.name);
    commit;
  end loop;
end $$;
`;

export class Dumper extends Context.Service<
  Dumper,
  {
    /** Writes the database as it is now into a file. */
    readonly dump: (file: string) => Effect.Effect<void, ModuleError>;
    /** Puts what a file has in the place of all that the database holds. If anything is wrong, nothing changes. */
    readonly restore: (file: string) => Effect.Effect<void, ModuleError>;
  }
>()("wsctl/server/database/Dumper") {
  /**
   * Works with the database of an address such as `WSCTL_DATABASE_URL`. Its
   * password goes to the programs in their environment, where nobody else on
   * the machine reads it, and not among the arguments, which everybody sees.
   */
  static readonly layerOf = (address: Redacted.Redacted) =>
    Layer.effect(
      this,
      Effect.gen(function* () {
        const files = yield* FileSystem.FileSystem;
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        // The error of `new URL` has the address in it.
        const url = yield* Effect.orDie(Effect.fromNullishOr(URL.parse(Redacted.value(address))));
        const secrets = { PGPASSWORD: Redacted.make(decodeURIComponent(url.password)) };
        url.password = "";
        const database = `--dbname=${url.href}`;

        const start = (program: string, args: ReadonlyArray<string>, stdin: ChildProcess.CommandInput = "ignore") =>
          spawner
            .spawn(ChildProcess.make(program, args, { env: secrets, extendEnv: true, stdin }))
            .pipe(
              Effect.catchTag("PlatformError", ({ message }) =>
                unsupported(`${program} cannot be started: ${message}`),
              ),
            );
        type Running = Effect.Success<ReturnType<typeof start>>;
        /** Waits until a program has ended well. */
        const ended = Effect.fnUntraced(function* (program: string, running: Running) {
          const [said, code] = yield* Effect.orDie(
            Effect.all([Stream.mkString(Stream.decodeText(running.stderr)), running.exitCode], { concurrency: 2 }),
          );
          yield* code === 0 ? Effect.void : unreachable(`${program} ended with ${code}: ${said}`);
        });

        /** Has the database do what a script says, until something in it goes wrong. */
        const reciting = (script: ChildProcess.CommandInput) =>
          start("psql", ["--no-psqlrc", "--quiet", "--set=ON_ERROR_STOP=1", "--output=/dev/null", database], script);

        return Dumper.of({
          dump: Effect.fn("Dumper.dump")(function* (file) {
            // Whoever works on something now does not do so where the file is restored, and would keep others from it there.
            const args = [
              "--format=custom",
              "--no-owner",
              "--exclude-table-data=leases",
              `--exclude-schema=${replaced}*`,
              `--file=${file}`,
              database,
            ];
            yield* ended("pg_dump", yield* start("pg_dump", args));
            // It holds everything, also where the directory is open to others.
            yield* Effect.orDie(files.chmod(file, 0o600));
          }, Effect.scoped),
          restore: Effect.fn("Dumper.restore")(function* (file) {
            const reading = yield* start("pg_restore", ["--no-owner", "--file=-", file]);
            // What was read only counts once all of it was. Without this end, `psql` changes nothing.
            const end = Effect.map(reading.exitCode, (code) =>
              Stream.make(code === 0 ? `\n${announcement};\ncommit;\n` : "\nrollback;\n"),
            );
            const script = Stream.concat(
              Stream.encodeText(Stream.make(clearing)),
              Stream.concat(reading.stdout, Stream.encodeText(Stream.unwrap(end))),
            );
            const writing = yield* reciting(script);
            yield* Effect.all([ended("psql", writing), ended("pg_restore", reading)], { concurrency: 2 });
            // The backup is in place already. What could not be dropped is with the next one.
            yield* Effect.flatMap(reciting(Stream.encodeText(Stream.make(sweeping))), (sweep) =>
              ended("psql", sweep),
            ).pipe(Effect.catch((error) => Effect.logWarning("What a backup has replaced is still there", error)));
          }, Effect.scoped),
        });
      }),
    );

  static readonly layer = Layer.unwrap(Effect.map(Variables.databaseUrl.config, Dumper.layerOf));
}
