/**
 * With what somebody comes to sign in. A browser keeps a sealed note of who has
 * signed in with it before, so that people can be told when they, or somebody
 * in their place, sign in with another one. The note lets nobody in: without
 * it there is a mail, and no more than that.
 */
import { Array, Context, DateTime, Effect, Option, Predicate, Redacted, Result, Schema } from "effect";
import { Base64Url } from "effect/encoding";

import type { Person } from "#domain/Person";
import { type Device, deviceOf } from "#domain/Sessions";
import { type CountryCode, HostName } from "#domain/Text";

import { AtWebsite } from "./AtWebsite.ts";
import type { Login } from "./Logins.ts";
import { Vault } from "./security/Vault.ts";

/** Who has signed in with a browser, by their ID, when they did so last, and on which website if it was not here. */
const Visit = Schema.Struct({
  id: Schema.String,
  at: Schema.DateTimeUtcFromString,
  origin: Schema.NullOr(Schema.String),
});

interface Arriving {
  readonly device: Device;
  /** Who has signed in with the same browser before, where somebody is now. */
  readonly before: ReadonlyArray<typeof Visit.Type>;
  /** Which clocks it goes by, if it says so. */
  readonly timeZone: string | null;
  /** The region by whose conventions its pages are written. */
  readonly region: CountryCode | null;
  /** The other website that has led somebody here, if the page says so. */
  readonly from: HostName | null;
}

/** What comes from no browser says nothing of itself. */
export const Arrival = Context.Reference<Arriving>("wsctl/server/Arrival", {
  defaultValue: () => ({ device: deviceOf(""), before: [], timeZone: null, region: null, from: null }),
});

/** Whom a browser knows: who they are, and since when it has to have been used to count as theirs. */
type Known = Pick<Login, "knownSince" | "person">;

/** When somebody has signed in with the browser, as far as that still counts after they were signed out everywhere. */
const visitsOf = ({ before }: Arriving, { knownSince, person }: Known) =>
  Array.filter(
    before,
    ({ at, id }) => id === person.id && (knownSince === null || DateTime.isGreaterThanOrEqualTo(at, knownSince)),
  );

/** Whether somebody has signed in with the browser before. */
export const hasSeen = (arriving: Arriving, known: Known) => Array.isReadonlyArrayNonEmpty(visitsOf(arriving, known));

/**
 * Whether a browser is one of those with which somebody signs in. The address may have been that of somebody else before
 * it was shown to be theirs, who has used it as well. So only what came after that counts.
 */
export const isOf = (arriving: Arriving, login: Known & Pick<Login, "verifiedAt">) =>
  Array.some(
    visitsOf(arriving, login),
    ({ at }) =>
      login.person._tag === "Admin" ||
      (Predicate.isNotNull(login.verifiedAt) && DateTime.isGreaterThanOrEqualTo(at, login.verifiedAt)),
  );

/** So many people share a browser at most. After that, those are forgotten who signed in first. */
const most = 20;

const Note = Schema.fromJsonString(Schema.Array(Visit));

/** What a browser sends along. What it does not say is empty. */
interface Sent {
  /** What it says of itself. */
  readonly userAgent: string;
  /** By which clocks it goes. */
  readonly clocks: string;
  readonly note: Redacted.Redacted;
  /** The name of the website that has led to the page. */
  readonly from: string;
  readonly region: CountryCode | null;
}

export const read = Effect.fnUntraced(function* ({ clocks, from, note, region, userAgent }: Sent) {
  const sealed = Option.filter(Result.getSuccess(Base64Url.decode(Redacted.value(note))), (bytes) => bytes.length > 0);
  const opened = Option.isNone(sealed)
    ? Option.none()
    : yield* Vault.use((vault) => vault.tryOpen("known", sealed.value));
  const visits = Option.flatMap(opened, (text) => Schema.decodeOption(Note)(Redacted.value(text)));
  const here = yield* AtWebsite;
  return {
    device: deviceOf(userAgent),
    // Whoever writes on a website can read the note that its pages keep, which says nothing of a browser elsewhere.
    before: Array.filter(
      Option.getOrElse(visits, () => []),
      ({ origin }) => origin === here,
    ),
    timeZone: Option.isSome(DateTime.zoneFromString(clocks)) ? clocks : null,
    region,
    from: Option.getOrNull(Schema.decodeOption(HostName)(from)),
  };
});

/** The note of a browser with which somebody has signed in now. */
export const noted = Effect.fnUntraced(function* ({ before }: Pick<Arriving, "before">, { id }: Person) {
  const at = yield* DateTime.now;
  const origin = yield* AtWebsite;
  const others = Array.filter(before, (visit) => visit.id !== id);
  const text = yield* Effect.orDie(Schema.encodeEffect(Note)(Array.takeRight([...others, { id, at, origin }], most)));
  return Redacted.make(Base64Url.encode(yield* Vault.use((vault) => vault.seal("known", Redacted.make(text)))));
});
