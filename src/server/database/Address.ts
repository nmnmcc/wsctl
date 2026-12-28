/** Where the database is, as its address says it, and what somebody can do if it cannot be used there. */
import { Match, Option, Record, Redacted, Schema, String } from "effect";
import type { SqlError } from "effect/sql";

import * as Shell from "../Shell.ts";
import { codeOf } from "./Database.ts";

/** A place, and the names under which wsctl comes there. Nobody is named if it comes as who runs it. */
interface Whereabouts {
  readonly place: string;
  readonly database: string | null;
  readonly user: string | null;
}

const given = (text: string) => (text === "" ? null : decodeURIComponent(text));

/** Reads an address as the client does: what stands behind the question mark counts, whatever is before it. */
export const whereaboutsOf = (address: Redacted.Redacted): Whereabouts => {
  const { hostname, pathname, port, searchParams, username } = new URL(Redacted.value(address));
  const said = Record.fromEntries(searchParams);
  const host = said["host"] ?? given(hostname) ?? "localhost";
  const at = said["port"] ?? given(port) ?? "5432";
  return {
    place: String.startsWith("/")(host) ? `${host}/.s.PGSQL.${at}` : `${host}:${at}`,
    database: said["dbname"] ?? given(String.slice(1)(pathname)),
    user: said["user"] ?? given(username),
  };
};

/** A name can lead to several addresses. Then there is an error for each of them, and none for all. */
const Refusal = Schema.Union([
  Schema.Struct({ errors: Schema.NonEmptyArray(Schema.Struct({ message: Schema.NonEmptyString })) }),
  Schema.Struct({ message: Schema.NonEmptyString }),
]);

const wordsOf = (reason: SqlError.SqlErrorReason): string =>
  Option.match(Schema.decodeUnknownOption(Refusal)(reason.cause), {
    onNone: () => reason.message,
    onSome: (refusal) => ("errors" in refusal ? refusal.errors[0].message : refusal.message),
  });

/** What helps, by what PostgreSQL has said. Who does not come so far as to hear it has a server to start. */
const adviceFor = (code: string, { database, user }: Whereabouts): string => {
  const [owner, name] = [Shell.quoted(user ?? "wsctl"), Shell.quoted(database ?? user ?? "wsctl")];
  return Match.value(code).pipe(
    Match.when("3D000", () => `Make it with \`createdb --owner=${owner} ${name}\``),
    Match.when(
      "28000",
      () => `Make the role with \`createuser ${owner}\` if there is none, or let it in with a line in pg_hba.conf`,
    ),
    Match.when("28P01", () => `Make the role with \`createuser --pwprompt ${owner}\` if there is none`),
    Match.when("53300", () => "Raise max_connections of PostgreSQL, lower WSCTL_DATABASE_CONNECTIONS"),
    Match.when("57P03", () => "Wait until PostgreSQL has started"),
    Match.orElse(() => "Start PostgreSQL there"),
  );
};

/** Why the database cannot be used, and what to do about it. */
export const troubleAt = (address: Redacted.Redacted, reason: SqlError.SqlErrorReason): string => {
  const whereabouts = whereaboutsOf(address);
  return `The database cannot be used at ${whereabouts.place} (${wordsOf(reason)}). ${adviceFor(codeOf(reason), whereabouts)}, or correct WSCTL_DATABASE_URL.`;
};
