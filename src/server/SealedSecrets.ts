/**
 * What wsctl has sealed, as it has to read it again, and how much of that no key in `WSCTL_SECRET_KEY` opens any more: the
 * key was lost, or a backup was restored beside another one. Whatever is sealed says by its first bytes which key it was.
 */
import { and, isNotNull, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { Array, Effect, Layer, Number, Record } from "effect";

import { type LostSecrets, SecretPlace } from "#domain/Health";

import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { Vault } from "./security/Vault.ts";

interface Place {
  readonly of: SecretPlace;
  readonly table: PgTable;
  readonly sealed: AnyPgColumn;
  /** Which of its rows have something sealed there, if others have a digest. */
  readonly where?: SQL;
}

const {
  admins,
  backupPlan,
  deliveryServer,
  domains,
  failures,
  fieldValues,
  formerSettings,
  hooks,
  identityProviders,
  keptCalls,
  mailAccounts,
  payMethods,
  productTrials,
  pushBrowsers,
  pushKeys,
  quoteOrders,
  servers,
  services,
  settings,
  sharedSecrets,
  signingKeys,
  stores,
  ticketAliases,
  tickets,
  users,
} = tables;

/** Every column with something sealed. A test sees to it that none is missing. */
export const places: ReadonlyArray<Place> = [
  { of: "connections", table: servers, sealed: servers.secret },
  { of: "connections", table: mailAccounts, sealed: mailAccounts.secret },
  { of: "connections", table: mailAccounts, sealed: mailAccounts.grant },
  { of: "connections", table: identityProviders, sealed: identityProviders.secret },
  { of: "connections", table: stores, sealed: stores.secretKey },
  { of: "connections", table: backupPlan, sealed: backupPlan.privateKey },
  { of: "connections", table: deliveryServer, sealed: deliveryServer.privateKey },
  { of: "connections", table: hooks, sealed: hooks.destination },
  { of: "connections", table: sharedSecrets, sealed: sharedSecrets.kept, where: isNotNull(sharedSecrets.hookId) },
  { of: "services", table: services, sealed: services.password },
  { of: "people", table: users, sealed: users.totpSecret },
  { of: "people", table: users, sealed: users.phonePin },
  { of: "people", table: admins, sealed: admins.totpSecret },
  { of: "others", table: domains, sealed: domains.authCode },
  { of: "others", table: payMethods, sealed: payMethods.token },
  { of: "others", table: fieldValues, sealed: fieldValues.secret },
  { of: "others", table: quoteOrders, sealed: quoteOrders.held },
  { of: "others", table: tickets, sealed: tickets.accessKey },
  { of: "others", table: tickets, sealed: tickets.openerKey },
  { of: "others", table: ticketAliases, sealed: ticketAliases.accessKey },
  { of: "others", table: signingKeys, sealed: signingKeys.sealed },
  { of: "others", table: failures, sealed: failures.job },
  { of: "others", table: formerSettings, sealed: formerSettings.sealed },
  { of: "others", table: keptCalls, sealed: keptCalls.answer },
  { of: "others", table: productTrials, sealed: productTrials.password },
  { of: "others", table: pushKeys, sealed: pushKeys.sealed },
  { of: "others", table: pushBrowsers, sealed: pushBrowsers.secret },
];

/** How much is lost, by where it was. Nothing is opened for that. */
export const lost = Effect.gen(function* () {
  const { read } = yield* Database;
  const { names } = yield* Vault;
  const isLost = (beginning: SQL) =>
    sql`encode(substring(${beginning} from 1 for 4), 'hex') not in (${sql.join(
      Array.map(names, (name) => sql`${name}`),
      sql`, `,
    )})`;
  const found = yield* Effect.forEach(places, ({ of, sealed, table, where }) =>
    Effect.map(read.$count(table, and(isNotNull(sealed), where, isLost(sql`${sealed}`))), (count) => ({ of, count })),
  );
  // The accounts at modules are among the settings, each as a document with what is sealed of it.
  const inSettings = sql`${settings.value} ->> 'sealed'`;
  const modules = yield* read.$count(
    settings,
    and(sql`jsonb_typeof(${settings.value} -> 'sealed') = 'string'`, isLost(sql`decode(${inSettings}, 'base64')`)),
  );
  const all = [...found, { of: "connections" as const, count: modules }];
  return Array.flatMap(SecretPlace.literals, (of): ReadonlyArray<LostSecrets> => {
    const count = Number.sumAll(
      Array.map(
        Array.filter(all, (one) => one.of === of),
        (one) => one.count,
      ),
    );
    return count === 0 ? [] : [{ of, count }];
  });
}).pipe(Effect.orDie, Effect.withSpan("SealedSecrets.lost"));

/** Says it in the log when wsctl begins, for whoever has restored a backup and looks there first. */
export const told = Layer.effectDiscard(
  Effect.flatMap(lost, (secrets) =>
    Array.isReadonlyArrayEmpty(secrets)
      ? Effect.void
      : Effect.logError(
          "Some of what is stored cannot be read, as the key that has sealed it is not in WSCTL_SECRET_KEY. Put that key behind the present one, or enter it again: `wsctl doctor` says what is lost",
        ).pipe(Effect.annotateLogs(Record.fromEntries(Array.map(secrets, ({ count, of }) => [of, count] as const)))),
  ),
);
