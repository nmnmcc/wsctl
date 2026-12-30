import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, HashMap, Option, Ref, String, Struct } from "effect";

import type { CompanyStart as Start } from "#domain/CompanyStart";
import { Rate } from "#domain/Rate";
import type { UnionWay } from "#domain/TaxRules";
import { CountryCode, Email } from "#domain/Text";
import * as CompanyStart from "#server/CompanyStart";
import { Database } from "#server/database/Database";
import * as Health from "#server/Health";
import { inquiry, Office } from "#server/Operation";
import * as TaxRules from "#server/TaxRules";

import { addAdmin, asAdmin } from "../support/desk.ts";
import { addressIn } from "../support/places.ts";
import * as World from "../support/world.ts";

const company: Start = {
  companyName: "Example Hosting",
  companyEmail: Email.make("office@example.com"),
  companyAddress: addressIn("DE"),
  companyPhone: null,
  companyWebsite: new URL("https://example.com/"),
  companyTaxId: "",
  taxes: { rate: Rate.make(19_000), inclusive: true, elsewhere: "theirs" },
  logo: null,
  brandColor: "#0a5a5a",
};
const charging = (rate: number, elsewhere: UnionWay | null) => ({
  ...company,
  taxes: { rate: Rate.make(rate), inclusive: true, elsewhere },
});

const publish = World.Outside.use(({ rates }) =>
  Ref.set(
    rates,
    HashMap.make(
      [CountryCode.make("AT"), Rate.make(20_000)],
      [CountryCode.make("DE"), Rate.make(19_000)],
      [CountryCode.make("FR"), Rate.make(20_000)],
    ),
  ),
);

/** What each country is charged, but for areas of their own, with a star if that follows the published rate. */
const rules = Effect.map(inquiry(TaxRules.list), (all) =>
  Array.map(
    Array.filter(all, ({ area }) => area === null),
    ({ country, rate, source }) => `${country} ${rate}${source._tag === "Published" ? " *" : ""}`,
  ),
);
const shown = Effect.map(inquiry(CompanyStart.view), Struct.get("taxes"));

/** Whoever sets it up, who is there from the first time on. */
const root = Effect.flatMap(
  Database.use(({ read }) => read.query.admins.findFirst()),
  (found) => (found === undefined ? addAdmin("Root") : Effect.succeed(found.id)),
);

const save = Effect.fnUntraced(function* (given: Start) {
  yield* CompanyStart.save(given).pipe(asAdmin(yield* root));
});

layer(World.layer, { buildPerTest: true })("The company of a new installation", (test) => {
  test.effect("is on its pages and invoices as soon as it is saved, with the taxes that it charges", () =>
    Effect.gen(function* () {
      yield* publish;
      assert.isNull(yield* shown);
      yield* save(company);
      const { settings } = yield* inquiry(Office);
      World.isWith(settings, {
        ...Struct.omit(company, ["companyAddress", "companyWebsite", "taxes"]),
        taxes: true,
        taxInclusive: true,
      });
      World.isWith(yield* inquiry(CompanyStart.view), Struct.pick(company, ["companyAddress", "taxes"]));
      // The own rate is the published one, which it follows from now on, as those of the other states do.
      assert.sameMembers([...(yield* rules)], ["DE 19000 *", "AT 20000 *", "FR 20000 *"]);

      const { steps } = yield* inquiry(Health.firstSteps);
      const step = yield* Effect.fromOption(Array.findFirst(steps, (one) => one.step === "company"));
      World.isWith(step, { isDone: true, changedAt: yield* DateTime.now });

      yield* save({ ...company, taxes: null });
      assert.isNull(yield* shown);
      assert.lengthOf(yield* rules, 3);
    }),
  );

  test.effect("charges its own rate everywhere until it sells enough elsewhere, and then the one of each buyer", () =>
    Effect.gen(function* () {
      yield* publish;
      yield* save(charging(19_000, "ours"));
      const own = yield* rules;
      assert.lengthOf(own, 27);
      assert.isTrue(Array.every(own, String.endsWith(" 19000 *")));
      World.isWith((yield* shown) ?? {}, { elsewhere: "ours" });

      yield* save(charging(19_000, "theirs"));
      const each = yield* rules;
      assert.includeMembers([...each], ["DE 19000 *", "AT 20000 *", "FR 20000 *"]);
      // What nobody has published stays as it is.
      assert.include(each, "ES 19000 *");
    }),
  );

  test.effect("leaves the rules of other states alone where they are of several kinds", () =>
    Effect.gen(function* () {
      yield* publish;
      yield* World.addTax("AT", 20_000);
      yield* World.addTax("FR", 5500);
      yield* World.setRules({ companyAddress: addressIn("DE"), taxes: true });
      World.isWith((yield* shown) ?? {}, { rate: 0, elsewhere: null });
      yield* save(charging(7000, null));
      // This is no published rate, so it stays when that changes.
      assert.sameMembers([...(yield* rules)], ["AT 20000", "FR 5500", "DE 7000"]);
      World.isWith((yield* shown) ?? {}, { rate: 7000, elsewhere: null });
    }),
  );

  test.effect("does not wait for published rates that it can do without", () =>
    Effect.gen(function* () {
      const { trouble } = yield* World.Outside;
      yield* Ref.set(trouble, World.unreachable);
      yield* save(charging(19_000, null));
      assert.deepStrictEqual(yield* rules, ["DE 19000"]);
      const refused = yield* Effect.flip(save(charging(19_000, "theirs")));
      assert.strictEqual(refused._tag, "ModuleError");
      assert.isTrue(Option.isNone(Array.findFirst(yield* rules, String.startsWith("AT"))));
    }),
  );
});
