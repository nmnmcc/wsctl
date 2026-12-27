/** Notices that a browser shows although no page is open (Web Push, RFC 8030, 8291 and 8292). */
import { Schema, String } from "effect";

import { expects } from "./Problem.ts";

/** A key of a browser, of which the length is known. */
const Key = (length: number) =>
  Schema.Uint8ArrayFromBase64Url.check(Schema.makeFilter((bytes) => bytes.length === length, expects("browser_key")));

/** Where a browser takes notices, and with what they are encrypted, so that nobody on the way reads them. */
export const PushAddress = Schema.Struct({
  /** An address at the maker of the browser that nobody else knows. */
  endpoint: Schema.String.check(
    Schema.isMaxLength(2000),
    Schema.makeFilter((text) => String.startsWith("https://")(text) && URL.canParse(text), expects("secure_address")),
  ),
  /** The public key of the browser, a point on the curve P-256. */
  publicKey: Key(65),
  /** What only the browser and wsctl know. */
  secret: Key(16),
});
export type PushAddress = typeof PushAddress.Type;

/** Whether a browser shows notices about the network to the owner of the account who sits in front of it. */
export const BrowserChoice = Schema.Struct({ ...PushAddress.fields, isReader: Schema.Boolean });
export type BrowserChoice = typeof BrowserChoice.Type;

/** With what a browser agrees to notices from here: a public key on the curve P-256. No others can send it any then. */
export const PushKey = Schema.Struct({ key: Schema.Uint8ArrayFromBase64Url });
export type PushKey = typeof PushKey.Type;

/** What a browser shows. */
export const PushNotice = Schema.Struct({
  title: Schema.String,
  body: Schema.String,
  /** A later one about the same comes in its place. */
  tag: Schema.String,
  icon: Schema.optionalKey(Schema.String),
  /** The page to which it leads. */
  data: Schema.String,
});
export type PushNotice = typeof PushNotice.Type;

/** What runs in the browser when a notice arrives. It has nothing to do with the pages, which are not below its path. */
export const pushScript = "/push/worker.js";
