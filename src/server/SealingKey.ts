/**
 * With which key wsctl seals here. Everybody who works on an installation needs that one: whoever lacks it would take what
 * others have just stored for never entered, and leave out what hangs on it. The database knows the key by the name that
 * `Vault` has for it, which says nothing of the key itself.
 */
import { Array, Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";

import { entering } from "./database/Database.ts";
import { announcement } from "./database/TableChanges.ts";
import { Vault } from "./security/Vault.ts";

const setting = "sealingKey";

const Found = Schema.Array(Schema.Struct({ name: Schema.String }));

/** Whether the keys that are here open what is sealed now. As long as nobody has sealed anything, any will do. */
export const isHere = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { names } = yield* Vault;
  const found = yield* sql`select value ->> 'name' as name from settings where key = ${setting}`.pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Found)),
    Effect.catchTag("SchemaError", Effect.die),
  );
  return Array.every(found, ({ name }) => Array.contains(names, name));
}).pipe(Effect.withSpan("SealingKey.isHere"));

/** Has the first of the keys that are here be the one. Whoever serves learns of it at once, and ends without it. */
export const take = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { names } = yield* Vault;
  yield* Effect.gen(function* () {
    yield* entering;
    const changed = yield* sql`
      insert into settings (key, value) values (${setting}, jsonb_build_object('name', ${names[0]}::text))
      on conflict (key) do update set value = excluded.value where settings.value <> excluded.value
      returning key
    `;
    if (Array.isReadonlyArrayNonEmpty(changed)) yield* sql.unsafe(announcement);
  }).pipe(sql.withTransaction);
}).pipe(Effect.withSpan("SealingKey.take"));
