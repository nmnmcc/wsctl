/** Who signs in with an account at another service, with what else they get in, and offering that service to them or not. */
import { aliasedTable, and, desc, eq, exists, getTableColumns, lt, ne, not, type SQL, sql } from "drizzle-orm";
import { Array, Effect, Result, Struct } from "effect";

import type { Realm } from "#domain/Access";
import type { ProviderColleague, ProviderEnding, ProviderPeopleFilter, ProviderPerson } from "#domain/Identities";
import type { IdentityProviderId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Identities from "./Identities.ts";
import { mail } from "./Jobs.ts";
import * as Logins from "./Logins.ts";
import { asked, audit, first } from "./Operation.ts";
import * as Staff from "./Staff.ts";

const { admins, identities, identityProviders, passkeys, roles, users } = tables;

/** By which column a record says whose it is, on each side. */
const holders = { customer: "userId", staff: "adminId" } as const;

/** What people have set up besides their account at a service. One that is not offered lets nobody in. */
const besides = (id: IdentityProviderId, realm: Realm) =>
  Database.useSync(({ read }) => {
    const others = aliasedTable(identities, "others");
    const known = <A>(fact: SQL<A>) => sql<boolean>`${fact}`;
    const holder = realm === "staff" ? admins : users;
    const whose = holders[realm];
    return {
      password: known(sql`${holder.passwordHash} is not null`),
      passkey: known(
        exists(
          read
            .select({ id: passkeys.id })
            .from(passkeys)
            .where(and(sql`${passkeys[whose]} = ${holder.id}`, passkeys.isAlone)),
        ),
      ),
      service: known(
        exists(
          read
            .select({ id: others.providerId })
            .from(others)
            .innerJoin(identityProviders, and(eq(identityProviders.id, others.providerId), identityProviders.enabled))
            .where(and(sql`${others[whose]} = ${holder.id}`, ne(others.providerId, id))),
        ),
      ),
    };
  });

type Others = Effect.Success<ReturnType<typeof besides>>;

const isAlone = ({ passkey, password, service }: Others) => not(sql`(${password} or ${passkey} or ${service})`);

/** What somebody has set up besides a service, of what lets them in alone. */
const othersOf = ({ passkey, password, service }: { readonly [Way in keyof Others]: boolean }) => [
  ...(password ? (["password"] as const) : []),
  ...(passkey ? (["passkey"] as const) : []),
  ...(service ? (["service"] as const) : []),
];

/** Those who have set up nothing else with which they sign in, on whichever side the service is. Nobody waits for who is shut out. */
const lonely = Effect.fnUntraced(function* (id: IdentityProviderId, realm: Realm) {
  const { read } = yield* Database;
  const found = yield* read
    .select({ adminId: identities.adminId, userId: identities.userId })
    .from(identities)
    .leftJoin(users, eq(users.id, identities.userId))
    .leftJoin(admins, eq(admins.id, identities.adminId))
    .where(and(eq(identities.providerId, id), sql`${admins.disabled} is not true`, isAlone(yield* besides(id, realm))));
  return Array.filterMap(found, (row) => Result.fromNullishOr(Logins.subjectIn(row), () => undefined));
});

/** How many have set up nothing else with which they sign in. */
export const alone = Effect.fn("SignInServices.alone")((id: IdentityProviderId, realm: Realm) =>
  Effect.map(lonely(id, realm), Array.length),
);

/** The staff who are not shut out, and with what each of them gets in besides a service that is for them. */
export const colleagues = Effect.fn("SignInServices.colleagues")(function* (id: IdentityProviderId) {
  const { read } = yield* Database;
  yield* asked(read.query.identityProviders.findFirst({ where: { id, realm: "staff" }, columns: { id: true } }));
  const found = yield* read
    .select({
      ...(yield* besides(id, "staff")),
      ...Struct.pick(getTableColumns(admins), ["id", "name", "isEmergency"]),
      role: roles.name,
      account: Struct.pick(getTableColumns(identities), ["email", "createdAt", "lastUsedAt"]),
    })
    .from(admins)
    .innerJoin(roles, eq(roles.id, admins.roleId))
    .leftJoin(identities, and(eq(identities.adminId, admins.id), eq(identities.providerId, id)))
    .where(not(admins.disabled))
    .orderBy(admins.name);
  return Array.map(found, ({ account, passkey, password, service, ...colleague }): ProviderColleague => ({
    ...colleague,
    account:
      account === null
        ? null
        : { email: account.email, connectedAt: account.createdAt, lastUsedAt: account.lastUsedAt },
    others: othersOf({ passkey, password, service }),
  }));
});

/** The people who have connected an account at a service, the newest first. */
export const people = Effect.fn("SignInServices.people")(function* (
  id: IdentityProviderId,
  { before, limit, only }: ProviderPeopleFilter,
) {
  const { read } = yield* Database;
  yield* asked(read.query.identityProviders.findFirst({ where: { id, realm: "customer" }, columns: { id: true } }));
  const ways = yield* besides(id, "customer");
  const found = yield* read
    .select({
      ...ways,
      id: users.id,
      name: users.name,
      email: identities.email,
      connectedAt: identities.createdAt,
      lastUsedAt: identities.lastUsedAt,
      mail: users.mailCodes,
    })
    .from(identities)
    .innerJoin(users, eq(users.id, identities.userId))
    .where(
      and(
        eq(identities.providerId, id),
        before === undefined ? undefined : lt(users.id, before),
        only === undefined ? undefined : isAlone(ways),
      ),
    )
    .orderBy(desc(users.id))
    .limit(oneMore({ limit }));
  return pageOf(
    Array.map(found, ({ mail: hasCodes, passkey, password, service, ...person }): ProviderPerson => {
      const others = othersOf({ passkey, password, service });
      // Whoever has nothing else gets in with a code, whatever they chose.
      const hasMails = hasCodes || Array.isReadonlyArrayEmpty(others);
      return { ...person, others: hasMails ? [...others, "mail"] : others };
    }),
    { limit },
  );
});

/** Notes whether a service is offered. Answers what it is, or nothing if that was so already. */
const switched = Effect.fnUntraced(function* (id: IdentityProviderId, on: boolean) {
  const writer = yield* Writer;
  const { enabled, name, realm } = yield* asked(
    first(writer.select().from(identityProviders).where(eq(identityProviders.id, id)).for("update")),
  );
  yield* Identities.requireStaffing(realm);
  if (enabled === on) return null;
  yield* writer.update(identityProviders).set({ enabled: on }).where(eq(identityProviders.id, id));
  yield* audit({ _tag: "SignInServiceSwitched", service: name, on });
  return { name, realm };
});

/** Offers a service again. */
export const offer = Effect.fn("SignInServices.offer")((id: IdentityProviderId) => Effect.asVoid(switched(id, true)));

/**
 * Does not offer a service any more, and tells those who have nothing else how they get in from then on: customers with a
 * code from a mail, and the staff with what they set up with a link.
 */
export const withdraw = Effect.fn("SignInServices.withdraw")(function* (
  id: IdentityProviderId,
  { tells }: ProviderEnding,
) {
  const service = yield* switched(id, false);
  if (service === null || !tells) return;
  const { name, realm } = service;
  yield* Effect.forEach(
    yield* lonely(id, realm),
    (person) =>
      person._tag === "Admin"
        ? Effect.asVoid(Staff.inviteAgain(person))
        : mail({ _tag: "Person", person }, { _tag: "SignInServiceOff", service: name }),
    { discard: true },
  );
});
