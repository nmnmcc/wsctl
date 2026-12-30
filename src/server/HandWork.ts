/**
 * Services whose product has no panel are looked after by the staff. What is to be done for one that they did not begin
 * themselves, such as setting it up after a payment, they hear of from wsctl: by a ticket in the department that the
 * operator chose for that, or else by what waits for them.
 */
import { Effect, Predicate } from "effect";

import type { HandAction } from "#domain/Activity";
import { companyCountry } from "#domain/Settings";

import { Actor, byStaff } from "./Actor.ts";
import { mailStaff } from "./Jobs.ts";
import * as LeftWork from "./LeftWork.ts";
import { Account, Office, officeWording } from "./Operation.ts";
import * as Services from "./Services.ts";
import * as Support from "./Support.ts";
import { wordingFor } from "./Wording.ts";

/**
 * Asks the staff to do something for a service by hand. It waits until they have set it up. All else is in the records at
 * once, as it holds whether they have done it yet or not. Runs under the lock of its account.
 */
export const ask = Effect.fn("HandWork.ask")(function* (service: Services.Service, action: HandAction) {
  const { settings } = yield* Office;
  const actor = yield* Actor;
  // What staff do on their own pages they see to themselves.
  if (byStaff(actor)) return undefined;
  const { service: name } = yield* Services.reference(service);
  const officeWords = yield* officeWording;
  if (Predicate.isNull(settings.handWork)) {
    // One that is not set up waits for them by itself, so a to-do about it would be the same thing twice.
    return action === "create"
      ? yield* mailStaff({ _tag: "StaffSetup", serviceId: service.id })
      : yield* LeftWork.leave(
          { _tag: "Service", id: service.id },
          officeWords.messages.handWork.subject(action, name),
          null,
        );
  }
  const { customer } = yield* Account;
  const customerWords = wordingFor(
    { language: customer.language, region: customer.address?.country ?? companyCountry(settings), timeZone: null },
    settings,
  );
  return yield* Support.openWork({
    departmentId: settings.handWork,
    serviceId: service.id,
    priority: "medium",
    subject: customerWords.messages.handWork.subject(action, name),
    message: officeWords.messages.handWork.note,
  });
});
