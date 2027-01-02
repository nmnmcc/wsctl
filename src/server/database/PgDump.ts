/**
 * Writes the database as `pg_dump` does in its custom format, which
 * `pg_restore` reads. These programs have to be on the machine, of the
 * version of the server or a newer one.
 */
import { PgClient } from "@effect/sql-pg";
import { Context, Effect, FileSystem, Layer, Redacted, Stream, String } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { unreachable, unsupported } from "../modules/ModuleError.ts";
import * as Variables from "../Variables.ts";
import { troubleAt } from "./Address.ts";
import { Database } from "./Database.ts";
import { Dumper } from "./Dumper.ts";
import * as Postgres from "./Postgres.ts";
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

/** PostgreSQL cuts the names of databases off after so many bytes. */
const longestName = 63;
const suffix = "_test";

/** Says what to do about it, as PostgreSQL itself only says that it is not allowed. */
const mayMake = `
do $$ begin
  if not (select rolsuper or rolcreatedb from pg_roles where rolname = current_user) then
    raise exception 'The role % may make no databases. Allow it: ALTER ROLE % CREATEDB;', current_user, quote_ident(current_user);
  end if;
end $$;
`;

const literal = (text: string) => `'${String.replaceAll("'", "''")(text)}'`;
const identifier = (name: string) => `"${String.replaceAll('"', '""')(name)}"`;

/**
 * The database beside another one, in which a backup of that is tested. Its name alone does not say that wsctl has made
 * it, as others may have one that is called so. So it has a mark, and without that wsctl never drops it.
 */
const besideOf = (own: string) => {
  const name = `${String.takeLeft(longestName - suffix.length)(own)}${suffix}`;
  const mark = literal(`wsctl has made this to test a backup of ${own}, and drops it again.`);
  const drop = `
select format('drop database %I with (force)', datname) from pg_database
where datname = ${literal(name)}::name and shobj_description(oid, 'pg_database') = ${mark} \\gexec
`;
  return {
    name,
    drop,
    // One that was left behind goes first.
    make: `${drop}
select set_config('wsctl.beside', ${literal(name)}::name::text, false);
do $$ begin
  if exists (select from pg_database where datname = current_setting('wsctl.beside')) then
    raise exception 'wsctl has not made the database %, so it stays as it is, and no backup is tested in its place. Rename it or, if nobody needs it, drop it: DROP DATABASE %;',
      current_setting('wsctl.beside'), quote_ident(current_setting('wsctl.beside'));
  end if;
end $$;
create database ${identifier(name)} encoding 'UTF8' template template0;
comment on database ${identifier(name)} is ${mark};
`,
  };
};

/**
 * What the programs do with the database of an address such as `WSCTL_DATABASE_URL`. Its password goes to them in their
 * environment, where nobody else on the machine reads it, and not among the arguments, which everybody sees.
 */
const withDatabase = Effect.fnUntraced(function* (address: Redacted.Redacted) {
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
      .pipe(Effect.catchTag("PlatformError", ({ message }) => unsupported(`${program} cannot be started: ${message}`)));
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

  /** The same with a script that says everything at once. */
  const recite = (script: string) =>
    Effect.scoped(
      Effect.flatMap(reciting(Stream.encodeText(Stream.make(script))), (running) => ended("psql", running)),
    );

  return {
    recite,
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
    restore: Effect.fn("Dumper.restore")(function* (file, script = "") {
      const reading = yield* start("pg_restore", ["--no-owner", "--file=-", file]);
      // What was read only counts once all of it was. Without this end, `psql` changes nothing. What `pg_restore` writes names
      // every schema, and leaves none in which others are looked for.
      const end = Effect.map(reading.exitCode, (code) =>
        Stream.make(code === 0 ? `\nreset search_path;\n${script}\n${announcement};\ncommit;\n` : "\nrollback;\n"),
      );
      const whole = Stream.concat(
        Stream.encodeText(Stream.make(clearing)),
        Stream.concat(reading.stdout, Stream.encodeText(Stream.unwrap(end))),
      );
      const writing = yield* reciting(whole);
      yield* Effect.all([ended("psql", writing), ended("pg_restore", reading)], { concurrency: 2 });
      // The backup is in place already. What could not be dropped is with the next one.
      yield* Effect.flatMap(reciting(Stream.encodeText(Stream.make(sweeping))), (sweep) => ended("psql", sweep)).pipe(
        Effect.catch((error) => Effect.logWarning("What a backup has replaced is still there", error)),
      );
    }, Effect.scoped),
  };
});

/** Runs them for the database with an address. */
export const layerOf = (address: Redacted.Redacted) =>
  Layer.effect(
    Dumper,
    Effect.gen(function* () {
      const programs = yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem>();
      const { dump, recite, restore } = yield* withDatabase(address);
      return Dumper.of({
        dump,
        restore,
        restoreBeside: Effect.fn("Dumper.restoreBeside")(function* (file) {
          const url = new URL(Redacted.value(address));
          const { drop, make, name } = besideOf(decodeURIComponent(String.slice(1)(url.pathname)));
          yield* recite(mayMake);
          yield* Effect.acquireRelease(recite(make), () => Effect.ignore(recite(drop)));
          url.pathname = `/${encodeURIComponent(name)}`;
          const other = Redacted.make(url.href);
          const beside = yield* Effect.provideContext(withDatabase(other), programs);
          yield* beside.restore(file);
          const client = PgClient.layer({ url: other, maxConnections: 1, applicationName: Postgres.applicationName });
          const opened = Layer.build(Layer.provide(Postgres.layer, client));
          return Context.get(
            yield* Effect.catchTag(opened, "SqlError", ({ reason }) => unreachable(troubleAt(other, reason))),
            Database,
          );
        }),
      });
    }),
  );

export const layer = Layer.unwrap(Effect.map(Variables.databaseUrl.config, layerOf));
