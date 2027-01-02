/** Keys with which programs use the API: what both those of administrators and those of customers have. */
import { Array, DateTime, Duration, Schema, SchemaTransformation } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { completed } from "./ContactRights.ts";
import { ApiKeyId, UserId } from "./Ids.ts";
import { Network } from "./Network.ts";
import { Line } from "./Text.ts";
import { ContactPermission } from "./Vocabulary.ts";

/** For how many days a key can be made. */
export const KeyDays = Schema.Literals([30, 90, 365]);

const about = {
  description: Line,
  /** Where the key may be used from; without any from everywhere. */
  networks: Schema.Array(Network).check(Schema.isMaxLength(50)),
};

/** What is said of every key that is made. */
export const keyInput = {
  ...about,
  /** For how many days it works. With null it does until somebody removes it. */
  days: Schema.NullOr(KeyDays),
};

/**
 * What a key looks like, so that whoever looks for leaked secrets finds it: a beginning that nothing else has, 32 random
 * bytes in Base64 for addresses, and the CRC-32 of those 43 characters in base 62.
 */
export const keyShape = /^wsctl_[A-Za-z0-9_-]{43}[A-Za-z0-9]{6}$/;

/** A new key, which is told only once. */
export const ApiKeySecret = Schema.Struct({
  id: ApiKeyId,
  key: Schema.Redacted(Schema.String.check(Schema.isPattern(keyShape))),
});
export type ApiKeySecret = typeof ApiKeySecret.Type;

/** A call of a program: when, from where, and with which status it was answered. */
export const KeyUse = Schema.Struct({ at: Schema.DateTimeUtc, from: Schema.String, status: Schema.Int });
export type KeyUse = typeof KeyUse.Type;

/** What a program did with its key on a day. */
export const KeyDay = Schema.Struct({
  day: CalendarDate,
  calls: Schema.Int,
  /** How many of them were not answered as asked, with a status of 400 or more. */
  refused: Schema.Int,
  /** How long all of them took together, in milliseconds. */
  took: Schema.Int,
});
export type KeyDay = typeof KeyDay.Type;

/** So many days are told of, today among them. */
export const toldDays = 14;

/** What is known of every key. */
export const keyView = {
  ...about,
  id: ApiKeyId,
  /** Its last four characters, by which whoever has it finds it here. */
  ending: Schema.String,
  createdAt: Schema.DateTimeUtc,
  /** From when on it does nothing any more, if it has an end. */
  expiresAt: Schema.NullOr(Schema.DateTimeUtc),
  /** Whether another key was made to take its place. */
  isReplaced: Schema.Boolean,
  /** Whether it does nothing, as whoever has made it does not get in themselves. It works again once they do. */
  isResting: Schema.Boolean,
  /** The last call that was made with it. It is known some seconds later. */
  lastUse: Schema.NullOr(KeyUse),
  /** The last 14 days, of which today is the last. */
  days: Schema.NonEmptyArray(KeyDay),
};
const AnyKey = Schema.Struct(keyView);
export type AnyKey = typeof AnyKey.Type;

/** The keys that one looks for: those that end within 30 days, or that nobody has used for as long. */
export const KeyFilter = Schema.Literals(["ending", "unused"]);
export type KeyFilter = typeof KeyFilter.Type;

/** For so long before its end a key is said to end soon, which is time to put another one in its place. */
export const soon = Duration.days(7);

/** How it stands with a key that works until then. */
export const keyStateAt = (now: DateTime.Utc, expiresAt: DateTime.Utc | null): "valid" | "expiring" | "expired" =>
  expiresAt === null || DateTime.isGreaterThan(expiresAt, DateTime.addDuration(now, soon))
    ? "valid"
    : DateTime.isGreaterThan(expiresAt, now)
      ? "expiring"
      : "expired";

/** What a program can be let do in the account of a customer. Only people decide who else gets in there. */
export const CustomerKeyPermission = ContactPermission.pick([
  "services",
  "services.change",
  "services.access",
  "domains",
  "domains.change",
  "domains.transfer",
  "billing",
  "quotes",
  "orders",
  "support",
  "projects",
  "affiliate",
  "mails",
  "profile",
]);
export type CustomerKeyPermission = typeof CustomerKeyPermission.Type;

/** What a program may at most in the account of a customer. It never may more than whoever has made the key. */
export const CustomerKeyRights = Schema.Struct({
  /** Whatever may change something sees it as well, whether or not that was said. */
  permissions: Schema.Array(CustomerKeyPermission)
    .check(Schema.isMinLength(1))
    .pipe(
      Schema.decode(
        SchemaTransformation.transform({
          decode: (permissions): ReadonlyArray<CustomerKeyPermission> => {
            const all = completed(permissions);
            return Array.filter(CustomerKeyPermission.literals, (each) => Array.contains(all, each));
          },
          encode: (permissions) => permissions,
        }),
      ),
    ),
  /** Whether it may order, pay and change what these permissions are about. Otherwise it only reads. */
  mayChange: Schema.Boolean,
});
export type CustomerKeyRights = typeof CustomerKeyRights.Type;

export const CustomerKeyInput = Schema.Struct({ ...keyInput, ...CustomerKeyRights.fields });
export type CustomerKeyInput = typeof CustomerKeyInput.Type;

export const CustomerKeyView = Schema.Struct({
  ...keyView,
  ...CustomerKeyRights.fields,
  /** Who has made it. */
  maker: Schema.Struct({ id: UserId, name: Schema.String }),
});
export type CustomerKeyView = typeof CustomerKeyView.Type;
