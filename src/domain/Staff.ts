/** The administrators, what they may do, and the keys of the programs that act for them. */
import { Schema } from "effect";

import { AdminId, DepartmentId, PortraitId, RoleId } from "./Ids.ts";
import { keyInput, keyView } from "./Keys.ts";
import { Language } from "./Language.ts";
import { Need, Permission } from "./Permission.ts";
import { Email, Line, Notes, ZoneName } from "./Text.ts";
import { AfterAnswer, DigestHour, NoticeWays, QueueKind, SignInWay } from "./Vocabulary.ts";

export const RoleInput = Schema.Struct({
  name: Line,
  permissions: Schema.Array(Permission),
  /** What does not wait for them on their workbench, although they may see it, as others do that work. */
  leavesOut: Schema.Array(QueueKind).check(Schema.isUnique()),
});
export type RoleInput = typeof RoleInput.Type;

export const RoleView = Schema.Struct({
  ...RoleInput.fields,
  id: RoleId,
  /** Who has it. */
  admins: Schema.Array(Schema.Struct({ id: AdminId, name: Schema.String })),
  /** How many API keys they have. */
  keys: Schema.Int,
});
export type RoleView = typeof RoleView.Type;

/** What administrators say about themselves. */
export const StaffProfile = Schema.Struct({
  name: Line,
  language: Language,
  timeZone: Schema.NullOr(ZoneName),
  /** What they want mails about: `now` for each at once, `digest` for one mail a day, and nothing about what is not named. */
  notices: NoticeWays,
});
export type StaffProfile = typeof StaffProfile.Type;

/** The same with how they work. */
export const OwnProfile = Schema.Struct({
  ...StaffProfile.fields,
  /** At which hour of their day the mail comes that gathers those of the day. */
  digestHour: DigestHour,
  /** What stands below each of their answers. */
  signature: Notes,
  afterAnswer: AfterAnswer,
  /**
   * Whether single keys do something on the pages, such as the one that accepts an order. Without that only those do that are
   * pressed with the key for commands, as whoever dictates or hits keys by accident would do what they never meant.
   */
  singleKeys: Schema.Boolean,
});
export type OwnProfile = typeof OwnProfile.Type;

/** An administrator who was there a moment ago. */
export const Present = Schema.Struct({ id: AdminId, name: Schema.String, seenAt: Schema.DateTimeUtc });
export type Present = typeof Present.Type;

const duties = { roleId: RoleId, departments: Schema.Array(DepartmentId) };

/** Accounts for some colleagues. Each of them gets a link, and says with it what they are called and how they sign in. */
export const Invitations = Schema.Struct({
  emails: Schema.Array(Email).check(Schema.isMinLength(1), Schema.isMaxLength(20), Schema.isUnique()),
  ...duties,
  language: Language,
  /** For how many days the links are good. */
  days: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 30 })),
});
export type Invitations = typeof Invitations.Type;

export const AdminInput = Schema.Struct({ ...StaffProfile.fields, email: Email, ...duties });
export type AdminInput = typeof AdminInput.Type;

/** What colleagues work on, as far as others go on with it once they are gone. */
export const WorkKind = Schema.Literals(["tickets", "todos", "projects", "waiting"]);
export type WorkKind = typeof WorkKind.Type;

/**
 * Who goes on with the work of a colleague: open tickets with the rules that give them some, to-dos, open projects with
 * the tasks in them, and what else waits for the staff. With null it waits for whoever takes it.
 */
export const Heirs = Schema.Struct({
  tickets: Schema.NullOr(AdminId),
  todos: Schema.NullOr(AdminId),
  projects: Schema.NullOr(AdminId),
  waiting: Schema.NullOr(AdminId),
});
export type Heirs = typeof Heirs.Type;

/** What becomes of what a colleague had. */
export const Departure = Schema.Struct({
  heirs: Heirs,
  /** Whether their API keys are deleted. If not, the keys rest, and work again once the colleague is back. */
  removesKeys: Schema.Boolean,
});
export type Departure = typeof Departure.Type;

export const Leaving = Schema.Struct({
  /** When the colleague leaves. With null or a moment that is over they do so now. */
  at: Schema.NullOr(Schema.DateTimeUtc),
  ...Departure.fields,
});
export type Leaving = typeof Leaving.Type;

export const AdminView = Schema.Struct({
  ...AdminInput.fields,
  id: AdminId,
  role: Schema.String,
  /** Whether nobody gets in with the account. What they have written keeps their name. */
  disabled: Schema.Boolean,
  /** When that is to be so, if it is planned. */
  leavesAt: Schema.NullOr(Schema.DateTimeUtc),
  /** Until when the link is good with which they join, if there is one. */
  invitedUntil: Schema.NullOr(Schema.DateTimeUtc),
  /** Whether they have something to sign in with, or were only invited. */
  hasJoined: Schema.Boolean,
  /** What they have set up to show beside the password when they sign in. With none the password is enough. */
  secondSteps: Schema.Array(SignInWay.pick(["passkey", "totp", "second_step"])),
  /** Whether they get in without the service of the company as well while everybody else needs it. */
  isEmergency: Schema.Boolean,
  /** The services with which they sign in, with the account that they have there. */
  services: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      email: Schema.NullOr(Email),
      /** Whether it says which role they have, each time that they sign in with it. */
      givesRole: Schema.Boolean,
    }),
  ),
  createdAt: Schema.DateTimeUtc,
  lastLoginAt: Schema.NullOr(Schema.DateTimeUtc),
  picture: Schema.NullOr(PortraitId),
});
export type AdminView = typeof AdminView.Type;

/** What administrators ask for whose role does not let them do it, until it does or somebody declines. */
export const AccessRequest = Schema.Struct({ needs: Schema.Array(Need), askedAt: Schema.DateTimeUtc });
export type AccessRequest = typeof AccessRequest.Type;

/** The same with how much hangs on them. */
export const AdminDetail = Schema.Struct({
  ...AdminView.fields,
  /** On how much they work. */
  work: Schema.Record(WorkKind, Schema.Int),
  /** How many API keys act for them. */
  keys: Schema.Int,
  /** What they ask for, if they do. */
  request: Schema.NullOr(AccessRequest),
  /** What becomes of it when they leave, if that is planned. */
  departure: Schema.NullOr(Departure),
});
export type AdminDetail = typeof AdminDetail.Type;

/** Whether somebody gets in without the service of the company as well while everybody else needs it. */
export const EmergencyChoice = Schema.Struct({ isEmergency: Schema.Boolean });

/** As which role somebody wants to look at everything. */
export const RoleLook = Schema.Struct({ roleId: RoleId });

/** What a program may do at most, where `all` is everything that its owner may. It never may what its owner may not. */
const most = { permissions: Schema.Array(Permission).check(Schema.isMinLength(1)) };

export const ApiKeyInput = Schema.Struct({ ...keyInput, ...most });
export type ApiKeyInput = typeof ApiKeyInput.Type;

export const ApiKeyView = Schema.Struct({
  ...keyView,
  ...most,
  admin: Schema.Struct({ id: AdminId, name: Schema.String }),
});
export type ApiKeyView = typeof ApiKeyView.Type;
