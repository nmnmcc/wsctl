/**
 * Certificates that were bought, for the websites of a user of DirectAdmin. Each name that a domain has can have one
 * certificate there, which is called like the name, so that a new one takes the place of the one before.
 */
import { Failure, Http, type Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, pipe, Redacted, Schema, String } from "effect";
import { HttpClientRequest } from "effect/http";

/** What is asked for as the user of an account. */
interface Asking {
  readonly askNewer: (request: HttpClientRequest.HttpClientRequest) => Effect.Effect<Http.Answer, Failure.ModuleError>;
}

/** Whether DirectAdmin gets certificates for a domain by itself. */
const Automatic = Schema.Struct({ enabled: Schema.Boolean });

const certificatesIn = (pem: string): ReadonlyArray<string> =>
  pipe(
    pem,
    String.matchAll(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g),
    Array.fromIterable,
    Array.map(([text]) => text),
  );

/** DirectAdmin gets certificates for all names that it is not told to leave alone. Each change here tells it so, or takes that back. */
const telling = HttpClientRequest.setUrlParam("update-acme-skiplist", "true");

const pathOf = ({ domain }: Panel.Mailed) => `/api/domain-tls/domains/${encodeURIComponent(domain)}`;
const certificateOf = (account: Panel.Mailed) => `${pathOf(account)}/certs/${encodeURIComponent(account.domain)}`;

export const certificatesOf = (as: (account: Panel.Held) => Asking): Panel.PanelCertificates => ({
  // The answer has the key in it, and is not read.
  install: (account, { above, certificate, key }) =>
    HttpClientRequest.put(`${certificateOf(account)}/files`).pipe(
      telling,
      HttpClientRequest.bodyJsonUnsafe({
        cert: certificate,
        chain: certificatesIn(above),
        key: Redacted.value(key),
      }),
      as(account).askNewer,
      Effect.asVoid,
    ),
  release: Effect.fn("DirectAdmin.releaseCertificate")(function* (account) {
    const { askNewer } = as(account);
    const { enabled } = yield* Effect.flatMap(
      askNewer(HttpClientRequest.get(`${pathOf(account)}/acme-config`)),
      Http.json(Automatic),
    );
    // Where no other one comes, the website keeps the one that it has.
    if (!enabled) return;
    yield* askNewer(telling(HttpClientRequest.delete(certificateOf(account))));
    // If it does not begin at once, as it did so a moment ago, it still does by itself later.
    yield* askNewer(
      HttpClientRequest.post(`${pathOf(account)}/provision-certs`).pipe(
        HttpClientRequest.setUrlParam("nonblock", "true"),
      ),
    ).pipe(Effect.catchIf(Failure.isRefusal, () => Effect.void));
  }),
});
