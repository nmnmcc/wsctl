/**
 * How a page has the widget of a service say that somebody is a person: whatever its plugin says of it, its token goes back
 * with the challenge, and whoever closes it stays where they are. The service is a script of our own.
 */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Schema } from "effect";

import { proofHeader, type Widget } from "#domain/Captcha";
import { Unproven } from "#domain/Errors";

import { Installation } from "./installation.ts";
import { asked, browsers, opened, ready, visitor } from "./person.ts";
import { at, services } from "./walk.ts";

/** It draws a button, and asks for a click on it as each of the real ones does. One that cannot be taken away begins again. */
const script = (opens: Widget["opens"]) => `
  // Only while it runs does the document say which script it is.
  const ready = new URL(document.currentScript.src).searchParams.get("onload");
  const told = {};
  window.gate = {
    render: (container, options) => {
      const button = document.createElement("button");
      button.textContent = "I am a person, " + options.size + " " + options.sitekey;
      button.onclick = () => options.callback("t.oken");
      container.append(button);
      Object.assign(told, options);
      return 0;
    },
    execute: () => ${opens === "itself" ? 'told.callback("t.oken")' : 'told["before-interactive-callback"]()'},
    ${opens === "always" ? "reset" : "remove"}: () => {},
  };
  setTimeout(() => window[ready]());
`;

/** A page on which somebody signs in, and is asked by a widget that opens in one way. */
const asking = Effect.fnUntraced(function* (opens: Widget["opens"]) {
  const address = "https://gate.example/api.js?render=explicit";
  const puzzle = {
    _tag: "Widget",
    challenge: "chall",
    widget: { script: address, name: "gate", options: { size: "small" }, opens, siteKey: "site" },
  } as const;
  const unproven = yield* Effect.orDie(Schema.encodeEffect(Schema.toCodecJson(Unproven))(new Unproven({ puzzle })));
  // No page of this installation lets the script in, as no service is in use there.
  const { url } = yield* Installation;
  const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, bypassCSP: true, locale: "en" }));
  const proofs = Array.empty<string | undefined>();
  yield* asked(() =>
    page.route("https://gate.example/**", (route) =>
      route.fulfill({ contentType: "text/javascript", body: script(opens) }),
    ),
  );
  yield* asked(() =>
    page.route("**/api/sessions/customer", (route) => {
      if (route.request().method() !== "POST") return route.continue();
      const proof = route.request().headers()[proofHeader];
      proofs.push(proof);
      return route.fulfill(proof === undefined ? { status: 428, json: unproven } : { status: 429, body: "" });
    }),
  );
  yield* asked(() => page.goto(at("/login"), { waitUntil: "networkidle" }));
  yield* ready(page);
  yield* asked(() => page.getByLabel("Email address").fill("lena@example.com"));
  yield* asked(() => page.getByLabel("Password", { exact: true }).fill("correct horse battery staple"));
  yield* asked(() => page.getByRole("button", { name: "Sign in", exact: true }).click());
  return { page, proofs, dialog: page.locator("dialog.person-check") };
});

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The widget of a service", (it) => {
  it.effect("sends its token back with the challenge, however it opens", () =>
    Effect.gen(function* () {
      yield* Effect.forEach(["asked", "always"] as const, (opens) =>
        Effect.gen(function* () {
          const { dialog, page, proofs } = yield* asking(opens);
          yield* asked(() =>
            Promise.all([
              page.waitForResponse((response) => response.status() === 429),
              dialog.getByRole("button", { name: "I am a person, small site" }).click(),
            ]),
          );
          assert.deepStrictEqual(proofs, [undefined, "chall.t.oken"]);
          assert.strictEqual(yield* asked(() => dialog.count()), 0);
        }),
      );
      const { dialog, page, proofs } = yield* asking("itself");
      yield* asked(() => page.getByRole("button", { name: "Sign in", exact: true }).waitFor());
      yield* asked(() => page.waitForFunction(() => !document.querySelector("[aria-busy=true]")));
      assert.deepStrictEqual(proofs, [undefined, "chall.t.oken"]);
      assert.strictEqual(yield* asked(() => dialog.count()), 0);
    }).pipe(Effect.scoped),
  );

  it.effect("can be closed, and asks again with the next try", () =>
    Effect.gen(function* () {
      const { dialog, page, proofs } = yield* asking("always");
      yield* asked(() => dialog.getByRole("button", { name: "Close" }).click());
      yield* asked(() => dialog.waitFor({ state: "detached" }));
      assert.deepStrictEqual(proofs, [undefined]);
      yield* asked(() => page.getByRole("button", { name: "Sign in", exact: true }).click());
      yield* asked(() => dialog.getByRole("button", { name: "I am a person, small site" }).waitFor());
      assert.deepStrictEqual(proofs, [undefined, undefined]);
    }).pipe(Effect.scoped),
  );
});
