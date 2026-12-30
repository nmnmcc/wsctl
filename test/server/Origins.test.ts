import { assert, layer } from "@effect/vitest";
import { eq, sql } from "drizzle-orm";
import { Effect, Redacted } from "effect";
import { NetAddress } from "effect/net";

import type { CustomerId } from "#domain/Ids";
import { CountryCode, Email, HostName } from "#domain/Text";
import * as Accounts from "#server/Accounts";
import { Actor } from "#server/Actor";
import * as Arrivals from "#server/Arrivals";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Origins from "#server/Origins";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const ada = Email.make("ada@example.com");
const password = Redacted.make("correct horse battery");
const visiting = (ip: string) => Effect.provideService(Actor, { _tag: "Guest", ip });

/** Does something in a browser that was led here by another website. */
const from = (name: string) =>
  Effect.provideServiceEffect(
    Arrivals.Arrival,
    Arrivals.read({ userAgent: "", clocks: "", note: Redacted.make(""), from: name, region: null }),
  );

const originOf = (id: CustomerId) => inquiry(ofAccount(id)(Origins.ofAccount));
const onlyAccount = Database.use(({ read }) => known(read.query.customers.findFirst()));

layer(World.layer, { buildPerTest: true })("The origin of an account", (test) => {
  test.effect("is from where, with what and over which website somebody signed up", () =>
    Effect.gen(function* () {
      yield* operation(
        Writer.use((writer) =>
          writer.insert(tables.networkCountries).values([
            { start: NetAddress.ipFromStringUnsafe("198.51.100.0"), country: CountryCode.make("NL") },
            { start: NetAddress.ipFromStringUnsafe("198.51.101.0"), country: null },
          ]),
        ),
      );
      yield* World.signUp({ email: ada, password }).pipe(from("xn--mnchen-3ya.example"), visiting("198.51.100.7"));
      const { id } = yield* onlyAccount;
      assert.deepStrictEqual(yield* originOf(id), {
        _tag: "SignedUp",
        signUp: { way: { _tag: "Password" }, from: HostName.make("xn--mnchen-3ya.example") },
        ip: "198.51.100.7",
        country: CountryCode.make("NL"),
      });

      // The log forgets it with everything else of that time.
      yield* operation(
        Writer.use((writer) =>
          writer.delete(tables.activities).where(eq(sql`${tables.activities.activity} ->> '_tag'`, "AccountCreated")),
        ),
      );
      assert.isNull(yield* originOf(id));
    }),
  );

  test.effect("names no website that is none, and no country that nobody knows", () =>
    Effect.gen(function* () {
      yield* World.signUp({ email: ada, password }).pipe(from("<b>nowhere</b>"), visiting("2001:db8::7"));
      const { id } = yield* onlyAccount;
      assert.deepStrictEqual(yield* originOf(id), {
        _tag: "SignedUp",
        signUp: { way: { _tag: "Password" }, from: null },
        ip: "2001:db8::7",
        country: null,
      });
    }),
  );

  test.effect("is who of the staff has made it", () =>
    Effect.gen(function* () {
      const boss = yield* Desk.addAdmin("Mira");
      const values = { ...World.newcomer, name: "Mary Somerville", email: ada, answers: {} };
      const id = yield* operation(Accounts.create(values)).pipe(Desk.asAdmin(boss));
      assert.deepStrictEqual(yield* originOf(id), { _tag: "Added", by: "Mira" });
    }),
  );
});
