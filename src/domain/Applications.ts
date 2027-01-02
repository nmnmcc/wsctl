/**
 * Other programs of the operator, such as a forum, a status page or an app for
 * the phone, in which people sign in with their sign-in here: wsctl is a
 * provider of OpenID Connect for them. Someone allows a program once to learn
 * of them what it asks for.
 */
import { Array, Schema, String } from "effect";

import { ApplicationId, CustomerGroupId, ProductId, UserId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { expects, fitting } from "./Problem.ts";
import { SecretView } from "./Secrets.ts";
import { Email, Line, WebAddress } from "./Text.ts";

const ownMachine = ["localhost", "127.0.0.1", "[::1]"];

/** How an app has the phone or the computer open it: a scheme that begins with a domain of its maker, backwards. */
const schemeOfApp = /^[a-z][\da-z+-]*(\.[\da-z+-]+)+:$/;

/**
 * Where people are sent back to a program, with a code that signs them in
 * there. Nobody may read it on the way, unless it stays on the computer of the
 * browser, and nothing comes after a #, where a script of the page reads it.
 * An app can also have an address of its own, such as `com.example.app:/back`.
 */
export const ReturnAddress = Schema.String.check(
  Schema.isMaxLength(2000),
  Schema.makeFilter((text) => {
    const url = URL.parse(text);
    return (
      url !== null &&
      !String.includes("#")(text) &&
      url.username === "" &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" && Array.contains(ownMachine, url.hostname)) ||
        schemeOfApp.test(url.protocol))
    );
  }, expects("return_address")),
);

/** What a program may have of someone. */
export const Scope = Schema.Literals([
  /** Who they are. */
  "openid",
  /** Their name and language. */
  "profile",
  "email",
  /** In which of the groups they are that the operator has named for it. */
  "groups",
  /** To go on learning of them while they are not there. */
  "offline_access",
]);
export type Scope = typeof Scope.Type;

/** A group that a program learns of, by the name that it has there, and who is in it. */
export const GroupTold = Schema.Struct({
  name: Line,
  /** Whoever has one of these products, and it is running. */
  products: Schema.Array(ProductId).check(Schema.isMaxLength(200)),
  /** Whoever belongs to an account in one of these groups. */
  customerGroups: Schema.Array(CustomerGroupId).check(Schema.isMaxLength(200)),
}).check(
  fitting(
    "products",
    "some_member",
    ({ customerGroups, products }) =>
      Array.isReadonlyArrayNonEmpty(products) || Array.isReadonlyArrayNonEmpty(customerGroups),
  ),
);
export type GroupTold = typeof GroupTold.Type;

export const ApplicationInput = Schema.Struct({
  name: Line,
  /** Where people find the program. */
  address: WebAddress,
  returnAddresses: Schema.Array(ReturnAddress).check(Schema.isMinLength(1), Schema.isMaxLength(10)),
  /** Where people may go on after the program has had them sign out here as well. */
  signOutAddresses: Schema.Array(ReturnAddress).check(Schema.isMaxLength(10)),
  /**
   * Where wsctl tells the program that somebody has signed out here, or was signed out, so that it signs them out as well
   * (OpenID Connect Back-Channel Logout 1.0). It begins with `https://`, or with `http://` in a network that whoever runs wsctl
   * has opened. Nothing if it is not told.
   */
  noticeAddress: Schema.NullOr(WebAddress),
  /**
   * Whether it runs where nobody else can read a secret, such as on a server. One that runs in a browser, on a phone or on
   * a computer cannot keep any, and shows with PKCE that it is itself.
   */
  keepsSecret: Schema.Boolean,
  /** The groups that it learns of if it asks for them. */
  groups: Schema.Array(GroupTold).check(Schema.isMaxLength(50)),
});
export type ApplicationInput = typeof ApplicationInput.Type;

export const ApplicationView = Schema.Struct({
  ...ApplicationInput.fields,
  id: ApplicationId,
  createdAt: Schema.DateTimeUtc,
  /** How many people have allowed it to know who they are. */
  people: Schema.Int,
});
export type ApplicationView = typeof ApplicationView.Type;

/** What can go wrong when a program sends somebody here, and when it changes its code. */
export const SignInFailure = Schema.Literals([
  /** The return address is not one of its own. This happens before anybody sees a page of the program again. */
  "address",
  /** It asked for something that wsctl does not know, or did not ask for who somebody is. */
  "request",
  "secret",
  /** The code was over, or shown with other details than it was asked for with. */
  "code",
  /** A code or a token was shown a second time, so that somebody else may have it. All of that sign-in has ended. */
  "again",
]);
export type SignInFailure = typeof SignInFailure.Type;

/** How it ended that a program sent somebody here. To say no is nobody's failure. */
export const SignInEnd = Schema.Literals(["done", "denied", ...SignInFailure.literals]);
export type SignInEnd = typeof SignInEnd.Type;

/** What is told of the sign-ins at a program in the last days, and whom it knows. */
export const SignInsThere = Schema.Struct({
  /** How often people signed in there today, and how often that failed. */
  today: Schema.Struct({ done: Schema.Int, failed: Schema.Int }),
  /** What went wrong in the last 30 days, the most frequent first. */
  failures: Schema.Array(Schema.Struct({ why: SignInFailure, count: Schema.Int, lastAt: Schema.DateTimeUtc })),
  /** Who signed in there last, for those who may see customers. */
  lately: Schema.NullOr(Schema.Array(Schema.Struct({ id: UserId, name: Schema.String, at: Schema.DateTimeUtc }))),
  /** The secrets that it can show, the present one first. */
  secrets: Schema.Array(SecretView),
});
export type SignInsThere = typeof SignInsThere.Type;

/** With what a program shows that it is itself. The secret is seen once. */
export const ApplicationSecret = Schema.Struct({ clientId: ApplicationId, secret: Schema.Redacted(Schema.String) });
export type ApplicationSecret = typeof ApplicationSecret.Type;

/** The same for one that has just been set up, which has no secret if it could not keep any. */
export const AddedApplication = Schema.Struct({
  clientId: ApplicationId,
  secret: Schema.NullOr(Schema.Redacted(Schema.String)),
});
export type AddedApplication = typeof AddedApplication.Type;

/** A program that someone has allowed to know of them. */
export const AllowedApplication = Schema.Struct({
  id: ApplicationId,
  name: Line,
  address: WebAddress,
  scopes: Schema.Array(Scope),
  allowedAt: Schema.DateTimeUtc,
  lastUsedAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type AllowedApplication = typeof AllowedApplication.Type;

/** What a program asked for, sealed by wsctl, while someone decides. */
export const Question = Schema.Struct({ request: Schema.String.check(Schema.isMaxLength(4000)) });
export type Question = typeof Question.Type;

/** What a program learns of someone, under the names that the standard gives it. */
export const Claims = Schema.Struct({
  /** Who they are, by an ID that stays the same whatever else changes. */
  sub: Schema.String,
  name: Schema.optionalKey(Schema.String),
  /** The language that they read. */
  locale: Schema.optionalKey(Language),
  email: Schema.optionalKey(Email),
  /** Whether they have shown that the address is theirs. */
  email_verified: Schema.optionalKey(Schema.Boolean),
  /** Those of the groups of the application in which they are. */
  groups: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type Claims = typeof Claims.Type;

/** What someone is asked before a program learns of them: which one it is, and what is sent to it. */
export const ConsentView = Schema.Struct({
  name: Line,
  address: WebAddress,
  claims: Claims,
  /** Whether it goes on learning of them while they are not there, until they withdraw it. */
  isLasting: Schema.Boolean,
  /** Whether they have allowed all of it, so that nobody has to be asked. */
  isAllowed: Schema.Boolean,
  /** Whether they have shown who they are, and lately enough for the application. If not, they sign in again first. */
  isShown: Schema.Boolean,
});
export type ConsentView = typeof ConsentView.Type;

/** The program that has sent somebody here to sign in. */
export const SignInAsked = Schema.Struct({ name: Line, address: WebAddress });
export type SignInAsked = typeof SignInAsked.Type;

/** What a program wants that has sent somebody here to sign out. */
export const SignOutAsked = Schema.Struct({
  /** Nothing if it does not say which one it is. */
  application: Schema.NullOr(Schema.Struct({ name: Line, address: WebAddress })),
  /** Where the browser goes on, if that is one of the addresses that the operator has registered for it. */
  url: Schema.NullOr(Schema.String),
  /** Whom the program knows to be signed in there, if it can show that. They need not be asked again. */
  userId: Schema.NullOr(UserId),
});
export type SignOutAsked = typeof SignOutAsked.Type;

/** Why somebody who comes from a program cannot go on: it is not set up here, or names an address that is not its own. */
export const Obstacle = Schema.Literals(["application", "address"]);
export type Obstacle = typeof Obstacle.Type;

/** Where the browser goes on: back to the program. */
export const Onward = Schema.Struct({ url: Schema.String });
