/**
 * What the registry of an extension says of a name: whether somebody has it, since when and until when. Whoever wants
 * one that is taken can have it watched, and is told once it is free.
 */
import { Array, Match, Option, Order, pipe, Schema } from "effect";

import { addDays, CalendarDate, isAfter } from "./CalendarDate.ts";
import { HostName, isGeneric } from "./Text.ts";

/** A text of the registry. It is shown as it is, and never read as markup. */
const Said = Schema.String.check(Schema.isMaxLength(300));

/** So many characters of an answer are shown. */
export const longestAnswer = 64 * 1024;

const whole = {
  /** All that the registry has answered, as it wrote it. */
  answer: Schema.String.check(Schema.isMaxLength(longestAnswer)),
  askedAt: Schema.DateTimeUtc,
};

export const DomainRecord = Schema.Union([
  /** The registry does not know the name. */
  Schema.TaggedStruct("Unregistered", { name: HostName }),
  /** What an RDAP server says, in parts. Most registries hide who has a name. */
  Schema.TaggedStruct("Registered", {
    name: HostName,
    ...whole,
    registrar: Schema.NullOr(Said),
    /** Where the registrar hears of misuse, which is an email address where registries keep to their rules. */
    abuseContact: Schema.NullOr(Said),
    registrant: Schema.NullOr(Said),
    registeredOn: Schema.NullOr(CalendarDate),
    changedOn: Schema.NullOr(CalendarDate),
    /** When it went to another registrar last. */
    transferredOn: Schema.NullOr(CalendarDate),
    expiresOn: Schema.NullOr(CalendarDate),
    /** Such as `client transfer prohibited`, as RFC 8056 names them. */
    statuses: Schema.Array(Said).check(Schema.isMaxLength(40)),
    nameservers: Schema.Array(HostName).check(Schema.isMaxLength(40)),
    /** Whether the answers of its name servers are signed (DNSSEC). */
    isSigned: Schema.Boolean,
  }),
  /** What a WHOIS server answers. Each writes it in its own way, so there are no parts of it. */
  Schema.TaggedStruct("Written", { name: HostName, ...whole }),
  /** Nobody knows where to ask about the name, or the registry did not answer. */
  Schema.TaggedStruct("Unknown", { name: HostName }),
]);
export type DomainRecord = typeof DomainRecord.Type;

/** So many names can be watched for one account. */
export const mostWatched = 50;

/** A name that somebody else has, and that is wanted once it is free. */
export const WatchedName = Schema.Struct({ name: HostName, since: Schema.DateTimeUtc });
export type WatchedName = typeof WatchedName.Type;

/** What hinders a registry from letting a name go to another registrar, in its words. */
const moving = "pending transfer";
/** The lock that whoever has the name takes off at their registrar, whenever they like. */
const ownLock = "client transfer prohibited";
const locks = [ownLock, "server transfer prohibited", moving];
const endings = ["redemption period", "pending delete"];

/** So many days after its registration or its last transfer a name stays where it is, by the rules of ICANN. */
const settling = 60;

/** One thing that decides whether a name can go to another registrar today. */
export interface TransferCheck {
  readonly check: "expiry" | "lock" | "registered" | "transferred";
  readonly day: CalendarDate | null;
  /** What the registry says that keeps the name. */
  readonly hindrances: ReadonlyArray<string>;
  /** The first day on which it no longer keeps the name. Nothing if it does not, or if nobody knows. */
  readonly from: CalendarDate | null;
  /** What is `open` can be settled by whoever has the name, also after they have ordered. */
  readonly result: "passed" | "open" | "failed";
}

/** The first day on which a name can go to another registrar that was registered or came to its present one on some day. */
export const movableAfter = (name: HostName, day: CalendarDate): CalendarDate | null =>
  // The registry of a country has rules of its own.
  isGeneric(name) ? addDays(day, settling) : null;

/** Whether a name can go to another registrar today, as far as its registry tells. */
export const transferChecks = (
  { expiresOn, name, registeredOn, statuses, transferredOn }: Extract<DomainRecord, { readonly _tag: "Registered" }>,
  today: CalendarDate,
): ReadonlyArray<TransferCheck> => {
  const byStatus = (check: "expiry" | "lock", day: CalendarDate | null, hindering: ReadonlyArray<string>) => {
    const hindrances = Array.intersection(statuses, hindering);
    const result = Array.isReadonlyArrayEmpty(hindrances)
      ? "passed"
      : Array.every(hindrances, (hindrance) => hindrance === ownLock)
        ? "open"
        : "failed";
    return { check, day, hindrances, from: null, result } as const;
  };
  const byDay = (check: "registered" | "transferred", day: CalendarDate | null) => {
    const from = day === null ? null : movableAfter(name, day);
    const isPassed = from === null || !isAfter(from, today);
    return {
      check,
      day,
      hindrances: [],
      from: isPassed ? null : from,
      result: isPassed ? "passed" : "failed",
    } as const;
  };
  return [
    byStatus("lock", null, locks),
    byDay("registered", registeredOn),
    byDay("transferred", transferredOn),
    byStatus("expiry", expiresOn, endings),
  ];
};

/** The first day on which nothing that ends by itself keeps a name any more. Nothing if there is no such thing. */
export const movableOn = (checks: ReadonlyArray<TransferCheck>): CalendarDate | null =>
  Array.reduce(checks, checks[0]?.from ?? null, (latest, { from }) =>
    from === null || (latest !== null && isAfter(latest, from)) ? latest : from,
  );

/** The last day on which a name stays where it is, as it was registered or transferred lately. Nothing if it may go. */
export const settlesUntil = (
  record: Extract<DomainRecord, { readonly _tag: "Registered" }>,
  today: CalendarDate,
): CalendarDate | null =>
  pipe(
    transferChecks(record, today),
    Array.filter(({ check, result }) => (check === "registered" || check === "transferred") && result === "failed"),
    Array.flatMap(({ day }) => (day === null ? [] : [addDays(day, settling)])),
    Array.sortBy(Order.String),
    Array.last,
    Option.getOrNull,
  );

/** Whether the registry is about to give a name to another registrar. */
export const isMoving = (record: DomainRecord): boolean =>
  record._tag === "Registered" && Array.contains(record.statuses, moving);

/** Whether a name has a lock that whoever has it takes off at their registrar before it can go to another one. */
export const isLocked = (record: DomainRecord, today: CalendarDate): boolean =>
  record._tag === "Registered" && Array.some(transferChecks(record, today), ({ result }) => result === "open");

/**
 * Whether a name cannot go to another registrar today, whatever its owner does. Where its registry does not tell, the present
 * one has the last word.
 */
export const cannotMove = (record: DomainRecord, today: CalendarDate): boolean =>
  Match.valueTags(record, {
    Unregistered: () => true,
    Registered: (registered) => Array.some(transferChecks(registered, today), ({ result }) => result === "failed"),
    Written: () => false,
    Unknown: () => false,
  });
