import { assert, layer } from "@effect/vitest";
import type { Panel } from "@nmnmcc/wsctl/plugin";
import { database, Panels } from "@nmnmcc/wsctl/plugin/testing";
import { Array, Effect } from "effect";

import { directadmin } from "../src/DirectAdmin.ts";

const { account, play, server } = Panels;
const { domain } = account;

const redirect = (path: string, url: string, isPermanent: boolean): Panel.SiteRedirect => ({
  path,
  url: new URL(url),
  isPermanent,
  withRest: true,
});

layer(database())("The redirects at DirectAdmin", (it) => {
  it.effect("are those of the user of the account, and all that is below a path goes along", () =>
    Effect.gen(function* () {
      const list = new URLSearchParams({
        "/catalogue": "to=https://shop.example.org/2027&type=301",
        "/news": "to=https://example.org/news&type=302",
        // It says neither that it is for good nor that it is for now.
        "/form": "to=https://example.org/thanks&type=303",
      });
      const { calls, driver, received } = yield* play(directadmin, {
        CMD_API_REDIRECT: ({ method }) =>
          method === "GET" ? { body: list.toString() } : { body: "error=0&text=Done&details=" },
      });
      const { redirects } = yield* driver.open(server, { package: "basic", ip: "", reseller: false });
      const panel = yield* Effect.orDie(Effect.fromNullishOr<Panel.PanelRedirects | undefined>(redirects));
      const catalogue = redirect("/catalogue", "https://shop.example.org/2027", true);
      assert.deepStrictEqual(yield* panel.all(account), [
        catalogue,
        redirect("/news", "https://example.org/news", false),
      ]);
      const [request] = yield* received;
      assert.strictEqual(request?.headers["authorization"], `Basic ${btoa("reseller|joshop:TOKEN123")}`);
      assert.isFalse(panel.canBeAlone);

      yield* panel.add(account, redirect("/old", "https://example.org/new", false));
      yield* panel.remove(account, catalogue);
      assert.deepStrictEqual(
        Array.map(yield* calls, ([, parameters]) => parameters),
        [
          { domain, apitype: "yes" },
          { domain, action: "add", from: "/old", to: "https://example.org/new", type: "302" },
          { domain, action: "delete", select0: "/catalogue" },
        ],
      );
    }),
  );
});
