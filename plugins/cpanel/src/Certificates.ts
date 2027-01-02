/**
 * Certificates that were bought, for the websites of an account at cPanel, as its user installs them. cPanel keeps every
 * certificate and every key that it was ever given. So that those of wsctl do not pile up, both get a name by which they
 * are found again, and are deleted once the next ones are at work.
 */
import { Failure, Http, type Panel } from "@nmnmcc/wsctl/plugin";
import { Array, DateTime, Effect, Option, Redacted, Schema, String } from "effect";

import { telling } from "./Reading.ts";

/** What cPanel calls the certificate and the key that it was given. */
const Installed = telling(Schema.Struct({ cert_id: Schema.NonEmptyString, key_id: Schema.NonEmptyString }));

const Certificates = telling(
  Schema.Array(
    Schema.Struct({
      id: Schema.String,
      friendly_name: Schema.String,
      /** Not 0 if a website shows it. WHM writes numbers with or without quotes. */
      domain_is_configured: Schema.Union([Schema.Int, Schema.FiniteFromString]),
    }),
  ),
);

/** What cPanel refuses while it tidies up is no reason to say that a certificate is not at work. */
const tidily = <A>(effect: Effect.Effect<A, Failure.ModuleError>) =>
  Effect.catchIf(Effect.asVoid(effect), Failure.isRefusal, () => Effect.void);

export const certificatesOf = (
  /** Has cPanel do something with the certificates of an account. */
  change: (
    username: string,
    name: string,
    parameters: Readonly<Record<string, string | undefined>>,
  ) => Effect.Effect<Http.Answer, Failure.ModuleError>,
): Panel.PanelCertificates => {
  /** Names the certificate that is at work now, and deletes those of wsctl that were before it. */
  const tidy = Effect.fn("CPanel.tidyCertificates")(function* (
    { domain, username }: Panel.Mailed,
    { cert_id: certificate, key_id: key }: (typeof Installed.Type)["data"]["uapi"]["data"],
  ) {
    const { data } = yield* Effect.flatMap(change(username, "list_certs", {}), Http.json(Certificates));
    const all = data.uapi.data;
    const ours = `wsctl ${domain} `;
    const isOurs = String.startsWith(ours);

    // The customer may have another website show one of them, which then stays.
    const stale = Array.filter(
      all,
      ({ domain_is_configured, friendly_name, id }) =>
        isOurs(friendly_name) && id !== certificate && domain_is_configured === 0,
    );
    yield* Effect.forEach(
      stale,
      Effect.fnUntraced(function* ({ friendly_name }) {
        yield* tidily(change(username, "delete_key", { friendly_name }));
        yield* tidily(change(username, "delete_cert", { friendly_name }));
      }),
      { discard: true },
    );

    const fresh = Array.findFirst(all, ({ friendly_name, id }) => id === certificate && !isOurs(friendly_name));
    if (Option.isNone(fresh)) return;
    // The time tells it from one that had to stay. The key is first, so that a certificate with a name has a key with the same.
    const name = `${ours}${DateTime.formatIso(yield* DateTime.now)}`;
    yield* change(username, "set_key_friendly_name", { id: key, new_friendly_name: name });
    yield* change(username, "set_cert_friendly_name", {
      friendly_name: fresh.value.friendly_name,
      new_friendly_name: name,
    });
  });

  return {
    install: Effect.fn("CPanel.installCertificate")(function* (account, { above, certificate, key }) {
      const { data } = yield* change(account.username, "install_ssl", {
        domain: account.domain,
        cert: certificate,
        key: Redacted.value(key),
        cabundle: String.isEmpty(above) ? undefined : above,
      }).pipe(Effect.flatMap(Http.json(Installed)));
      yield* tidily(tidy(account, data.uapi.data));
    }),
  };
};
