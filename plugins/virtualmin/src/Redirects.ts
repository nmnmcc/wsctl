/**
 * Where the addresses of a virtual server of Virtualmin lead on to. One of the
 * whole website leaves out what Let's Encrypt asks for there, as certificates
 * would end otherwise. Virtualmin keeps such a one under a pattern.
 */
import { Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Equal, Option, Schema, String } from "effect";

import { type Entry, type Programs, valueOf } from "./Mail.ts";

const everything = "^/(?!\\.well-known)";
/** How Virtualmin wrote it earlier. */
const earlier = ["^/(?!.well-known)", "^(?!/.well-known)"];
/** What the pattern found behind it. */
const found = "/$1";

const read = Schema.decodeOption(Panel.SiteRedirect);

/** One that can be made here, and none of those to a directory, for a single host, or with a pattern of their own. */
const redirectIn = (entry: Entry): Option.Option<Panel.SiteRedirect> => {
  const { name: path } = entry;
  const below = valueOf(entry, "sub-path_handling");
  const code = valueOf(entry, "code") ?? "302";
  const url = valueOf(entry, "destination") ?? "";
  if (
    valueOf(entry, "type") !== "Redirect" ||
    valueOf(entry, "limit_to_hostname") !== undefined ||
    !Array.contains(["301", "302"], code)
  ) {
    return Option.none();
  }
  const isPermanent = code === "301";
  if (below !== "Ignore sub-paths") {
    return read({ path, url, isPermanent, withRest: below === "Keep sub-paths" });
  }
  return Array.contains([everything, ...earlier], path) && String.endsWith(found)(url)
    ? read({ path: "/", url: String.slice(0, -found.length)(url), isPermanent, withRest: true })
    : Option.none();
};

/** The name under which Virtualmin keeps one, and what else it is told of it. */
const writtenOf = ({ path, url, withRest }: Panel.SiteRedirect) => {
  if (!withRest) return { path, redirect: url.href, exact: "" };
  if (path !== "/") return { path, redirect: url.href };
  return { path: everything, redirect: `${String.replace(/\/$/, "")(url.href)}${found}`, regexp: "" };
};

export const redirectsOf = (
  { listed, run }: Programs,
  /** Fails for a server that is not the account's. */
  existing: (account: Panel.Held) => Effect.Effect<unknown, Failure.ModuleError>,
): Panel.PanelRedirects => {
  const allOf = Effect.fnUntraced(function* (account: Panel.Mailed) {
    yield* existing(account);
    return yield* listed("list-redirects", { domain: account.domain });
  });
  return {
    all: (account) => Effect.map(allOf(account), (all) => Array.getSomes(Array.map(all, redirectIn))),
    canBeAlone: true,
    add: Effect.fn("Virtualmin.addRedirect")(function* (account, redirect) {
      const written = writtenOf(redirect);
      const isTaken = Array.some(yield* allOf(account), ({ name }) => name === written.path);
      // Virtualmin takes a second one of the same path, which then leads nowhere.
      yield* isTaken
        ? Failure.refused("Virtualmin has another redirect of this path.")
        : run("create-redirect", {
            domain: account.domain,
            ...written,
            code: redirect.isPermanent ? "301" : "302",
          });
    }),
    remove: Effect.fn("Virtualmin.removeRedirect")(function* (account, redirect) {
      const kept = Array.findFirst(yield* allOf(account), (entry) =>
        Equal.equals(redirectIn(entry), Option.some(redirect)),
      );
      yield* Option.match(kept, {
        onNone: () => Failure.refused("Virtualmin has no such redirect."),
        onSome: ({ name }) => run("delete-redirect", { domain: account.domain, path: name }),
      });
    }),
  };
};
