/** What an hour of work costs a customer, unless staff say otherwise for what they bill. */
import { Effect } from "effect";

import type { Amount } from "#domain/Amount";
import type { Quoted } from "#domain/Money";
import type { OwnAmount } from "#domain/OwnAmount";

import * as Currencies from "./Currencies.ts";
import { Database } from "./database/Database.ts";
import { Account, known, Office } from "./Operation.ts";

/** What is agreed with a customer and with their group, and in which currency they pay. */
export interface Payer {
  readonly hourlyRate: Amount | null;
  readonly group: { readonly hourlyRate: OwnAmount | null } | null;
  readonly money: Quoted;
}

/** What is agreed with them alone goes before what is agreed with their group, and that before what holds for all. */
export const of = Effect.fn("HourlyRates.of")(function* ({ group, hourlyRate, money }: Payer) {
  const { settings } = yield* Office;
  if (hourlyRate !== null) return hourlyRate;
  const shared = group?.hourlyRate ?? settings.hourlyRate;
  return shared === null ? null : yield* Currencies.local(shared, money);
});

/** The same for the account. */
export const ofAccount = Effect.gen(function* () {
  const { read } = yield* Database;
  const { currency, customer } = yield* Account;
  const { groupId, hourlyRate } = customer;
  const group = groupId === null ? null : yield* known(read.query.customerGroups.findFirst({ where: { id: groupId } }));
  return yield* of({ hourlyRate, group, money: currency });
}).pipe(Effect.withSpan("HourlyRates.ofAccount"));
