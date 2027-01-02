/** The keys with which programs use the API: those of administrators, and those of customers for an account of theirs. */
import { and, eq, gt, inArray, isNotNull, isNull, lte, or, type SQL } from "drizzle-orm";
import { Array, DateTime, Effect, Option, pipe, Redacted, String, Struct } from "effect";

import type { CustomerSession, StaffSession } from "#domain/Access";
import { addDays, ofInstant } from "#domain/CalendarDate";
import { Forbidden, Unauthorized } from "#domain/Errors";
import type { AdminId, ApiKeyId, UserId } from "#domain/Ids";
import { type AnyKey, type CustomerKeyInput, type CustomerKeyView, keyStateAt, soon, toldDays } from "#domain/Keys";
import { common } from "#domain/Permission";
import type { Replacement } from "#domain/Secrets";
import type { ApiKeyInput, ApiKeyView } from "#domain/Staff";

import * as Blocks from "./Blocks.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { mail, mailAdmin } from "./Jobs.ts";
import * as KeyUses from "./KeyUses.ts";
import { refuse } from "./Ledger.ts";
import * as Logins from "./Logins.ts";
import { Account, asked, audit, first, known, Office, office, operation } from "./Operation.ts";
import * as SecondSteps from "./SecondSteps.ts";
import * as Tokens from "./security/Tokens.ts";
import * as Sessions from "./Sessions.ts";

const { admins, apiKeys, roles } = tables;

type NewKey = typeof apiKeys.$inferInsert;

/** Whose a key is, with what it may do at most. */
type Holder = Pick<NewKey, "adminId" | "permissions"> | Pick<NewKey, "customerId" | "rights" | "userId">;

/** For which account something is done to a key, if it is that of a customer. */
const accountOf = (holder: Holder) => ("customerId" in holder ? (holder.customerId ?? null) : null);

/** What the log calls a key: those of administrators and those of customers are looked after in different places. */
const recordOf = (holder: Holder) => (accountOf(holder) === null ? "apiKey" : "accountKey");

const keep = Effect.fnUntraced(function* (values: Holder & Pick<NewKey, "description" | "expiresAt" | "networks">) {
  const writer = yield* Writer;
  const { now: createdAt } = yield* Office;
  const { digest, token } = yield* Tokens.makeKey;
  const ending = String.takeRight(4)(Redacted.value(token));
  const { id, ...subject } = yield* known(
    first(
      writer
        .insert(apiKeys)
        .values({ ...values, createdAt, digest, ending })
        .returning(Struct.pick(tables.apiKeys, ["id", "adminId", "userId"])),
    ),
  );
  // Somebody else may have made it, and would stay in with it after the password is another one.
  const maker = Logins.subjectIn(subject);
  if (maker !== null) yield* SecondSteps.tell(maker, "key_added");
  return { id, key: token };
});

const make = Effect.fnUntraced(function* (
  holder: Holder,
  { days, description, networks }: Pick<ApiKeyInput, "days" | "description" | "networks">,
) {
  const { now } = yield* Office;
  const expiresAt = days === null ? null : DateTime.add(now, { days });
  const made = yield* keep({ ...holder, description, networks, expiresAt });
  yield* audit({ _tag: "RecordSaved", record: recordOf(holder), name: description }, accountOf(holder));
  return made;
});

/** Makes a key with which a program acts for an administrator. */
export const addForStaff = Effect.fn("Keys.addForStaff")((adminId: AdminId, { permissions, ...input }: ApiKeyInput) =>
  make({ adminId, permissions }, input),
);

/** Whether customers may make keys, and those that they have do something. */
const areAllowed = Effect.map(Office, ({ settings }) => settings.customerKeys);

/** Makes a key with which a program acts in the account of a customer, for somebody who gets in there. */
export const addForCustomer = Effect.fn("Keys.addForCustomer")(function* (
  userId: UserId,
  { mayChange, permissions, ...input }: CustomerKeyInput,
) {
  const { customer } = yield* Account;
  if (!(yield* areAllowed)) return yield* refuse("customer_keys_off");
  return yield* make({ customerId: customer.id, userId, rights: { permissions, mayChange } }, input);
});

/** The keys of an administrator. */
export const ofAdmin = (id: AdminId) => eq(apiKeys.adminId, id);

/** The keys for the account, or those of them that somebody has made. */
const ofAccount = (maker?: UserId) =>
  Effect.map(Account, ({ customer }) =>
    and(eq(apiKeys.customerId, customer.id), maker === undefined ? undefined : eq(apiKeys.userId, maker)),
  );

/**
 * Makes a key that takes the place of another one. It has the same rights and lasts for as long as the other one was made
 * for, which works on for some days, so that no program has to change at a certain moment.
 */
export const replace = Effect.fn("Keys.replace")(function* (
  whose: SQL | undefined,
  id: ApiKeyId,
  { days }: Replacement,
) {
  const writer = yield* Writer;
  const { now, settings } = yield* Office;
  const isTheirs = and(eq(apiKeys.id, id), whose, isNull(apiKeys.successorId));
  const before = yield* asked(first(writer.select().from(apiKeys).where(isTheirs).for("update")));
  if (before.customerId !== null && !(yield* areAllowed)) return yield* refuse("customer_keys_off");
  const { createdAt, expiresAt } = before;
  const made = yield* keep({
    ...Struct.pick(before, ["adminId", "customerId", "description", "networks", "permissions", "rights", "userId"]),
    expiresAt: expiresAt === null ? null : DateTime.addDuration(now, DateTime.distance(createdAt, expiresAt)),
  });
  const last = DateTime.add(now, { days });
  const until = expiresAt === null ? last : DateTime.min(expiresAt, last);
  yield* writer.update(apiKeys).set({ expiresAt: until, successorId: made.id }).where(eq(apiKeys.id, id));
  yield* audit(
    {
      _tag: accountOf(before) === null ? "ApiKeyReplaced" : "AccountKeyReplaced",
      name: before.description,
      until: ofInstant(DateTime.setZone(until, settings.timeZone)),
    },
    accountOf(before),
  );
  return made;
});

/** Withdraws a key. The program that has it gets no further. */
export const remove = Effect.fn("Keys.remove")(function* (whose: SQL | undefined, id: ApiKeyId) {
  const writer = yield* Writer;
  const removed = yield* asked(
    first(
      writer
        .delete(apiKeys)
        .where(and(eq(apiKeys.id, id), whose))
        .returning(),
    ),
  );
  yield* audit({ _tag: "RecordDeleted", record: recordOf(removed), name: removed.description }, accountOf(removed));
  return removed;
});

/** Puts another key in the place of one that somebody has made for the account. */
export const replaceOfAccount = (userId: UserId, id: ApiKeyId, replacement: Replacement) =>
  Effect.flatMap(ofAccount(userId), (whose) => replace(whose, id, replacement));

/** Withdraws a key for the account, if it is one of those that somebody has made, or whoever has made it. */
export const removeOfAccount = (id: ApiKeyId, maker?: UserId) =>
  Effect.flatMap(ofAccount(maker), (whose) => Effect.asVoid(remove(whose, id)));

/** Tells of keys that end soon and that nothing has replaced, each once. */
export const tellOfEnds = Effect.gen(function* () {
  const { read } = yield* Database;
  const now = yield* DateTime.now;
  const isIn = inArray(apiKeys.adminId, read.select({ id: admins.id }).from(admins).where(eq(admins.disabled, false)));
  const ending = and(
    eq(apiKeys.isEndTold, false),
    isNull(apiKeys.successorId),
    gt(apiKeys.expiresAt, now),
    lte(apiKeys.expiresAt, DateTime.addDuration(now, soon)),
    or(isIn, isNotNull(apiKeys.customerId)),
  );
  const found = yield* read.select({ id: apiKeys.id }).from(apiKeys).where(ending);
  yield* Effect.forEach(found, ({ id }) =>
    operation(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const [told] = yield* writer
          .update(apiKeys)
          .set({ isEndTold: true })
          .where(and(eq(apiKeys.id, id), ending))
          .returning(Struct.pick(tables.apiKeys, ["adminId", "customerId", "userId"]));
        if (told === undefined) return;
        const { adminId, customerId, userId } = told;
        if (adminId !== null) yield* mailAdmin(adminId, { _tag: "StaffKeyEnding", keyId: id });
        if (customerId !== null && userId !== null && (yield* areAllowed)) {
          const person = { _tag: "User", id: userId } as const;
          yield* mail({ _tag: "Person", person }, { _tag: "KeyEnding", customerId, keyId: id });
        }
      }),
    ),
  );
}).pipe(Effect.withSpan("Keys.tellOfEnds"));

const withUses = {
  days: { columns: { keyId: false }, orderBy: { day: "desc" }, limit: toldDays },
} as const;

/** The first to end comes first, and those without an end last. */
const byEnd = { expiresAt: "asc", id: "asc" } as const;

interface Uses {
  readonly days: ReadonlyArray<Omit<typeof tables.keyDays.$inferSelect, "keyId">>;
}

/** What a page tells of a key and of what programs did with it. */
const told = Effect.map(
  Office,
  ({ today }) =>
    (
      key: Omit<AnyKey, "days" | "isReplaced" | "isResting" | "lastUse"> &
        Uses & { readonly successorId: ApiKeyId | null },
      isResting: boolean,
    ): AnyKey => ({
      ...Struct.pick(key, ["id", "description", "networks", "ending", "createdAt", "expiresAt"]),
      isReplaced: key.successorId !== null,
      isResting,
      lastUse: pipe(
        Array.head(key.days),
        Option.map(({ lastAt, lastFrom, lastStatus }) => ({ at: lastAt, from: lastFrom, status: lastStatus })),
        Option.getOrNull,
      ),
      days: Array.map(
        Array.makeBy(toldDays, (index) => addDays(today, index + 1 - toldDays)),
        (day) =>
          pipe(
            Array.findFirst(key.days, (one) => one.day === day),
            Option.map(Struct.pick(["calls", "day", "refused", "took"])),
            Option.getOrElse(() => ({ day, calls: 0, refused: 0, took: 0 })),
          ),
      ),
    }),
);

/** The keys of an administrator, or of all. */
export const listOfStaff = Effect.fn("Keys.listOfStaff")(function* (adminId?: AdminId) {
  const { read } = yield* Database;
  const describe = yield* told;
  const found = yield* read.query.apiKeys.findMany({
    where: { adminId: adminId ?? { isNotNull: true } },
    orderBy: byEnd,
    with: { admin: { columns: { id: true, name: true, disabled: true } }, ...withUses },
  });
  return Array.flatMap(found, ({ admin, permissions, ...key }): ReadonlyArray<ApiKeyView> =>
    admin === null || permissions === null
      ? []
      : [{ ...describe(key, admin.disabled), admin: Struct.pick(admin, ["id", "name"]), permissions }],
  );
});

/** The keys for an account, or those of them that somebody has made. */
export const listOfAccount = Effect.fn("Keys.listOfAccount")(function* (userId?: UserId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const describe = yield* told;
  const found = yield* read.query.apiKeys.findMany({
    where: { customerId: customer.id, ...(userId === undefined ? {} : { userId }) },
    orderBy: byEnd,
    with: { user: { columns: { id: true, name: true } }, ...withUses },
  });
  const makers = Array.dedupe(Array.flatMap(found, ({ userId: maker }) => Array.fromNullishOr(maker)));
  // Whoever does not get into the account any more has nobody who acts for them there.
  const gone = yield* Effect.filter(makers, (maker) =>
    Effect.map(Sessions.seatOf(customer.id, { userId: maker }), Option.isNone),
  );
  return Array.flatMap(found, ({ rights, user, ...key }): ReadonlyArray<CustomerKeyView> =>
    user === null || rights === null
      ? []
      : [{ ...describe(key, Array.contains(gone, user.id)), ...rights, maker: user }],
  );
});

/** What is known of a key that a program shows. Whoever has one learns why it does not work. */
const shown = Effect.fnUntraced(function* (key: Redacted.Redacted) {
  if (!Tokens.isWholeKey(key)) return yield* new Unauthorized({ why: "malformed" });
  const { read } = yield* Database;
  const digest = yield* Tokens.digestOf(key);
  const found = yield* first(
    read
      .select({
        ...Struct.pick(apiKeys, ["customerId", "description", "expiresAt", "id", "networks", "rights", "userId"]),
        most: apiKeys.permissions,
        staff: Sessions.staffColumns,
        permissions: roles.permissions,
      })
      .from(apiKeys)
      .leftJoin(admins, and(eq(admins.id, apiKeys.adminId), eq(admins.disabled, false)))
      .leftJoin(roles, eq(roles.id, admins.roleId))
      .where(eq(apiKeys.digest, digest)),
  ).pipe(Effect.orDie);
  if (found === undefined) return yield* new Unauthorized();
  yield* KeyUses.show(found.id);
  const isOver = keyStateAt(yield* DateTime.now, found.expiresAt) === "expired";
  return isOver ? yield* new Unauthorized({ why: "expired" }) : found;
});

/**
 * The administrator for whom a program acts that has the key, if it may be used from where the program runs. It never may
 * more than they may at the time, whatever the key says.
 */
export const ofStaff = Effect.fn("Keys.ofStaff")(function* (key: Redacted.Redacted, ip: string) {
  const { customerId, description: name, id: keyId, most, networks, permissions, staff } = yield* shown(key);
  if (customerId !== null) return yield* new Unauthorized({ why: "other_side" });
  // Whoever was shut out has nobody who acts for them.
  if (staff === null || permissions === null || most === null) return yield* new Unauthorized();
  if (!(yield* Blocks.isStaffPlace(ip, networks))) return yield* new Forbidden({ why: "network" });
  const session: StaffSession = {
    ...staff,
    permissions: common(permissions, most),
    looksAs: null,
    needsSecondStep: false,
    needsService: false,
    system: null,
  };
  return { session, program: { keyId, name, permissions: most } };
});

/**
 * The account in which a program acts that has the key, for whoever has made it. It gets in for as long as they do, and never
 * may more there than they may at the time.
 */
export const ofCustomer = Effect.fn("Keys.ofCustomer")(function* (key: Redacted.Redacted, ip: string) {
  const { customerId, description: name, id: keyId, networks, rights, userId } = yield* shown(key);
  if (customerId === null || userId === null || rights === null) return yield* new Unauthorized({ why: "other_side" });
  const { settings } = yield* office;
  if (!settings.customerKeys) return yield* new Unauthorized({ why: "customer_keys_off" });
  if (!Blocks.mayComeFrom(networks, ip)) return yield* new Forbidden({ why: "network" });
  const named = yield* Sessions.Named;
  const seat = named === null || named === customerId ? yield* Sessions.seatOf(customerId, { userId }) : Option.none();
  if (Option.isNone(seat)) return yield* new Unauthorized();
  const { account, language } = seat.value;
  const session: CustomerSession = {
    ...account,
    language,
    errand: null,
    permissions: Array.intersection(account.permissions, rights.permissions),
    program: { keyId, name, mayChange: rights.mayChange },
  };
  return session;
});
