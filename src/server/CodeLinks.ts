/**
 * Links with which somebody reads the transfer code of a domain without signing in. Staff send them to whoever of the
 * account moves it away. The mail never has the code itself, as it stays in the mailbox for longer than the code is good.
 */
import { eq } from "drizzle-orm";
import { Effect, Redacted } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import { type CodeLinkInput, CodeOffer } from "#domain/CodeLinks";
import type { DomainId } from "#domain/Ids";

import * as Addressees from "./Addressees.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Domains from "./Domains.ts";
import { mail } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import * as Management from "./Management.ts";
import { Account, asked, auditAccount, first, inquiry, Office } from "./Operation.ts";
import * as Registrars from "./Registrars.ts";
import * as Tokens from "./security/Tokens.ts";
import { codeLinkPage } from "./Site.ts";

const { codeLinks } = tables;

/** Each time the registrar is asked. */
const readings: Limits.Limit = { limit: 20, window: "1 day" };

/** The link that is good for a domain of the account, if one is. */
export const ofDomain = Effect.fn("CodeLinks.ofDomain")(function* (domainId: DomainId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const found = yield* read.query.codeLinks.findFirst({
    columns: { recipient: true, until: true },
    where: { domainId, customerId: customer.id, until: { gte: today } },
  });
  return found ?? null;
});

/** Sends somebody of the account the code of a domain as a link. The one from before is good no more. */
export const send = Effect.fn("CodeLinks.send")(function* (id: DomainId, { days, to }: CodeLinkInput) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const domain = yield* Domains.domainOf(id);
  yield* Registrars.allow("authCode")(domain);
  const { email: recipient, language } = yield* Addressees.readerOf(to);
  const { digest, token } = yield* Tokens.make;
  const values = { customerId: customer.id, recipient, digest, until: CalendarDate.addDays(today, days) };
  yield* writer
    .insert(codeLinks)
    .values({ domainId: id, ...values })
    .onConflictDoUpdate({ target: codeLinks.domainId, set: values });
  const { href } = yield* codeLinkPage(token);
  // Nobody has to be able to sign in for it, so it goes to the address itself.
  yield* mail(
    { _tag: "Payer", customerId: customer.id, to: recipient, language },
    { _tag: "TransferCodeSent", domainId: id, link: Redacted.make(href) },
  );
  yield* auditAccount({ _tag: "CodeLinkSent", ...Domains.reference(domain), to: recipient, until: values.until });
});

/** Takes the link back that is good. */
export const withdraw = Effect.fn("CodeLinks.withdraw")(function* (id: DomainId) {
  const writer = yield* Writer;
  const domain = yield* Domains.domainOf(id);
  const { recipient } = yield* asked(first(writer.delete(codeLinks).where(eq(codeLinks.domainId, id)).returning()));
  yield* auditAccount({ _tag: "CodeLinkWithdrawn", ...Domains.reference(domain), to: recipient });
});

/** The domain that a token is for, as long as the link is good and nobody else has the domain. */
const find = Effect.fnUntraced(function* (token: Redacted.Redacted) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const link = yield* read.query.codeLinks.findFirst({
    where: { digest: { eq: yield* Tokens.digestOf(token) }, until: { gte: today } },
    with: { domain: { columns: { customerId: true, name: true } } },
  });
  return link?.domain.customerId === link?.customerId ? link : undefined;
});

/** What somebody sees who has a link. */
export const look = Effect.fn("CodeLinks.look")(function* (token: Redacted.Redacted) {
  const link = yield* find(token);
  return link === undefined
    ? CodeOffer.cases.Over.make({})
    : CodeOffer.cases.Open.make({ domain: link.domain.name, until: link.until });
});

/** The code of the domain that a link is for. Nothing if the registrar mails it to the registrant. */
export const read = Effect.fn("CodeLinks.read")(function* (token: Redacted.Redacted) {
  const link = yield* inquiry(find(token));
  if (link === undefined) return yield* Ledger.refuse("link_expired");
  const { customerId, domainId } = link;
  yield* Limits.allow(["codeLinks", domainId], readings);
  return yield* Management.authCode({ customerId, id: domainId });
});
