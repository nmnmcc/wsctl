/**
 * Certificates that were bought, for the website of a subscription at Plesk. A certificate has a name among those of the
 * subscription, and the website is told the name of the one that it shows. So there is one of wsctl for each website,
 * and the next one is put into its place.
 */
import { Xml as Elements, type Failure, type Panel } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, Redacted } from "effect";

import type { Asking } from "./Mail.ts";
import { textsAt, within } from "./Reading.ts";

const { element } = Elements;

const property = (name: string, value: string) => element("property", element("name", name), element("value", value));

export const certificatesOf = (
  { one, read }: Asking,
  siteOf: (account: Panel.Mailed) => Effect.Effect<string, Failure.ModuleError>,
): Panel.PanelCertificates => ({
  install: Effect.fn("Plesk.installCertificate")(function* (account, { above, certificate, key }) {
    const { domain } = account;
    const site = yield* siteOf(account);
    const name = `wsctl ${domain}`;
    const pool = yield* read("certificate", element("get-pool", element("filter", element("domain-name", domain))));
    const isThere = Array.some(
      Array.flatMap(pool, (result) => within(result, "certificates", "certificate")),
      (kept) => textsAt(kept)["name"] === name,
    );
    yield* one(
      "certificate",
      element(
        isThere ? "update" : "install",
        element("name", name),
        element("site", domain),
        element(
          "content",
          // Plesk wants to be told the request too, but takes it if there is none.
          element("csr"),
          element("pvt", Redacted.value(key)),
          element("cert", certificate),
          element("ca", above),
        ),
      ),
    );
    yield* one(
      "site",
      element(
        "set",
        element("filter", element("id", site)),
        element(
          "values",
          element("hosting", element("vrt_hst", property("ssl", "true"), property("certificate_name", name))),
        ),
      ),
    );
  }),
});
