/** What the domains from which mails come have in the DNS, by which mail servers tell their mails from forged ones. */
import { Effect, Option } from "effect";

import { selectorsOf } from "#domain/MailAccounts";
import { type Email, mailDomainOf } from "#domain/Text";

import { beyond } from "./database/Changes.ts";
import { Footing } from "./Footing.ts";
import * as MailSending from "./MailSending.ts";

/** The names under which the key can be that signs all mails. Where somebody else signs, nobody has said with which. */
export const selectors = Effect.map(MailSending.sending, (sending) =>
  sending._tag === "Account" ? selectorsOf(sending.account) : [],
);

/** What the domain of an address has, or nothing if nobody could tell. */
export const of = Effect.fn("SenderProofs.of")(function* (address: Email) {
  yield* beyond;
  const { records } = yield* Footing;
  return Option.getOrNull(yield* records(mailDomainOf(address), yield* selectors));
});
