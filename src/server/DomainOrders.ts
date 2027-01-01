/**
 * Orders of domains that somebody outside carries out for the operator, for extensions whose registrar no program can ask.
 * They get a mail for each, and record with its link what has come of it. Until then it is among the work of the staff.
 */
import { eq } from "drizzle-orm";
import { Array, Effect, Equal, Option, Predicate, Record, Redacted, Struct } from "effect";

import { addDays, addYears } from "#domain/CalendarDate";
import { printedOf } from "#domain/CustomFields";
import type { DomainOrder, DomainOrderOutcome, OrderedContact } from "#domain/DomainOrders";
import type { DomainId } from "#domain/Ids";
import type { HandWork } from "#domain/Job";
import { type Contacts, inRoles, onlyRegistrant, Role } from "#domain/Registrant";
import type { Email } from "#domain/Text";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Domains from "./Domains.ts";
import * as DomainWork from "./DomainWork.ts";
import * as Failures from "./Failures.ts";
import { mail } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import { auditAccount, first, known, ofAccount, Office, operation, withAccount } from "./Operation.ts";
import { linesOf } from "./Places.ts";
import { domainAt, inState, type Subject } from "./Registrars.ts";
import * as Registration from "./Registration.ts";
import * as RegistryFields from "./RegistryFields.ts";
import * as Tokens from "./security/Tokens.ts";
import { Vault } from "./security/Vault.ts";
import { domainOrderPage } from "./Site.ts";

const { domainOrders } = tables;

/** After so many days without an answer the staff find the order among what is due. */
const patience = 3;

/** Who gets the orders of a domain. Nobody if the staff do what is to be done. */
const recipientOf = Effect.fnUntraced(function* ({ extension }: Domains.Domain) {
  const { read } = yield* Database;
  const { ordersTo } = yield* known(
    read.query.tlds.findFirst({ where: { tld: extension }, columns: { ordersTo: true } }),
  );
  return ordersTo;
});

/** Sends somebody an order. The link of one from before is good no more. */
const send = Effect.fnUntraced(function* (domain: Domains.Domain, work: HandWork, recipient: Email) {
  const writer = yield* Writer;
  const { now, settings } = yield* Office;
  const { digest, token } = yield* Tokens.make;
  const values = { work, recipient, digest, sentAt: now };
  yield* writer
    .insert(domainOrders)
    .values({ domainId: domain.id, ...values })
    .onConflictDoUpdate({ target: domainOrders.domainId, set: values });
  const { href } = yield* domainOrderPage(token);
  yield* mail(
    { _tag: "Newcomer", email: recipient, language: settings.language },
    { _tag: "DomainOrdered", domainId: domain.id, link: Redacted.make(href) },
  );
  yield* auditAccount({ _tag: "DomainOrderSent", ...Domains.reference(domain), work, to: recipient });
});

/** Leaves to others what no registrar does for a domain: to whoever gets the orders of its extension, or else to the staff. */
export const leave = Effect.fn("DomainOrders.leave")(function* (subject: Subject, work: HandWork) {
  const domain = yield* domainAt(subject);
  yield* inState(work)(domain);
  yield* operation(
    withAccount(subject.customerId)(
      Effect.gen(function* () {
        const recipient = yield* recipientOf(domain);
        if (Predicate.isNull(recipient)) return yield* DomainWork.leave(domain, work);
        const { today } = yield* Office;
        yield* DomainWork.leave(domain, work, addDays(today, patience));
        return yield* send(domain, work, recipient);
      }),
    ),
  );
});

/** Orders once more what was ordered for a domain, from whoever gets the orders of its extension now. */
export const again = Effect.fn("DomainOrders.again")(function* (id: DomainId) {
  const domain = yield* Domains.domainOf(id);
  const recipient = yield* recipientOf(domain);
  const work = yield* DomainWork.leftOf(id);
  if (Predicate.isNull(recipient) || Predicate.isNull(work)) return yield* refuse("domain_not_in_state");
  return yield* send(domain, work, recipient);
});

/** Everybody whom the registry is to know with a domain, each once. */
const peopleIn = (contacts: Contacts): ReadonlyArray<OrderedContact> =>
  Array.map(Array.dedupeWith(Record.values(contacts), Equal.equals), (one) => ({
    roles: Array.filter(Role.literals, (role) => Equal.equals(contacts[role], one)),
    ...Struct.pick(one, ["givenName", "familyName", "organization", "email", "phone"]),
    postal: linesOf(one.address),
    country: one.address.country,
  }));

/** What is ordered for a domain of the account, as the domain is now. */
export const contentOf = Effect.fn("DomainOrders.contentOf")(function* (domain: Domains.Domain, work: HandWork) {
  const { settings, today } = yield* Office;
  const { authCode, expiresOn, name, nextDue, registrant, registryValues, years } = domain;
  const isRenewal = work === "renew";
  const asked = yield* RegistryFields.askedAt(yield* RegistryFields.placeOf(domain));
  return {
    work,
    name,
    years,
    expiresOn: isRenewal ? expiresOn : null,
    // A renewal is paid until its next day, and a new domain for its years.
    expiresThen: isRenewal ? nextDue : addYears(today, years),
    setup: isRenewal
      ? null
      : {
          contacts: peopleIn(inRoles(onlyRegistrant(registrant), settings.domainContact)),
          nameservers: yield* Registration.destinationOf(domain),
          idProtection: Domains.has(domain, "idProtection"),
          answers: Array.flatMap(asked, (field) => Option.toArray(printedOf(field, registryValues[field.key] ?? ""))),
        },
    hasCode: work === "transfer" && Predicate.isNotNull(authCode),
  } satisfies DomainOrder;
});

/** The order that a link is for, as long as nobody has said what has come of it. */
const find = Effect.fnUntraced(function* (token: Redacted.Redacted) {
  const { read } = yield* Database;
  const order = yield* read.query.domainOrders.findFirst({
    where: { digest: { eq: yield* Tokens.digestOf(token) } },
    with: { domain: { columns: { customerId: true } } },
  });
  return order ?? null;
});

/** What whoever has a link is to do. Nothing if the link is good no more. */
export const view = Effect.fn("DomainOrders.view")(function* (token: Redacted.Redacted) {
  const order = yield* find(token);
  if (Predicate.isNull(order)) return null;
  const { domain, domainId, work } = order;
  return yield* ofAccount(domain.customerId)(
    Effect.flatMap(Domains.domainFrom(domainId), (ordered) => contentOf(ordered, work)),
  );
});

/** The code with which a domain is transferred, for whoever transfers it. */
export const code = Effect.fn("DomainOrders.code")(function* (token: Redacted.Redacted) {
  const order = yield* find(token);
  if (Predicate.isNull(order) || order.work !== "transfer") return yield* refuse("link_expired");
  const vault = yield* Vault;
  return yield* ofAccount(order.domain.customerId)(
    Effect.gen(function* () {
      const { authCode } = yield* Domains.domainFrom(order.domainId);
      return Predicate.isNull(authCode) ? null : yield* vault.open("authCode", authCode);
    }),
  );
});

/** Records what has come of an order. Its link does not work again. */
export const settle = Effect.fn("DomainOrders.settle")(function* (
  token: Redacted.Redacted,
  outcome: DomainOrderOutcome,
) {
  const order = yield* find(token);
  if (Predicate.isNull(order)) return yield* refuse("link_expired");
  const { domain, domainId, recipient: by, work } = order;
  return yield* withAccount(domain.customerId)(
    Effect.gen(function* () {
      const writer = yield* Writer;
      // Somebody else may have answered in the meantime.
      const taken = yield* first(
        writer
          .delete(domainOrders)
          .where(eq(domainOrders.digest, order.digest))
          .returning({ id: domainOrders.domainId }),
      );
      if (Predicate.isUndefined(taken)) return yield* refuse("link_expired");
      const ordered = yield* Domains.domainFrom(domainId);
      const said = { ...Domains.reference(ordered), work, by };
      if (outcome._tag === "Done") {
        yield* auditAccount({ _tag: "DomainOrderDone", ...said });
        return yield* Registration.recordWork(domainId, { work, expiresOn: outcome.expiresOn });
      }
      const { reason } = outcome;
      yield* auditAccount({ _tag: "DomainOrderDeclined", ...said, reason });
      const trouble = { _tag: "Elsewhere", detail: reason } as const;
      return yield* Effect.asVoid(Failures.record({ _tag: "Registrar", domainId, work }, ordered.name, trouble));
    }),
  );
});
