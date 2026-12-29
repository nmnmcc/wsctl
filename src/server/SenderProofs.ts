/** What the domains from which mails come have in the DNS, by which mail servers tell their mails from forged ones. */
import { Array, Effect, Option, String } from "effect";

import { selectorsOf } from "#domain/MailAccounts";
import type { Signature } from "#domain/MailDomains";
import { type Email, mailDomainOf } from "#domain/Text";

import { beyond } from "./database/Changes.ts";
import { Database } from "./database/Database.ts";
import { Footing } from "./Footing.ts";

const keyOf = ({ domain, selector }: Signature): string => `${selector}._domainkey.${domain}`;

const isBelow = (name: string, above: string) => name === above || String.endsWith(`.${above}`)(name);

/**
 * The names in the DNS under which the key can be that signs the mails of a domain: those that the mail account says, and
 * the one that the last test mail had. A key of somebody else, such as the service that sends, proves nothing of the domain.
 */
const keysOf = Effect.fnUntraced(function* (domain: string) {
  const { read } = yield* Database;
  const account = yield* read.query.mailAccounts.findFirst({
    where: { sends: true },
    columns: { service: true, dkimSelector: true },
  });
  const trial = yield* read.query.mailTrials.findFirst({ where: { domain }, columns: { examination: true } });
  const signed = Array.filter(
    trial?.examination?.signatures ?? [],
    (one) => isBelow(one.domain, domain) || isBelow(domain, one.domain),
  );
  const said = account === undefined ? [] : Array.map(selectorsOf(account), (selector) => ({ domain, selector }));
  return Array.dedupe(Array.map([...said, ...signed], keyOf));
});

/** What the domain of an address has, or nothing if nobody could tell. */
export const of = Effect.fn("SenderProofs.of")(function* (address: Email) {
  yield* beyond;
  const domain = mailDomainOf(address);
  const { records } = yield* Footing;
  return Option.getOrNull(yield* records(domain, yield* keysOf(domain)));
});
