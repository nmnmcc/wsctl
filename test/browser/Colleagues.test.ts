/** How the staff get in with the service of their company. The tests of the server have one that answers. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Record, String } from "effect";
import type { Page } from "playwright-core";

import { colleagueEmail, staffEmail } from "#demo/Sample";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, obstacles, opened, signIn, visitor } from "./person.ts";
import { at, services } from "./walk.ts";

/** Plays what the server says of the service to a page. Answers what the page has asked for so far. */
const playing = Effect.fnUntraced(function* (page: Page, answers: Readonly<Record<string, unknown>>) {
  const calls: Array<string> = [];
  yield* Effect.forEach(
    Record.toEntries(answers),
    ([call, json]) => {
      const [method, path] = String.split(" ")(call);
      return asked(() =>
        page.route(`**/api${path}`, (route) => {
          if (route.request().method() !== method) return route.fallback();
          calls.push(call);
          return route.fulfill({ json });
        }),
      );
    },
    { discard: true },
  );
  yield* asked(() => page.route("https://staff.aoi.example/**", (route) => route.fulfill({ body: "Aoi staff" })));
  return calls;
});

const there = "https://staff.aoi.example/authorize";
const session = "/elsewhere/staff/services/aoi-staff";

layer(services, { timeout: "2 minutes", excludeTestServices: true })(
  "The staff with the service of their company",
  (it) => {
    it.effect("show there again who they are, in a window beside the page that asks", () =>
      Effect.gen(function* () {
        const { url } = yield* Installation;
        const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
        yield* signIn(context, url, "staff", colleagueEmail);
        const page = yield* opened(context);
        const isShown = { now: false };
        yield* asked(() =>
          page.route("**/api/sessions/staff/confirmation", (route) =>
            route.fulfill({
              json: isShown.now ? { _tag: "Confirmed" } : { _tag: "Elsewhere", slug: "aoi-staff", name: "Aoi staff" },
            }),
          ),
        );
        yield* asked(() =>
          page.route("**/api/staff/self/sign-in/notices/new_browser", (route) =>
            isShown.now ? route.continue() : route.fulfill({ status: 403, json: { _tag: "Unconfirmed", message: "" } }),
          ),
        );
        yield* asked(() => page.goto(at("/admin/profile/security"), { waitUntil: "networkidle" }));
        yield* asked(() => page.getByRole("switch", { name: "Sign-in from a new browser" }).click());
        const leading = page.getByRole("link", { name: "Confirm with Aoi staff" });
        yield* asked(() => leading.waitFor());
        assert.deepStrictEqual(yield* obstacles(page), []);
        assert.match((yield* asked(() => leading.getAttribute("href"))) ?? "", /\/login\/with\/aoi-staff\?do=confirm$/);
        // The browser says of the first answer that it was a refusal, which it was.
        const problems = listenTo(page);
        isShown.now = true;
        yield* asked(() => leading.waitFor({ state: "detached" }));
        assert.deepStrictEqual(problems, []);

        // What the other window shows on the way there and back.
        const window = yield* opened(context);
        yield* playing(window, {
          [`POST ${session}/confirmation`]: { url: there },
          [`POST ${session}/return`]: { _tag: "Confirmed" },
        });
        yield* asked(() => window.goto(at("/admin/login/with/aoi-staff?do=confirm")));
        yield* asked(() => window.waitForURL(there));
        yield* asked(() => window.goto(at("/admin/login/with/aoi-staff?code=a&state=b")));
        yield* asked(() => window.getByText("Identity confirmed; this window can be closed").waitFor());
        assert.deepStrictEqual(yield* obstacles(window), []);
      }).pipe(Effect.scoped),
    );

    it.effect("get no further than to it while they need it, and connect the account that they have there", () =>
      Effect.gen(function* () {
        const { demandService, url } = yield* Installation;
        const office = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
        yield* signIn(office, url, "staff", staffEmail);
        yield* demandService;
        const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
        yield* signIn(context, url, "staff", colleagueEmail);
        const page = yield* opened(context);
        const problems = listenTo(page);
        const next = at("/admin/tickets");
        const described = {
          slug: "aoi-staff",
          provider: "Aoi staff",
          name: "Grace Hopper",
          email: colleagueEmail,
          next,
        };
        const calls = yield* playing(page, {
          [`POST ${session}`]: { url: there },
          [`POST ${session}/return`]: { _tag: "Unknown", next, registers: false },
          "GET /elsewhere/staff/newcomer": { ...described, registers: false },
          "POST /staff/self/sign-in/services": { next },
        });
        yield* asked(() => page.goto(next, { waitUntil: "networkidle" }));
        yield* asked(() => page.waitForURL("**/admin/login?next=**"));
        yield* asked(() => page.getByText("Work account required to continue").waitFor());
        // Nothing of what only the staff see is there.
        assert.strictEqual(yield* asked(() => page.getByRole("navigation").getByText("Customers").count()), 0);
        assert.deepStrictEqual(yield* obstacles(page), []);
        yield* asked(() => page.getByRole("button", { name: "Aoi staff" }).click());
        yield* asked(() => page.waitForURL(there));

        yield* asked(() => page.goto(at("/admin/login/with/aoi-staff?code=a&state=b"), { waitUntil: "networkidle" }));
        yield* asked(() => page.getByRole("heading", { name: "Connect Aoi staff", level: 1 }).waitFor());
        assert.strictEqual(new URL(page.url()).search, "");
        assert.deepStrictEqual(yield* obstacles(page), []);
        yield* asked(() => page.getByRole("button", { name: "Connect", exact: true }).click());
        // Nothing was connected here, so that they are still asked for it.
        yield* asked(() => page.waitForURL("**/admin/login?next=**"));
        assert.isTrue(Array.contains(calls, "POST /staff/self/sign-in/services"));
        assert.deepStrictEqual(problems, []);

        // Whoever has the emergency account is not asked for it.
        const desk = yield* opened(office);
        yield* asked(() => desk.goto(next, { waitUntil: "networkidle" }));
        assert.strictEqual(new URL(desk.url()).pathname, next);
      }).pipe(Effect.scoped),
    );
  },
);
