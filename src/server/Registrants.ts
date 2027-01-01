/**
 * Another registrant of a domain. ICANN has the registrar of a generic domain
 * ask whoever had it and whoever gets it, and lock it against transfers once
 * both have agreed. Registrars may agree in their place, and let whoever has
 * the domain refuse the lock, so each says what it does.
 */
import { Array, Effect, Option, Predicate, Schema, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import {
  type Identity,
  identity,
  isSamePerson,
  Party,
  type RecordedContacts,
  Registrant,
  type RegistrantTerms,
} from "#domain/Registrant";
import { type HostName, isGeneric } from "#domain/Text";

import * as Domains from "./Domains.ts";
import type { Nature, Registrar } from "./modules/Registrar.ts";
import { auditAccount, Office } from "./Operation.ts";
import { verifyRegistrant } from "./Places.ts";
import { registrarOf } from "./plugins/Registry.ts";

/** What follows if a domain gets another registrant. The registry of a country has rules of its own, and may ask as well. */
export const termsOf = (name: HostName, { onNewRegistrant }: Nature): RegistrantTerms =>
  isGeneric(name) ? onNewRegistrant : { asks: Party.literals, lock: null };

type Confirming = Pick<Registrar, "contacts" | "verification">;

/** Whether somebody still has to agree to a new registrant. */
const isAwaited = ({ verification }: Confirming, name: HostName) =>
  verification === undefined
    ? Effect.succeed(false)
    : Effect.map(verification.get(name), ({ change }) => Predicate.isNotNull(change));

/** Whom the registry of a domain had before it was told of a registrant, and what becomes of that one. */
export interface Begun {
  readonly former: Identity;
  /** `kept` is one that the registry has already, as somebody took back what they had changed. */
  readonly course: "kept" | "awaited" | "there";
}

/** What becomes of the registrant that the registrar of a domain was just told. */
export const begun = (registrar: Confirming, name: HostName, { registrant }: RecordedContacts, next: Identity) => {
  const former = Struct.pick(registrant, identity);
  return isSamePerson(former, next)
    ? Effect.succeed<Begun>({ former, course: "kept" })
    : Effect.map(
        // The registrar has the new one, whether or not this answers. It is asked again before long.
        Effect.orElseSucceed(isAwaited(registrar, name), () => true),
        (waits): Begun => ({ former, course: waits ? "awaited" : "there" }),
      );
};

const lockedFrom = Effect.fnUntraced(function* ({ movableFrom }: Domains.Domain, days: number | null) {
  const { today } = yield* Office;
  if (days === null) return {};
  const from = CalendarDate.addDays(today, days);
  return { movableFrom: movableFrom === null ? from : CalendarDate.max(movableFrom, from) };
});

/** Records that a domain gets another registrant, at once or when somebody has agreed. */
export const begin = Effect.fn("Registrants.begin")(function* (
  domain: Domains.Domain,
  { course, former }: Begun,
  refusesLock: boolean,
) {
  const terms = domain.registrar === null ? null : termsOf(domain.name, (yield* registrarOf(domain.registrar)).nature);
  const lock = terms?.lock ?? null;
  const days = lock === null || (refusesLock && lock.canBeRefused) ? null : lock.days;
  yield* Domains.update(
    domain.id,
    course === "awaited"
      ? { registrantChange: { former, lock: days } }
      : { registrantChange: null, ...(course === "there" ? yield* lockedFrom(domain, days) : {}) },
  );
});

/** Who the registry of a domain has now that nobody has to agree any more. Nothing as long as somebody does. */
export const outcome = Effect.fnUntraced(
  function* (registrar: Confirming, { name, registrantChange }: Domains.Domain) {
    const { contacts } = registrar;
    if (registrantChange === null || contacts === undefined || (yield* isAwaited(registrar, name)))
      return Option.none();
    return Option.some((yield* contacts.get(name)).registrant);
  },
  // It is asked the next time.
  Effect.orElseSucceed(() => Option.none()),
);

const read = Schema.decodeEffect(Registrant);

/** Records what became of a new registrant that somebody had to agree to. */
export const settle = Effect.fn("Registrants.settle")(function* (
  domain: Domains.Domain,
  found: RecordedContacts["registrant"],
) {
  const { id, registrantChange } = domain;
  if (registrantChange === null) return;
  const isAgreed = !isSamePerson(found, registrantChange.former);
  // Whom the registry still has is on record again, if it has all that wsctl asks for.
  const kept = isAgreed ? Option.none() : yield* Effect.option(Effect.flatMap(read(found), verifyRegistrant));
  yield* Domains.update(id, {
    registrantChange: null,
    ...(isAgreed ? yield* lockedFrom(domain, registrantChange.lock) : {}),
    ...Option.match(kept, { onNone: () => ({}), onSome: (registrant) => ({ registrant }) }),
  });
  yield* auditAccount({ _tag: "RegistrantSettled", ...Domains.reference(domain), isAgreed });
});

/** Those who have not agreed yet, with the addresses that they were asked at. */
export const awaited = (
  { registrant, registrantChange }: Pick<Domains.Domain, "registrant" | "registrantChange">,
  parties: ReadonlyArray<Party>,
) => {
  const emails: Readonly<Record<Party, string | null>> = {
    former: registrantChange?.former.email ?? null,
    next: registrant.email,
  };
  return Array.map(parties, (party) => ({ party, email: emails[party] }));
};
