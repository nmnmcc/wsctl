/**
 * Where the addresses of a website at DirectAdmin lead on to. DirectAdmin
 * writes them into the rules of the web server, by which all that is below an
 * address goes along.
 */
import { Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Option, Record, Schema } from "effect";

import { type Acting, Named } from "./Mail.ts";

const command = "CMD_API_REDIRECT";

/** What it tells of one: where it leads, and with which status. */
const Kept = Schema.fromURLSearchParams(Schema.Struct({ to: Schema.String, type: Schema.String }));
const read = Schema.decodeOption(Kept);
const redirectIn = Schema.decodeOption(Panel.SiteRedirect);

export const redirectsOf = (as: (account: Panel.Held) => Acting): Panel.PanelRedirects => ({
  all: (account) =>
    Effect.map(as(account).read(command, { domain: account.domain, apitype: "yes" }, Named), (all) =>
      Array.getSomes(
        Array.map(Record.toEntries(all), ([path, text]) =>
          Option.flatMap(read(new URLSearchParams(text)), ({ to, type }) =>
            // One that says "replaced" is neither for good nor for now.
            type === "303" ? Option.none() : redirectIn({ path, url: to, isPermanent: type === "301", withRest: true }),
          ),
        ),
      ),
    ),
  canBeAlone: false,
  add: (account, { isPermanent, path, url }) =>
    as(account).run(command, {
      domain: account.domain,
      action: "add",
      from: path,
      to: url.href,
      type: isPermanent ? "301" : "302",
    }),
  remove: (account, { path }) => as(account).run(command, { domain: account.domain, action: "delete", select0: path }),
});
