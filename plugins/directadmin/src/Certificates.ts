/**
 * Certificates that were bought, for the websites of a user of DirectAdmin. Each name that a domain has can have one
 * certificate there, which is called like the name, so that a new one takes the place of the one before.
 */
import type { Failure, Panel } from "@nmnmcc/wsctl/plugin";
import { Array, type Effect, pipe, Redacted, type Schema, String } from "effect";

/** What is changed as the user of an account. */
interface Keeping {
  readonly put: (path: string, content: Schema.Json) => Effect.Effect<void, Failure.ModuleError>;
}

const certificatesIn = (pem: string): ReadonlyArray<string> =>
  pipe(
    pem,
    String.matchAll(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g),
    Array.fromIterable,
    Array.map(([text]) => text),
  );

export const certificatesOf = (as: (account: Panel.Held) => Keeping): Panel.PanelCertificates => ({
  install: (account, { above, certificate, key }) => {
    const domain = encodeURIComponent(account.domain);
    // DirectAdmin gets certificates by itself for all names that it is not told to leave alone.
    return as(account).put(`/api/domain-tls/domains/${domain}/certs/${domain}/files?update-acme-skiplist=true`, {
      cert: certificate,
      chain: certificatesIn(above),
      key: Redacted.value(key),
    });
  },
});
