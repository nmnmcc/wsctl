/**
 * What somebody has given others and nobody has accepted yet: a way in among the staff or into an account of a customer, a
 * whole account, and domains. The same goes for whom they have let into the panel of a website for a while, for browsers
 * that show notices to them, for what other applications ask with after they signed in there, and for what a colleague has
 * planned to be published in their name.
 */
import { and, eq, gt, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { Array, Effect, Struct } from "effect";

import { contactName } from "#domain/Accounts";
import type { AdminId, UserId } from "#domain/Ids";
import { Person } from "#domain/Person";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Jobs from "./Jobs.ts";
import * as Logins from "./Logins.ts";
import { audit, known, Office } from "./Operation.ts";
import * as SignIns from "./SignIns.ts";

const {
  accessTokens,
  admins,
  authorizationCodes,
  customers,
  domainOffers,
  handovers,
  invitations,
  passes,
  productDrafts,
  pushBrowsers,
  settingPlans,
  users,
} = tables;

/**
 * Voids what lets those join whom a colleague has invited, and has what they have planned wait without a time. Others can
 * invite and publish again.
 */
const ofColleague = Effect.fnUntraced(function* (madeById: AdminId) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  // The rules of a plan stay in the draft.
  yield* writer.delete(settingPlans).where(eq(settingPlans.adminId, madeById));
  yield* writer
    .update(productDrafts)
    .set({ publishAt: null, publisherId: null })
    .where(eq(productDrafts.publisherId, madeById));
  // Whom they wanted to leave stays. That nobody is shut out is a trouble, which somebody has to see.
  const leaving = yield* writer
    .select({ id: admins.id, departure: admins.departure })
    .from(admins)
    .where(sql`${admins.departure} ->> 'byId' = ${madeById}`)
    .for("update");
  yield* Effect.forEach(
    leaving,
    Effect.fnUntraced(function* ({ departure, id }) {
      if (departure === null) return;
      yield* writer.update(admins).set({ leavesAt: null, departure: null }).where(eq(admins.id, id));
      yield* Jobs.shutOut({ leaverId: id, ...departure, isTakenBack: true });
    }),
    { discard: true },
  );
  // So do the second steps that they wanted to take away, and whoever has lost them still waits for help.
  const losing = yield* writer
    .update(users)
    .set({ secondStepsEndAt: null, secondStepsEndById: null })
    .where(and(eq(users.secondStepsEndById, madeById), isNotNull(users.secondStepsEndAt)))
    .returning({ userId: users.id });
  yield* Effect.forEach(losing, ({ userId }) => Jobs.endSecondSteps({ userId, byId: madeById, isTakenBack: true }), {
    discard: true,
  });
  const made = yield* read.query.admins.findMany({ columns: { id: true }, where: { madeById } });
  yield* Effect.forEach(
    made,
    Effect.fnUntraced(function* ({ id }) {
      const person: Person = { _tag: "Admin", id };
      if (Logins.isInvited(yield* Logins.byPerson(person))) yield* SignIns.voidLinks(person);
    }),
    { discard: true },
  );
});

/** Ends what a customer has given. Whoever was invited finds that the invitation is over, and can ask for another one. */
const ofCustomer = Effect.fnUntraced(function* (userId: UserId) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const { now, today } = yield* Office;
  yield* writer.delete(pushBrowsers).where(eq(pushBrowsers.userId, userId));
  // Another application may be where somebody else has gone in their name. What they allowed it stays.
  yield* writer.delete(authorizationCodes).where(eq(authorizationCodes.userId, userId));
  yield* writer.delete(accessTokens).where(eq(accessTokens.userId, userId));
  yield* writer
    .update(invitations)
    .set({ expiresAt: now })
    .where(and(eq(invitations.inviterId, userId), gt(invitations.expiresAt, now)));

  const accounts = read.select({ id: customers.id }).from(customers).where(eq(customers.ownerId, userId));
  const offered = yield* writer
    .delete(handovers)
    .where(and(inArray(handovers.customerId, accounts), gte(handovers.until, today)))
    .returning({ id: handovers.contactId });
  const members = yield* read.query.contacts.findMany({
    where: { id: { in: Array.map(offered, Struct.get("id")) } },
  });
  yield* Effect.forEach(
    members,
    (member) => audit({ _tag: "OfferWithdrawn", name: contactName(member) }, member.customerId),
    { discard: true },
  );

  const open = yield* writer
    .delete(domainOffers)
    .where(and(eq(domainOffers.offererId, userId), gte(domainOffers.until, today)))
    .returning({ domainId: domainOffers.domainId, to: domainOffers.email });
  yield* Effect.forEach(
    open,
    Effect.fnUntraced(function* ({ domainId, to }) {
      const domain = yield* known(read.query.domains.findFirst({ where: { id: domainId } }));
      yield* audit({ _tag: "DomainOfferWithdrawn", domainId, domain: domain.name, to }, domain.customerId);
    }),
    { discard: true },
  );

  const ended = yield* writer
    .update(passes)
    .set({ until: now })
    .where(and(eq(passes.giverId, userId), gt(passes.until, now)))
    .returning({ serviceId: passes.serviceId, to: passes.email });
  yield* Effect.forEach(
    ended,
    Effect.fnUntraced(function* ({ serviceId, to }) {
      const { customerId, domain, username } = yield* known(
        read.query.services.findFirst({ where: { id: serviceId } }),
      );
      yield* audit({ _tag: "PassWithdrawn", serviceId, service: domain ?? username, to }, customerId);
    }),
    { discard: true },
  );
});

/**
 * Takes it all back. Somebody else may have given it to themselves as this one, and would come back through it after
 * they were signed out.
 */
export const takeBack = Effect.fn("Offered.takeBack")((person: Person) =>
  Person.match(person, { Admin: ({ id }) => ofColleague(id), User: ({ id }) => ofCustomer(id) }),
);
