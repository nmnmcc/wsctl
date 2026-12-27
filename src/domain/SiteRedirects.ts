/** The addresses of a website that send browsers on to others, as the panel of its service keeps them. */
import { Array, Schema, String } from "effect";

import { expects } from "./Problem.ts";
import { type HostName, WebAddress } from "./Text.ts";

/** What stands behind the name of a website, such as `/catalogue`. One slash is all of the website. */
export const SitePath = Schema.String.check(
  Schema.isMaxLength(200),
  // A panel writes it into the rules of its web server, where other characters can mean something.
  Schema.isPattern(/^(?!.*\/\/)\/[\w.~/-]*$/, expects("site_path")),
);

/** Leads an address of a website on to another one. */
export const SiteRedirect = Schema.Struct({
  path: SitePath,
  url: WebAddress,
  /** Whether browsers and search engines are told that it is for good. */
  isPermanent: Schema.Boolean,
  /** Whether what is below the path leads on as well, with its own end added to the other address. */
  withRest: Schema.Boolean,
});
export type SiteRedirect = typeof SiteRedirect.Type;

/** Those of a website. */
export const SiteRedirects = Schema.Struct({
  redirects: Schema.Array(SiteRedirect),
  /** Whether a path can lead on without what is below it. At some panels that always goes along. */
  canBeAlone: Schema.Boolean,
});
export type SiteRedirects = typeof SiteRedirects.Type;

/** One that comes in the place of another, or one of them alone. */
export const SiteRedirectChange = Schema.Struct({
  removed: Schema.NullOr(SiteRedirect),
  added: Schema.NullOr(SiteRedirect),
});
export type SiteRedirectChange = typeof SiteRedirectChange.Type;

const slashed = (path: string): string => (String.endsWith("/")(path) ? path : `${path}/`);

const isMet = ({ path, withRest }: SiteRedirect, asked: string): boolean =>
  asked === path || (withRest && String.startsWith(slashed(path))(asked));

/** Whether a browser would come back to where it was sent on from, and never arrive. */
export const isCircle = (domain: HostName, redirect: SiteRedirect): boolean =>
  Array.contains([domain, `www.${domain}`], redirect.url.hostname) && isMet(redirect, redirect.url.pathname);

/** Where somebody comes who asks for a path, by the one of the redirects that says the most about it. */
export const leading = (redirects: ReadonlyArray<SiteRedirect>, asked: string) => {
  const [first, ...others] = Array.filter(redirects, (one) => isMet(one, asked));
  if (first === undefined) return null;
  const redirect = Array.reduce(others, first, (best, one) => (one.path.length > best.path.length ? one : best));
  const rest = String.replace(/^\//, "")(String.slice(redirect.path.length)(asked));
  const { href } = redirect.url;
  return { redirect, href: rest === "" ? href : `${slashed(href)}${rest}` };
};
