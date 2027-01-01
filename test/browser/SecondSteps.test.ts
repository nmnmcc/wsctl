/**
 * How people show a second step at services that plugins bring. The tests of the server have two that answer. Here only what
 * the server says of them is played, as no test asks a real one. Nobody has set them up, so they go by their names.
 */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Record, String } from "effect";
import type { Page } from "playwright-core";

import { password } from "#demo/Browser";
import { lena } from "#demo/Sample";

import { Installation } from "./installation.ts";
import { asked, browsers, listenTo, obstacles, opened, ready, signIn, visitor } from "./person.ts";
import { at, services } from "./walk.ts";

const both = [
  { service: "yubikey", shape: "code" },
  { service: "duo", shape: "visit" },
];
const there = "https://api-1.duosecurity.com/oauth/v1/authorize";
const codes = Array.makeBy(10, (index) => `aaaa-bbbb-cccc-ddd${index}`);

/** Plays what the server says to a page. Answers what the page has sent, by the call. */
const playing = Effect.fnUntraced(function* (page: Page, answers: Readonly<Record<string, unknown>>) {
  const sent: Record<string, unknown> = {};
  yield* Effect.forEach(
    Record.toEntries(answers),
    ([call, json]) => {
      const [method, path] = String.split(" ")(call);
      return asked(() =>
        page.route(`**/api${path}`, (route) => {
          if (route.request().method() !== method) return route.fallback();
          sent[call] = route.request().postDataJSON();
          return route.fulfill(json === null ? { status: 204 } : { json });
        }),
      );
    },
    { discard: true },
  );
  yield* asked(() => page.route("https://api-1.duosecurity.com/**", (route) => route.fulfill({ body: "Duo" })));
  return sent;
});

/** Somebody who has shown the password, and is asked for the second step. */
const halfIn = Effect.fnUntraced(function* (answers: Readonly<Record<string, unknown>>) {
  const { url } = yield* Installation;
  const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
  const problems = listenTo(page);
  const isAsked = { _tag: "SecondStep", email: lena, hasAuthenticator: false, hasPasskeys: false, services: both };
  const sent = yield* playing(page, {
    "POST /sessions/customer": isAsked,
    "GET /sessions/customer/begun": isAsked,
    ...answers,
  });
  yield* asked(() => page.goto(at("/login"), { waitUntil: "networkidle" }));
  yield* ready(page);
  yield* asked(() => page.locator("main [name=email]").fill(lena));
  yield* asked(() => page.locator("main [name=password]").fill(password));
  yield* asked(() => page.locator("main form button[type=submit]").click());
  yield* asked(() => page.getByLabel("Code from yubikey").waitFor());
  return { page, problems, sent };
});

layer(services, { timeout: "2 minutes", excludeTestServices: true })("A second step at a service", (it) => {
  it.effect("is a code that a key types, or a visit to pages of the service", () =>
    Effect.gen(function* () {
      const { page, problems, sent } = yield* halfIn({
        "POST /sessions/customer/second-step": null,
        "POST /second-steps/customer/services/duo": { url: there },
      });
      assert.deepStrictEqual(yield* obstacles(page), []);
      // The key ends its code with the Enter key.
      yield* asked(() => page.getByLabel("Code from yubikey").fill("cccjgjgkhcbb"));
      yield* asked(() => page.keyboard.press("Enter"));
      yield* asked(() => page.waitForURL((address) => address.pathname !== "/login" || address.search !== ""));
      assert.deepStrictEqual(sent["POST /sessions/customer/second-step"], {
        atService: { service: "yubikey", code: "cccjgjgkhcbb" },
      });

      const { page: other } = yield* halfIn({ "POST /second-steps/customer/services/duo": { url: there } });
      yield* asked(() => other.getByRole("button", { name: "Recovery code" }).click());
      yield* asked(() => other.getByLabel("Recovery code").waitFor());
      yield* asked(() => other.getByRole("button", { name: "Code from yubikey" }).waitFor());
      yield* asked(() => other.getByRole("button", { name: "Continue with duo" }).click());
      yield* asked(() => other.waitForURL(there));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("is set up where people say how they sign in", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() =>
        page.route("**/api/sign-in", (route) =>
          route.fetch().then((response) =>
            response.json().then((view: object) => {
              const step = { id: "019b3a5e-0000-7000-8000-000000000001", service: "duo", shape: "visit", name: "Duo" };
              const secondSteps = [{ ...step, createdAt: "2026-03-04T05:06:07Z", lastUsedAt: null }];
              return route.fulfill({ response, json: { ...view, secondSteps, stepServices: both } });
            }),
          ),
        ),
      );
      const sent = yield* playing(page, {
        "POST /sign-in/second-steps": codes,
        "POST /sign-in/second-steps/services/duo": { url: there },
        "POST /second-steps/customer/return": { _tag: "Added", next: at("/account/security"), codes },
      });
      // What a page brings along was asked for on the server, where nothing is played.
      yield* asked(() => page.goto(at("/account/contacts"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Anmeldung und Sicherheit" }).first().click());
      yield* asked(() => page.getByRole("link", { name: "yubikey hinzufügen" }).click());
      const front = page.locator("dialog[open]");
      yield* asked(() => front.getByLabel("Code von yubikey").fill("cccjgjgkhcbb"));
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => front.locator("button[type=submit]").click());
      yield* asked(() => front.getByText("aaaa-bbbb-cccc-ddd0").waitFor());
      assert.deepStrictEqual(sent["POST /sign-in/second-steps"], {
        service: "yubikey",
        name: "yubikey",
        code: "cccjgjgkhcbb",
      });
      yield* asked(() => front.getByRole("checkbox", { name: "Gespeichert" }).check());
      yield* asked(() => front.getByRole("button", { name: "Fertig" }).click());
      yield* asked(() => front.waitFor({ state: "detached" }));

      yield* asked(() => page.getByRole("button", { name: "duo hinzufügen" }).click());
      yield* asked(() => page.waitForURL(there));
      // Whoever comes back with the first one gets recovery codes before anything else.
      yield* asked(() => page.goto(at("/login/step/duo?duo_code=a&state=b"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByText("aaaa-bbbb-cccc-ddd9").waitFor());
      assert.deepStrictEqual(sent["POST /second-steps/customer/return"], { duo_code: "a", state: "b" });
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.getByRole("checkbox", { name: "Gespeichert" }).check());
      yield* asked(() => page.getByRole("button", { name: "Fertig" }).click());
      yield* asked(() => page.waitForURL(`${url}/account/security`));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("is asked for again in a window beside the page that asks", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const isShown = { now: false };
      const isAsked = { _tag: "SecondStep", hasAuthenticator: false, passkey: null, services: both };
      yield* asked(() =>
        page.route("**/api/sessions/customer/confirmation", (route) =>
          route.fulfill({ json: isShown.now ? { _tag: "Confirmed" } : isAsked }),
        ),
      );
      yield* asked(() =>
        page.route("**/api/sign-in/notices/new_browser", (route) =>
          isShown.now ? route.continue() : route.fulfill({ status: 403, json: { _tag: "Unconfirmed", message: "" } }),
        ),
      );
      yield* asked(() => page.goto(at("/account/security"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("switch", { name: "Anmeldung mit einem neuen Browser" }).click());
      const leading = page.getByRole("link", { name: "Mit duo bestätigen" });
      yield* asked(() => leading.waitFor());
      yield* asked(() => page.getByLabel("Code von yubikey").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.match((yield* asked(() => leading.getAttribute("href"))) ?? "", /\/login\/step\/duo\?do=confirm$/);

      const window = yield* opened(context);
      yield* playing(window, {
        "POST /second-steps/customer/services/duo/confirmation": { url: there },
        "POST /second-steps/customer/return": { _tag: "Confirmed" },
      });
      yield* asked(() => window.goto(at("/login/step/duo?do=confirm")));
      yield* asked(() => window.waitForURL(there));
      yield* asked(() => window.goto(at("/login/step/duo?duo_code=a&state=b")));
      yield* asked(() => window.getByText("Identität bestätigt, dieses Fenster kann geschlossen werden").waitFor());
      assert.deepStrictEqual(yield* obstacles(window), []);
      isShown.now = true;
      yield* asked(() => leading.waitFor({ state: "detached" }));
    }).pipe(Effect.scoped),
  );
});
