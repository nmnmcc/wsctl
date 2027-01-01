/**
 * What someone wants to order. Their browser keeps it until they do, also
 * while they sign in, and when they come back another day, so that a page
 * shows it only after it was read here. Whoever is signed in has the same
 * cart on every device.
 */
import {
  Array,
  DateTime,
  Effect,
  Equal,
  Layer,
  Option,
  pipe,
  Predicate,
  Schema,
  SchemaTransformation,
  Struct,
} from "effect";
import { SecureRandom } from "effect/crypto";
import { KeyValueStore } from "effect/persistence";
import { Command, Component, UiSchema } from "effect/ui";
import { HtmlSubscription } from "effect/ui/html";

import { type BundledPart, BundleSet, isOfSet, KeptDomain } from "#domain/Cart";
import { Item, NewItem, type OwnCart } from "#domain/OwnCart";
import { PromotionCode } from "#domain/Promotions";
import { HostName, Line, Slug } from "#domain/Text";

import { CustomerQuestions } from "./Client.ts";

/** Who brought the customer. After a while it does not count any more. */
const Referral = Schema.Struct({ code: Line, until: Schema.DateTimeUtc });

/** The link that the customer has followed last, if it is one that counts orders. After a while it does not any more. */
const Link = Schema.Struct({
  slug: Slug,
  until: Schema.DateTimeUtc,
  /** Whether they have put something into the cart since. */
  hasBegun: Schema.Boolean,
});

/** Nothing stands for what does not fit, such as something that an earlier version of wsctl has kept, or did not know. */
const fittingOrNone = <A, I>(value: Schema.Codec<A, I>) =>
  Schema.NullOr(value).pipe(
    Schema.catchDecoding(() => Effect.succeedSome(null)),
    Schema.withDecodingDefaultTypeKey(Effect.succeed(null)),
  );

/** The entries that do fit. There are none of a kind that an earlier version did not know. */
const fitting = <A, I>(entry: Schema.Codec<A, I>) =>
  Schema.Array(Schema.OptionFromNullOr(entry).pipe(Schema.catchDecoding(() => Effect.succeedSome(Option.none())))).pipe(
    Schema.decodeTo(
      Schema.Array(Schema.toType(entry)),
      SchemaTransformation.transform<ReadonlyArray<A>, ReadonlyArray<Option.Option<A>>>({
        decode: Array.getSomes,
        encode: Array.map(Option.some),
      }),
    ),
    Schema.withDecodingDefaultTypeKey(Effect.succeed([])),
  );

export const Contents = Schema.Struct({
  items: fitting(Item),
  domains: fitting(KeptDomain),
  promotion: fittingOrNone(PromotionCode),
  referral: fittingOrNone(Referral),
  link: fittingOrNone(Link),
  /** Whether it was changed and the account of whoever has done that does not know, such as before they signed in. */
  isUntold: Schema.Boolean.pipe(Schema.withDecodingDefaultTypeKey(Effect.succeed(true))),
});
export type Contents = typeof Contents.Type;

export const empty: Contents = {
  items: [],
  domains: [],
  promotion: null,
  referral: null,
  link: null,
  isUntold: false,
};

export const Change = UiSchema.TaggedEnum({
  /** Something was chosen. A domain that is in already is had as it was chosen last. */
  Added: {
    items: Schema.Array(NewItem),
    domains: Schema.Array(KeptDomain),
    /** Whether what is in just so already does not come in again, as by a link that somebody follows twice. */
    isOnce: Schema.optionalKey(Schema.Boolean),
  },
  /** Something that is in is had in another way, or is in again after it was removed. */
  Put: { items: Schema.Array(Item), domains: Schema.Array(KeptDomain) },
  /**
   * A product that is in was configured anew. What came of it first takes its place, and anything else stands behind the
   * others. The domain that nothing but it was for goes, unless it is for this one as well.
   */
  Reconfigured: { id: Schema.String, items: Schema.Array(NewItem), domains: Schema.Array(KeptDomain) },
  /** Another domain takes the place of one, also for the products that are ordered with it. */
  Replaced: { name: HostName, by: KeptDomain },
  /** The parts of a bundle that is in are chosen anew, and take the place of those that were chosen before. */
  Rebundled: { ...BundleSet.fields, items: Schema.Array(NewItem), domains: Schema.Array(KeptDomain) },
  /** What was ordered as a bundle is had without it, at the price that each part has by itself. */
  Unbundled: BundleSet.fields,
  ItemRemoved: { id: Schema.String },
  DomainRemoved: { name: HostName },
  PromotionChosen: { promotion: Schema.NullOr(PromotionCode) },
  /** Nobody has brought the customer, if they say so. */
  Referred: { referral: Schema.NullOr(Referral) },
  Followed: { link: Schema.Struct(Struct.pick(Link.fields, ["slug", "until"])) },
  Ordered: {},
});
export type Change = typeof Change.Type;

/** Puts each in the place that it has already, or behind the others. */
const withAll = <A>(there: ReadonlyArray<A>, put: ReadonlyArray<A>, nameOf: (entry: A) => string): ReadonlyArray<A> =>
  Array.reduce(put, there, (entries, entry) =>
    pipe(
      Array.findFirstIndex(entries, (other) => nameOf(other) === nameOf(entry)),
      Option.match({
        onNone: () => [...entries, entry],
        onSome: (index) => Array.map(entries, (other, position) => (position === index ? entry : other)),
      }),
    ),
  );

/** The parts of bundles in the basket, of products as well as domains. */
const partsIn = ({ domains, items }: Pick<Contents, "domains" | "items">): ReadonlyArray<BundledPart> =>
  Array.filter(
    [...Array.map(items, ({ product }) => product.bundled), ...Array.map(domains, ({ bundled }) => bundled)],
    Predicate.isNotUndefined,
  );

const countIn = (parts: ReadonlyArray<BundledPart>, set: BundleSet): number =>
  Array.countBy(parts, (bundled) => isOfSet(set)({ bundled }));

/** The basket with each of its parts of bundles as `next` says. What is left without one is there by itself. */
const marked = (contents: Contents, next: (part: BundledPart) => BundledPart | null): Contents => {
  const mark = <A extends { readonly bundled?: BundledPart }>(entry: A) => {
    const { bundled, ...bare } = entry;
    const part = bundled === undefined ? null : next(bundled);
    return part === null ? bare : { ...bare, bundled: part };
  };
  return {
    ...contents,
    items: Array.map(contents.items, (item) => ({ ...item, product: mark(item.product) })),
    domains: Array.map(contents.domains, (domain) => mark(domain)),
  };
};

/** A bundle that has lost a part is none any more, and what is left of it costs what it does by itself. */
const wholeAfter = (before: Contents, after: Contents): Contents => {
  const [there, left] = [partsIn(before), partsIn(after)];
  return marked(after, (part) => (countIn(left, part) < countIn(there, part) ? null : part));
};

const withoutSet = (contents: Contents, set: BundleSet): Contents => ({
  ...contents,
  items: Array.filter(contents.items, ({ product }) => !isOfSet(set)(product)),
  domains: Array.filter(contents.domains, (domain) => !isOfSet(set)(domain)),
});

/** The name of a set that nothing in the basket has yet, for the same bundle once more. */
const freeSet = (contents: Contents, bundleId: BundleSet["bundleId"]): string => {
  const taken = Array.flatMap(partsIn(contents), (part) => (part.bundleId === bundleId ? [part.set] : []));
  const names = Array.makeBy(taken.length + 1, (index) => `${index + 1}`);
  return Option.getOrElse(
    Array.findFirst(names, (name) => !Array.contains(taken, name)),
    () => "1",
  );
};

const inFreeSet = <A extends { readonly bundled?: BundledPart }>(contents: Contents, entry: A): A =>
  entry.bundled === undefined
    ? entry
    : { ...entry, bundled: { ...entry.bundled, set: freeSet(contents, entry.bundled.bundleId) } };

/** Without the bundles that come in anew for a domain that they are in for already, as nobody needs them twice for it. */
const withoutSame = (contents: Contents, domains: ReadonlyArray<KeptDomain>): Contents =>
  Array.reduce(domains, contents, (left, { bundled, name }) => {
    const there = Array.findFirst(contents.domains, (domain) => domain.name === name);
    return Option.match(
      Option.filter(
        Option.flatMapNullishOr(there, (domain) => domain.bundled),
        ({ bundleId }) => bundleId === bundled?.bundleId,
      ),
      { onNone: () => left, onSome: (set) => withoutSet(left, set) },
    );
  });

/** What an order says of who and what has brought the customer. */
export const broughtBy = ({ link, referral }: Contents) => ({
  referrer: referral?.code ?? null,
  ...(link === null ? {} : { link: link.slug }),
});

export const countOf = ({ domains, items }: Contents): number => items.length + domains.length;

/** The basket after a change, whatever becomes of the bundles in it. */
const after = (contents: Contents, change: Change, ids: ReadonlyArray<string>): Contents => {
  const put = (items: ReadonlyArray<Item>, domains: ReadonlyArray<KeptDomain>): Contents => ({
    ...contents,
    items: withAll(contents.items, items, Struct.get("id")),
    domains: withAll(contents.domains, domains, Struct.get("name")),
  });
  return Change.match(change, {
    Added: ({ domains, isOnce = false, items }) => ({
      ...put(
        Array.filter(
          Array.zipWith(ids, items, (id, item) => ({ id, ...item })),
          ({ product }) => !isOnce || !Array.some(contents.items, (item) => Equal.equals(item.product, product)),
        ),
        domains,
      ),
      link: contents.link === null ? null : { ...contents.link, hasBegun: true },
    }),
    Put: ({ domains, items }) => put(items, domains),
    Reconfigured: ({ domains, id, items }) => {
      const before = Option.getOrNull(
        Option.map(
          Array.findFirst(contents.items, (item) => item.id === id),
          ({ product }) => product.domain,
        ),
      );
      const next = put(
        Array.zipWith([id, ...ids], items, (own, item) => ({ id: own, ...item })),
        domains,
      );
      const isWanted = Array.some(
        [...Array.map(next.items, ({ product }) => product.domain), ...Array.map(domains, Struct.get("name"))],
        (name) => name === before,
      );
      return isWanted ? next : { ...next, domains: Array.filter(next.domains, ({ name }) => name !== before) };
    },
    Replaced: ({ by, name }) => ({
      ...contents,
      items: Array.map(contents.items, (item) =>
        item.product.domain === name ? { ...item, product: { ...item.product, domain: by.name } } : item,
      ),
      domains: withAll(
        Array.filter(contents.domains, (domain) => domain.name !== by.name || domain.name === name),
        [by],
        (domain) => (domain.name === name ? by.name : domain.name),
      ),
    }),
    Rebundled: ({ domains, items }) =>
      put(
        Array.zipWith(ids, items, (id, item) => ({ id, ...item })),
        domains,
      ),
    Unbundled: (set) => marked(contents, (part) => (isOfSet(set)({ bundled: part }) ? null : part)),
    ItemRemoved: ({ id }) => ({ ...contents, items: Array.filter(contents.items, (item) => item.id !== id) }),
    DomainRemoved: ({ name }) => ({
      ...contents,
      domains: Array.filter(contents.domains, (domain) => domain.name !== name),
    }),
    PromotionChosen: ({ promotion }) => ({ ...contents, promotion }),
    Referred: ({ referral }) => ({ ...contents, referral }),
    Followed: ({ link }) => ({ ...contents, link: { ...link, hasBegun: false } }),
    // Who brought the customer also counts for what they order next.
    Ordered: () => ({ ...empty, ...Struct.pick(contents, ["link", "referral"]) }),
  });
};

/** The basket after a change, with an ID for each thing that comes in. */
export const changed = (contents: Contents, change: Change, ids: ReadonlyArray<string>): Contents => {
  // What is chosen anew has the parts that the bundle has now, however many it had before.
  const before =
    change._tag === "Rebundled"
      ? withoutSet(contents, change)
      : change._tag === "Added"
        ? withoutSame(contents, change.domains)
        : contents;
  const next =
    change._tag === "Added"
      ? // The same bundle can be in more than once.
        Change.Added({
          ...change,
          items: Array.map(change.items, (item) => ({ ...item, product: inFreeSet(before, item.product) })),
          domains: Array.map(change.domains, (domain) => inFreeSet(before, domain)),
        })
      : change;
  return wholeAfter(before, after(before, next, ids));
};

const Message = UiSchema.TaggedEnum({
  Changed: { change: Change },
  CameBack: {},
  /** Somebody has signed in or out while the page was open, or has followed another link. */
  Came: {},
  Read: { contents: Contents },
  Agreed: { contents: Contents },
});

const key = "wsctl-cart";

/** What this window hears once what is kept has changed without a message. */
const elsewhere = "wsctl-cart-changed";

const keeper = Effect.map(KeyValueStore.KeyValueStore, (store) => KeyValueStore.toSchemaStore(store, Contents));

/**
 * Empties it where somebody leaves before the page that has ordered could say so. Nothing in it takes time, as a browser
 * that goes to another site leaves none. Nobody tells the account, which knows by itself what was ordered.
 */
export const emptied = Effect.map(keeper, (store) =>
  store
    .modify(key, (contents) => changed(contents, Change.Ordered(), []))
    .pipe(Effect.andThen(Effect.sync(() => document.dispatchEvent(new CustomEvent(elsewhere)))), Effect.ignore),
);

/** What the browser keeps, or what is known of it here if it keeps nothing. */
const kept = (store: Effect.Success<typeof keeper>, known: Contents) =>
  store.get(key).pipe(
    Effect.map(Option.getOrElse(() => known)),
    Effect.catchTags({
      SchemaError: () => Effect.succeed(empty),
      KeyValueStoreError: () => Effect.succeed(known),
    }),
  );

/** What still counts of what brought the customer. */
const lasting = <A extends { readonly until: DateTime.Utc }>(known: A | null, now: DateTime.Utc): A | null =>
  known !== null && DateTime.isLessThan(now, known.until) ? known : null;

/** Reads what the browser keeps, and changes it on the way. Another tab may have changed it since the last time. */
export class Keep extends Command.Service<Keep>()("customer/Basket/Keep", {
  args: {
    changes: Schema.Array(Change),
    known: Schema.toType(Contents),
    /** Whether whoever is here has the same cart in their account. */
    isOwned: Schema.Boolean,
  },
  success: Schema.toType(Contents),
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* keeper;
      const { uuidV4 } = yield* SecureRandom.SecureRandom;
      const { trackingLinks } = yield* CustomerQuestions;
      return ({ changes, isOwned, known }) =>
        Effect.gen(function* () {
          const now = yield* DateTime.now;
          const found = yield* kept(store, known);
          const current = {
            ...found,
            referral: lasting(found.referral, now),
            link: lasting(found.link, now),
          };
          if (Array.isReadonlyArrayEmpty(changes)) return current;
          const next = yield* Effect.reduce(
            changes,
            () => current,
            (before, change) =>
              Effect.map(
                Effect.forEach("items" in change && change._tag !== "Put" ? change.items : [], () => uuidV4()),
                (ids) => changed(before, change, ids),
              ),
          );
          const contents = {
            ...next,
            // A visitor who has nothing in the cart takes nothing away from what is in their account.
            isUntold: isOwned || countOf(next) > 0,
          };
          // A browser that keeps nothing still has it as long as the page is open.
          yield* Effect.ignore(store.set(key, contents));
          if (contents.link?.hasBegun === true && current.link?.hasBegun !== true) {
            // Nobody waits for it, and nobody has to know if it could not be counted.
            yield* Effect.forkDetach(Effect.ignore(trackingLinks.begin({ params: contents.link })));
          }
          return contents;
        });
    }),
  ).pipe(Layer.provide(SecureRandom.layerWebCrypto));
}

/** What the account is told, which is all but what stays in this browser. */
const ownOf = ({ domains, items, promotion }: Contents): OwnCart => ({
  items,
  domains: Array.map(domains, Struct.omit(["authCode"])),
  promotion,
});

/** The basket with what the account has, and with what only this browser knows of that. */
const joined = (contents: Contents, { domains, items, promotion }: OwnCart): Contents => ({
  ...contents,
  items,
  domains: Array.map(domains, (domain) => ({
    ...domain,
    authCode: Array.findFirst(contents.domains, ({ name }) => name === domain.name).pipe(
      Option.match({ onNone: () => null, onSome: Struct.get("authCode") }),
    ),
  })),
  // A code can be there before anything that it is for.
  promotion: promotion ?? contents.promotion,
});

/**
 * Has the basket and the account say the same. What was changed here counts, once: after that it is what the account has, which
 * may have been changed or ordered on another device. If the account cannot be asked, nothing is lost, and the next time will do.
 */
export class Agree extends Command.Service<Agree>()("customer/Basket/Agree", {
  args: { known: Schema.toType(Contents) },
  success: Schema.toType(Contents),
  mode: "queue",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* keeper;
      const { orders } = yield* CustomerQuestions;
      return ({ known }) =>
        Effect.gen(function* () {
          const here = yield* kept(store, known);
          const settled = here.isUntold
            ? Effect.as(orders.keepCart({ payload: ownOf(here) }), (contents: Contents) =>
                Equal.equals(contents, here) ? { ...contents, isUntold: false } : contents,
              )
            : Effect.map(
                orders.cart(),
                (there) => (contents: Contents) => (contents.isUntold ? contents : joined(contents, there)),
              );
          const contents = (yield* Effect.orElseSucceed(settled, () => (now: Contents) => now))(
            yield* kept(store, here),
          );
          yield* Effect.ignore(store.set(key, contents));
          return contents;
        });
    }),
  );
}

const keeping = (changes: ReadonlyArray<Change>, known: Contents, isOwned: boolean) =>
  Keep.make({ changes, known, isOwned }).pipe(Command.map((contents) => Message.Read({ contents })));

/**
 * Changes the basket by what the link to the page has brought along, and by what is still held. Where there is an account,
 * it is asked first.
 */
const opening = (
  known: Contents,
  { isOwned, linked }: { readonly isOwned: boolean; readonly linked: PromotionCode | null },
  held: ReadonlyArray<Change> | null = null,
) => {
  const changes = [...(held ?? []), ...(linked === null ? [] : [Change.PromotionChosen({ promotion: linked })])];
  return { held: isOwned ? changes : null, command: keeping(isOwned ? [] : changes, known, isOwned) };
};

const Model = Schema.Struct({
  contents: Contents,
  isRead: Schema.Boolean,
  /**
   * What was changed before the account has said what is in the cart, to which it is done then: this browser would tell
   * it otherwise that there is nothing else. Nothing once that is known, or where there is no account.
   */
  held: Schema.NullOr(Schema.Array(Change)),
});

export const Basket = Component.define({
  name: "Basket",
  props: Schema.Struct({
    /** What is in it in a picture of a page, where nothing runs that could read what is kept. */
    pictured: Schema.optionalKey(Contents),
    /** Whether whoever is here has the same cart in their account. */
    isOwned: Schema.Boolean,
    /** The code of a promotion that the link to this page has brought along. */
    linked: Schema.NullOr(PromotionCode),
  }),
  model: Model,
  message: Message,
  shares: { value: ({ model }) => model, receives: ["Changed"] },
  // What the browser keeps is newer than what it has of this page in its history.
  restore: false,
}).make({
  init: ($) => {
    const { pictured } = $.props;
    const { command, held } = opening(empty, $.props);
    return $.set({ contents: pictured ?? empty, isRead: pictured !== undefined, held }).run(command);
  },
  onPropsChange: ({ isOwned, linked }, previous) =>
    isOwned === previous.isOwned && (linked === null || linked === previous.linked) ? undefined : Message.Came(),
  update: {
    Changed: ($, { change }) => {
      const { contents, held } = $.model;
      return held === null
        ? $.run(keeping([change], contents, $.props.isOwned))
        : $.set({ ...$.model, held: [...held, change] });
    },
    Came: ($) => {
      const { command, held } = opening($.model.contents, $.props, $.model.held);
      return $.set({ ...$.model, held }).run(command);
    },
    CameBack: ($) => $.run(keeping([], $.model.contents, $.props.isOwned)),
    Read: ($, { contents }) => {
      const { isOwned } = $.props;
      // An empty one may be filled in the account, and nobody is told that it is empty before that is known.
      const next = $.set({ ...$.model, contents, isRead: $.model.isRead || !isOwned || countOf(contents) > 0 });
      return isOwned
        ? next.run(Agree.make({ known: contents }).pipe(Command.map((agreed) => Message.Agreed({ contents: agreed }))))
        : next;
    },
    Agreed: ($, { contents }) => {
      const { held, isRead } = $.model;
      return held === null || Array.isReadonlyArrayEmpty(held)
        ? { contents, isRead: true, held: null }
        : $.set({ contents, isRead, held: null }).run(keeping(held, contents, $.props.isOwned));
    },
  },
  subscriptions: () => [
    HtmlSubscription.onWindow("focus", () => Message.CameBack()),
    HtmlSubscription.onCustomEvent(elsewhere, () => Message.CameBack()),
  ],
});

/** How the basket is kept. */
export const layer = Layer.merge(Keep.layer, Agree.layer);

/** The message with which a page changes the basket: `$.send(Basket, changing(…))`. */
export const changing = (change: Change) => Message.Changed({ change });
