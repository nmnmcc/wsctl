/** The own websites of the operator, whose pages may ask the store, or sell by themselves. */
import { Array, Schema } from "effect";

import { expects, fitting } from "./Problem.ts";
import { WebAddress } from "./Text.ts";

/** Whether nobody between can read what is sent there. What stays on one computer meets nobody. */
const isPrivate = ({ hostname, protocol }: URL): boolean => protocol === "https:" || hostname === "localhost";

export const OwnWebsite = Schema.Struct({
  /** Its address. All pages of its host may ask what is on sale and what it costs. */
  url: WebAddress,
  /** Whether customers can sign in, order and pay on its pages as well. It has to be encrypted for that. */
  sells: Schema.Boolean,
}).check(fitting("url", "secure_address", ({ sells, url }) => !sells || isPrivate(url)));
export type OwnWebsite = typeof OwnWebsite.Type;

/** The own websites, each host once, so that nothing says two things of one. */
export const OwnWebsites = Schema.Array(OwnWebsite).check(
  Schema.isMaxLength(10),
  Schema.makeFilter(
    (websites) => new Set(Array.map(websites, ({ url }) => url.origin)).size === websites.length,
    expects("unique"),
  ),
);

/** Whether customers can sign in, order and pay on the pages of a host. */
export const sellsAt = (websites: ReadonlyArray<OwnWebsite>, origin: string): boolean =>
  Array.some(websites, ({ sells, url }) => sells && url.origin === origin);

/**
 * What a page of a website that sells gets in the headers of an answer, and sends back in those of its next calls, as
 * browsers keep no cookies for one site on the pages of another: the session, how far a sign-in has come, and who has signed
 * in with this browser before. An empty one is to be forgotten.
 */
export const keptHeaders = { session: "wsctl-session", signIn: "wsctl-sign-in", known: "wsctl-known" } as const;

export const WebsiteView = Schema.Struct({
  /** Its address, as the rule has it. */
  url: Schema.String,
  /** Whether its pages get answers. One that waits in the draft gets none yet. */
  isAllowed: Schema.Boolean,
  /** Whether customers can sign in, order and pay on it, or could once it is published. */
  sells: Schema.Boolean,
  /** How often its pages asked the store in the last 30 days. */
  hits: Schema.Int,
  lastAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type WebsiteView = typeof WebsiteView.Type;
