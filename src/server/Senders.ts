/**
 * From whom mails to many can come: as usual, or from a sender that a mail template has. The mail server has to accept
 * it, so that it is for those to add who set up the templates.
 */
import { Array, Effect, Equal } from "effect";

import type { OfferedSender } from "#domain/Campaigns";
import { type Sender, usualSender } from "#domain/Message";

import { Database } from "./database/Database.ts";
import { refuse } from "./Ledger.ts";
import * as MailAccounts from "./MailAccounts.ts";
import { Office } from "./Operation.ts";

const senders = Effect.gen(function* () {
  const { read } = yield* Database;
  const templates = yield* read.query.mailTemplates.findMany({ columns: { delivery: true }, orderBy: { id: "asc" } });
  return Array.dedupeWith(
    [
      usualSender,
      ...Array.map(templates, ({ delivery }): Sender => ({
        name: delivery.senderName,
        address: delivery.senderAddress,
      })),
    ],
    Equal.equals,
  );
});

export const offered = Effect.gen(function* () {
  const { settings } = yield* Office;
  const address = yield* MailAccounts.sender;
  return Array.map(yield* senders, (sender): OfferedSender => ({
    sender,
    name: sender.name ?? settings.companyName,
    address: sender.address ?? address,
  }));
}).pipe(Effect.withSpan("Senders.offered"));

/** Refuses a sender that is not offered. What a mailing has already, it keeps. */
export const check = Effect.fn("Senders.check")(function* (sender: Sender, known: Sender = usualSender) {
  const isKnown = Equal.equals(sender, known) || Array.some(yield* senders, Equal.equals(sender));
  return isKnown ? undefined : yield* refuse("sender_not_offered");
});
