/** Who is signed in, and what they may do. */
import { Array, Schema } from "effect";

import { AdminId, ApiKeyId, ContactId, CustomerId, ErrandId, PortraitId, RoleId, UserId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { GatewayName } from "./Modules.ts";
import { includes, Permission } from "./Permission.ts";
import { System } from "./Sessions.ts";
import { CountryCode, CurrencyCode, Email, HostName } from "./Text.ts";
import { AfterAnswer, ContactPermission, DigestHour, NoticeWays, QueueLook, type StaffNotice } from "./Vocabulary.ts";

/** The two sides of wsctl, each with its own people and its own form to sign in. */
export const Realm = Schema.Literals(["customer", "staff"]);
export type Realm = typeof Realm.Type;

/** An administrator who is signed in. */
export const StaffSession = Schema.Struct({
  id: AdminId,
  name: Schema.String,
  email: Email,
  language: Language,
  timeZone: Schema.NullOr(Schema.String),
  permissions: Schema.Array(Permission),
  /** The role as which they look at everything, if it is another than their own. They change nothing meanwhile. */
  looksAs: Schema.NullOr(Schema.Struct({ id: RoleId, name: Schema.String })),
  /** What they want mails about, and at which hour of their day the one comes that gathers some of them. */
  notices: NoticeWays,
  digestHour: DigestHour,
  /** Whether they have to set up a second step before anything else. */
  needsSecondStep: Schema.Boolean,
  /** Whether they have to come from the service of the company before anything else, as the operator demands it. */
  needsService: Schema.Boolean,
  signature: Schema.String,
  afterAnswer: AfterAnswer,
  /** Whether single keys do something on the pages. */
  singleKeys: Schema.Boolean,
  queueLook: QueueLook,
  /** The picture that stands for them, if they have put one up. */
  picture: Schema.NullOr(PortraitId),
  /** What the device runs on which they have signed in, as far as its browser said so. A program has none. */
  system: Schema.NullOr(System),
});
export type StaffSession = typeof StaffSession.Type;

/** Someone who is signed in on the side of customers, whether or not they have chosen an account. */
export const UserSession = Schema.Struct({
  id: UserId,
  name: Schema.String,
  email: Email,
  language: Language,
  /** Whether they have shown that the address is theirs. */
  isVerified: Schema.Boolean,
  /** How many accounts they can get into. */
  accounts: Schema.Int,
  /** Whether they have to set up a second step before anything else. */
  needsSecondStep: Schema.Boolean,
  /** When the password alone will be enough, if staff have seen to that. */
  secondStepsEndAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type UserSession = typeof UserSession.Type;

/** What staff are in the account of a customer for, as long as it lasts. */
export const Errand = Schema.Struct({
  id: ErrandId,
  /** Who is there. */
  staff: Schema.Struct({ id: AdminId, name: Schema.String }),
  /** Whether they may change something. Otherwise they only look. */
  mayChange: Schema.Boolean,
  /** When they are out again, whatever they do. */
  endsAt: Schema.DateTimeUtc,
});
export type Errand = typeof Errand.Type;

/** A program that works in the account of a customer with a key. */
export const CustomerProgram = Schema.Struct({
  keyId: ApiKeyId,
  /** What it is for, as whoever has made the key has called it. */
  name: Schema.String,
  /** Whether it may change something. Otherwise it only reads. */
  mayChange: Schema.Boolean,
});
export type CustomerProgram = typeof CustomerProgram.Type;

/** The account of a customer that someone works in. */
export const CustomerSession = Schema.Struct({
  id: CustomerId,
  /** The name and the address of the account. */
  name: Schema.String,
  /** The company that it is for. Empty if it is for a person. */
  company: Schema.String,
  email: Email,
  /** As whom it is worked in, which decides what there is to see and to do. */
  as: Schema.TaggedUnion({
    Owner: { id: UserId, name: Schema.String },
    Contact: { id: ContactId, userId: UserId, name: Schema.String },
  }),
  /** What staff are there for, if it is not that person themselves. */
  errand: Schema.NullOr(Errand),
  /** The program that does it for that person, if one does. */
  program: Schema.NullOr(CustomerProgram),
  permissions: Schema.Array(ContactPermission),
  /** The only website that they get to, if they do not get to all of the account. */
  website: Schema.NullOr(HostName),
  currency: CurrencyCode,
  /** In which whoever works in it reads the pages. */
  language: Language,
  /** In which its mails and documents are written, whoever works in it. */
  mailLanguage: Language,
  region: Schema.NullOr(CountryCode),
  timeZone: Schema.NullOr(Schema.String),
  /** What is proposed first for paying. */
  gateway: Schema.NullOr(GatewayName),
  /** Whether there are projects for the account, and the operator shows customers theirs. */
  hasProjects: Schema.Boolean,
  /** Whether payment methods are kept for the account, also where no way of now takes one. */
  hasPayMethods: Schema.Boolean,
  /** Whether the account takes part in the affiliate programme. */
  isAffiliate: Schema.Boolean,
});
export type CustomerSession = typeof CustomerSession.Type;

/** The person as whom somebody works in the account. */
export const personIn = ({ as }: Pick<CustomerSession, "as">): UserId => (as._tag === "Contact" ? as.userId : as.id);

/** Who works in the account, whichever account it is: that person, or the administrator who is there for them. */
export const actorIn = (session: CustomerSession): UserId | AdminId => session.errand?.staff.id ?? personIn(session);

/** What somebody has to be allowed to see to have mails about a topic, as they could not look at it either. */
const noticeNeeds: Record<StaffNotice, Permission | "any"> = {
  // Something can be given to everybody, if it is only a to-do.
  assigned: "any",
  tickets: "support",
  orders: "orders",
  cancellations: "services",
  customers: "customers",
  failures: "logs",
  mails: "logs",
  servers: "settings",
  todos: "services",
  summary: "logs",
  disputes: "billing.disputes",
  einvoices: "billing",
  security: "all",
  domains: "services",
  reported: "logs",
};

/** Whether somebody can have mails about a topic. */
export const mayHearOf = (notice: StaffNotice, may: (needed: Permission) => boolean): boolean => {
  const needed = noticeNeeds[notice];
  return needed === "any" || may(needed);
};

/** Whether these permissions include all of those. */
export const includesAll = <P extends string>(permissions: ReadonlyArray<P>, needed: ReadonlyArray<P>): boolean =>
  Array.every(needed, (each) => includes(permissions, each));

/**
 * What is needed to do something in an account. Nobody but its owner does
 * what needs `owner`, nobody who gets to one website only does what needs `whole`, and for `self` no account is needed.
 */
export type CustomerNeed = ContactPermission | "any" | "owner" | "self" | "whole";

/** Whether staff are in an account in the place of its customer. */
export const isOnErrand = (session: CustomerSession | null): boolean => session !== null && session.errand !== null;

/** Whether it is the owner of an account themselves, and no staff in their place. */
export const isOwner = (session: CustomerSession | null): boolean =>
  session !== null && session.as._tag === "Owner" && session.errand === null;

/**
 * Whether someone in an account may do what needs `needed`. Staff see it as somebody else does, but are not that person, and
 * neither is a program, which may no more than its key says, also if that is the key of the owner.
 */
export const mayAccess = (
  { as, errand, permissions, program, website }: CustomerSession,
  needed: CustomerNeed,
): boolean => {
  if (needed === "self") return errand === null && program === null;
  if (needed === "any" || (as._tag === "Owner" && program === null)) return true;
  return needed === "whole" ? website === null : needed !== "owner" && includes(permissions, needed);
};
