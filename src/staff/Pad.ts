/**
 * What staff write in tickets, for as long as only this device has it. It is put here with every change, before the
 * server is asked, and leaves once the server has that change. So it outlives the window, the browser and a connection
 * that is gone, and the next page for staff in this browser sends it. Each draft has a place of its own, as only the
 * window in which it is written changes it.
 */
import {
  Array,
  Context,
  DateTime,
  Duration,
  Effect,
  Layer,
  Option,
  pipe,
  Schema,
  String,
  Struct,
  SubscriptionRef,
} from "effect";
import { KeyValueStore } from "effect/persistence";

import { DraftInput, DraftSave, DraftState, isBlank } from "#domain/Drafts";
import { type AdminId, type DraftId, TicketId } from "#domain/Ids";

/** A draft as the window has it in which it is written. */
export const Sheet = Schema.Struct({
  ...DraftState.fields,
  /** The ticket whose address the page has. That stays, also while the ticket is a part of another one. */
  ticketId: TicketId,
  draft: DraftInput,
  takesIn: DraftSave.fields.takesIn,
});
export type Sheet = typeof Sheet.Type;

const Stored = Schema.Struct({ sheet: Sheet, at: Schema.DateTimeUtcFromMillis });
type Stored = typeof Stored.Type;

/** The server deletes what nobody has touched for so long, too. */
const longest = Duration.days(90);

const drawerOf = (owner: AdminId) => `wsctl-draft ${owner} `;

export class Pad extends Context.Service<
  Pad,
  {
    /** The drafts of whoever is signed in that have a text and are only here. */
    readonly unsaved: SubscriptionRef.SubscriptionRef<ReadonlyArray<DraftId>>;
    /** Answers whether the browser keeps it: it may have no room, or keep nothing at all. */
    readonly put: (owner: AdminId, sheet: Sheet) => Effect.Effect<boolean>;
    /** Takes a draft out that the server has in this state, unless it has been changed since. */
    readonly drop: (owner: AdminId, state: DraftState) => Effect.Effect<void>;
    /** What is here of somebody from before. */
    readonly found: (owner: AdminId) => Effect.Effect<ReadonlyArray<Sheet>>;
    /** Leaves nothing here of whoever signs out. */
    readonly forget: (owner: AdminId) => Effect.Effect<void>;
  }
>()("wsctl/staff/Pad") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const { keys, remove } = yield* KeyValueStore.KeyValueStore;
      const { get, set } = KeyValueStore.toSchemaStore(yield* KeyValueStore.KeyValueStore, Stored);
      const unsaved = yield* SubscriptionRef.make<ReadonlyArray<DraftId>>([]);
      const count = (id: DraftId, isUnsaved: boolean) =>
        Effect.flatMap(SubscriptionRef.get(unsaved), (all) =>
          Array.contains(all, id) === isUnsaved
            ? Effect.void
            : SubscriptionRef.set(unsaved, isUnsaved ? Array.append(all, id) : Array.remove(all, all.indexOf(id))),
        );
      const inDrawer = (owner: AdminId) =>
        Effect.orElseSucceed(Effect.map(keys, Array.filter(String.startsWith(drawerOf(owner)))), Array.empty<string>);
      /** What does not fit, such as from another version of wsctl, nobody reads here, and it stays as it is. */
      const read = (key: string) => Effect.orElseSucceed(get(key), Option.none<Stored>);
      const clear = (key: string) => Effect.ignore(remove(key));

      return Pad.of({
        unsaved,
        put: (owner, sheet) =>
          Effect.andThen(
            count(sheet.id, !isBlank(sheet.draft)),
            Effect.flatMap(DateTime.now, (at) => Effect.isSuccess(set(`${drawerOf(owner)}${sheet.id}`, { sheet, at }))),
          ),
        drop: Effect.fnUntraced(function* (owner, { id, number }) {
          const key = `${drawerOf(owner)}${id}`;
          if (Option.exists(yield* read(key), ({ sheet }) => sheet.number > number)) return;
          yield* clear(key);
          yield* count(id, false);
        }),
        found: Effect.fnUntraced(function* (owner) {
          const since = DateTime.subtractDuration(yield* DateTime.now, longest);
          const all = pipe(
            Array.getSomes(yield* Effect.forEach(yield* inDrawer(owner), read)),
            Array.sortWith(({ at }) => at, DateTime.Order),
          );
          const [old, recent] = Array.span(all, ({ at }) => DateTime.isLessThan(at, since));
          yield* Effect.forEach(old, ({ sheet }) => clear(`${drawerOf(owner)}${sheet.id}`), { discard: true });
          const found = Array.map(recent, Struct.get("sheet"));
          yield* Effect.forEach(found, ({ draft, id }) => count(id, !isBlank(draft)), { discard: true });
          return found;
        }),
        forget: Effect.fnUntraced(function* (owner) {
          yield* Effect.forEach(yield* inDrawer(owner), clear, { discard: true });
          yield* SubscriptionRef.set(unsaved, []);
        }),
      });
    }),
  );
}
