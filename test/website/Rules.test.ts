/** The rules that the reference names are those with which a call can be refused. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect } from "effect";

import { rules } from "#website/Rules";

layer(NodeServices.layer)("The rules in the reference", (it) => {
  it.effect("are those that the source names on the way of a call, and those of what it writes", () =>
    Effect.gen(function* () {
      const rulesOf = yield* rules;
      // In what answers it, in what that uses, and in the database.
      assert.includeMembers(
        [...rulesOf("customers.add")],
        ["address_unproven", "address_area_unknown", "currency_not_offered", "field_answer", "users_email_taken"],
      );
      // A new customer has no invoices yet, and wsctl needs no mail server to answer.
      assert.isEmpty(
        Array.intersection(rulesOf("customers.add"), [
          "invoices_final",
          "services_depth",
          "corrections_number_taken",
          "mail_server_silent",
        ]),
      );
      assert.include(rulesOf("customers.edit"), "invoices_final");
      // What asks a mail server is made elsewhere than where it is used.
      assert.include(rulesOf("setup.tryMailAccount"), "mail_server_silent");
      // A trigger changes what the customer has in credit.
      assert.include(rulesOf("staffBilling.adjustCredit"), "customers_credit_covers");
      // Both sides share what answers it.
      assert.include(rulesOf("self.changePassword"), "password_wrong");
      // What takes part in it is not known there, but that it can refuse is.
      assert.include(rulesOf("customers.erase"), "plugin_refused");
      // No call that keeps the address of the company takes one everywhere.
      for (const call of ["entrance.install", "setup.saveCompanyStart", "setup.saveSettings", "setup.draftSettings"]) {
        assert.include(rulesOf(call), "company_country_refused");
      }
      // A product of the group needs it.
      assert.deepStrictEqual(rulesOf("catalog.removeGroup"), ["in_use"]);
      assert.deepStrictEqual(rulesOf("orders.list"), []);
    }),
  );
});
