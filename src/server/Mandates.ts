/** The page on which somebody lets the operator take money from their bank account. Its address says for whom it is. */
import { Array, Effect, Option, Redacted, String } from "effect";

import { type Creditor, type MandateInput, type MandateRequest, needsAddress } from "#domain/Debits";
import type { Language } from "#domain/Language";
import type { GatewayName } from "#domain/Modules";
import type { Party } from "#domain/Party";
import type { Settings } from "#domain/Settings";

import { Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Debits from "./Debits.ts";
import { sellerOf } from "./Issuing.ts";
import * as Ledger from "./Ledger.ts";
import * as Modules from "./Modules.ts";
import { Account, asked, first, inquiry, ofAccount, Office, office, operation, withAccount } from "./Operation.ts";
import { verifyPlace } from "./Places.ts";
import { Vault } from "./security/Vault.ts";
import { wordingFor } from "./Wording.ts";

const { mandates } = tables;

/** Who takes the money in the way that somebody has chosen, as long as it is in use. */
const termsOf = (gateway: GatewayName) => Effect.flatMap(Modules.gateway(gateway), Debits.termsOf);

/** Who takes the money, as a mandate has to name them: by the name that their bank knows, and with their address. */
const partyOf = ({ name }: Creditor, settings: Settings, language: Language): Party => ({
  ...sellerOf(settings, language),
  name,
  taxId: "",
});

/** What somebody reads there. */
export const look = Effect.fn("Mandates.look")(function* (token: Redacted.Redacted) {
  const visit = yield* Debits.visitIn(token);
  if (Option.isNone(visit)) return { _tag: "Over" } satisfies MandateRequest;
  const { cancelUrl, customerId, first: paid } = visit.value;
  const { creditor, noticeDays } = yield* termsOf(visit.value.gateway);
  const { settings, today } = yield* Office;
  const { customer } = yield* ofAccount(customerId)(Account);
  return {
    _tag: "Open",
    customer: customer.name,
    creditor: partyOf(creditor, settings, customer.language),
    creditorId: creditor.identifier,
    noticeDays,
    needsAddress: needsAddress(creditor.number),
    first: paid === null ? null : { ...paid, day: Debits.dueAfter(today, noticeDays) },
    cancelUrl,
  } satisfies MandateRequest;
}, inquiry);

/** What is shown of an account number. */
export const endingOf = (number: string): string => `${String.slice(0, 2)(number)} •••• ${String.slice(-4)(number)}`;

/**
 * Keeps the mandate that somebody gives, with the words that they have read, and answers where they go on. Whoever sends the
 * same page twice has given one mandate.
 */
export const give = Effect.fn("Mandates.give")(function* (
  token: Redacted.Redacted,
  { address, holder, number }: MandateInput,
  language: Language,
  ip: string,
) {
  const visit = yield* Debits.visitIn(token);
  if (Option.isNone(visit)) return yield* Ledger.refuse("link_expired");
  const { customerId, gateway, reference, returnUrl } = visit.value;
  const { creditor, noticeDays } = yield* termsOf(visit.value.gateway);
  const isNeeded = needsAddress(number) || needsAddress(creditor.number);
  if (isNeeded && address === null) return yield* Ledger.refuse("address_part_missing");
  const place = isNeeded ? yield* verifyPlace(address) : null;
  const sealed = yield* Vault.use((vault) => vault.seal("payment", Redacted.make(number)));
  const { settings } = yield* office;
  const { format, messages } = yield* wordingFor({ language, region: null, timeZone: null }, settings);
  const { mandate: words } = messages.document;
  const { address: lines, country, name } = partyOf(creditor, settings, language);
  const { id } = yield* operation(
    withAccount(customerId)(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const { now } = yield* Office;
        const made = yield* first(
          writer
            .insert(mandates)
            .values({
              customerId,
              gateway,
              reference,
              creditor,
              holder,
              number: sealed,
              ending: endingOf(number),
              address: place,
              signedAt: now,
              ip,
              language,
              agreement: Array.join(
                [
                  name,
                  ...lines,
                  country === null ? "" : format.country(country),
                  `${words.creditorId}: ${creditor.identifier}`,
                  words.agreement(name),
                  words.notice(format.count(noticeDays)),
                ],
                "\n",
              ),
            })
            .onConflictDoNothing()
            .returning({ id: mandates.id }),
        );
        return (
          made ??
          (yield* asked(writer.query.mandates.findFirst({ where: { reference, customerId }, columns: { id: true } })))
        );
      }),
    ),
  );
  const url = new URL(returnUrl);
  url.searchParams.set("mandate", id);
  return { url };
});
