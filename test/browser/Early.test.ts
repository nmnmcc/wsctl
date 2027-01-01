/**
 * What somebody does in a page before its scripts have started, as on a slow line. The scripts are held back here until
 * they are let through, so that it does not depend on how fast a machine is.
 */
import { assert, layer } from "@effect/vitest";
import { Array, Boolean, Effect, Layer, Record, Schedule, String } from "effect";
import { Digest } from "effect/crypto";
import type { BrowserContext, BrowserContextOptions, Page } from "playwright-core";

import { password } from "#demo/Browser";
import { lena, staffEmail } from "#demo/Sample";

import { Installation, path } from "./installation.ts";
import { adrift, asked, browsers, obstacles, opened, ready, settled, thereAre, visitor } from "./person.ts";

/** All scripts but the one that stands in for them. */
const scripts = /\/assets\/(?!Early-)[^/]*\.js$/;

/** Somebody who opens a page on a slow line, and all that their browser then asks for by itself. */
const openingIn = Effect.fnUntraced(function* (context: BrowserContext, address: string) {
  const { promise: arrived, resolve: release } = Promise.withResolvers<void>();
  yield* asked(() => context.route(scripts, (route) => arrived.then(() => route.continue())));
  const page = yield* opened(context);
  const visits = Array.empty<string>();
  page.on("request", (request) => {
    if (request.isNavigationRequest()) visits.push(`${request.method()} ${new URL(request.url()).pathname}`);
  });
  yield* asked(() => page.goto(address, { waitUntil: "commit" }));
  return { page, visits, release };
});

const coming = Effect.fnUntraced(function* (options: BrowserContextOptions = {}) {
  const { url } = yield* Installation;
  return yield* visitor(yield* browsers, { baseURL: url, locale: "en", timezoneId: "Asia/Tokyo", ...options });
});
const opening = Effect.fnUntraced(function* (address: string, options: BrowserContextOptions = {}) {
  return yield* openingIn(yield* coming(options), `${path}${address}`);
});

const fill = (page: Page, values: Readonly<Record<string, string>>) =>
  Effect.forEach(Record.toEntries(values), ([name, value]) =>
    asked(() => page.locator(`main [name="${name}"]`).fill(value)),
  );
const holds = (page: Page, names: ReadonlyArray<string>) =>
  Effect.forEach(names, (name) => asked(() => page.locator(`main [name="${name}"]`).inputValue()));

/** Waits until the browser has put away what somebody has written and not sent. */
const isKept = (page: Page, text: string) =>
  asked(() => page.evaluate(() => localStorage.getItem("wsctl-unsent") ?? "")).pipe(
    Effect.repeat({ until: String.includes(text), schedule: Schedule.spaced("50 millis") }),
  );

/** Signs in on a line that is fast. */
const signedIn = Effect.fnUntraced(function* (context: BrowserContext, address: string, email: string) {
  const page = yield* opened(context);
  yield* asked(() => page.goto(`${path}${address}`));
  yield* fill(page, { email, password });
  yield* asked(() => page.locator("main form button[type=submit]").click());
  yield* asked(() => page.waitForURL((url) => !String.endsWith("/login")(url.pathname)));
  return page;
});

/**
 * Lets the page be taken over, and keeps back that it is until it is let through. In between lies only what the browser
 * computes, which is a moment on a fast machine and seconds on a slow one.
 */
const taken = Effect.fnUntraced(function* (page: Page, release: () => void) {
  yield* asked(() =>
    page.evaluate(() => {
      window.addEventListener(
        "wsctl:ready",
        (event) => {
          event.stopImmediatePropagation();
          document.documentElement.setAttribute("data-taken", "");
        },
        { capture: true, once: true },
      );
    }),
  );
  release();
  yield* asked(() => page.locator("html[data-taken]").waitFor());
  return { finish: asked(() => page.evaluate(() => document.dispatchEvent(new Event("wsctl:ready")))) };
});

const notice = "Page loading, action queued";
const stuck = "JavaScript missing or turned off";

layer(Layer.provide(Installation.layer, Digest.layerWebCrypto), {
  timeout: "2 minutes",
  excludeTestServices: true,
})("A page whose scripts are still to come", (it) => {
  it.effect.each([
    { address: "/login", email: lena, home: "/" },
    { address: "/admin/login", email: staffEmail, home: "/admin" },
  ])("signs in at $address with what was sent, and says until then that it will", ({ address, email, home }) =>
    Effect.gen(function* () {
      const { page, release, visits } = yield* opening(address);
      yield* fill(page, { email, password });
      yield* asked(() => page.locator("main form button[type=submit]").click());
      yield* asked(() => page.getByRole("status").getByText(notice).waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.deepStrictEqual(yield* holds(page, ["email", "password"]), [email, password]);
      release();
      yield* asked(() => page.waitForURL(`**${path}${home}`));
      // Whoever has signed in gets a page of their own. Nothing was sent by the browser itself.
      assert.deepStrictEqual(visits, [`GET ${path}${address}`, `GET ${path}${home}`]);
    }).pipe(Effect.scoped),
  );

  it.effect("sends nothing while somebody goes on filling it in", () =>
    Effect.gen(function* () {
      const { page, release, visits } = yield* opening("/login");
      yield* fill(page, { email: lena });
      yield* asked(() => page.locator("main form button[type=submit]").click());
      yield* fill(page, { password });
      yield* asked(() => page.getByText(notice).waitFor({ state: "hidden" }));
      release();
      yield* ready(page);
      assert.deepStrictEqual(yield* holds(page, ["email", "password"]), [lena, password]);
      assert.strictEqual(yield* asked(() => page.locator("main [aria-invalid=true]").count()), 0);
      assert.deepStrictEqual(visits, [`GET ${path}/login`]);
    }).pipe(Effect.scoped),
  );

  it.effect("keeps all that was filled in, chosen and unfolded", () =>
    Effect.gen(function* () {
      const context = yield* coming();
      yield* signedIn(context, "/login", lena);
      const { page, release } = yield* openingIn(context, `${path}/account/contacts?edit=new`);
      const values = {
        name: "Ada Lovelace",
        company: "Analytical Engines",
        taxId: "DE123456789",
      };
      yield* fill(page, values);
      const box = page.locator("main form").getByRole("checkbox").first();
      const before = yield* asked(() => box.isChecked());
      yield* asked(() => box.click());
      release();
      yield* ready(page);
      assert.deepStrictEqual(yield* holds(page, Record.keys(values)), Record.values(values));
      assert.notStrictEqual(yield* asked(() => box.isChecked()), before);
    }).pipe(Effect.scoped),
  );

  it.effect("keeps what somebody looks for, and looks for it even without its scripts", () =>
    Effect.gen(function* () {
      const { page, release } = yield* opening("/help");
      yield* fill(page, { search: "nameserver" });
      release();
      yield* ready(page);
      assert.deepStrictEqual(yield* holds(page, ["search"]), ["nameserver"]);

      const early = yield* opening("/help");
      yield* fill(early.page, { search: "nameserver" });
      yield* asked(() => early.page.locator("main form button[type=submit]").click());
      yield* asked(() => early.page.waitForURL("**/help?search=nameserver", { waitUntil: "commit" }));
    }).pipe(Effect.scoped),
  );

  it.effect("sends what was written in a part that is drawn anew, as its query has a secret", () =>
    Effect.gen(function* () {
      const context = yield* coming();
      const entrance = yield* signedIn(context, "/login", lena);
      yield* asked(() => entrance.goto(`${path}/tickets`));
      const ticket = entrance.locator(`main a[href^="${path}/tickets/"]:not([href$="/new"])`).first();
      const address = (yield* asked(() => ticket.getAttribute("href"))) ?? "";

      const { page, release, visits } = yield* openingIn(context, address);
      const reply = "It works again, thank you.";
      yield* fill(page, { message: reply });
      yield* asked(() => page.locator("main form:has([name=message]) button[type=submit]").click());
      yield* asked(() => page.locator("#early [data-told=held]").waitFor());
      release();
      yield* asked(() => page.locator("main article, main li").getByText(reply).first().waitFor());
      assert.deepStrictEqual(yield* holds(page, ["message"]), [""]);
      assert.deepStrictEqual(visits, [`GET ${address}`]);
    }).pipe(Effect.scoped),
  );

  it.effect("shows what was written on an earlier visit and not sent, and keeps what is written on from there", () =>
    Effect.gen(function* () {
      const context = yield* coming();
      const known = yield* signedIn(context, "/login", lena);
      yield* asked(() => known.goto(`${path}/tickets`));
      const ticket = known.locator(`main a[href^="${path}/tickets/"]:not([href$="/new"])`).first();
      const address = (yield* asked(() => ticket.getAttribute("href"))) ?? "";

      // The one is there with the page, and the other is drawn once its query is answered.
      yield* Effect.forEach([`${path}/tickets/new`, address], (place) =>
        Effect.gen(function* () {
          yield* asked(() => known.goto(place, { waitUntil: "networkidle" }));
          yield* fill(known, { message: "It began" });
          yield* isKept(known, "It began");

          const { page, release } = yield* openingIn(context, place);
          yield* asked(() => page.waitForFunction(() => document.readyState !== "loading"));
          assert.deepStrictEqual(yield* holds(page, ["message"]), ["It began"]);
          yield* fill(page, { message: "It began on Monday" });
          release();
          yield* ready(page);
          yield* isKept(page, "It began on Monday");
          assert.deepStrictEqual(yield* holds(page, ["message"]), ["It began on Monday"]);
          yield* asked(() => context.unroute(scripts));
        }),
      );

      // Of a new ticket what was chosen is there again as well.
      const urgent = known.locator('main input[type=radio][value="high"]');
      yield* asked(() => known.goto(`${path}/tickets/new`, { waitUntil: "networkidle" }));
      yield* asked(() => urgent.check());
      yield* isKept(known, '"high"');
      yield* asked(() => known.reload({ waitUntil: "networkidle" }));
      // The page puts back what was chosen once its scripts run.
      yield* thereAre(known.locator('main input[type=radio][value="high"]:checked'), 1);
    }).pipe(Effect.scoped),
  );

  it.effect("does one after the other what belongs to one list, such as prices and choices", () =>
    Effect.gen(function* () {
      const context = yield* coming();
      yield* signedIn(context, "/admin/login", staffEmail);
      const { page, release } = yield* openingIn(context, `${path}/admin/extensions/.jp`);
      const prices = {
        "prices.EUR.1.register": "7",
        "prices.EUR.1.renew": "8",
        "prices.EUR.2.register": "14",
      };
      yield* fill(page, prices);
      release();
      yield* ready(page);
      assert.deepStrictEqual(yield* holds(page, Record.keys(prices)), Record.values(prices));

      const places = yield* openingIn(context, `${path}/admin/captcha`);
      const boxes = places.page.locator("main form [type=checkbox]");
      const ticks = Effect.gen(function* () {
        const found = yield* asked(() => boxes.all());
        return yield* Effect.forEach(found, (box) => asked(() => box.isChecked()));
      });
      yield* asked(() => boxes.last().waitFor());
      const before = yield* ticks;
      assert.isAbove(before.length, 1);
      yield* Effect.forEach(yield* asked(() => boxes.all()), (box) => asked(() => box.click()));
      places.release();
      yield* ready(places.page);
      assert.deepStrictEqual(yield* ticks, Array.map(before, Boolean.not));
    }).pipe(Effect.scoped),
  );

  it.effect("keeps what was filled in where the page was made in the time of another place", () =>
    Effect.gen(function* () {
      const { page, release } = yield* opening("/login", { timezoneId: "Pacific/Honolulu" });
      yield* fill(page, { email: lena });
      release();
      yield* ready(page);
      assert.deepStrictEqual(yield* holds(page, ["email"]), [lena]);
    }).pipe(Effect.scoped),
  );

  it.effect("sees a form in front of a page stay where it is when the page comes alive", () =>
    Effect.gen(function* () {
      const context = yield* coming();
      yield* signedIn(context, "/admin/login", staffEmail);
      const { page, release } = yield* openingIn(context, `${path}/admin/calendar?edit=new`);
      const front = page.locator("dialog[data-open]");
      const ends = front.getByRole("button", { name: "Save", exact: true });
      yield* asked(() => ends.waitFor());
      assert.deepStrictEqual(yield* adrift(page), []);
      yield* settled(page);
      const before = yield* asked(() => ends.boundingBox());
      // If it came in once more, whoever is about to press something in it would press what is there instead.
      yield* asked(() =>
        front.evaluate((dialog) =>
          dialog.addEventListener("animationstart", () => dialog.setAttribute("data-moved", ""), { once: true }),
        ),
      );
      release();
      yield* asked(() => page.locator("dialog:modal").waitFor());
      yield* ready(page);
      yield* settled(page);
      assert.isNull(yield* asked(() => front.getAttribute("data-moved")));
      assert.deepStrictEqual(yield* asked(() => ends.boundingBox()), before);
    }).pipe(Effect.scoped),
  );

  it.effect("opens a menu that is pressed while the page is taken over, and leaves it open", () =>
    Effect.gen(function* () {
      const context = yield* coming();
      yield* signedIn(context, "/login", lena);
      const { page, release } = yield* openingIn(context, `${path}/sites/toechter.example`);
      // The scripts of the parts of a page come once it is being taken over, and are held back here once more.
      const { promise: rest, resolve: finish } = Promise.withResolvers<void>();
      yield* asked(() =>
        page.evaluate(() => {
          document.addEventListener("wsctl:taking", () => document.documentElement.setAttribute("data-taking", ""));
        }),
      );
      yield* asked(() =>
        page.route(scripts, (route) =>
          page
            .locator("html[data-taking]")
            .count()
            .then((count) => (count > 0 ? rest : undefined))
            .then(() => route.fallback()),
        ),
      );
      release();
      yield* asked(() => page.locator("html[data-taking]").waitFor());
      yield* asked(() => page.getByRole("button", { name: "Weitere Aktionen", exact: true }).click());
      finish();
      yield* ready(page);
      yield* asked(() => page.getByRole("link", { name: "Dienst kündigen", exact: true }).waitFor({ timeout: 5000 }));
    }).pipe(Effect.scoped),
  );

  it.effect.each([
    { when: "before any script has come", isOpen: false, times: 1 },
    { when: "while the page is taken over", isOpen: true, times: 1 },
    // Whoever presses it again has the browser close the form by itself.
    { when: "twice while the page is taken over", isOpen: true, times: 2 },
  ])("closes a form in front of a page for which Escape is pressed $when", ({ isOpen, times }) =>
    Effect.gen(function* () {
      const context = yield* coming();
      yield* signedIn(context, "/admin/login", staffEmail);
      const { page, release } = yield* openingIn(context, `${path}/admin/calendar?edit=new`);
      yield* asked(() => page.locator("dialog[data-open]").waitFor());
      const { finish } = isOpen ? yield* taken(page, release) : { finish: Effect.sync(release) };
      assert.strictEqual(yield* asked(() => page.locator("dialog:modal").count()), isOpen ? 1 : 0);
      yield* Effect.replicateEffect(
        asked(() => page.keyboard.press("Escape")),
        times,
      );
      yield* asked(() => page.locator("#early").getByText(notice).waitFor());
      yield* finish;
      yield* asked(() => page.waitForURL(`**${path}/admin/calendar`));
      yield* ready(page);
      assert.strictEqual(yield* asked(() => page.locator("dialog:modal").count()), 0);
    }).pipe(Effect.scoped),
  );

  it.effect("lets links lead on, and asks first where something is filled in", () =>
    Effect.gen(function* () {
      const plain = yield* opening("/login");
      const link = `main a[href="${path}/login/code?for=password"]`;
      yield* asked(() => plain.page.locator(link).click());
      yield* asked(() => plain.page.waitForURL("**/login/code?for=password", { waitUntil: "commit" }));

      const context = yield* coming();
      yield* signedIn(context, "/login", lena);
      const { page, release } = yield* openingIn(context, `${path}/account`);
      yield* fill(page, { phone: "030 901820" });
      yield* asked(() => page.locator(`a[href="${path}/invoices"]`).filter({ visible: true }).first().click());
      // She reads German.
      yield* asked(() => page.getByText("Seite lädt, Aktion vorgemerkt").waitFor());
      release();
      yield* asked(() => page.getByRole("dialog").or(page.getByRole("alertdialog")).waitFor());
      assert.deepStrictEqual(yield* holds(page, ["phone"]), ["030 901820"]);
    }).pipe(Effect.scoped),
  );

  it.effect("does what its keys do, alone, with another one or after it", () =>
    Effect.gen(function* () {
      const context = yield* coming();
      const known = yield* signedIn(context, "/admin/login", staffEmail);
      yield* asked(() => known.goto(`${path}/admin/tickets?status=pending`));
      const ticket = known.locator(`main a[href^="${path}/admin/tickets/0"]`).first();
      const address = (yield* asked(() => ticket.getAttribute("href"))) ?? "";
      /** Opens the ticket and presses keys once it can be read, which is before its scripts are there. */
      const pressing = Effect.fnUntraced(function* (...keys: ReadonlyArray<string>) {
        const { page, release } = yield* openingIn(context, address);
        yield* asked(() => page.waitForFunction(() => document.readyState !== "loading"));
        yield* Effect.forEach(keys, (key) => asked(() => page.keyboard.press(key)));
        return { page, release, said: page.locator("#early").getByText(notice) };
      });

      const answering = yield* pressing("r");
      yield* asked(() => answering.said.waitFor());
      answering.release();
      yield* asked(() => answering.page.locator("main .composer textarea:focus").waitFor());
      yield* asked(() => context.unroute(scripts));

      // Whoever writes means the letter.
      const writing = yield* pressing("r", "Tab");
      yield* asked(() => writing.page.locator("main .composer textarea").focus());
      yield* asked(() => writing.page.keyboard.type("r"));
      yield* asked(() => writing.said.waitFor({ state: "hidden" }));
      // The browser would use this one by itself.
      yield* asked(() => writing.page.keyboard.press("Control+k"));
      yield* asked(() => writing.said.waitFor());
      writing.release();
      yield* asked(() => writing.page.locator("dialog.palette[open]").waitFor());
      assert.strictEqual(yield* asked(() => writing.page.locator("main .composer textarea").inputValue()), "r");
      yield* asked(() => context.unroute(scripts));

      // Nothing is promised of a key that the page may not know.
      const leading = yield* pressing("x", "g", "t");
      assert.isTrue(yield* asked(() => leading.said.isHidden()));
      leading.release();
      yield* asked(() => leading.page.waitForURL(`**${path}/admin/tickets`));
      yield* asked(() => context.unroute(scripts));

      // However late it is heard, it was pressed before a key that is pressed meanwhile, which goes on from it.
      const late = yield* pressing("g");
      yield* asked(() =>
        late.page.evaluate(() => {
          window.addEventListener(
            "keydown",
            ({ timeStamp }) => document.body.setAttribute("data-pressed", `${timeStamp}`),
            { once: true },
          );
        }),
      );
      const meanwhile = yield* asked(() => late.page.evaluate(() => performance.now()));
      late.release();
      const pressed = yield* asked(() => late.page.locator("body[data-pressed]").getAttribute("data-pressed"));
      assert.isBelow(globalThis.Number(pressed), meanwhile);
    }).pipe(Effect.scoped),
  );

  it.effect("says so if they never come, and loses nothing even then", () =>
    Effect.gen(function* () {
      const context = yield* coming();
      yield* asked(() => context.route(scripts, (route) => route.abort()));
      const page = yield* opened(context);
      yield* asked(() => page.goto(`${path}/login`));
      yield* asked(() => page.getByRole("status").getByText(stuck).waitFor());
      yield* fill(page, { email: lena, password });
      const answer = page.waitForResponse((response) => response.request().method() === "POST");
      // It would wait for the page that usually comes.
      yield* asked(() => page.locator("main form button[type=submit]").click({ noWaitAfter: true }));
      assert.strictEqual((yield* asked(() => answer)).status(), 204);
      assert.deepStrictEqual(yield* holds(page, ["email", "password"]), [lena, password]);
    }).pipe(Effect.scoped),
  );

  it.effect("says so at once in a browser that runs none", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* coming({ javaScriptEnabled: false }));
      yield* asked(() => page.goto(`${path}/login`));
      yield* asked(() => page.getByText(stuck).filter({ visible: true }).waitFor());
    }).pipe(Effect.scoped),
  );
});
