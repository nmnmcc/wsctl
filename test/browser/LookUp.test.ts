/** Looking up domains: how staff see which names are free, and what a registry says of one that somebody has. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { asked, listenTo, obstacles, opened, wide } from "./person.ts";
import { at, Office, services } from "./walk.ts";

const name = "good-bread.com";
const answer = `{\n  "ldhName": "${name}",\n  "note": "<b>As it is</b>"\n}`;

layer(services, {
  timeout: "2 minutes",
  excludeTestServices: true,
})("Looking up domains", (it) => {
  it.effect("shows what the registry says of a taken name, and its whole answer to whoever opens it", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      yield* asked(() => page.setViewportSize(wide));
      const problems = listenTo(page);
      // No test asks a registry, so what one says is put in here.
      const say = (path: string, json: unknown) =>
        asked(() => page.route(`**/api/staff/${path}`, (route) => route.fulfill({ json })));
      const nothing = { isOffered: true, cost: null, price: null, domain: null };
      yield* say("domain-lookups?*", { extensions: [], names: [{ name, state: "taken", ...nothing }], others: [] });
      yield* say(`whois/${name}`, {
        _tag: "Registered",
        name,
        answer,
        askedAt: "2026-12-23T10:30:00Z",
        registrar: "Another Registrar",
        abuseContact: null,
        registrant: null,
        registeredOn: "2019-04-02",
        changedOn: null,
        transferredOn: null,
        expiresOn: "2099-04-02",
        statuses: [],
        nameservers: [],
        isSigned: false,
      });

      yield* asked(() => page.goto(at(`/admin/whois?name=${name}`), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByText("Another Registrar").waitFor());
      const whole = page.locator("main pre");
      assert.isFalse(yield* asked(() => whole.isVisible()));
      yield* asked(() => page.getByText("Raw response", { exact: true }).click());
      assert.strictEqual(yield* asked(() => whole.innerText()), answer);
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }).pipe(Effect.scoped),
  );
});
