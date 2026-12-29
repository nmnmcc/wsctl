/**
 * Signing in with an account at another service: Google, Microsoft, GitHub, or
 * any that speaks OpenID Connect. Only whoever has connected such an account
 * to themselves signs in with it, and customers still show their second step.
 *
 * A service is either for customers or for staff. One for staff is that of the
 * company, which knows who works there. So it can say as well which role
 * somebody has here, by the groups that they are in there.
 */
import { Array, Schema, SchemaIssue } from "effect";

import type { Realm } from "./Access.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { LinkToken } from "./Credentials.ts";
import { AdminId, IdentityProviderId, RoleId, UserId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { Secret } from "./Modules.ts";
import { expects, fitting } from "./Problem.ts";
import { Email, Line, Slug, WebAddress } from "./Text.ts";
import { ProviderKind, SignInWay } from "./Vocabulary.ts";

/** Where a service of OpenID Connect says who it is. Nothing is said to it that others could read on the way. */
export const Issuer = WebAddress.check(Schema.makeFilter((url) => url.protocol === "https:", expects("web_address")));

/** Whoever is in the group at the service has the role here. */
export const GroupRule = Schema.Struct({ group: Line, roleId: RoleId });
export type GroupRule = typeof GroupRule.Type;

/** How the staff get in with a service. */
export const StaffTerms = Schema.Struct({
  /**
   * By which name the service tells the groups of somebody, such as `groups`. A name with dots leads to what is inside of
   * something else, such as `realm_access.roles`.
   */
  claim: Line,
  /**
   * The first rule whose group somebody is in says which role they have, each time that they come from the service. Whoever
   * is in none of the groups does not get in. Without any rule, colleagues say here who has which role.
   */
  rules: Schema.Array(GroupRule).check(
    Schema.isMaxLength(50),
    Schema.makeFilter(
      (rules) => new Set(Array.map(rules, ({ group }) => group)).size === rules.length,
      expects("unique"),
    ),
  ),
  /** Whether nobody of the staff gets any further without the service, except with an emergency account. */
  demanded: Schema.Boolean,
  /** Whether they show their second step here as well. If not, what the service asks of them is enough. */
  secondStep: Schema.Boolean,
});
export type StaffTerms = typeof StaffTerms.Type;

/** By which name each service tells most often in which groups somebody is. Google only says to which domain they belong. */
export const usualClaim: Readonly<Record<ProviderKind, string>> = {
  google: "hd",
  microsoft: "groups",
  github: "groups",
  oidc: "groups",
};

const provider = {
  kind: ProviderKind,
  /** What the button says, such as “Google”. */
  name: Line,
  /** In the address to which the service sends people back, which is given to it once. */
  slug: Slug,
  /** Of any other service, and of a Microsoft directory that lets in only its own people. */
  issuer: Schema.NullOr(Issuer),
  clientId: Line,
  /**
   * Whether somebody who is new gets an account with it. Otherwise only those sign in with it who have one already. Among
   * the staff only those get one to whom a rule gives a role.
   */
  registers: Schema.Boolean,
  /** The last day on which the service takes the secret, if it ends some day. wsctl says so two weeks before. */
  secretEndsOn: Schema.NullOr(CalendarDate),
  /** How the staff get in with it. Without it, the service is for customers. */
  staff: Schema.NullOr(StaffTerms),
};

/** On which side people sign in with a service. */
export const realmOf = ({ staff }: { readonly staff: unknown }): Realm => (staff === null ? "customer" : "staff");

interface Placed {
  readonly kind: ProviderKind;
  readonly issuer: URL | null;
  readonly staff: StaffTerms | null;
}

/** Any other service has to say where it is, and so does a Microsoft directory for staff, as anybody can have one. */
const hasIssuer = Schema.makeFilter(
  ({ issuer, kind, staff }: Placed) =>
    issuer !== null ||
    !(kind === "oidc" || (kind === "microsoft" && staff !== null)) || {
      path: ["issuer"],
      issue: new SchemaIssue.MissingKey(undefined),
    },
  { expected: "an issuer", problem: { _tag: "Missing" } },
);

/** The services that can say of somebody that they work for the company. GitHub is one for anybody. */
export const StaffProviderKind = ProviderKind.pick(["google", "microsoft", "oidc"]);
const knowsStaff = fitting<Placed>("kind", "choice", ({ kind, staff }) => staff === null || kind !== "github");

export const ProviderInput = Schema.Struct({ ...provider, secret: Secret }).check(hasIssuer, knowsStaff);
export type ProviderInput = typeof ProviderInput.Type;

export const ProviderEdit = Schema.Struct({
  ...provider,
  /** Left out if it shall stay. */
  secret: Schema.optionalKey(Secret),
}).check(hasIssuer, knowsStaff);
export type ProviderEdit = typeof ProviderEdit.Type;

export const ProviderView = Schema.Struct({
  ...provider,
  /** Whether people are offered to sign in with it. */
  enabled: Schema.Boolean,
  id: IdentityProviderId,
  /** Where the service sends people back to. */
  returnUrl: Schema.String,
  /** How many people have connected an account there. */
  people: Schema.Int,
});
export type ProviderView = typeof ProviderView.Type;

/** Somebody who has connected an account at a service, and how they get in without it. */
export const ProviderPerson = Schema.Struct({
  id: UserId,
  name: Schema.String,
  /** Which of their accounts there it is. */
  email: Schema.NullOr(Email),
  connectedAt: Schema.DateTimeUtc,
  lastUsedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** With what else they get in: a password, a passkey, another service, or a code by mail, which is there if nothing else is. */
  others: Schema.Array(SignInWay.pick(["password", "passkey", "service", "mail"])),
});
export type ProviderPerson = typeof ProviderPerson.Type;

export const ProviderPeopleFilter = Schema.Struct({
  /** Only those who have set up nothing else, so that they need a code by mail once the service is gone. */
  only: Schema.optionalKey(Schema.Literal("alone")),
  before: Schema.optionalKey(UserId),
});
export type ProviderPeopleFilter = typeof ProviderPeopleFilter.Type;

/** One of the staff, and whether they have connected an account at a service. */
export const ProviderColleague = Schema.Struct({
  id: AdminId,
  name: Schema.String,
  role: Schema.String,
  /** Whether they get in without the service as well while everybody else needs it. */
  isEmergency: Schema.Boolean,
  /** Nothing if they have not connected any. */
  account: Schema.NullOr(
    Schema.Struct({
      email: Schema.NullOr(Email),
      connectedAt: Schema.DateTimeUtc,
      lastUsedAt: Schema.NullOr(Schema.DateTimeUtc),
    }),
  ),
  /** With what else they get in. */
  others: Schema.Array(SignInWay.pick(["password", "passkey", "service"])),
});
export type ProviderColleague = typeof ProviderColleague.Type;

/** How a service is no longer offered. */
export const ProviderEnding = Schema.Struct({
  /**
   * Whether those who have set up nothing else hear by mail how they sign in from then on. Staff get a link with which they
   * set up something.
   */
  tells: Schema.Boolean,
});
export type ProviderEnding = typeof ProviderEnding.Type;

/** A service with which people sign in, as the pages offer it. */
export const OtherSignIn = Schema.Struct({
  slug: Slug,
  name: Line,
  /** Whether somebody who is new can make an account with it. */
  registers: Schema.Boolean,
});
export type OtherSignIn = typeof OtherSignIn.Type;

/** A service with which the staff sign in, as their pages offer it. */
export const StaffService = Schema.Struct({
  slug: Slug,
  name: Line,
  /** Whether nobody gets any further without it, except with an emergency account. */
  demanded: Schema.Boolean,
});
export type StaffService = typeof StaffService.Type;

/** An account at another service that someone has connected to themselves. */
export const IdentityView = Schema.Struct({
  slug: Slug,
  name: Line,
  /** Which of their accounts there it is. */
  email: Schema.NullOr(Email),
  createdAt: Schema.DateTimeUtc,
  lastUsedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type IdentityView = typeof IdentityView.Type;

/** Where the browser goes to the service, and where whoever comes back goes on afterwards. */
export const Departure = Schema.Struct({ next: Schema.String.check(Schema.isMaxLength(2000)) });
export const Destination = Schema.Struct({ url: Schema.String });

/** How somebody new among the staff accepts the account that was made for them, and signs in with the service from then on. */
export const JoiningElsewhere = Schema.Struct({ token: LinkToken, name: Line, language: Language });
export type JoiningElsewhere = typeof JoiningElsewhere.Type;

/** What the service sent back with the browser. */
export const Return = Schema.Struct({
  /** Nothing if they changed their mind there. */
  code: Schema.NullOr(Schema.Redacted(Schema.String.check(Schema.isMaxLength(4000)))),
  state: Schema.String.check(Schema.isMaxLength(200)),
});
export type Return = typeof Return.Type;

/** What came of coming back from the service. */
export const ReturnAnswer = Schema.TaggedUnion({
  /** Signed in, or connected, and on the way to where they wanted to go. */
  Entered: { next: Schema.String },
  /** They have a second step here, which comes next. */
  SecondStep: { next: Schema.String },
  /** They were signed in already, and have shown again that it is them. */
  Confirmed: {},
  /** They changed their mind there, and are back on the page from which they went. */
  Declined: { next: Schema.String },
  /**
   * Nobody has connected that account yet. They connect it with one here, or make a new one with it if they can. Staff only
   * connect it: whoever of them gets an account is in it at once.
   */
  Unknown: { next: Schema.String, registers: Schema.Boolean },
});
export type ReturnAnswer = typeof ReturnAnswer.Type;

/** What the service has told of someone whose account there nobody has connected yet. */
export const Newcomer = Schema.Struct({
  slug: Slug,
  provider: Line,
  name: Schema.String,
  email: Schema.NullOr(Email),
  /** Whether they can make an account with it. */
  registers: Schema.Boolean,
  next: Schema.String,
});
export type Newcomer = typeof Newcomer.Type;
