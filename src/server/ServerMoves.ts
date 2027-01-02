/**
 * Services that change their server, because somebody has taken their accounts to another one with what the panel has for
 * that. wsctl looks for the accounts at the other server, and has the services there from now on, with their addresses and
 * name servers. It copies nothing and deletes nothing: the old accounts are seen as such where the accounts of a server
 * are compared with its services.
 */
import { Array, Effect, HashMap, Option, Result, Struct } from "effect";

import { reasonOf, Refused } from "#domain/Errors";
import type { ServerId, ServiceId } from "#domain/Ids";
import type { MovableService, MovesFound, ServerMove, ServerMoveResult, ServerMoves } from "#domain/ServerMoves";
import { isLiveService, type LiveServiceStatus } from "#domain/Vocabulary";

import * as Comparison from "./Comparison.ts";
import { Database } from "./database/Database.ts";
import { askAccounts, provision } from "./Jobs.ts";
import { exclusively } from "./Lease.ts";
import { refuse } from "./Ledger.ts";
import type { Listed } from "./modules/Panel.ts";
import { asked, auditAccount, inquiry, operation, withAccount } from "./Operation.ts";
import { panelOf } from "./plugins/Registry.ts";
import * as Provisioning from "./Provisioning.ts";
import { itemName, ofName } from "./Reference.ts";
import * as Relocations from "./Relocations.ts";
import * as Services from "./Services.ts";

type Kept = Comparison.Kept;
type Live = Kept & { readonly status: typeof LiveServiceStatus.Type };

/** Where services could go from a server. */
const placeOf = Effect.fnUntraced(function* (id: ServerId) {
  const { read } = yield* Database;
  const server = yield* asked(
    read.query.servers.findFirst({ where: { id }, columns: { ...ofName.columns, module: true } }),
  );
  const targets = yield* read.query.servers.findMany({
    columns: { ...ofName.columns, hostname: true },
    where: { module: server.module, id: { ne: id } },
    orderBy: { name: "asc", id: "asc" },
  });
  return { server, targets };
});

/** One of these servers, of which whoever asks knows only the ID. */
const targetOf = ({ targets }: Effect.Success<ReturnType<typeof placeOf>>, toId: ServerId) =>
  Option.match(
    Array.findFirst(targets, ({ id }) => id === toId),
    { onNone: () => refuse("reference_missing"), onSome: Effect.succeed },
  );

const isLive = (service: Kept): service is Live => isLiveService(service.status);

/** The services of a server that have an account there, and where each of them has it at another server. */
const sideOf = Effect.fnUntraced(function* (id: ServerId) {
  const { server, services } = yield* Comparison.recordsOf(id);
  const { oneUser } = (yield* panelOf(server.module)).nature;
  // All websites of one user have the same name there.
  const isSameAccount = (one: Kept, other: Kept) =>
    one.username !== "" &&
    one.username === other.username &&
    (!oneUser || (one.domain !== null && one.domain === other.domain));
  /** An add-on that stands for the account of its service goes with that. */
  const goesAlong = (service: Kept) =>
    Array.some(services, (other) => other.id === service.parentId && isSameAccount(service, other));
  const isShared = (service: Kept) =>
    Array.some(services, (other) => other.id !== service.id && !goesAlong(other) && isSameAccount(service, other));

  /**
   * Whether an account at another server is that of a service. What a driver keeps to find an account says nothing of that,
   * as every server counts for itself.
   */
  const isOf = (service: Kept) => (account: Listed) => {
    const { mark = null } = account;
    if (mark !== null) return mark === service.id;
    if (account.domain === null || account.domain !== service.domain) return false;
    return oneUser || account.username === "" || account.username === service.username;
  };

  /** The account of a service among those that nobody has at the other server, or why it cannot go there. */
  const accountOf = (service: Kept, free: ReadonlyArray<Listed>): Result.Result<Listed, Refused> => {
    if (service.isTemporaryDomain) return Result.fail(new Refused({ rule: "relocation_temporary" }));
    if (isShared(service)) return Result.fail(new Refused({ rule: "relocation_shared" }));
    return Result.fromOption(
      Array.findFirst(free, isOf(service)),
      () => new Refused({ rule: "relocation_account_missing" }),
    );
  };

  return {
    services: Array.filter(Array.filter(services, isLive), (service) => !goesAlong(service)),
    accountOf,
  };
});

/** What staff see of a service. */
const namesOf = (service: Kept) => ({
  service: { id: service.id, product: itemName(service), domain: service.domain },
  customer: service.customer,
});

/** The accounts of a server that no service there has. */
const freeAmong = (accounts: ReadonlyArray<Listed>, { services }: Comparison.Records) =>
  Comparison.pair(accounts, services).accounts;

/** Where the domains of services led when wsctl looked the last time. */
const leadingsOf = Effect.fnUntraced(function* (ids: ReadonlyArray<ServiceId>) {
  const { read } = yield* Database;
  const looks = yield* read.query.hostedLooks.findMany({
    where: { serviceId: { in: [...ids] } },
    columns: { serviceId: true, leading: true },
  });
  return HashMap.fromIterable(Array.map(looks, ({ leading, serviceId }) => [serviceId, leading] as const));
});

const foundAt = Effect.fnUntraced(function* (id: ServerId, toId: ServerId) {
  const accounts = yield* Comparison.accountsOf(toId);
  return yield* inquiry(
    Effect.gen(function* () {
      const { accountOf, services } = yield* sideOf(id);
      const free = freeAmong(accounts, yield* Comparison.recordsOf(toId));
      const leadings = yield* leadingsOf(Array.map(services, Struct.get("id")));
      return Array.map(services, (service): MovableService => ({
        ...namesOf(service),
        ...Struct.pick(service, ["username", "status"]),
        leading: Option.getOrNull(HashMap.get(leadings, service.id)),
        hindrance: Result.match(accountOf(service, free), { onFailure: reasonOf, onSuccess: () => null }),
      }));
    }),
  );
});

/** Where the services of a server could go, and with another server, which of their accounts are there. */
export const view = Effect.fn("ServerMoves.view")(function* (id: ServerId, toId?: ServerId) {
  if (!(yield* Provisioning.listsAccounts(id))) return yield* refuse("module_unavailable");
  const place = yield* inquiry(placeOf(id));
  const named = {
    server: Struct.pick(place.server, ["id", "name"]),
    targets: Array.map(place.targets, Struct.pick(["id", "name"])),
  };
  if (toId === undefined) return { ...named, found: null } satisfies ServerMoves;
  const { hostname, ...to } = yield* targetOf(place, toId);
  const found = yield* foundAt(id, toId).pipe(
    Effect.map((services): MovesFound => ({ _tag: "Told", to, services })),
    Effect.catchTag("ModuleError", (failure) =>
      Effect.succeed<MovesFound>({ _tag: "Unanswered", to, hostname, trouble: Provisioning.troubleOf(failure) }),
    ),
  );
  return { ...named, found } satisfies ServerMoves;
});

/** Writes down that a service has its account at another server by now. */
const settle = Effect.fnUntraced(function* (
  kept: Kept,
  account: Listed,
  { from, isMailed, to }: Record<"from" | "to", typeof ServerMoves.fields.server.Type> & Pick<ServerMove, "isMailed">,
) {
  const service = yield* Services.serviceFrom(kept.id);
  const known = ["domain", "username", "status"] as const;
  // Somebody has changed it since the server was asked, and the account could be that of another one.
  if (service.serverId !== from.id || !Array.every(known, (key) => service[key] === kept[key]))
    return yield* refuse("action_in_progress");
  yield* Relocations.requireStill(service.id);
  const leading = HashMap.get(yield* leadingsOf([service.id]), service.id);
  const link = Comparison.linkTo(account, kept);
  yield* Relocations.arrive(service, {
    ...link,
    fromId: from.id,
    toId: to.id,
    username: account.username || service.username,
    // A panel that tells no address leaves it to staff to say another one.
    ip: account.ip === "" ? service.ip : yield* Relocations.ownAddress(service, account.ip),
    isMailed: isMailed && !(service.domain !== null && Option.contains(leading, "elsewhere")),
  });
  if (link.awaitsMark) yield* provision(service.id, "markAccount");
  return yield* auditAccount({
    _tag: "ServiceRelocated",
    ...(yield* Services.reference(service)),
    from: from.name,
    to: to.name,
  });
});

/** Gives services the server that has their accounts by now. Each of them on its own: what one lacks leaves the others. */
export const move = Effect.fn("ServerMoves.move")(function* (
  id: ServerId,
  { isMailed, services: chosen, toId }: ServerMove,
) {
  const place = yield* inquiry(placeOf(id));
  const to = yield* targetOf(place, toId);
  const moved = yield* Comparison.anew(toId, (records, accounts) =>
    Effect.gen(function* () {
      const { accountOf, services } = yield* inquiry(sideOf(id));
      const free = freeAmong(accounts, records);
      return yield* Effect.forEach(
        Array.filter(services, (service) => Array.contains(chosen, service.id)),
        (service) =>
          Effect.fromResult(accountOf(service, free)).pipe(
            Effect.flatMap((account) =>
              operation(
                withAccount(service.customerId)(settle(service, account, { from: place.server, to, isMailed })),
              ),
            ),
            exclusively(`service:${service.id}`),
            Effect.as(Result.succeed(service.id)),
            Effect.catchTag("Refused", (refused) =>
              Effect.succeed(Result.fail({ service: namesOf(service).service, ...reasonOf(refused) })),
            ),
          ),
      );
    }),
  );
  yield* operation(askAccounts(id));
  return {
    moved: Array.getSuccesses(moved).length,
    left: Array.getFailures(moved),
  } satisfies ServerMoveResult;
});
