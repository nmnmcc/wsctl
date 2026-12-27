/**
 * The bank account of the operator. It is named once: with the way to pay by transfer, or with the company if there is no
 * such way, or if commissions are paid from another account.
 */
import { Array, Effect, Option, Result } from "effect";

import { compact, copied, type Payee } from "#domain/BankTransfers";
import type { BankDetails } from "#domain/Electronic";
import type { GatewayName } from "#domain/Modules";
import { type CompanyAccount, companyAccount } from "#domain/Settings";

import * as Modules from "./Modules.ts";
import { Office } from "./Operation.ts";
import { Registry } from "./plugins/Registry.ts";

const detailsOf = ({ bic, holder, number }: Payee): BankDetails => ({
  id: copied(number),
  bic: compact(bic),
  name: holder,
});

export const payeeOf = ({ bic, id, name }: BankDetails): Payee => ({ holder: name, number: id, bank: "", bic });

/** What a way to pay says to those who send the money themselves. Nothing if it is off, or takes the money itself. */
const instructionsOf = Effect.fnUntraced(function* (gateway: GatewayName) {
  const kind = (yield* Registry).gateway.get(gateway);
  if (kind?.nature.means !== "transfer") return Option.none();
  const opened = yield* Effect.option(Modules.gateway(gateway));
  return Option.flatMap(opened, (way) => ("instructions" in way ? Option.some(way.instructions) : Option.none()));
});

/** Those of the ways whose money the customer sends by themselves. */
export const sentTo = Effect.fn("OwnAccount.sentTo")((gateways: ReadonlyArray<GatewayName>) =>
  Effect.filter(gateways, (gateway) => Effect.map(instructionsOf(gateway), Option.isSome)),
);

/** Whether the customer sends the money of a way to an account, which takes some days. */
export const isSent = Effect.fn("OwnAccount.isSent")((gateway: GatewayName) =>
  Effect.map(
    instructionsOf(gateway),
    Option.exists(({ payee }) => payee !== null),
  ),
);

/** The account that the first of the ways sends the money to. */
const behind = Effect.fnUntraced(function* (gateways: ReadonlyArray<GatewayName>) {
  const all = yield* Effect.forEach(gateways, instructionsOf);
  const [first = null] = Array.filterMap(all, (said) =>
    Option.isSome(said) && said.value.payee !== null ? Result.succeed(detailsOf(said.value.payee)) : Result.failVoid,
  );
  return first;
});

/** The account from which the operator pays, by some rules. */
export const paying = Effect.fn("OwnAccount.paying")(function* (settings: CompanyAccount) {
  return companyAccount(settings) ?? (yield* behind(yield* Modules.offeredGateways));
});

/** The account to which money goes in a way to pay, or in any if none was chosen. Of a provider, only the company knows one. */
export const receiving = Effect.fn("OwnAccount.receiving")(function* (gateway: GatewayName | null) {
  const { settings } = yield* Office;
  const ways = gateway === null ? yield* Modules.offeredGateways : [gateway];
  return (yield* behind(ways)) ?? companyAccount(settings);
});
