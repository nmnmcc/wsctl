/** What is said of a database that cannot be used: where it is, and what helps. */
import { assert, describe, it } from "@effect/vitest";
import { Effect, Redacted } from "effect";
import { SqlError } from "effect/sql";

import { troubleAt, whereaboutsOf } from "#server/database/Address";

const at = (address: string) => whereaboutsOf(Redacted.make(address));

/** What is said if PostgreSQL refuses with a code, or nobody is there to do so. */
const said = (address: string, message: string, code?: string) =>
  troubleAt(
    Redacted.make(address),
    new SqlError.ConnectionError({ cause: { message, ...(code === undefined ? {} : { code }) }, message }),
  );

describe("The database", () => {
  it.effect("is where its address says, whichever way that is written", () =>
    Effect.sync(() => {
      const socket = "postgres:///wsctl?host=/run/postgresql&port=5455&user=ada";
      assert.deepStrictEqual(at(socket), { place: "/run/postgresql/.s.PGSQL.5455", database: "wsctl", user: "ada" });
      assert.deepStrictEqual(at("postgres://ada:x@db.example.com:5433/a%20b"), {
        place: "db.example.com:5433",
        database: "a b",
        user: "ada",
      });
      assert.deepStrictEqual(at("postgres://"), { place: "localhost:5432", database: null, user: null });
    }),
  );

  it.effect("has an advice that fits what is missing", () =>
    Effect.sync(() => {
      const address = "postgres://ada:geheim@localhost/my%20shop";
      const place = "The database cannot be used at localhost:5432";
      const or = ", or correct WSCTL_DATABASE_URL.";
      assert.strictEqual(
        said(address, "connect ECONNREFUSED"),
        `${place} (connect ECONNREFUSED). Start PostgreSQL there${or}`,
      );
      assert.strictEqual(
        said(address, 'database "my shop" does not exist', "3D000"),
        `${place} (database "my shop" does not exist). Make it with \`createdb --owner=ada 'my shop'\`${or}`,
      );
      assert.strictEqual(
        said(address, 'role "ada" does not exist', "28000"),
        `${place} (role "ada" does not exist). Make the role with \`createuser ada\` if there is none, or let it in with a line in pg_hba.conf${or}`,
      );
      assert.notInclude(said(address, "password authentication failed", "28P01"), "geheim");
    }),
  );
});
