/** Where the company cannot be, as the law there asks of software for invoices what wsctl does not have. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Schema, Struct } from "effect";

import { Address } from "#domain/Address";
import type { CompanyStart as Start } from "#domain/CompanyStart";
import { Email } from "#domain/Text";
import * as CompanyStart from "#server/CompanyStart";
import { Writer } from "#server/database/Database";
import { settingDrafts } from "#server/database/schema/index";
import { inquiry, office, operation } from "#server/Operation";
import { verifyCompany } from "#server/Places";
import * as Settings from "#server/Settings";
import * as SettingsPlans from "#server/SettingsPlans";

import { addAdmin, answerOf, asAdmin } from "../support/desk.ts";
import { addressIn, closedCountries } from "../support/places.ts";
import * as World from "../support/world.ts";

const save = (rules: Parameters<typeof Settings.save>[0]) => operation(Settings.save(rules));
const draft = (rules: Parameters<typeof Settings.draft>[0]) => operation(Settings.draft(rules));

const start = (companyAddress: Address): Start => ({
  companyName: "Example Hosting",
  companyEmail: Email.make("office@example.com"),
  companyAddress,
  companyPhone: null,
  companyWebsite: null,
  companyTaxId: "",
  taxes: null,
  logo: null,
  brandColor: "#0a5a5a",
});

layer(World.layer, { buildPerTest: true })("A company where wsctl must not be used", (test) => {
  test.effect("is refused with its country by whatever keeps its address", () =>
    Effect.gen(function* () {
      const root = yield* addAdmin("Ada");
      for (const country of closedCountries) {
        const address = addressIn(country);
        const ways = [
          ["companyAddress", save({ companyAddress: address })],
          ["companyAddress", draft({ companyAddress: address })],
          ["companyAddress", CompanyStart.save(start(address))],
          ["companyAddressAbroad", save({ companyAddressAbroad: address })],
          ["companyAddressAbroad", draft({ companyAddressAbroad: address })],
        ] as const;
        for (const [part, way] of ways) {
          World.isWith(yield* Effect.flip(way.pipe(asAdmin(root))), {
            _tag: "Refused",
            rule: "company_country_refused",
            country,
            part,
          });
        }
      }
      const { settings } = yield* office;
      assert.deepStrictEqual([settings.companyAddress, settings.companyAddressAbroad], [null, null]);
      assert.isEmpty((yield* inquiry(Settings.drafted)).changes);
      assert.lengthOf((yield* inquiry(Settings.versions({}))).entries, 1);
    }),
  );

  test.effect(
    "does not come from a draft, a plan or a version that is there already, and nothing else waits for that",
    () =>
      Effect.gen(function* () {
        const root = yield* addAdmin("Ada");
        const spanish = { companyAddress: addressIn("ES") };
        // Rules that were kept before there was this rule are still read.
        yield* World.setRules(spanish);
        yield* save({ suspendAfter: 9 }).pipe(asAdmin(root));
        World.isWith((yield* office).settings, { suspendAfter: 9, ...spanish });
        yield* save({ companyAddress: addressIn("DE") }).pipe(asAdmin(root));

        const { values } = yield* inquiry(Settings.version(1));
        World.isWith(values, spanish);
        const again = save(Struct.pick(values, ["companyAddress"]));
        assert.strictEqual(yield* answerOf(again.pipe(asAdmin(root))), "company_country_refused");

        const value = yield* Schema.encodeEffect(Address)(spanish.companyAddress);
        yield* operation(
          Writer.use((writer) =>
            writer
              .insert(settingDrafts)
              .values({ rule: "companyAddress", value, adminId: root, changedAt: DateTime.makeUnsafe(0) }),
          ),
        );
        const { rules } = yield* inquiry(Settings.drafted);
        assert.strictEqual(yield* answerOf(save(rules).pipe(asAdmin(root))), "company_country_refused");
        const at = DateTime.makeUnsafe("2025-01-20T12:00:00Z");
        yield* operation(SettingsPlans.plan({ rules: ["companyAddress"], at })).pipe(asAdmin(root));
        yield* World.setDay("2025-01-21");
        yield* SettingsPlans.order;
        yield* World.work;
        const [failure, ...others] = yield* World.failures;
        assert.isEmpty(others);
        World.isWith(failure, {
          task: "publishRules",
          trouble: { _tag: "Rule", rule: "company_country_refused", detail: null },
        });
        assert.strictEqual((yield* office).settings.companyAddress?.country, "DE");
      }),
  );

  test.effect("says nothing of where else one can be, nor of where customers are", () =>
    Effect.gen(function* () {
      const open = ["DE", "FR", "IT", "AD", "GI", "BR", "JP"];
      assert.deepStrictEqual(
        yield* Effect.forEach(open, (country) => answerOf(verifyCompany({ ...addressIn(country), postcode: "" }))),
        Array.replicate("done", open.length),
      );
      for (const country of closedCountries) {
        const { address } = yield* World.addCustomer("Ada", { address: addressIn(country) });
        assert.strictEqual(address?.country, country);
      }
    }),
  );
});
