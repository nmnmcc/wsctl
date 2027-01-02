/**
 * Who may call which part of the API. One that does not say what it needs is
 * closed to everyone.
 */
import { Array, Context, Option, Predicate, type Redacted } from "effect";
import { HttpApiError, HttpApiMiddleware, HttpApiSecurity } from "effect/http-api";

import type { CustomerNeed, CustomerSession, StaffSession, UserSession } from "../Access.ts";
import type { Actor, ActorKind } from "../Actor.ts";
import type { CaptchaPlace } from "../Captcha.ts";
import { Forbidden, NotFound, Outdated, Refused, Reused, Unauthorized, Unconfirmed, Unproven } from "../Errors.ts";
import { neededToTake, type TakenList } from "../Exports.ts";
import { includes, type Need, type Permission } from "../Permission.ts";
import type { Person } from "../Person.ts";

/** One of several is enough. What is `self` is about the administrators themselves, and the first that they get to. */
type StaffNeed = Need | { readonly oneOf: ReadonlyArray<Permission> } | "any" | "self";

/** What an administrator needs to call an endpoint. */
export class NeedsOfStaff extends Context.Service<NeedsOfStaff, StaffNeed>()("wsctl/api/NeedsOfStaff") {}

/**
 * Whether staff can call it who only look, although it is no `GET`: whoever looks at everything as another role would,
 * and whoever is in the account of a customer to look. It changes nothing that they look at.
 */
export const WhileLooking = Context.Reference<boolean>("wsctl/api/WhileLooking", { defaultValue: () => false });

/** Whether every answer is another one, as it says when it was made. Nobody can tell by it whether something has changed. */
export const Momentary = Context.Reference<boolean>("wsctl/api/Momentary", { defaultValue: () => false });

/** What an administrator needs to look at what a group is about. Whatever does more than that says by itself what it needs. */
export class AreaOfStaff extends Context.Service<AreaOfStaff, StaffNeed>()("wsctl/api/AreaOfStaff") {}

/**
 * The list that staff take away with a file, or several if the file tells what is in each. They need what the lists need,
 * whatever the call says that it needs, and the log says that they took them before anything leaves. `itself` stands for a
 * call that sees to both by itself, as it knows more of what is in the file, and `nobody` for a file that tells of nobody.
 */
export class TakesAway extends Context.Service<
  TakesAway,
  TakenList | { readonly allOf: ReadonlyArray<TakenList> } | "itself" | "nobody"
>()("wsctl/api/TakesAway") {}

/** The lists that go away with what a call answers. */
export const takenWith = (annotations: Context.Context<never>): ReadonlyArray<TakenList> =>
  Option.match(Context.getOption(annotations, TakesAway), {
    onNone: () => [],
    onSome: (taken) =>
      taken === "itself" || taken === "nobody" ? [] : Predicate.isString(taken) ? [taken] : taken.allOf,
  });

/**
 * Whether the pages of a website of the operator that sells can call it for whoever is there. All others are for the pages
 * of wsctl alone, so that such a website never gets to more than a store needs.
 */
export const OnWebsites = Context.Reference<boolean>("wsctl/api/OnWebsites", { defaultValue: () => false });

/** What a call needs by the annotations that apply to it. What the whole group is about is enough only to look. */
const needOf =
  <Self, Area, Needs>(needs: Context.Key<Self, Needs>, area: Context.Key<Area, Needs>) =>
  (method: string, annotations: Context.Context<never>): Option.Option<Needs> =>
    Option.orElse(Context.getOption(annotations, needs), () =>
      method === "GET" ? Context.getOption(annotations, area) : Option.none(),
    );

const needsOfStaff = needOf(NeedsOfStaff, AreaOfStaff);

/**
 * What a call needs of an administrator, by its method and the annotations that apply to it: one of each of these, or
 * nothing that not every administrator has.
 */
export const needOfStaff = (
  method: string,
  annotations: Context.Context<never>,
): Option.Option<Array.NonEmptyReadonlyArray<ReadonlyArray<Need>> | "any" | "self"> =>
  Option.map(needsOfStaff(method, annotations), (needs) => {
    const toTake = Array.dedupe(Array.flatMapNullishOr(takenWith(annotations), (list) => neededToTake[list]));
    const each = Array.map(toTake, (one): ReadonlyArray<Need> => [one]);
    if (needs === "any" || needs === "self") return Array.isReadonlyArrayNonEmpty(each) ? each : needs;
    const own = Predicate.isString(needs) ? [needs] : needs.oneOf;
    // Who has what a list needs often has what the call needs as well, which then goes without saying.
    return Array.isReadonlyArrayNonEmpty(each) && Array.some(own, (one) => includes(toTake, one))
      ? each
      : [own, ...each];
  });

/** What someone who is signed in needs to call an endpoint. Administrators who act for the customer count as the owner. */
export class NeedsOfCustomer extends Context.Service<NeedsOfCustomer, CustomerNeed>()("wsctl/api/NeedsOfCustomer") {}

/** What someone needs to look at what a group is about. Whatever does more than that says by itself what it needs. */
export class AreaOfCustomer extends Context.Service<AreaOfCustomer, CustomerNeed>()("wsctl/api/AreaOfCustomer") {}

/** What a call needs of whoever is signed in to an account, by its method and the annotations that apply to it. */
export const needOfCustomer = needOf(NeedsOfCustomer, AreaOfCustomer);

/**
 * How a call keeps to the one website that somebody may be limited to. Its address names a record that has to belong to
 * the website, or the website itself, or the call sees to it by itself, such as one that answers with a list. One that
 * does not say how is closed to them.
 */
export class WithinWebsite extends Context.Service<
  WithinWebsite,
  "domain" | "itself" | "project" | "service" | "ticket" | "website"
>()("wsctl/api/WithinWebsite") {}

/** With this a program shows its key. */
export const keyOfProgram = HttpApiSecurity.bearer;

/** Browsers take these cookies only over an encrypted connection, and only for this host. */
export const customerCookie = HttpApiSecurity.apiKey({ in: "cookie", key: "__Host-wsctl-customer" });
export const staffCookie = HttpApiSecurity.apiKey({ in: "cookie", key: "__Host-wsctl-staff" });
/** What a browser keeps of who has signed in with it before. It lets nobody in. */
export const knownCookie = HttpApiSecurity.apiKey({ in: "cookie", key: "__Host-wsctl-known" });
/** What a browser keeps between the first step of signing in and the session. */
export const signInCookie = HttpApiSecurity.apiKey({ in: "cookie", key: "__Host-wsctl-sign-in" });
/** What a browser keeps while it signs in at another service. */
export const elsewhereCookie = HttpApiSecurity.apiKey({ in: "cookie", key: "__Host-wsctl-elsewhere" });
/** What a browser keeps while a payment method is given at a payment provider. */
export const keepingCookie = HttpApiSecurity.apiKey({ in: "cookie", key: "__Host-wsctl-keeping" });

/**
 * With this the pages say how many seconds ago somebody last did something in their window, as they also ask while nobody
 * is there. A call without it is one that somebody has just made.
 */
export const idleHeader = "wsctl-idle";

/**
 * With this the pages say which account they show. Somebody may have several open beside each other, and a page never
 * reads or changes anything in another one than its own. A call without it is about the account that was chosen last.
 */
export const accountHeader = "wsctl-account";
/** The part of an address that says the same: that of a page, or of what a page loads or a mail leads to. */
export const accountInAddress = "account";

/**
 * With this the pages say which other website has led a visitor to them. It is written down with how somebody has signed
 * up, and nowhere before.
 */
export const fromHeader = "wsctl-from";

interface Call {
  /** The address that the call comes from. */
  readonly ip: string;
}

type Program = NonNullable<Extract<ActorKind, { readonly _tag: "Admin" }>["program"]>;

/** An administrator calls with the token of their session, or a program does for them with its key. */
type StaffCall = Call & { readonly session: StaffSession } & (
    | { readonly token: Redacted.Redacted; readonly program: null }
    | { readonly token: null; readonly program: Program }
  );

/** The administrator who calls, whatever they may do. */
export class StaffCaller extends Context.Service<StaffCaller, StaffCall>()("wsctl/api/StaffCaller") {}

/** The administrator who calls, and may. */
export class CurrentStaff extends Context.Service<CurrentStaff, StaffCall>()("wsctl/api/CurrentStaff") {}

/** Somebody calls with the token of their session, or a program does for them with its key, as the session says. */
type CustomerCall = Call & { readonly session: CustomerSession; readonly token: Redacted.Redacted | null };

/** Who calls for an account, whatever they may do there. */
export class CustomerCaller extends Context.Service<CustomerCaller, CustomerCall>()("wsctl/api/CustomerCaller") {}

/** Who calls for an account, and may. */
export class CurrentCustomer extends Context.Service<CurrentCustomer, CustomerCall>()("wsctl/api/CurrentCustomer") {}

/** Someone who is signed in on the side of customers, whether or not they have chosen an account. */
export class CurrentUser extends Context.Service<
  CurrentUser,
  Call & { readonly session: UserSession; readonly token: Redacted.Redacted }
>()("wsctl/api/CurrentUser") {}

/** Whoever looks at the site, and their session if they are signed in to an account. */
export class CurrentVisitor extends Context.Service<
  CurrentVisitor,
  Call & { readonly customer: CustomerSession | null }
>()("wsctl/api/CurrentVisitor") {}

/** The token of the session that a call comes with. A program has none, and shows its key each time. */
export class SessionToken extends Context.Service<SessionToken, Redacted.Redacted | null>()("wsctl/api/SessionToken") {}

/** Someone who calls in person: neither a program, nor an administrator in the place of a customer. */
export class CurrentPerson extends Context.Service<
  CurrentPerson,
  { readonly person: Person; readonly token: Redacted.Redacted }
>()("wsctl/api/CurrentPerson") {}

/**
 * How a call is refused that has a key of its own, by which wsctl does once
 * what a program asks for several times: another with the key is still being
 * worked on, or was for something else, or wsctl cannot tell whose the key is.
 */
const repeated = [Refused, Reused, HttpApiError.BadRequestProblem];

/** How any call is refused that changes something: also if that is not as it was when whoever calls has read it. */
const changing = [...repeated, Outdated];

/**
 * Finds out which administrator calls.
 *
 * @effect-expect-leaking HttpServerRequest | ParsedSearchParams | RouteContext
 */
export class StaffIdentity extends HttpApiMiddleware.Service<StaffIdentity, { provides: StaffCaller }>()(
  "wsctl/api/StaffIdentity",
  { error: [Unauthorized, Forbidden], security: { staffSession: staffCookie, key: keyOfProgram } },
) {}

/** Lets administrators call what their role grants. */
export class StaffAccess extends HttpApiMiddleware.Service<
  StaffAccess,
  { requires: StaffCaller; provides: Actor | CurrentStaff | SessionToken }
>()("wsctl/api/StaffAccess", { error: [Forbidden, ...changing] }) {}

/**
 * Finds out who calls for an account: somebody who is signed in to it, or a program with a key for it.
 *
 * @effect-expect-leaking HttpServerRequest | ParsedSearchParams | RouteContext
 */
export class CustomerIdentity extends HttpApiMiddleware.Service<CustomerIdentity, { provides: CustomerCaller }>()(
  "wsctl/api/CustomerIdentity",
  { error: [Unauthorized, Forbidden], security: { customerSession: customerCookie, key: keyOfProgram } },
) {}

/** Lets them call what they may do in the account. What is beyond the website that they are limited to is not there. */
export class CustomerAccess extends HttpApiMiddleware.Service<
  CustomerAccess,
  { requires: CustomerCaller; provides: Actor | CurrentCustomer | SessionToken }
>()("wsctl/api/CustomerAccess", { error: [Forbidden, NotFound, ...changing] }) {}

/** Lets in everyone. Whoever is signed in to an account, or has a key for one, is known there. */
export class VisitorAccess extends HttpApiMiddleware.Service<VisitorAccess, { provides: Actor | CurrentVisitor }>()(
  "wsctl/api/VisitorAccess",
  { error: [Forbidden, ...changing] },
) {}

/** Nobody else may change how an administrator signs in. */
export class StaffInPerson extends HttpApiMiddleware.Service<
  StaffInPerson,
  { requires: CurrentStaff; provides: CurrentPerson }
>()("wsctl/api/StaffInPerson", { error: Forbidden }) {}

/** Nobody else may do what is for the owner of an account in person. */
export class CustomerInPerson extends HttpApiMiddleware.Service<
  CustomerInPerson,
  { requires: CurrentCustomer; provides: CurrentPerson }
>()("wsctl/api/CustomerInPerson", { error: Forbidden }) {}

/**
 * Lets in who is signed in, for what concerns them and no account. Staff who act
 * for a customer are not that person.
 */
export class UserAccess extends HttpApiMiddleware.Service<
  UserAccess,
  { provides: Actor | CurrentPerson | CurrentUser | SessionToken }
>()("wsctl/api/UserAccess", {
  error: [Unauthorized, ...changing],
  security: { customerSession: customerCookie },
}) {}

/**
 * Whoever sits at the screen shows again that it is them, unless they did a few
 * minutes ago. It stands at whatever gives somebody access or takes it from
 * them, and at what decides where secrets, money and everything wsctl keeps go.
 * Someone who only got hold of a session gets no further than that, and staff in the account of a customer not at all.
 */
export class Confirmed extends HttpApiMiddleware.Service<Confirmed, { requires: Actor | SessionToken }>()(
  "wsctl/api/Confirmed",
  { error: [Forbidden, Unconfirmed] },
) {}

/** Where a person has to show that they are one, if the operator wants it in one of these places. */
export class ProvenHuman extends Context.Service<ProvenHuman, ReadonlyArray<CaptchaPlace>>()("wsctl/api/ProvenHuman") {}

/** Asks for the proof where an endpoint says so. Answers with a puzzle, which the browser solves and sends again. */
export class HumanCheck extends HttpApiMiddleware.Service<HumanCheck, { requires: Actor }>()("wsctl/api/HumanCheck", {
  error: Unproven,
}) {}

/** Refuses what the page of another site has a browser do with the cookies of this one. */
export class SameOrigin extends HttpApiMiddleware.Service<SameOrigin>()("wsctl/api/SameOrigin", {
  error: Forbidden,
}) {}
