/**
 * The server that gets the files of reports and exports by SFTP. wsctl signs in there with a key of its own, which is
 * another one than that for the backups, as whoever has one of the two shall not get to the other.
 */
import { eq } from "drizzle-orm";
import { Array, Effect, Option, Struct } from "effect";

import type { SftpTarget } from "#domain/Backups";
import type { DeliveryServer } from "#domain/Dispatches";
import { Refused } from "#domain/Errors";

import { Database, Writer } from "./database/Database.ts";
import { deliveryServer, dispatches } from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import { audit, operation } from "./Operation.ts";
import { Vault } from "./security/Vault.ts";
import { Sftp } from "./stores/Sftp.ts";
import * as Stores from "./stores/Stores.ts";

const stored = Database.use(({ read }) => read.select().from(deliveryServer)).pipe(
  Effect.orDie,
  Effect.map(Array.head),
);

export const view = Effect.map(
  stored,
  Option.match({
    onNone: (): DeliveryServer => ({ server: null, publicKey: null }),
    onSome: Struct.pick(["server", "publicKey"]),
  }),
).pipe(Effect.withSpan("DeliveryServer.view"));

/** Where files lie on a server that knows the key. */
const placeOn = Effect.fnUntraced(function* (server: SftpTarget) {
  const sealed = Option.flatMapNullishOr(yield* stored, Struct.get("privateKey"));
  if (Option.isNone(sealed)) return yield* new Refused({ rule: "sftp_key_missing" });
  const privateKey = yield* Vault.use((vault) => vault.open("delivery", sealed.value));
  return (yield* Sftp).place(server, privateKey);
});

/** Where the files go. */
export const place = Effect.gen(function* () {
  const server = Option.flatMapNullishOr(yield* stored, Struct.get("server"));
  return Option.isNone(server) ? yield* new Refused({ rule: "delivery_server_missing" }) : yield* placeOn(server.value);
}).pipe(Effect.withSpan("DeliveryServer.place"));

const nameOf = ({ directory, host, port, user }: SftpTarget) => `sftp://${user}@${host}:${port}/${directory}`;

/** Says to which server the files go, once wsctl has tried it, or to none. */
export const save = Effect.fn("DeliveryServer.save")(function* (server: SftpTarget | null) {
  if (server !== null) yield* Stores.trial(yield* placeOn(server));
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const before = yield* writer.select().from(deliveryServer).for("update");
      if (server === null && (yield* writer.$count(dispatches, eq(dispatches.toServer, true))) > 0) {
        return yield* refuse("delivery_server_in_use");
      }
      yield* writer
        .insert(deliveryServer)
        .values({ server })
        .onConflictDoUpdate({ target: deliveryServer.id, set: { server } });
      const old = Option.flatMapNullishOr(Array.head(before), Struct.get("server"));
      return yield* server === null
        ? Effect.forEach(Option.toArray(old), (one) =>
            audit({ _tag: "RecordDeleted", record: "deliveryServer", name: nameOf(one) }),
          )
        : audit({ _tag: "RecordSaved", record: "deliveryServer", name: nameOf(server) });
    }),
  );
});

/** Makes a new key, and answers the line that the server needs to know. The old key stops working there. */
export const makeKey = Effect.fn("DeliveryServer.makeKey")(function* () {
  const { privateKey, publicKey } = yield* (yield* Sftp).makeKey("wsctl-reports");
  const sealed = yield* Vault.use((vault) => vault.seal("delivery", privateKey));
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* writer
        .insert(deliveryServer)
        .values({ privateKey: sealed, publicKey })
        .onConflictDoUpdate({ target: deliveryServer.id, set: { privateKey: sealed, publicKey } });
      yield* audit({ _tag: "RecordSaved", record: "deliveryServer", name: publicKey });
    }),
  );
  return publicKey;
});
