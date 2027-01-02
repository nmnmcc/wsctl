/**
 * Licenses for the software of the operator. A product makes a key for each of its services. The program of the customer
 * asks wsctl with that key whether it may run, says where it does, and gets an answer that wsctl has signed. It can trust
 * that answer for some days without asking again, so that nothing stops when wsctl or the network is away.
 */
import { pipe, Schema, String } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { LicenseUseId, ProductId } from "./Ids.ts";
import { expects } from "./Problem.ts";
import { Code, OptionalLine } from "./Text.ts";

/** A key as the customer fills it into the program. Those of another system keep their looks. */
export const LicenseKey = Code.check(
  Schema.isPattern(/^[A-Za-z\d](?:[A-Za-z\d_-]{6,98})[A-Za-z\d]$/, expects("license_key")),
).pipe(Schema.brand("LicenseKey"));
export type LicenseKey = typeof LicenseKey.Type;

/** By what a license knows the place where its program runs. */
export const LicenseMark = Schema.Literals(["domain", "address", "directory"]);
export type LicenseMark = typeof LicenseMark.Type;

/** What a product says of the licenses that it makes. */
export const LicenseTerms = Schema.Struct({
  /** What every key begins with, such as `SHOP`. It can be left blank. */
  prefix: Code.check(Schema.isPattern(/^[A-Z\d]{0,12}$/, expects("license_prefix"))),
  /**
   * The first use ties a license to its place by all of these. At another one the program hears that it runs elsewhere.
   * Without any, it may run anywhere, and as often as the customer likes.
   */
  binds: Schema.UniqueArray(LicenseMark),
  /** How often a year customers can move a license to another place by themselves. Without a number, as often as they want. */
  moves: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1000 }))),
  /** For how many days a program can trust an answer without asking again. */
  trustedDays: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 90 })),
});
export type LicenseTerms = typeof LicenseTerms.Type;

/** What a product says of its licenses until somebody says something else. */
export const usualLicense: LicenseTerms = { prefix: "", binds: ["domain"], moves: 3, trustedDays: 7 };

/** What a program is allowed. */
export const LicenseState = Schema.Literals(["active", "suspended", "ended", "elsewhere", "unknown"]);
export type LicenseState = typeof LicenseState.Type;

/** The name of a website as its license knows it. A port and `www.` say nothing about where that is. */
export const placeName: (domain: string) => string = (domain) =>
  pipe(
    domain,
    String.trim,
    String.toLowerCase,
    String.replace(/^(?:[a-z]+:\/\/)?([^/:]*).*$/u, "$1"),
    String.replace(/^www\.(?=.*\.)/u, ""),
    String.replace(/\.$/u, ""),
  );

/** What a program says when it asks. */
export const LicenseQuestion = Schema.Struct({
  /** In capitals or not, and the answer repeats it as it was sent. */
  key: Code.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  /** The name of the website that the program is, such as `shop.example`. Blank for one that is none. */
  domain: OptionalLine.check(Schema.isMaxLength(300)),
  /** The folder in which it is. It can be left blank. */
  directory: OptionalLine,
  /** Its own version, which staff see. It can be left blank. */
  version: OptionalLine.check(Schema.isMaxLength(50)),
  /** At least eight random characters. The answer has them too, so that nobody gives the program an old one. */
  nonce: Schema.String.check(Schema.isMinLength(8), Schema.isMaxLength(128)),
});
export type LicenseQuestion = typeof LicenseQuestion.Type;

/** What the program reads in an answer, once it has checked who has signed it. */
export const LicenseAnswer = Schema.Struct({
  /** The address of the installation that has answered. */
  iss: Schema.String,
  /** When it did, in seconds since 1970. */
  iat: Schema.Int,
  /** Until when the program can trust the answer, in seconds since 1970. It has to ask again before. */
  exp: Schema.Int,
  nonce: Schema.String,
  /** The key that was asked about. */
  key: Schema.String,
  /**
   * The website and the folder that were asked about, as the program has said them. It compares both with where it is, as an
   * answer about another place says nothing of this one, whoever has kept it or passed it on.
   */
  domain: Schema.String,
  directory: Schema.String,
  /**
   * Whether the program may run. With `active` it may. Otherwise the service is suspended or has ended, the license belongs
   * to another place, or there is no such key.
   */
  state: LicenseState,
  /** What the license is for, which the program compares with what it is itself. Nothing if there is no such key. */
  product: Schema.NullOr(Schema.Struct({ id: ProductId, name: Schema.String })),
  /** The name of the customer. Blank if there is no such key. */
  customer: Schema.String,
  /** The day on which it is paid for next. Nothing if it is paid for good. */
  paidUntil: Schema.NullOr(CalendarDate),
  /** How many of the product the customer has, such as seats. */
  quantity: Schema.Int,
  /** The options of the service and what its add-ons set, by the names that the product gives them for programs. */
  features: Schema.Record(Schema.String, Schema.String),
  /** The add-ons of the service that run. */
  addons: Schema.Array(Schema.Struct({ id: ProductId, name: Schema.String, quantity: Schema.Int })),
});
export type LicenseAnswer = typeof LicenseAnswer.Type;

/** The answer as a JSON Web Token, signed with `EdDSA`. */
export const SignedAnswer = Schema.Struct({ token: Schema.String });
export type SignedAnswer = typeof SignedAnswer.Type;

/** Where a program runs. What it does not tell is blank. */
export const LicensePlace = Schema.Struct({ domain: Schema.String, address: Schema.String, directory: Schema.String });
export type LicensePlace = typeof LicensePlace.Type;

/**
 * A license as its customer sees it. Whoever has the key has the license, as a program shows nothing else: so it is for
 * those who get into the service, like its password.
 */
export const License = Schema.Struct({
  key: LicenseKey,
  /** By what its place is known. Without any, it may run anywhere. */
  binds: Schema.Array(LicenseMark),
  /** Where it runs. Nothing before its first use, and after it was released. */
  place: Schema.NullOr(Schema.Struct({ ...LicensePlace.fields, since: Schema.DateTimeUtc })),
  /** When its program has asked the last time, from wherever that was. */
  usedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** How often its customer can release it now. Nothing if that is as often as they want. */
  movesLeft: Schema.NullOr(Schema.Int),
});
export type License = typeof License.Type;

/** What a program has asked from one place on one day, and what it was told. */
export const LicenseUse = Schema.Struct({
  id: LicenseUseId,
  day: CalendarDate,
  ...LicensePlace.fields,
  version: Schema.String,
  answer: LicenseState,
  count: Schema.Int,
  lastAt: Schema.DateTimeUtc,
});
export type LicenseUse = typeof LicenseUse.Type;

/** A license as staff see it. */
export const StaffLicense = Schema.Struct({
  ...License.fields,
  /** Nothing for whoever may not see passwords (`services.passwords`). */
  key: Schema.NullOr(LicenseKey),
  /** The latest uses, the last one first. */
  uses: Schema.Array(LicenseUse),
});
export type StaffLicense = typeof StaffLicense.Type;

/** What takes the place of a key. */
export const NewLicenseKey = Schema.Struct({
  /** Such as one that the customer has had in another system. Without any, wsctl makes a new one. */
  key: Schema.NullOr(LicenseKey),
});
export type NewLicenseKey = typeof NewLicenseKey.Type;

/** What whoever writes the program builds into it. */
export const Licensing = Schema.Struct({
  /** Where the program asks. */
  url: Schema.String,
  /** The public half of the Ed25519 key that signs every answer, as Base64 for addresses. It stays the same. */
  publicKey: Schema.String,
});
export type Licensing = typeof Licensing.Type;
