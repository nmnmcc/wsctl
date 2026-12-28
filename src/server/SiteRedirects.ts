/** Where the addresses of a website lead on to, which its panel keeps. Customers change that without going there. */
import { Array, Effect, Equal, Predicate } from "effect";

import { NotFound } from "#domain/Errors";
import { isCircle, type SiteRedirectChange, type SiteRedirects } from "#domain/SiteRedirects";

import { refuse } from "./Ledger.ts";
import { logged } from "./Modules.ts";
import { auditAccount, operation, withAccount } from "./Operation.ts";
import { about, type Errand, heldOf, running, type Subject } from "./Provisioning.ts";
import * as Services from "./Services.ts";

/** The redirects of a running service at its panel, if that has any to tell of. */
const redirectsOf = Effect.fnUntraced(function* (subject: Subject, errand: Errand) {
  const { module, panel, serverId, service } = yield* running(subject, errand);
  const { domain } = service;
  const { redirects } = panel;
  if (redirects === undefined || Predicate.isNull(domain)) return null;
  const concern = about(subject.customerId, subject.id, serverId);
  return {
    domain,
    held: { ...heldOf(service), domain },
    keeping: (action: string, request: string) => logged(module, action, request, concern),
    redirects,
    service,
  };
});

/** Those of a website, or nothing if its panel keeps none that could be changed here. */
export const view = Effect.fn("SiteRedirects.view")(function* (subject: Subject) {
  const found = yield* redirectsOf(subject, "look");
  if (found === null) return null;
  const { held, keeping, redirects } = found;
  const all = yield* redirects.all(held).pipe(keeping("redirects", held.username));
  return { redirects: all, canBeAlone: redirects.canBeAlone } satisfies SiteRedirects;
});

/** Puts one in the place of another. Only what the panel lists for this very account is changed. */
export const change = Effect.fn("SiteRedirects.change")(function* (
  subject: Subject,
  { added, removed }: SiteRedirectChange,
) {
  const found = yield* redirectsOf(subject, "change");
  if (found === null) return yield* refuse("module_unavailable");
  const { domain, held, keeping, redirects, service } = found;
  if (added !== null && !added.withRest && !redirects.canBeAlone) return yield* refuse("module_unavailable");
  if (added !== null && isCircle(domain, added)) return yield* refuse("redirect_in_circle");
  const all = yield* redirects.all(held).pipe(keeping("redirects", held.username));
  if (removed !== null && !Array.some(all, (one) => Equal.equals(one, removed))) return yield* new NotFound();
  const others = Array.filter(all, (one) => !Equal.equals(one, removed));
  if (added !== null && Array.some(others, ({ path }) => path === added.path)) return yield* refuse("redirect_exists");
  // Two for one path would stand in each other's way, so the old one goes first, and comes back if the new one is refused.
  if (removed !== null) yield* redirects.remove(held, removed).pipe(keeping("removeRedirect", removed.path));
  if (added !== null) {
    yield* redirects.add(held, added).pipe(
      keeping("addRedirect", added.path),
      Effect.tapError(() =>
        removed === null
          ? Effect.void
          : Effect.ignore(redirects.add(held, removed).pipe(keeping("addRedirect", removed.path))),
      ),
    );
  }
  return yield* operation(
    withAccount(subject.customerId)(
      Effect.flatMap(Services.reference(service), (reference) =>
        auditAccount({ _tag: "SiteRedirectsChanged", ...reference }),
      ),
    ),
  );
});
