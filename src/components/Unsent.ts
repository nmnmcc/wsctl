/**
 * What somebody has written and not sent yet, such as an answer in a ticket.
 * Their browser keeps it until they send it or sign out, so that a long message
 * is not lost with the page. Nobody else who signs in here gets to see it.
 */
import {
  Array,
  DateTime,
  Duration,
  Effect,
  Equal,
  Layer,
  Option,
  pipe,
  Predicate,
  Record,
  Schema,
  Stream,
} from "effect";
import { KeyValueStore } from "effect/persistence";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { HtmlSubscription } from "effect/ui/html";

import type { UnsentKey, UnsentMark } from "./Early.ts";
import { changedElsewhere } from "./Storage.ts";

/** Texts by the paths of their fields. */
export const Texts = Schema.Record(Schema.String, Schema.String);
export type Texts = typeof Texts.Type;

/** The texts of each form, by a name that no other form has. */
const Forms = Schema.Record(Schema.String, Texts);

/** What was edited in a form: the texts by the paths of their fields, and nothing for one that is again as it was at first. */
const Edits = Schema.Record(Schema.String, Schema.NullOr(Schema.String));
export type Edits = typeof Edits.Type;

/** The same, and whether it is all that is unsent of the form, as once that was sent. Nothing else is kept of it then. */
const Edited = Schema.Struct({ edits: Edits, isAll: Schema.Boolean });
type Edited = typeof Edited.Type;

/** The texts of a form after that. */
const textsAfter = (texts: Texts | undefined, { edits, isAll }: Edited): Texts =>
  Record.filter({ ...(isAll ? {} : texts), ...edits }, Predicate.isNotNull);

/** Two of them after each other. */
const both = (first: Edited | undefined, second: Edited): Edited =>
  first === undefined || second.isAll ? second : { ...first, edits: { ...first.edits, ...second.edits } };

/** The texts of all forms, without those of one that has none any more. */
const withForm = (forms: typeof Forms.Type, name: string, texts: Texts): typeof Forms.Type =>
  Record.isEmptyRecord(texts) ? Record.remove(forms, name) : Record.set(forms, name, texts);

/** What is kept of one form, if somebody has written something in it. */
export const Kept = Schema.Struct({ name: Schema.String, texts: Schema.NullOr(Texts) });
export type Kept = typeof Kept.Type;

/** All that the browser keeps, the latest first. It belongs to one person at a time. */
const Drawer = Schema.Struct({
  owner: Schema.String,
  forms: Schema.Array(Schema.Struct({ name: Schema.String, texts: Texts, until: Schema.DateTimeUtcFromMillis })),
});
export type InBrowser = typeof Drawer.Encoded;

const key: UnsentKey = "wsctl-unsent";
/** How a form says in the page under which name it is kept. */
export const unsentMark: UnsentMark = "data-unsent";

/** Whoever has not come back for so long has to sign in again as well. */
const longest = Duration.days(14);

const drawers = Effect.map(KeyValueStore.KeyValueStore, (store) => {
  const { get, set } = KeyValueStore.toSchemaStore(store, Drawer);
  return {
    /** What is there of somebody. What does not fit, such as from an earlier version of wsctl, is nothing. */
    of: (owner: string) =>
      get(key).pipe(
        Effect.map(Option.filter((drawer) => drawer.owner === owner)),
        Effect.orElseSucceed(() => Option.none<typeof Drawer.Type>()),
      ),
    /** Whether the browser has taken it. It may have no room, or keep nothing at all. */
    put: (drawer: typeof Drawer.Type) => Effect.isSuccess(set(key, drawer)),
  };
});

/** Takes out what somebody has written here, or nothing if their drawer is gone, as after they have signed out. */
class Look extends Command.Service<Look>()("components/Unsent/Look", {
  args: {
    owner: Schema.String,
    /** Whether a page begins. Then they get a drawer if they have none, and what somebody else has left is thrown away. */
    isNew: Schema.Boolean,
  },
  success: Schema.NullOr(Forms),
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      drawers,
      ({ of, put }) =>
        ({ isNew, owner }) =>
          Effect.gen(function* () {
            const now = yield* DateTime.now;
            const found = Option.map(yield* of(owner), ({ forms }) =>
              Array.filter(forms, ({ until }) => DateTime.isGreaterThan(until, now)),
            );
            const forms = isNew ? Option.orElseSome(found, Array.empty) : found;
            if (Option.isNone(forms) || !(yield* put({ owner, forms: forms.value }))) return null;
            return Record.fromIterableWith(forms.value, ({ name, texts }) => [name, texts]);
          }),
    ),
  );
}

/** Puts away what is unsent of a form, or throws it away if nothing is, and says whether the browser keeps it so. */
class Put extends Command.Service<Put>()("components/Unsent/Put", {
  args: { owner: Schema.String, ...Kept.fields },
  success: Schema.Boolean,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      drawers,
      ({ of, put }) =>
        ({ name, owner, texts }) =>
          Effect.gen(function* () {
            const until = DateTime.addDuration(yield* DateTime.now, longest);
            const drawer = yield* of(owner);
            // They have signed out in another tab since.
            if (Option.isNone(drawer)) return false;
            const others = Array.filter(drawer.value.forms, (form) => form.name !== name);
            return yield* put({
              owner,
              forms: texts === null ? others : [{ name, texts, until }, ...others],
            });
          }),
    ),
  );
}

const Message = UiSchema.TaggedEnum({
  /** Somebody has edited a form. Only that is told, as the form may not know yet what else the browser has kept of it. */
  Wrote: { name: Schema.String, ...Edited.fields },
  CameBack: {},
  /** Another window has put something away. */
  Overwritten: {},
  Looked: {
    forms: Schema.NullOr(Forms),
    /** Whether that is only looked at for what this window has written, and nothing else comes into its forms. */
    isForOwn: Schema.Boolean,
  },
});

const looking = (owner: string, { isForOwn = false, isNew = false } = {}) =>
  Look.make({ owner, isNew }).pipe(Command.map((forms) => Message.Looked({ forms, isForOwn })));

const putting = (owner: string, name: string, texts: Texts) =>
  Put.make({ owner, name, texts: Record.isEmptyRecord(texts) ? null : texts }).pipe(
    Command.map((isKept) => (isKept ? Component.noop : Message.Looked({ forms: null, isForOwn: false }))),
  );

/** It is around all pages, so that what is written on the way to the next one is still put away. */
export const Unsent = Component.define({
  name: "Unsent",
  props: Schema.Struct({
    /** Who is signed in. For a stranger nothing is kept, as nobody could tell that it is them who comes back. */
    owner: Schema.NullOr(Schema.String),
  }),
  model: Schema.Struct({
    /** What is unsent of each form, or null where nothing is kept. */
    forms: Schema.NullOr(Forms),
    /** What was edited since the page came, by the names of the forms, until the browser has said what it has. */
    early: Schema.NullOr(Schema.Record(Schema.String, Edited)),
    /** The forms in which somebody has written in this window. */
    written: Schema.Array(Schema.String),
  }),
  message: Message,
  shares: {
    value: ({ model: { forms }, props: { owner } }) => (forms === null || owner === null ? null : { forms, owner }),
    receives: ["Wrote"],
  },
  // What the browser keeps is newer than what it has of this page in its history.
  restore: false,
}).make({
  init: ($) => {
    const { owner } = $.props;
    return owner === null
      ? { forms: null, early: null, written: [] }
      : $.set({ forms: {}, early: {}, written: [] }).run(looking(owner, { isNew: true }));
  },
  update: {
    Wrote: ($, { edits, isAll, name }) => {
      const { owner } = $.props;
      const { early, forms } = $.model;
      if (forms === null || owner === null) return $.model;
      const now = { edits, isAll };
      const texts = textsAfter(forms[name], now);
      const next = {
        forms: withForm(forms, name, texts),
        early: early === null ? null : { ...early, [name]: both(early[name], now) },
        written: Array.union($.model.written, [name]),
      };
      return early === null ? $.set(next).run(putting(owner, name, texts)) : next;
    },
    CameBack: ($) => ($.props.owner === null ? $.model : $.run(looking($.props.owner))),
    Overwritten: ($) => ($.props.owner === null ? $.model : $.run(looking($.props.owner, { isForOwn: true }))),
    Looked: ($, { forms: found, isForOwn }) => {
      const { owner } = $.props;
      const { written: own } = $.model;
      if (found === null || owner === null) return { forms: null, early: null, written: own };
      const forms = isForOwn
        ? Array.reduce(own, $.model.forms ?? {}, (all, name) => withForm(all, name, found[name] ?? {}))
        : found;
      const written = pipe(
        $.model.early ?? {},
        Record.map((edited, name) => textsAfter(forms[name], edited)),
        Record.toEntries,
        Array.filter(([name, texts]) => !Equal.equals(texts, forms[name] ?? {})),
      );
      return $.set({
        forms: Array.reduce(written, forms, (all, [name, texts]) => withForm(all, name, texts)),
        early: null,
        written: own,
      }).run(...Array.map(written, ([name, texts]) => putting(owner, name, texts)));
    },
  },
  subscriptions: () => [
    HtmlSubscription.onWindow("focus", () => Message.CameBack()),
    Subscription.make(
      "elsewhere",
      Stream.map(changedElsewhere(key), () => Message.Overwritten()),
    ),
  ],
});

/** How the browser keeps it. */
export const layer = Layer.merge(Look.layer, Put.layer);

/** The message with which a form tells what was edited in it. */
export const wrote = (name: string, edits: Edits) => Message.Wrote({ name, edits, isAll: false });

/** The same once it was sent, with what somebody has gone on writing meanwhile. */
export const sent = (name: string, edits: Edits) => Message.Wrote({ name, edits, isAll: true });

/** What a form finds that has this name among those of its writer, or null where nothing is kept. */
export const keptOf = (
  unsent: { readonly forms: typeof Forms.Type; readonly owner: string } | null,
  called: string,
): Kept | null => {
  if (unsent === null) return null;
  // The page itself says for whom it is. Another one who signs in here is not shown it, not even for a moment.
  const name = `${unsent.owner} ${called}`;
  return { name, texts: unsent.forms[name] ?? null };
};

/** What throws everything away, whoever has written it. */
export const forgetting = Effect.map(KeyValueStore.KeyValueStore, (store) => Effect.ignore(store.remove(key)));
