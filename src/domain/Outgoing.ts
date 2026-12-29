/** Where wsctl asks by itself, as long as the operator lets it. */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";

/** For newer releases of wsctl. */
export const releases = "https://api.github.com";
/** For newer versions of plugins that come from npm. */
export const plugins = "https://registry.npmjs.org";
/** For the exchange rates of the day. */
export const exchangeRates = "https://www.ecb.europa.eu";
/** For the list by which the registries of the internet say to which country a network belongs. */
export const registries = "https://ftp.ripe.net";
/** For passwords that have leaked. */
export const leakedPasswords = "https://api.pwnedpasswords.com";

const askedAt = Schema.NullOr(Schema.DateTimeUtc);

/** What is asked of others without anybody waiting for it, and when that was last. Nothing if it is not known. */
export const OutgoingRequests = Schema.Struct({
  /** The servers that are looked at every minute. */
  servers: Schema.Struct({ names: Schema.Array(Schema.String), askedAt }),
  /** The names of domains and services whose DNS and certificate are looked at once a day. */
  domains: Schema.Struct({ names: Schema.Int, askedAt }),
  /** Newer releases of wsctl, as the process knows that answers. */
  releases: Schema.Struct({ askedAt }),
  /** Newer versions of the plugins that come from npm. */
  plugins: Schema.Struct({ names: Schema.Array(Schema.String), askedAt }),
  /** The day whose rates of the European Central Bank are there. */
  rates: Schema.Struct({ publishedOn: Schema.NullOr(CalendarDate) }),
  /** The list of the registries that is there. */
  countries: Schema.Struct({ askedAt }),
});
export type OutgoingRequests = typeof OutgoingRequests.Type;
