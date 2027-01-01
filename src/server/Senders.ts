/**
 * From whom mails that staff write can come: as usual, from whoever writes them, by name and with the usual address, or
 * from a sender that a mail template has. The mail server has to accept that one, so that it is for those to add who set
 * up the templates.
 */
import { Array, Effect, Equal } from "effect";

import type { OfferedSender } from "#domain/Campaigns";
import { type Sender, usualSender } from "#domain/Message";

import { actingAdmin } from "./Actor.ts";
import { Database } from "./database/Database.ts";
import { refuse } from "./Ledger.ts";
import * as MailSending from "./MailSending.ts";
import { Office } from "./Operation.ts";
import { wordingFor } from "./Wording.ts";

const senders = Effect.gen(function* () {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const id = yield* actingAdmin;
  const writer =
    id === null ? undefined : yield* read.query.admins.findFirst({ where: { id }, columns: { name: true } });
  const { messages } = yield* wordingFor({ language: settings.language, region: null, timeZone: null }, settings);
  const templates = yield* read.query.mailTemplates.findMany({ columns: { delivery: true }, orderBy: { id: "asc" } });
  return Array.dedupeWith(
    [
      usualSender,
      ...(writer === undefined
        ? []
        : [{ name: messages.mail.sender(writer.name, settings.companyName), address: null } satisfies Sender]),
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
  const address = yield* MailSending.sender;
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
