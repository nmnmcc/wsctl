/** The public SSH keys that DirectAdmin lets into an account. */
import type { Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Predicate, Record, Schema } from "effect";

/** The connection as the user of an account. */
interface Managing {
  readonly ask: <S extends Schema.Constraint>(
    path: string,
    schema: S,
  ) => Effect.Effect<S["Type"], Failure.ModuleError, S["DecodingServices"]>;
  readonly run: (
    command: string,
    parameters: Readonly<Record<string, string>>,
  ) => Effect.Effect<void, Failure.ModuleError>;
}

/** Keys under their fingerprints. The page says what options keys can have, and an error says nothing of that. */
const Keys = Schema.Struct({
  key_options: Schema.Record(Schema.String, Schema.Unknown),
  authorized_keys: Schema.optionalKey(
    Schema.Union([
      Schema.Record(
        Schema.String,
        Schema.Struct({ comment: Schema.optionalKey(Schema.String), data: Schema.String, type: Schema.String }),
      ),
      Schema.Tuple([]),
    ]),
  ),
});

export const keysOf = (
  as: (account: Panel.Held) => Managing,
  /** Whether an account may get in by SSH at all. */
  isLetIn: (account: Panel.Held) => Effect.Effect<boolean, Failure.ModuleError>,
): Panel.PanelKeys => ({
  all: Effect.fn("DirectAdmin.keys")(function* (account) {
    if (!(yield* isLetIn(account))) return null;
    const { authorized_keys: keys = {} } = yield* as(account).ask("/CMD_SSH_KEYS?json=yes&enabled_users=no", Keys);
    return Array.map(
      Record.toEntries(Predicate.isIterable(keys) ? {} : keys),
      ([id, { comment = "", data, type }]) => ({
        id,
        name: comment,
        addedAt: null,
        said: { key: `${type} ${data}` },
      }),
    );
  }),
  add: (account, { key, name }) =>
    as(account).run("CMD_API_SSH_KEYS", { action: "authorize", type: "paste", text: `${key} ${name}` }),
  remove: (account, id) =>
    as(account).run("CMD_API_SSH_KEYS", { action: "delete", type: "authorized_keys", select0: id }),
});
