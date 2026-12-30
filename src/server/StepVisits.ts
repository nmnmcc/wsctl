/**
 * Showing a second step on the pages of a service. Whoever sets out gets a sealed
 * note in a cookie, which binds the visit to the browser, and comes back with
 * it. The service is asked whether the answer in the address is its own, and
 * each answer counts once.
 */
import { Array, DateTime, Duration, Effect, Option, Redacted, Result, Schema } from "effect";
import { Base64Url } from "effect/encoding";

import { Realm } from "#domain/Access";
import { ModuleName } from "#domain/Modules";
import { Person } from "#domain/Person";
import { type ServiceAnswer, StepReturn } from "#domain/SecondSteps";
import { Line } from "#domain/Text";

import { Actor, asThemselves, columns } from "./Actor.ts";
import * as Entrance from "./Entrance.ts";
import { refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import * as Logins from "./Logins.ts";
import * as Modules from "./Modules.ts";
import { auditPerson, inquiry, operation } from "./Operation.ts";
import { Registry } from "./plugins/Registry.ts";
import * as SecondSteps from "./SecondSteps.ts";
import * as Tokens from "./security/Tokens.ts";
import { Vault } from "./security/Vault.ts";
import * as Sessions from "./Sessions.ts";
import * as Site from "./Site.ts";
import * as StepServices from "./StepServices.ts";

/** Long enough to find the telephone, and short enough that a forgotten note is of no use. */
const journey = Duration.minutes(15);

/** What somebody goes there for: to sign in, to show again that it is them, or to set it up. */
const Aim = Schema.Literals(["enter", "confirm", "add"]);

const Note = Schema.fromJsonString(
  Schema.Struct({
    realm: Realm,
    person: Person,
    aim: Aim,
    service: ModuleName,
    holder: Schema.String,
    state: Schema.String,
    kept: Schema.String,
    /** Where they go on, which is where they were. */
    next: Schema.String,
    until: Schema.Int,
  }),
);
type Note = typeof Note.Type;

const seal = Effect.fnUntraced(function* (note: Note) {
  const text = yield* Effect.orDie(Schema.encodeEffect(Note)(note));
  return Base64Url.encode(yield* Vault.use((vault) => vault.seal("visit", Redacted.make(text))));
});

/** The note that a browser has brought back, if it is one that wsctl made and the visit is not over. */
const open = Effect.fnUntraced(function* (text: string | null) {
  const now = yield* DateTime.now;
  const sealed = text === null ? Option.none() : Result.getSuccess(Base64Url.decode(text));
  const opened = Option.isNone(sealed)
    ? Option.none()
    : yield* Vault.use((vault) => vault.tryOpen("visit", sealed.value));
  const note = Option.flatMap(opened, (found) => Schema.decodeOption(Note)(Redacted.value(found)));
  return yield* Option.match(
    Option.filter(note, ({ until }) => until > now.epochMilliseconds),
    { onNone: () => refuse("sign_in_expired"), onSome: Effect.succeed },
  );
});

const visits: Limits.Limit = { limit: 30, window: "15 minutes" };

/** Counts a way to a service or back from it, as it is asked on both. */
const counting = Effect.fnUntraced(function* (realm: Realm) {
  const ip = yield* Entrance.placeOf(realm);
  yield* Limits.allow(["step visit", Limits.visitorOf(ip)], visits);
});

/** Has the browser go to the service. Answers its address there, and the note that the browser keeps meanwhile. */
const depart = Effect.fnUntraced(function* (
  person: Person,
  { holder, service }: SecondSteps.AtService,
  aim: Note["aim"],
  next: string,
) {
  const realm = Logins.realmOf(person);
  const state = yield* Tokens.text(32, Tokens.lettersAndDigits);
  const back = yield* Site.stepReturnPage(realm, service);
  const { kept, url } = yield* StepServices.visiting(service, "Departure", (opened) =>
    opened.depart({ holder, state, back }),
  );
  const until = DateTime.addDuration(yield* DateTime.now, journey).epochMilliseconds;
  const note = yield* seal({ realm, person, aim, service, holder, state, kept: Redacted.value(kept), next, until });
  return { url: url.href, note };
});

/** What somebody has set up at a service with pages of its own. There is one of it at most. */
const thereOf = ({ secondSteps }: Logins.Login, service: ModuleName) =>
  Effect.fromOption(Array.findFirst(secondSteps, (step) => step.service === service)).pipe(
    Effect.catchTag("NoSuchElementError", () => refuse("second_step_missing")),
  );

/** For somebody who has shown the first thing in the browser, and signs in. */
export const setOut = Effect.fn("StepVisits.setOut")(function* (
  realm: Realm,
  token: Redacted.Redacted,
  service: ModuleName,
  next: string,
) {
  yield* counting(realm);
  const login = yield* Entrance.halfIn(realm, token);
  return yield* depart(login.person, yield* thereOf(login, service), "enter", next);
});

/** For somebody who is signed in and shows again that it is them. */
export const setOutToConfirm = Effect.fn("StepVisits.setOutToConfirm")(function* (
  person: Person,
  service: ModuleName,
  next: string,
) {
  yield* counting(Logins.realmOf(person));
  const login = yield* inquiry(Logins.byPerson(person));
  return yield* depart(person, yield* thereOf(login, service), "confirm", next);
});

/** For somebody who sets it up. The service knows them by the address with which they sign in now. */
export const setOutToAdd = Effect.fn("StepVisits.setOutToAdd")(function* (
  person: Person,
  service: ModuleName,
  next: string,
) {
  const realm = Logins.realmOf(person);
  yield* counting(realm);
  const { email } = yield* inquiry(
    Effect.andThen(
      StepServices.requireOffered(realm, service, "visit"),
      Effect.tap(Logins.byPerson(person), Logins.requireProven),
    ),
  );
  return yield* depart(person, { service, holder: email }, "add", next);
});

const isSamePerson = Schema.toEquivalence(Person);

/** What a service is called in the language of somebody. */
const nameOf = Effect.fnUntraced(function* (service: ModuleName, person: Person) {
  const { secondStep } = yield* Registry;
  const { language } = yield* Logins.byPerson(person);
  const { label } = yield* Effect.orDie(Effect.fromNullishOr(secondStep.get(service)));
  return yield* Effect.orDie(Schema.decodeEffect(Line)(Modules.labelOf(label, service, language)));
});

/** Notes that somebody who is signed in has shown again that it is them. */
const confirmed = Effect.fnUntraced(function* ({ person, token }: Here, visited: SecondSteps.Visited) {
  const { settle } = yield* SecondSteps.prove(yield* Logins.hold(person), { visited });
  yield* settle;
  yield* Sessions.confirm(token);
  yield* auditPerson(person, { _tag: "PersonConfirmed" });
  return StepReturn.cases.Confirmed.make({});
});

/** Keeps what somebody has set up there, and leads them back with their recovery codes if it is the first. */
const added = Effect.fnUntraced(function* (person: Person, visited: SecondSteps.Visited, next: string) {
  yield* SecondSteps.takeOnce(person, visited);
  const name = yield* nameOf(visited.service, person);
  const codes = yield* SecondSteps.keepAtService(person, { ...visited, name });
  return StepReturn.cases.Added.make({ next, codes });
});

/** Who is signed in in the browser that comes back, and with which session. */
interface Here {
  readonly person: Person;
  readonly token: Redacted.Redacted;
}

/** What a browser brings that comes back. */
interface Returning {
  readonly note: string | null;
  /** Of a sign-in that is under way. */
  readonly begun: Redacted.Redacted;
  readonly here: Here | null;
}

/** Takes what the service sent back with somebody. Answers what has come of it, and a session if they are in now. */
export const arrive = Effect.fn("StepVisits.arrive")(function* (
  realm: Realm,
  answer: ServiceAnswer,
  { begun, here, note }: Returning,
) {
  yield* counting(realm);
  const left = yield* open(note);
  const { aim, holder, next, person, service, state } = left;
  if (left.realm !== realm || answer["state"] !== state) return yield* refuse("sign_in_expired");
  const back = yield* Site.stepReturnPage(realm, service);
  const isThem = yield* StepServices.visiting(service, "Arrival", (opened) =>
    opened.arrive({ holder, back, answer, kept: Redacted.make(left.kept) }),
  );
  if (!isThem) return yield* refuse("elsewhere_failed");
  const visited = { service, holder, state };
  if (aim === "enter") {
    const { person: entering } = yield* Entrance.halfIn(realm, begun);
    if (!isSamePerson(entering, person)) return yield* refuse("sign_in_expired");
    const session = yield* Entrance.showSecondStep(realm, begun, { visited });
    return { answer: StepReturn.cases.Entered.make({ next }), session };
  }
  if (here === null || !isSamePerson(here.person, person)) return yield* refuse("sign_in_expired");
  const { ip } = columns(yield* Actor);
  const settled = Effect.gen(function* () {
    return aim === "confirm" ? yield* confirmed(here, visited) : yield* added(person, visited, next);
  });
  return { answer: yield* operation(settled).pipe(asThemselves(person, ip)), session: null };
});
