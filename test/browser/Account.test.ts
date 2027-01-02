/** What customers do with their account and their tickets. */
import { assert, layer } from "@effect/vitest";
import { DateTime, Effect, Number, Option, Redacted, Schema, String, Struct } from "effect";
import { HttpClient } from "effect/http";
import type { Page } from "playwright-core";

import { open, password } from "#demo/Browser";
import { signIn as enter } from "#demo/Browser";
import { hanako, joao, lena, staffEmail, written } from "#demo/Sample";
import { idleHeader } from "#domain/api/Access";
import { CalendarDate } from "#domain/CalendarDate";
import { FileInput } from "#domain/CustomerFiles";
import { NetworkIssueInput } from "#domain/NetworkIssues";
import { StaffReplyInput } from "#domain/Support";
import * as Totp from "#server/security/Totp";

import { Installation } from "./installation.ts";
import {
  asked,
  browsers,
  entryIn,
  holding,
  listenTo,
  narrow,
  obstacles,
  opened,
  ready,
  signIn,
  thereAre,
  visitor,
  wide,
} from "./person.ts";
import { at, consentOf, entryOf, firstOf, newcomer, newsOf, Office, send, services } from "./walk.ts";

const language = (page: Page) => asked(() => page.evaluate("document.documentElement.lang"));

/** The menu at the end of the bar, which is named after who is signed in and the account that the page shows. */
const menuOf = (page: Page, account: string) => page.getByRole("button", { name: `Account: ${account}`, exact: true });

/** Where somebody writes a new ticket, and a way from there to another page. */
const textOf = (page: Page) => page.locator("main form textarea").first();
const leaving = (page: Page) =>
  asked(() =>
    page
      .locator(`a[href="${at("/products")}"]`)
      .first()
      .click(),
  );

layer(services, {
  timeout: "2 minutes",
  excludeTestServices: true,
})("The pages for customers", (it) => {
  it.effect("make keys for programs of their own, which staff can shut out", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "de", viewport: wide });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const main = page.locator("main");
      yield* asked(() => page.goto(at("/account/keys"), { waitUntil: "networkidle" }));
      yield* asked(() => main.getByRole("link", { name: "Neuer Schlüssel" }).click());
      yield* asked(() => main.getByLabel("Zweck").fill("Statusseite"));
      yield* asked(() => main.getByRole("checkbox", { name: "Rechnungen, Zahlungen" }).check());
      yield* asked(() => main.getByRole("button", { name: "Schlüssel erstellen" }).click());

      const command = main.locator("code", { hasText: "curl" }).locator(".copyable > span").first();
      const [, authorization = "", trial = ""] =
        /^curl --header "Authorization: (.+)" (\S+)$/.exec(yield* asked(() => command.innerText())) ?? [];
      const client = yield* HttpClient.HttpClient;
      const statusOf = (path: string) =>
        Effect.map(client.get(new URL(at(path), trial).href, { headers: { authorization } }), ({ status }) => status);
      assert.strictEqual((yield* client.get(trial, { headers: { authorization } })).status, 200);
      assert.strictEqual(yield* statusOf("/api/invoices"), 200);
      assert.strictEqual(yield* statusOf("/api/services"), 403);
      yield* asked(() => main.getByRole("heading", { name: "Letzter Aufruf" }).waitFor());
      yield* asked(() => main.getByRole("button", { name: "Fertig" }).click());
      yield* asked(() => main.getByRole("heading", { name: "Statusseite", exact: true }).waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.deepStrictEqual(problems, []);

      const office = yield* opened(yield* Office);
      const session = yield* client.get(trial, { headers: { authorization } });
      const { id } = yield* Effect.flatMap(
        session.json,
        Schema.decodeUnknownEffect(Schema.Struct({ id: Schema.String })),
      );
      yield* asked(() => office.goto(at(`/admin/customers/${id}/profile`), { waitUntil: "networkidle" }));
      const row = office.locator("tbody tr").filter({ hasText: "Statusseite" });
      yield* asked(() => row.getByRole("button").last().click());
      yield* asked(() => entryIn(office, "Delete").click());
      yield* asked(() => office.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click());
      yield* asked(() => row.waitFor({ state: "detached" }));
      assert.strictEqual(yield* statusOf("/api/invoices"), 401);
    }).pipe(Effect.scoped),
  );

  it.effect("show a key that takes the place of another one until whoever made it has it", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "de", viewport: wide });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const main = page.locator("main");
      yield* asked(() => page.goto(at("/account/keys"), { waitUntil: "networkidle" }));
      yield* asked(() => main.getByRole("link", { name: "Neuer Schlüssel" }).click());
      yield* asked(() => main.getByLabel("Zweck").fill("Kennzahlen"));
      yield* asked(() => main.getByRole("checkbox", { name: "Rechnungen, Zahlungen" }).check());
      yield* asked(() => main.getByRole("button", { name: "Schlüssel erstellen" }).click());
      yield* asked(() => main.getByRole("button", { name: "Fertig" }).click());
      yield* asked(() => main.getByRole("link", { name: "Ersetzen" }).click());
      const form = page.getByRole("dialog");
      // By then the page knows that the key was replaced, which cannot be done twice.
      const known = page.waitForResponse((response) => String.endsWith("/api/account/keys")(response.url()));
      yield* asked(() => form.getByRole("button", { name: "Ersetzen" }).click());
      yield* asked(() => known);
      yield* asked(() => main.getByText("Ersetzt").first().waitFor());
      const key = form.locator("code").first();
      assert.match(yield* asked(() => key.innerText()), /^wsctl_/u);
      yield* asked(() => form.getByRole("button", { name: "Fertig" }).click());
      yield* asked(() => page.waitForURL(/\/account\/keys\/[^?]+$/u));
    }).pipe(Effect.scoped),
  );

  it.effect("keep what customers have written until they sign out, and ask before the rest is lost", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
      yield* signIn(context, url, "customer", hanako);
      const page = yield* opened(context);
      const text = textOf(page);
      const come = asked(() => page.goto(at("/tickets/new"), { waitUntil: "networkidle" }));
      const leave = leaving(page);
      yield* come;
      yield* asked(() => text.fill("Half a question"));
      // It is there again afterwards, so nobody is asked.
      yield* leave;
      yield* asked(() => page.waitForURL("**/products"));
      yield* come;
      assert.strictEqual(yield* asked(() => text.inputValue()), "Half a question");
      // What a department asks may be a secret, so that is not kept.
      const department = page.locator("main form select").first();
      const last = yield* asked(() => department.locator("option").last().getAttribute("value"));
      yield* asked(() => department.selectOption(last));
      yield* asked(() => page.locator('main form [name="questions.0.value"]').fill("example.com"));
      yield* leave;
      const question = page.getByRole("alertdialog");
      yield* asked(() => question.getByRole("button", { name: "キャンセル" }).click());
      assert.strictEqual(new URL(page.url()).pathname, at("/tickets/new"));
      yield* leave;
      yield* asked(() => question.getByRole("button", { name: "破棄する" }).click());
      yield* asked(() => page.waitForURL("**/products"));

      yield* asked(() => page.locator(".bar-end .menu-open").click());
      yield* asked(() => Promise.all([page.waitForEvent("load"), entryIn(page, "ログアウト").click()]));
      yield* signIn(context, url, "customer", hanako);
      yield* come;
      assert.strictEqual(yield* asked(() => text.inputValue()), "");
    }).pipe(Effect.scoped),
  );

  it.effect("ask before a text is lost that somebody has written over in another window", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
      yield* signIn(context, url, "customer", hanako);
      const come = Effect.gen(function* () {
        const page = yield* opened(context);
        yield* asked(() => page.goto(at("/tickets/new"), { waitUntil: "networkidle" }));
        return page;
      });
      const [first, second] = [yield* come, yield* come];
      yield* asked(() => textOf(first).fill("Where is my invoice?"));
      yield* asked(() => textOf(second).fill("How do I move a domain?"));
      yield* leaving(first);
      yield* asked(() => first.getByRole("alertdialog").getByRole("button", { name: "キャンセル" }).click());
      assert.strictEqual(yield* asked(() => textOf(first).inputValue()), "Where is my invoice?");
      // The browser has what was written last, so whoever leaves that is not asked.
      yield* leaving(second);
      yield* asked(() => second.waitForURL("**/products"));
    }).pipe(Effect.scoped),
  );

  it.effect("sign somebody out where they press it, also if their accounts are only there while they press", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      yield* Effect.forEach([wide, narrow], (viewport) =>
        Effect.gen(function* () {
          const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport });
          yield* signIn(context, url, "customer", hanako);
          const page = yield* opened(context);
          yield* asked(() => page.goto(at("/products"), { waitUntil: "networkidle" }));
          const held = yield* holding(page, (request) => String.endsWith("/api/accounts")(request.url()));
          const list = yield* held(asked(() => page.locator(".bar-end .menu-open").click()));
          yield* asked(() => entryIn(page, "ログアウト").hover());
          yield* asked(() => page.mouse.down());
          yield* asked(() => list.continue());
          yield* thereAre(page.locator(".menu-entry[aria-current]"), 1);
          yield* asked(() => Promise.all([page.waitForEvent("load"), page.mouse.up()]));
        }),
      );
    }).pipe(Effect.scoped),
  );

  it.effect("are read in the language that somebody chooses at their foot, who has it everywhere from then on", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const email = yield* newcomer("Polyglot");
      const enters = Effect.fnUntraced(function* () {
        const context = yield* visitor(yield* browsers, { baseURL: url, locale: "ja", viewport: wide });
        yield* signIn(context, url, "customer", email);
        return yield* opened(context);
      });
      const page = yield* enters();
      yield* asked(() => page.goto(at("/invoices"), { waitUntil: "networkidle" }));
      assert.strictEqual(yield* language(page), "en");
      const foot = page.locator("footer").getByRole("navigation", { name: "Language" });
      yield* asked(() => foot.getByRole("button", { name: "Français" }).click());
      yield* asked(() => page.getByRole("heading", { level: 1, name: "Factures" }).waitFor());
      assert.strictEqual(new URL(page.url()).pathname, at("/invoices"));
      // The mails of the account stay in its own, which the foot says from then on.
      const ofMails = page.locator("footer").getByRole("link", { name: /^E-mails et documents\s: English$/u });
      assert.strictEqual(yield* asked(() => ofMails.getAttribute("href")), at("/account"));

      const elsewhere = yield* enters();
      yield* asked(() => elsewhere.goto(at("/account"), { waitUntil: "networkidle" }));
      assert.strictEqual(yield* language(elsewhere), "fr");
      // What the account has is about something else, and says so.
      yield* asked(() => elsewhere.getByLabel("Langue des e-mails et des documents").waitFor());

      // The form about the person says it as well, and the page follows at once.
      yield* asked(() => elsewhere.goto(at("/account/security"), { waitUntil: "networkidle" }));
      yield* asked(() => elsewhere.getByLabel("Langue des pages").selectOption("de"));
      yield* asked(() =>
        Promise.all([
          elsewhere.waitForEvent("load"),
          elsewhere
            .locator("form")
            .filter({ has: elsewhere.locator("[name=language]") })
            .locator("button[type=submit]")
            .click(),
        ]),
      );
      assert.strictEqual(yield* language(elsewhere), "de");
    }).pipe(Effect.scoped),
  );

  it.effect("lead whoever is not signed in any more to the sign-in, but keep what is not saved", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const dialogs: Array<string> = [];
      page.on("dialog", (dialog) => {
        dialogs.push(dialog.type());
        void dialog.accept();
      });
      yield* asked(() => page.clock.install());
      const over = page.getByRole("alertdialog", { name: "Nicht angemeldet" });
      /** So long that every page has asked for something by itself. */
      const later = asked(() => page.clock.runFor("00:30"));

      yield* asked(() => page.goto(at("/tickets/new"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main form select").first().selectOption({ index: 1 }));
      const message = page.locator('main form [name="message"]');
      yield* asked(() => page.locator('main form [name="subject"]').fill("A question"));
      yield* asked(() => message.fill("Where do I begin?"));
      yield* asked(() => context.clearCookies());
      yield* later;
      // Whoever is still writing is left alone.
      assert.isFalse(yield* asked(() => over.isVisible()));
      const submit = asked(() => page.locator("main form button[type=submit]").click());
      yield* submit;
      const [door] = yield* asked(() =>
        Promise.all([context.waitForEvent("page"), over.getByRole("link", { name: "Anmelden" }).click()]),
      );
      yield* asked(() => door.waitForURL("**/login?next=*"));
      yield* later;
      yield* asked(() => over.waitFor({ state: "hidden" }));
      yield* signIn(context, url, "customer", lena);
      assert.strictEqual(yield* asked(() => message.inputValue()), "Where do I begin?");
      yield* submit;
      yield* asked(() => page.waitForURL(/\/tickets\/[A-Z\d]+$/u));
      assert.deepStrictEqual(dialogs, []);

      // Without anything to lose, the page makes way for the sign-in, which leads back to it.
      yield* asked(() => page.goto(at("/invoices"), { waitUntil: "networkidle" }));
      yield* asked(() => context.clearCookies());
      yield* later;
      yield* asked(() => page.waitForURL("**/login?next=*"));
      assert.deepStrictEqual(dialogs, []);
    }).pipe(Effect.scoped),
  );

  it.effect("let nobody be stopped on the way elsewhere once the session is over", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
      /** Has a session end on a page, from where somebody sets out just before the page hears of it, and arrives. */
      const settingOut = Effect.fnUntraced(function* (wanted: string, setOut: string, arrival: string) {
        yield* signIn(context, url, "customer", lena);
        const page = yield* opened(context);
        yield* asked(() => page.goto(at("/invoices"), { waitUntil: "networkidle" }));
        yield* ready(page);
        yield* asked(() => context.clearCookies());
        // What they want takes longer than the question that tells the page.
        const told = page.waitForResponse((answer) => answer.status() === 401);
        yield* asked(() =>
          page.route(wanted, (route) => told.then(() => page.waitForTimeout(500)).then(() => route.continue())),
        );
        yield* asked(() => page.evaluate(`void (${setOut}, window.dispatchEvent(new Event("focus")))`));
        yield* asked(() => page.waitForURL(arrival));
        // What is held back still needs the page, also if nobody waits for it any more.
        yield* asked(() => page.unrouteAll({ behavior: "wait" }));
      });
      yield* settingOut("**/store", `location.href = "${at("/store")}"`, "**/store");
      yield* settingOut(
        "**/api/tickets?*",
        `document.querySelector('header a[href="${at("/tickets")}"]').click()`,
        `**/login?next=${encodeURIComponent(at("/tickets"))}`,
      );
    }).pipe(Effect.scoped),
  );

  it.effect("are asked for what is new also while nobody is there, and say so", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      yield* Effect.forEach(
        [
          { side: "customer", email: lena, path: "/", polled: "**/api/sign-in/requests", isAskedAtOnce: true },
          // Notices come with the page.
          { side: "staff", email: staffEmail, path: "/admin", polled: "**/api/staff/notices", isAskedAtOnce: false },
        ] as const,
        ({ email, isAskedAtOnce, path, polled, side }) =>
          Effect.gen(function* () {
            const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
            yield* signIn(context, url, side, email);
            const page = yield* opened(context);
            yield* asked(() => page.clock.install());
            // On a busy machine the network is idle before the scripts begin, and what they ask for first is no answer here.
            yield* asked(() =>
              Promise.all([
                isAskedAtOnce ? page.waitForRequest(polled) : null,
                page.goto(at(path), { waitUntil: "networkidle" }),
              ]),
            );
            yield* ready(page);
            /** How many seconds ago somebody was there, as the page says when it next asks by itself. */
            const said = Effect.fnUntraced(function* (passes: string) {
              const [request] = yield* asked(() =>
                Promise.all([page.waitForRequest(polled), page.clock.fastForward(passes)]),
              );
              const told = yield* asked(() => request.headerValue(idleHeader));
              return Option.getOrThrow(Number.parse(told ?? ""));
            });
            assert.isAtLeast(yield* said("20:00"), 1200, side);
            yield* asked(() => page.keyboard.press("Shift"));
            assert.isAtMost(yield* said("02:00"), 200, side);
            // A real wheel turns some time after it was asked to.
            yield* Effect.forEach(["wheel", "touchmove", "pointerdown"], (sign) =>
              Effect.gen(function* () {
                assert.isAtLeast(yield* said("20:00"), 1200, side);
                yield* asked(() => page.locator("main").dispatchEvent(sign));
                assert.isAtMost(yield* said("02:00"), 200, `${side} ${sign}`);
              }),
            );
          }),
      );
    }).pipe(Effect.scoped),
  );

  it.effect("find the tickets of a customer by what was said in them, at an address that says so", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const rows = page.locator("main .list tbody tr");
      yield* asked(() => page.goto(at("/tickets"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("searchbox").fill("no ticket says this"));
      yield* asked(() => page.waitForURL("**/tickets?search=*"));
      yield* asked(() => page.locator("main .empty").waitFor());
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => rows.count()), 0);
      yield* asked(() => page.getByRole("searchbox").fill(""));
      yield* asked(() => page.waitForURL("**/tickets"));
      yield* asked(() => rows.first().waitFor());
      const views = page.locator("main .views a");
      yield* asked(() => views.last().click());
      yield* asked(() => page.waitForURL("**/tickets?turn=closed"));
      yield* asked(() => views.first().click());
      yield* asked(() => page.waitForURL("**/tickets"));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("find an article by its words, say whether it helped, and tell staff what nobody has written yet", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
      const page = yield* opened(context);
      const problems = listenTo(page);
      const main = page.locator("main");
      const find = (words: string) =>
        Effect.gen(function* () {
          yield* asked(() => main.getByRole("searchbox").fill(words));
          yield* asked(() => main.getByRole("button", { name: "Search" }).click());
        });
      yield* asked(() => page.goto(at("/help"), { waitUntil: "networkidle" }));
      yield* find("mail on a computer");
      yield* asked(() => main.getByRole("link", { name: "How to read your mail on a computer" }).click());
      yield* asked(() => main.getByRole("heading", { level: 2, name: "Servers" }).waitFor());
      yield* asked(() => main.getByText("993, SSL/TLS").waitFor());
      yield* asked(() => main.getByRole("link", { name: "Mail settings on one page", exact: true }).waitFor());
      yield* asked(() => main.getByRole("link", { name: "If it does not work" }).click());
      yield* asked(() => page.waitForURL("**/*#*"));
      const reached = yield* asked(() => main.locator(new URL(page.url()).hash).textContent());
      assert.strictEqual(reached, "If it does not work");
      yield* asked(() => main.getByRole("button", { name: "Helpful 38", exact: true }).click());
      yield* asked(() => main.getByRole("button", { name: "Helpful 39", exact: true, pressed: true }).waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);

      yield* asked(() => page.goto(at("/help"), { waitUntil: "networkidle" }));
      const noted = page.waitForResponse("**/api/missed-searches");
      yield* find("Kangaroos");
      yield* asked(() => main.getByText("Nothing found").waitFor());
      yield* asked(() => noted);
      const office = yield* open(url);
      yield* enter(office, "staff", staffEmail);
      const [missed] = yield* office.staff.staffContent.missedSearches();
      assert.deepInclude(missed, { search: "kangaroos", language: "en", times: 1 });
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("find their own tickets in the help too", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      yield* asked(() => page.goto(at("/help?search=Umlaute&kind=tickets"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main").getByRole("link", { name: "Umlaute im Domainnamen" }).click());
      yield* asked(() => page.waitForURL("**/tickets/*"));
    }).pipe(Effect.scoped),
  );

  it.effect("say the same of a ticket wherever they name it", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const ticket = "a[href*='/tickets/']";
      yield* asked(() => page.goto(at("/")));
      const line = page
        .locator("main .list tr")
        .filter({ has: page.locator(ticket) })
        .first();
      const said = yield* asked(() => line.locator(".status").innerText());
      const href = yield* asked(() => line.locator(ticket).getAttribute("href"));
      yield* asked(() => page.goto(at("/tickets")));
      const row = page.locator("main .list tr").filter({ has: page.locator(`a[href='${href}']`) });
      assert.strictEqual(yield* asked(() => row.locator(".status").first().innerText()), said);
      yield* asked(() => page.goto(href ?? ""));
      assert.strictEqual(yield* asked(() => page.locator("main .head .status").first().innerText()), said);
    }).pipe(Effect.scoped),
  );

  it.effect("say what they think of the help in a ticket, name who else gets it, close it and open it again", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const button = (name: string) => page.locator("main").getByRole("button", { name, exact: true });
      const press = (name: string) => asked(() => button(name).click());
      const pressed = (name: string, isPressed: boolean) =>
        asked(() => page.locator(`main button[aria-pressed=${isPressed}]`).getByText(name, { exact: true }).waitFor());
      yield* asked(() => page.goto(at("/tickets?turn=yours"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main .list tbody a").first().click());
      yield* press("Hilfreich");
      yield* pressed("Hilfreich", true);
      yield* press("Hilfreich");
      yield* pressed("Hilfreich", false);

      yield* asked(() => page.locator("main a[href$='?edit=copies']").click());
      const copies = page.locator("dialog[open]");
      yield* asked(() => copies.getByRole("checkbox", { name: /^Kanzlei/u }).check());
      yield* asked(() => copies.getByRole("button", { name: "Speichern" }).click());
      yield* asked(() => page.locator("main aside, main section").getByText("kanzlei@example.com").first().waitFor());

      yield* press("Anfrage schließen");
      yield* asked(() => button("Anfrage wieder öffnen").waitFor());
      assert.strictEqual(yield* asked(() => page.locator("main [name=message]").count()), 0);
      yield* press("Gut");
      yield* pressed("Gut", true);
      yield* press("Anfrage wieder öffnen");
      yield* asked(() => page.locator("main [name=message]").waitFor());
      yield* asked(() => page.locator("main .log").getByText("Wieder geöffnet").waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("send whoever has lost the link to a ticket another one, whether there is such a ticket or not", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      const page = yield* opened(context);
      const number = page.locator("main [name=number]");
      yield* asked(() => page.goto(at("/tickets/3UEDQ5LK?key=no-longer"), { waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => number.inputValue()), "3UEDQ5LK");
      // Without a key there is nothing that could be missing.
      const problems = listenTo(page);
      // Whoever is about to write finds the way there without knowing any address, and leaves the form for the help.
      yield* asked(() => page.goto(at("/tickets/new"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main").getByRole("link", { name: "Cancel" }).click());
      yield* asked(() => page.waitForURL(`**${at("/help")}`));
      yield* asked(() => page.goto(at("/tickets/new"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main").getByRole("link", { name: "Open an earlier ticket" }).click());
      yield* asked(() => page.waitForURL(`**${at("/tickets/link")}`));
      assert.strictEqual(yield* asked(() => number.inputValue()), "");
      yield* asked(() => page.goto(at("/tickets/3UEDQ5LK"), { waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => number.inputValue()), "3UEDQ5LK");
      assert.deepStrictEqual(yield* obstacles(page), []);
      const heading = yield* asked(() => page.locator("main h1").boundingBox());
      const email = yield* asked(() => page.locator("main [name=email]").boundingBox());
      assert.isBelow((heading?.y ?? 0) + (heading?.height ?? 0), email?.y ?? 0);
      yield* asked(() => page.locator("main [name=email]").fill("grace@example.org"));
      yield* asked(() => page.locator("main form button[type=submit]").click());
      yield* asked(() => page.locator("main [role=status]").waitFor());
      yield* asked(() => page.locator("main").getByRole("link", { name: "Sign in" }).click());
      yield* asked(() => page.waitForURL("**/login?next=*3UEDQ5LK*"));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("propose the articles that have the words of the subject while a ticket is written", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      const problems = listenTo(page);
      const subject = page.locator("main [name=subject]");
      const article = page.locator("main").getByRole("link", { name: "How to read your mail on a computer" });
      yield* asked(() => page.goto(at("/tickets/new"), { waitUntil: "networkidle" }));
      yield* asked(() => subject.fill("My mail does not arrive on my computer"));
      yield* asked(() => article.waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      // It is read beside what is written, which stays.
      const [beside] = yield* Effect.all([asked(() => page.waitForEvent("popup")), asked(() => article.click())], {
        concurrency: 2,
      });
      yield* asked(() =>
        beside.getByRole("heading", { level: 1, name: "How to read your mail on a computer" }).waitFor(),
      );
      assert.strictEqual(yield* asked(() => subject.inputValue()), "My mail does not arrive on my computer");
      yield* asked(() => subject.fill("zzz"));
      yield* asked(() => article.waitFor({ state: "detached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("offer what an answer links to in the store, with its price and the way to order it", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const office = yield* open(url);
      yield* enter(office, "staff", staffEmail);
      const { staffTickets } = office.staff;
      const { entries } = yield* staffTickets.list({ query: { search: "Startseite" } });
      const { id, number } = yield* Effect.fromNullishOr(entries[0]);
      const message = `[Business](${url}/store/web-hosting/business) with [a name](${url}/domain-search?name=toechterlein.de)`;
      yield* staffTickets.answer({ params: { id }, payload: yield* written(StaffReplyInput, { message }) });
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at(`/tickets/${number}`), { waitUntil: "networkidle" }));
      const offers = page.locator("main .message-staff .card");
      yield* asked(() => offers.getByRole("link", { name: "Business bestellen" }).waitFor());
      const domain = offers.filter({ hasText: "toechterlein.de" });
      yield* asked(() => domain.getByRole("button", { name: "In den Warenkorb" }).click());
      yield* asked(() => domain.getByRole("link", { name: "Im Warenkorb" }).waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("say what paid work in a ticket costs and what follows from it, and take the answer", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/tickets?search=Startseite"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main .list tbody a").first().click());
      yield* asked(() =>
        page
          .locator("main")
          .getByRole("link", { name: /annehmen: /u })
          .click(),
      );
      const offer = page.locator("dialog[open]");
      yield* asked(() => offer.getByText(/^8 Std\. ×/u).waitFor());
      yield* asked(() => offer.getByText("Neues Projekt „Neue Startseite“").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => offer.getByRole("button", { name: /^Zahlungspflichtig annehmen, höchstens /u }).click());
      yield* asked(() => offer.waitFor({ state: "detached" }));
      yield* asked(() => page.locator("main").getByText("Angenommen", { exact: true }).waitFor());
      assert.strictEqual(new URL(page.url()).search, "");
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("name a current issue to those whom it concerns, until they close it or it is over", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const office = yield* open(url);
      yield* enter(office, "staff", staffEmail);
      const { setup, staffContent, staffServices } = office.staff;
      const [server] = yield* setup.servers();
      const serverId = server?.id ?? null;
      const { entries } = yield* staffServices.list({ query: { search: "toechter.example", status: "active" } });
      yield* Effect.forEach(entries, ({ id }) =>
        Effect.gen(function* () {
          const service = yield* staffServices.get({ params: { id } });
          const payload = { ...Struct.omit(service, ["billing"]), serverId, firstAmount: service.first.amount };
          yield* staffServices.edit({ params: { id }, payload });
        }),
      );
      const title = "No mails on this server";
      const begun = DateTime.subtract(yield* DateTime.now, { hours: 1 });
      const update = {
        status: "investigating",
        body: { en: "We are looking for the cause." },
        endsAt: null,
        nextAt: null,
        isMailed: false,
      } as const;
      const issue = NetworkIssueInput.make({
        title: { en: title },
        kind: "outage",
        serverId,
        parts: ["mail"],
        priority: "high",
        startsAt: begun,
        assigneeId: null,
        update,
      });
      const id = yield* staffContent.addNetworkIssue({ payload: issue });

      const visit = Effect.fnUntraced(function* (email: string) {
        const context = yield* visitor(browser, { baseURL: url, locale: "en" });
        yield* signIn(context, url, "customer", email);
        return yield* opened(context);
      });
      /** Those of the pages that name the issue. */
      const naming = (page: Page, addresses: ReadonlyArray<string>) =>
        Effect.filter(addresses, (address) =>
          Effect.gen(function* () {
            yield* asked(() => page.goto(address));
            return (yield* asked(() => page.locator(".notices").getByRole("link", { name: title }).count())) > 0;
          }),
        );
      const pages = [at("/checkout"), at("/invoices"), at("/tickets")];

      const concerned = yield* visit(lena);
      yield* asked(() => concerned.goto(at("/invoices")));
      const invoice = yield* asked(() =>
        concerned.locator("main .list a[href*='/invoices/']").first().getAttribute("href"),
      );
      const theirs = [...pages, invoice ?? ""];
      assert.deepStrictEqual(yield* naming(concerned, theirs), theirs);
      assert.deepStrictEqual(yield* naming(yield* visit(hanako), pages), []);

      // The browser remembers what was closed, and another one does not know of it.
      yield* asked(() => concerned.waitForLoadState("networkidle"));
      yield* asked(() => concerned.locator(".notices li").filter({ hasText: title }).getByRole("button").click());
      yield* asked(() => concerned.getByRole("link", { name: title }).waitFor({ state: "detached" }));
      assert.deepStrictEqual(yield* naming(concerned, theirs), []);
      const elsewhere = yield* visit(lena);
      assert.deepStrictEqual(yield* naming(elsewhere, pages), pages);
      // It leads to all that was told of it, and to the service that it is about.
      yield* asked(() => elsewhere.waitForLoadState("networkidle"));
      yield* asked(() => elsewhere.getByRole("link", { name: title }).click());
      yield* asked(() => elsewhere.waitForURL(at(`/status/${id}`)));
      yield* asked(() => elsewhere.locator("main").getByText("We are looking for the cause.").waitFor());
      yield* asked(() =>
        elsewhere.locator("main dd").getByRole("link", { name: "toechter.example" }).first().waitFor(),
      );

      // Whoever is not signed in gets there from the page about the network, and sees no services.
      const guest = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en" }));
      yield* asked(() => guest.goto(at("/status"), { waitUntil: "networkidle" }));
      yield* asked(() => guest.locator("main").getByRole("link", { name: title }).click());
      yield* asked(() => guest.locator("main").getByText("We are looking for the cause.").waitFor());
      assert.strictEqual(yield* asked(() => guest.getByText("toechter.example").count()), 0);
      assert.deepStrictEqual(yield* obstacles(guest), []);

      // Whoever has a service there hears of it by mail until they say otherwise, of this issue or of all.
      yield* asked(() => elsewhere.getByRole("button", { name: "Abbestellen" }).click());
      yield* asked(() => elsewhere.getByRole("button", { name: "Abonnieren", exact: true }).waitFor());
      yield* asked(() => elsewhere.goto(at("/status"), { waitUntil: "networkidle" }));
      yield* asked(() => elsewhere.getByRole("link", { name: "Benachrichtigungen" }).click());
      const choices = elsewhere.getByRole("dialog");
      yield* asked(() => choices.getByRole("switch", { name: "Zusammenfassung" }).check());
      yield* asked(() => choices.getByRole("button", { name: "Speichern" }).click());
      yield* asked(() => choices.waitFor({ state: "detached" }));
      assert.strictEqual(new URL(elsewhere.url()).search, "");
      yield* asked(() => elsewhere.getByRole("link", { name: "Benachrichtigungen" }).click());
      yield* asked(() => choices.getByRole("switch", { name: "Zusammenfassung", checked: true }).waitFor());
      // Visitors have nothing to choose from. They leave an address, which gets a link.
      yield* asked(() => guest.goto(at("/status?do=follow"), { waitUntil: "networkidle" }));
      yield* asked(() => guest.getByLabel("Email address").fill("stranger@example.com"));
      yield* asked(() => guest.getByRole("button", { name: "Subscribe", exact: true }).click());
      yield* asked(() => guest.getByRole("dialog").getByRole("status").waitFor());

      yield* staffContent.tellOfNetworkIssue({ params: { id }, payload: { ...update, status: "resolved" } });
      assert.deepStrictEqual(yield* naming(elsewhere, pages), []);
    }).pipe(Effect.scoped),
  );

  it.effect("have their browser show what is new about the network, once it may, until they say otherwise", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", joao);
      // A browser that nobody sits in front of shows no notices, and has no maker who would take any for it.
      yield* asked(() =>
        context.addInitScript(() => {
          const point = Uint8Array.from({ length: 65 }, (_, index) => (index === 0 ? 4 : index));
          const agreed = {
            endpoint: "https://push.example.net/send/one",
            options: { applicationServerKey: null },
            getKey: (name: string) => (name === "auth" ? point.slice(0, 16) : point).buffer,
            unsubscribe: () => Promise.resolve(true),
          };
          Object.defineProperty(Notification, "permission", {
            get: () => localStorage.getItem("permission") ?? "default",
          });
          Object.assign(Notification, {
            requestPermission: () => Promise.resolve(localStorage.getItem("permission") ?? "denied"),
          });
          Object.assign(PushManager.prototype, {
            getSubscription: () => Promise.resolve(localStorage.getItem("agreed") === null ? null : agreed),
            subscribe: () => {
              localStorage.setItem("agreed", "");
              return Promise.resolve(agreed);
            },
          });
        }),
      );
      const page = yield* opened(context);
      const problems = listenTo(page);
      const choices = page.locator("dialog[open]");
      const box = choices.getByRole("checkbox", { name: "Notificações neste navegador" });
      const come = asked(() => page.goto(at("/status?do=follow"), { waitUntil: "networkidle" }));
      const save = Effect.gen(function* () {
        yield* asked(() => choices.getByRole("button", { name: "Salvar" }).click());
        yield* asked(() => choices.waitFor({ state: "detached" }));
      });
      const say = (permission: string) =>
        asked(() => page.evaluate((next) => localStorage.setItem("permission", next), permission));
      // Whoever does not let the browser show any is told so, and nothing changes.
      yield* come;
      yield* asked(() => box.click());
      yield* asked(() => choices.getByRole("alert").getByText("O navegador não permitiu notificações").waitFor());
      assert.isFalse(yield* asked(() => box.isChecked()));
      yield* say("denied");
      yield* come;
      yield* asked(() => choices.getByText("Bloqueadas nas configurações do navegador").waitFor());
      assert.isTrue(yield* asked(() => box.isDisabled()));

      yield* say("granted");
      yield* come;
      yield* asked(() => box.check());
      yield* asked(() => box.and(choices.locator(":enabled")).waitFor());
      yield* save;
      yield* come;
      yield* asked(() => box.waitFor());
      assert.isTrue(yield* asked(() => box.isChecked()));
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);

      // What arrives is shown by what runs in the browser without a page.
      const [worker] = context.serviceWorkers();
      assert.isDefined(worker);
      yield* asked(() =>
        worker.evaluate(() => {
          Object.assign(Reflect.get(self, "registration"), {
            showNotification: (title: string) => {
              Object.assign(self, { shown: title });
              return Promise.resolve();
            },
          });
        }),
      );
      const devices = yield* asked(() => context.newCDPSession(page));
      const registered = Effect.callback<string>((resume) => {
        devices.on("ServiceWorker.workerRegistrationUpdated", ({ registrations: [first] }) => {
          if (first !== undefined) resume(Effect.succeed(first.registrationId));
        });
      });
      const [registrationId] = yield* Effect.all([registered, asked(() => devices.send("ServiceWorker.enable"))], {
        concurrency: "unbounded",
      });
      const data = '{"title":"Manutenção","body":"Início: amanhã","tag":"one","data":"/status"}';
      yield* asked(() =>
        devices.send("ServiceWorker.deliverPushMessage", { origin: new URL(url).origin, registrationId, data }),
      );
      assert.strictEqual(yield* asked(() => worker.evaluate(() => Reflect.get(self, "shown"))), "Manutenção");

      yield* asked(() => box.uncheck());
      yield* save;
      yield* come;
      yield* asked(() => box.waitFor());
      assert.isFalse(yield* asked(() => box.isChecked()));
    }).pipe(Effect.scoped),
  );

  it.effect("let someone sign in with a passkey, and with a recovery code or another device where there is none", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      const page = yield* opened(context);
      const problems = listenTo(page);
      const devices = yield* asked(() => context.newCDPSession(page));
      yield* asked(() => devices.send("WebAuthn.enable"));
      const plugIn = asked(() =>
        devices.send("WebAuthn.addVirtualAuthenticator", {
          options: {
            protocol: "ctap2",
            transport: "internal",
            hasResidentKey: true,
            hasUserVerification: true,
            isUserVerified: true,
          },
        }),
      );
      const { authenticatorId } = yield* plugIn;
      /** Has the device answer what a page asks at once, or wait for somebody. */
      const hold = (enabled: boolean) =>
        asked(() => devices.send("WebAuthn.setAutomaticPresenceSimulation", { authenticatorId, enabled }));
      // The page is left first: one that is still asking would find itself signed out, load itself again, and so take the
      // place of the page that comes next.
      const fresh = Effect.gen(function* () {
        yield* asked(() => page.goto("about:blank"));
        yield* asked(() => context.clearCookies());
        yield* asked(() => page.goto(at("/login"), { waitUntil: "networkidle" }));
      });

      yield* signIn(context, url, "customer", joao);
      yield* asked(() => page.goto(at("/account/security"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main a[href*='edit=passkey']").click());
      const front = page.locator("dialog[open]");
      yield* asked(() => front.locator("[name=name]").fill("Work laptop"));
      yield* asked(() => front.locator("button[type=submit]").click());
      const code = yield* asked(() => front.locator("li code").first().innerText());
      // Once the codes are kept, the list says what is different now.
      yield* asked(() => front.getByRole("checkbox", { name: "Salvos" }).check());
      yield* asked(() => front.getByRole("button", { name: "Concluir" }).click());
      yield* asked(() => page.waitForURL(`${url}/account/security`));
      yield* asked(() => page.locator("main tr", { hasText: "Work laptop" }).waitFor());

      yield* hold(false);
      yield* fresh;
      // Somebody is there only once the button was pressed, and before it asks the device, which would wait for ever.
      const { promise: isThere, resolve: come } = Promise.withResolvers<void>();
      const requests = "**/api/sessions/customer/passkey/request";
      yield* asked(() => page.route(requests, (route) => isThere.then(() => route.continue())));
      const pressed = page.waitForRequest(requests);
      yield* asked(() => page.getByRole("button", { name: "Passkey" }).click());
      yield* asked(() => pressed);
      yield* hold(true);
      yield* Effect.sync(come);
      yield* asked(() => page.waitForURL(`${url}/`));

      // The browser offers it beside the address as well.
      yield* fresh;
      yield* asked(() => page.waitForURL(`${url}/`));

      yield* hold(false);
      yield* fresh;
      yield* asked(() => devices.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId }));
      yield* plugIn;
      yield* asked(() => page.locator("main [name=email]").fill(joao));
      yield* asked(() => page.locator("main [name=password]").fill(password));
      yield* asked(() => page.locator("main form button[type=submit]").click());
      yield* asked(() => page.getByRole("button", { name: "Passkey" }).click());
      yield* asked(() => page.getByText("No passkey used").waitFor());
      yield* asked(() => page.getByRole("button", { name: "Recovery code" }).click());
      yield* asked(() => page.locator("main [name=code]:focus").waitFor());
      yield* send(page, { code }, `${url}/`);

      // Another browser of theirs has none of it, and is let in by this one, which asks before any key answers it.
      const other = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      yield* asked(() => other.goto(at("/login"), { waitUntil: "networkidle" }));
      yield* asked(() => other.locator("main [name=email]").fill(joao));
      yield* asked(() => other.locator("main [name=password]").fill(password));
      yield* asked(() => other.locator("main form button[type=submit]").click());
      yield* asked(() => other.getByRole("link", { name: "Recover sign-in" }).click());
      yield* asked(() => other.getByRole("button", { name: "Request approval" }).click());
      const number = yield* asked(() => other.locator(".waiting-number").innerText());
      yield* asked(() => front.locator("h3:focus").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => front.getByRole("button", { name: number, exact: true }).click());
      yield* asked(() => other.waitForURL(`${url}/`));
      yield* asked(() => front.waitFor({ state: "detached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("connect an account at another service once they have shown who they are here, or make one with it", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const next = at("/invoices");
      const registers = true;
      const described = { slug: "aoi-id", provider: "Aoi ID", name: "Lena Schmidt", email: lena, registers, next };
      // The tests of the server have a service that answers. Here only what the server says of it is played.
      const back = Effect.gen(function* () {
        const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
        const page = yield* opened(context);
        const joined: Array<string> = [];
        const answer = (path: string, json: unknown) =>
          asked(() =>
            page.route(`**/api${path}`, (route) => {
              joined.push(`${route.request().method()} ${path}`);
              return route.fulfill({ json });
            }),
          );
        yield* answer("/elsewhere/customer/services/aoi-id/return", { _tag: "Unknown", next, registers });
        yield* answer("/elsewhere/customer/newcomer", described);
        yield* answer("/sign-in/services", { next });
        yield* asked(() => page.goto(at("/login/with/aoi-id?code=a&state=b"), { waitUntil: "networkidle" }));
        yield* asked(() => page.getByRole("heading", { name: "Connect Aoi ID", level: 1 }).waitFor());
        // What the service gave is of use once, and is not kept in the address.
        assert.strictEqual(new URL(page.url()).search, "");
        return { page, joined };
      });
      const { joined, page } = yield* back;
      const problems = listenTo(page);
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.getByRole("radio", { name: "Password" }).check({ force: true }));
      yield* asked(() => page.locator("main [name=password]").fill(password));
      assert.notInclude(joined, "POST /sign-in/services");
      yield* asked(() => page.getByRole("button", { name: "Connect", exact: true }).click());
      yield* asked(() => page.waitForURL(`${url}/invoices`));
      assert.include(joined, "POST /sign-in/services");
      yield* asked(() => page.getByRole("heading", { name: "Rechnungen", level: 1 }).waitFor());

      // The address is proposed, and a code goes there first, as nobody says that it is theirs.
      const { page: other } = yield* back;
      yield* asked(() => other.getByRole("radio", { name: "New account" }).check({ force: true }));
      yield* asked(() => other.waitForURL("**/login/with/aoi-id?do=register"));
      yield* asked(() => other.getByRole("button", { name: "Send code" }).waitFor());
      assert.strictEqual(yield* asked(() => other.locator("main [name=email]").inputValue()), lena);
      assert.deepStrictEqual(yield* obstacles(other), []);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("switch on and off with what they sign in, and are never left without anything", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", hanako);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/account/security"), { waitUntil: "networkidle" }));
      const front = page.locator("dialog[open]");
      const back = asked(() => page.waitForURL(`${url}/account/security`));
      const switchOf = (name: string) => page.getByRole("switch", { name, exact: true });
      const isOn = (name: string, on: boolean) =>
        asked(() => page.getByRole("switch", { name, exact: true, checked: on }).waitFor());
      const agree = asked(() => page.getByRole("alertdialog").getByRole("button").first().click());
      const keep = Effect.gen(function* () {
        yield* asked(() => front.getByRole("checkbox", { name: "保存済み" }).check());
        yield* asked(() => front.getByRole("button", { name: "完了" }).click());
        yield* back;
      });

      yield* asked(() => switchOf("認証アプリ").click());
      const key = yield* asked(() => front.locator("code").first().innerText());
      assert.deepStrictEqual(yield* obstacles(page), []);
      const code = yield* Totp.code(Redacted.make(String.replaceAll(/\s/g, "")(key)));
      yield* asked(() => front.locator(".digit").first().focus());
      yield* asked(() => page.keyboard.type(code));
      const codes = front.locator("li code");
      const [first] = yield* asked(() =>
        codes
          .first()
          .waitFor()
          .then(() => codes.allInnerTexts()),
      );
      yield* keep;
      yield* isOn("認証アプリ", true);

      // Codes that take the place of others are kept or left, and until then those of before are there.
      const renewal = page.locator("main a[href$='edit=codes']");
      yield* asked(() => renewal.click());
      yield* asked(() => codes.first().waitFor());
      assert.notInclude(yield* asked(() => codes.allInnerTexts()), first);
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => front.getByRole("link", { name: "キャンセル" }).click());
      yield* back;
      yield* asked(() => renewal.click());
      yield* keep;

      yield* asked(() => switchOf("パスワード").click());
      yield* agree;
      yield* isOn("パスワード", false);
      // What is left is a code from a mail, which stays.
      yield* asked(() =>
        page.getByRole("switch", { name: "メールのコード", exact: true, checked: true, disabled: true }).waitFor(),
      );
      yield* asked(() => switchOf("パスワード").click());
      yield* asked(() => front.locator("[name=password]").fill("a long way to Sendai"));
      yield* asked(() => front.locator("button[type=submit]").click());
      yield* back;
      yield* isOn("パスワード", true);

      yield* asked(() => switchOf("メールのコード").click());
      yield* agree;
      yield* isOn("メールのコード", false);
      yield* asked(() => switchOf("ログイン方法の変更").click());
      yield* isOn("ログイン方法の変更", false);
      yield* asked(() => switchOf("認証アプリ").click());
      yield* agree;
      yield* isOn("認証アプリ", false);
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      yield* isOn("メールのコード", false);
      yield* isOn("ログイン方法の変更", false);
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("are told below the field what was wrong, and go on typing there", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      const page = yield* opened(context);
      yield* asked(() => page.goto(at("/login"), { waitUntil: "networkidle" }));
      const secret = page.locator("main [name=password]");
      yield* asked(() => page.locator("main [name=email]").fill("nobody@example.com"));
      yield* asked(() => secret.fill("not the right one"));
      yield* asked(() => page.locator("main form button[type=submit]").click());
      yield* asked(() => page.locator("main [name=password][aria-invalid]:focus").waitFor());
      assert.strictEqual(yield* asked(() => secret.inputValue()), "");
      yield* asked(() => page.locator("main .field-problem", { hasText: "9" }).waitFor());

      // The address is known already, whether or not it is anybody's.
      yield* asked(() => page.getByRole("button", { name: "Email code" }).click());
      yield* asked(() => page.waitForURL(`${url}/login/code`));
      assert.strictEqual(yield* asked(() => page.locator("main [name=email]").count()), 0);
      yield* asked(() => page.locator("main .digit:focus").waitFor());
      yield* asked(() => page.keyboard.type("123456"));
      yield* asked(() => page.locator("main .field-problem", { hasText: "4" }).waitFor());
      yield* asked(() => page.locator("main .digit:focus").waitFor());
      assert.strictEqual(yield* asked(() => page.locator("main .digit").first().inputValue()), "");
      // What was begun is still there after the page was loaded again, until somebody takes another address.
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("button", { name: "Change" }).click());
      yield* asked(() => page.locator("main [name=email]").waitFor());
    }).pipe(Effect.scoped),
  );

  it.effect("say which application has sent somebody to sign in, however they do", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      const page = yield* opened(context);
      const consent = yield* consentOf(context, url, { name: "Wiki", address: "https://wiki.example" });
      yield* asked(() => page.goto(consent));
      const told = page.locator("main hgroup", { hasText: "To continue to Wiki (wiki.example)" });
      yield* asked(() => page.waitForURL("**/login?next=*"));
      yield* asked(() => told.waitFor());
      yield* asked(() => page.getByRole("link", { name: "Create account" }).click());
      yield* asked(() => page.waitForURL("**/register?next=*"));
      yield* asked(() => told.waitFor());

      // Nobody but wsctl says which one it is.
      yield* asked(() => page.goto(at("/login?next=/consent?request=Wiki"), { waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => page.locator("main hgroup").innerText()), "Sign in");
    }).pipe(Effect.scoped),
  );

  it.effect("are offered another code once nobody can try the one that was sent any more", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      yield* asked(() => page.goto(at("/login/code"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main input[type=email]").fill(lena));
      yield* asked(() => page.getByRole("button", { name: "Send code" }).click());
      const digits = page.locator("main .digit");
      yield* Effect.forEach(["4 attempts", "3 attempts", "2 attempts", "1 attempt", "no attempts"], (left) =>
        Effect.gen(function* () {
          yield* asked(() => digits.first().pressSequentially("000000"));
          yield* asked(() => page.locator("main").getByText(`Wrong code; ${left} left`).waitFor());
        }),
      );
      // Whatever is typed then could only be refused.
      assert.strictEqual(yield* asked(() => digits.count()), 0);
      yield* asked(() => page.getByRole("button", { name: "Send code" }).click());
      yield* asked(() => digits.first().waitFor());
    }).pipe(Effect.scoped),
  );

  it.effect("take back what one of several applications may know", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.route("https://*.example/**", (route) => route.fulfill({ body: "Back" })));
      yield* Effect.forEach(["Forum", "Wiki"], (name) =>
        Effect.gen(function* () {
          const address = `https://${String.toLowerCase(name)}.example`;
          const consent = yield* consentOf(context, url, { name, address });
          yield* asked(() => page.goto(consent, { waitUntil: "networkidle" }));
          yield* asked(() => page.locator("main").getByRole("button", { name: "Erlauben" }).click());
          yield* asked(() => page.waitForURL(`${address}/**`));
        }),
      );
      yield* asked(() => page.goto(at("/account/security"), { waitUntil: "networkidle" }));
      const allowed = page.locator("main tr:has(a[rel~=external])");
      const forum = allowed.filter({ hasText: "Forum" });
      yield* asked(() => forum.getByRole("button").click());
      yield* asked(() => page.getByRole("alertdialog").getByRole("button").first().click());
      yield* asked(() => forum.waitFor({ state: "detached" }));
      yield* asked(() => allowed.filter({ hasText: "Wiki" }).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("sign in again where an application wants to be sure that it is them", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const address = "https://bank.example";
      const consent = yield* consentOf(context, url, { name: "Bank", address, prompt: "login" });
      yield* asked(() => page.goto(consent, { waitUntil: "networkidle" }));
      const main = page.locator("main");
      assert.strictEqual(yield* asked(() => main.getByRole("button", { name: "Erlauben" }).count()), 0);
      yield* asked(() => main.getByRole("button", { name: "Neu anmelden" }).click());
      yield* asked(() => page.waitForURL(`${url}/login?**`));
      yield* signIn(context, url, "customer", lena);
      yield* asked(() => page.goto(consent, { waitUntil: "networkidle" }));
      yield* asked(() => main.getByRole("button", { name: "Erlauben" }).waitFor());
    }).pipe(Effect.scoped),
  );

  it.effect("let somebody in for one website and some time, change what they may do, and take it back", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const member = "agentur@example.com";
      yield* asked(() => page.goto(at("/account/members"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main").getByRole("link", { name: "Mitglied hinzufügen" }).click());
      const form = page.locator("dialog[open]");
      yield* asked(() => form.getByLabel("E-Mail-Adresse").fill(member));
      yield* asked(() => form.getByRole("radio", { name: "Rechnungen und Zahlungen" }).check());
      yield* asked(() => form.getByLabel("Bereich").selectOption("toechter.example"));
      yield* asked(() => form.getByLabel("Zugang bis").fill("2099-01-31"));
      yield* asked(() => form.getByRole("button", { name: "Senden" }).click());
      // Invoices are about the whole account.
      yield* asked(() => form.locator("[aria-invalid=true]").first().waitFor());
      yield* asked(() => form.getByRole("radio", { name: "Technik" }).check());
      yield* asked(() => form.getByRole("button", { name: "Senden" }).click());
      const row = page.locator("main tbody tr").filter({ hasText: member });
      yield* asked(() => row.getByText("toechter.example").waitFor());
      assert.include(yield* asked(() => row.innerText()), "Technik");

      yield* asked(() => row.getByRole("link", { name: member }).click());
      const may = (name: string) => page.getByRole("group", { name: "Domains" }).getByRole("checkbox", { name });
      yield* asked(() => may("Ansehen").uncheck());
      // Whoever does not see domains does not change them either.
      assert.isFalse(yield* asked(() => may("Nameserver, Transfersperre, Verlängerung").isChecked()));
      assert.strictEqual(yield* asked(() => page.getByLabel("Rolle").inputValue()), "chosen");
      yield* asked(() => page.locator("main").getByRole("button", { name: "Speichern" }).click());
      yield* asked(() => page.locator(".toasts .toast", { hasText: "Gespeichert" }).waitFor());
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.isFalse(yield* asked(() => may("Ansehen").isChecked()));

      yield* asked(() => page.locator("main").getByRole("button", { name: "Löschen" }).click());
      yield* asked(() => page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click());
      yield* asked(() => page.waitForURL("**/account/members"));
      yield* asked(() => row.waitFor({ state: "detached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("fill in their profile in one form, and see beside it what follows from another country", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/account"), { waitUntil: "networkidle" }));
      const main = page.locator("main");
      const letterhead = main.locator(".paper");
      const effects = main.getByRole("heading", { name: "Auswirkungen" });
      const country = main.getByLabel("Land oder Region");
      assert.include(yield* asked(() => letterhead.innerText()), "Deutschland");
      assert.strictEqual(yield* asked(() => effects.count()), 0);

      yield* asked(() => country.selectOption("FR"));
      yield* asked(() => effects.waitFor());
      yield* asked(() => main.getByRole("row", { name: /Steuern \/ Monat/ }).waitFor());
      yield* asked(() => letterhead.getByText("Frankreich").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => country.selectOption("DE"));
      yield* asked(() => effects.waitFor({ state: "detached" }));

      const company = "Schmidt & Söhne GmbH";
      const field = main.getByLabel("Firma");
      const before = yield* asked(() => field.inputValue());
      yield* asked(() => field.fill(company));
      yield* asked(() => letterhead.getByText(company).waitFor());
      yield* asked(() => main.getByRole("button", { name: "Speichern" }).click());
      yield* asked(() => page.locator(".toasts .toast", { hasText: "Gespeichert" }).waitFor());
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => field.inputValue()), company);
      yield* asked(() => main.getByText("Kontodaten geändert: Firma").first().waitFor());
      yield* asked(() => field.fill(before));
      yield* asked(() => main.getByRole("button", { name: "Speichern" }).click());
      yield* asked(() => page.locator(".toasts .toast", { hasText: "Gespeichert" }).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "read what is still open before they can close their account, and have none any more once it is closed",
    () =>
      Effect.gen(function* () {
        const { url } = yield* Installation;
        const email = yield* newcomer("Noor");
        const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
        yield* signIn(context, url, "customer", lena);
        const page = yield* opened(context);
        yield* asked(() => page.goto(at("/account"), { waitUntil: "networkidle" }));
        yield* asked(() => page.getByRole("link", { name: "Konto schließen" }).click());
        const front = page.locator("dialog[open]").first();
        yield* asked(() => front.getByText("Noch offen").first().waitFor());
        yield* asked(() => front.getByRole("link", { name: "toechter.de" }).waitFor());
        assert.strictEqual(yield* asked(() => front.getByRole("button", { name: "Konto schließen" }).count()), 0);
        // All of it can be ended together, and is told before what becomes of it.
        yield* asked(() => front.getByRole("button", { name: "Alle Dienste und Domains beenden" }).click());
        yield* asked(() => page.getByRole("alertdialog").getByText("Alle bleiben bis zum Ende").waitFor());

        const other = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
        yield* signIn(other, url, "customer", email);
        const own = yield* opened(other);
        yield* asked(() => own.goto(at("/account?edit=closing"), { waitUntil: "networkidle" }));
        yield* asked(() => own.locator("dialog[open]").getByRole("button", { name: "Close account" }).click());
        yield* asked(() => own.waitForURL("**/accounts?closed=yes"));
        yield* asked(() => own.getByText("Account closed").waitFor());
        yield* asked(() => own.getByText("No accounts").waitFor());
        yield* asked(() => own.goto(at("/account")));
        yield* asked(() => own.waitForURL("**/accounts?*"));
      }).pipe(Effect.scoped),
  );

  it.effect("keep every mail to read and to send again, and take back what was to be signed", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const staff = yield* Office;
      const { id } = yield* firstOf(staff, "customers?search=lena");
      const input = yield* Schema.encodeEffect(Schema.fromJsonString(FileInput))({
        title: "Vertrag 2027",
        standing: "to_sign",
        signBy: CalendarDate.make("2027-01-31"),
        serviceId: null,
      });
      const contract = { name: "vertrag.pdf", mimeType: "application/pdf", buffer: Buffer.from("To be signed") };
      const added = yield* asked(() =>
        staff.request.post(at(`/api/staff/customers/${id}/files`), {
          headers: { "sec-fetch-site": "same-origin" },
          multipart: { input, files: contract },
        }),
      );
      assert.isTrue(added.ok());

      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const main = page.locator("main");
      const entry = main.locator(".pane-entry");
      yield* asked(() => page.goto(at("/account/mails?kind=invoice"), { waitUntil: "networkidle" }));
      const invoiceOf = (name: string) =>
        Effect.gen(function* () {
          yield* asked(() =>
            main
              .getByRole("link", { name: new RegExp(`^${name}, .*, fällig am`, "u") })
              .first()
              .click(),
          );
          yield* asked(() => entry.getByRole("heading", { name }).waitFor());
          yield* asked(() => page.waitForURL("**/account/mails?kind=invoice&open=*"));
          // What the mail led to is a link again, and so is what it is about.
          yield* thereAre(entry.getByRole("link", { name, exact: true }), 1);
          yield* asked(() => entry.locator('.written a[href*="/invoices/"]').first().waitFor());
        });
      const again = entry.getByRole("button", { name: "Erneut senden" });
      yield* invoiceOf("Rechnung INV-1");
      assert.strictEqual(yield* asked(() => again.count()), 0, "nobody is asked again to pay what is paid");
      yield* invoiceOf("Rechnung INV-2");
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => again.click());
      yield* asked(() => page.locator(".toasts .toast", { hasText: "E-Mail erneut gesendet" }).waitFor());

      yield* asked(() =>
        main
          .getByRole("link", { name: /^Dateien/ })
          .first()
          .click(),
      );
      const row = main.getByRole("row", { name: /Vertrag 2027/ });
      yield* asked(() => row.first().getByText("Zu unterschreiben").waitFor());
      yield* asked(() => row.getByRole("link", { name: "Hochladen" }).click());
      const front = page.locator("dialog[open]").first();
      const submit = asked(() => front.getByRole("button", { name: "Hochladen" }).click());
      yield* submit;
      yield* asked(() => front.getByText("Pflichtfeld").waitFor());
      yield* asked(() =>
        front
          .locator('input[type="file"]')
          .setInputFiles({ ...contract, name: "unterschrieben.pdf", buffer: Buffer.from("Signed") }),
      );
      yield* submit;
      yield* asked(() => page.locator(".toasts .toast", { hasText: "Datei hochgeladen" }).waitFor());
      yield* asked(() => row.nth(1).getByText("Unterschrieben").waitFor());
      assert.strictEqual(yield* asked(() => row.getByRole("link", { name: "Hochladen" }).count()), 0);
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("let whoever has the link of a mail with news choose how many there are, and take that back", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const address = yield* newsOf(joao);
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide });
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(address, { waitUntil: "networkidle" }));
      const main = page.locator("main");
      yield* asked(() => main.getByText(joao).waitFor());
      const chosen = asked(() => main.getByRole("radio", { checked: true }).getAttribute("value"));
      const before = yield* chosen;
      yield* asked(() => main.getByRole("radio", { name: "One per quarter" }).check());
      yield* asked(() => main.getByRole("button", { name: "Save" }).click());
      const toast = page.locator(".toasts .toast", { hasText: "Saved" });
      yield* asked(() => toast.waitFor());
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.notStrictEqual(yield* chosen, before);

      yield* asked(() => main.getByRole("radio", { name: "None" }).check());
      yield* asked(() => main.getByRole("button", { name: "Save" }).click());
      yield* asked(() => toast.getByRole("button", { name: "Undo" }).click());
      yield* asked(() => page.locator(".toasts .toast", { hasText: "Undone" }).waitFor());
      yield* asked(() => main.getByRole("radio", { name: "One per quarter", checked: true }).waitFor());
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.isTrue(yield* asked(() => main.getByRole("radio", { name: "One per quarter" }).isChecked()));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("say in one table who gets which mails, and to whom invoices are written", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const contact = "Buchhaltung Nord";
      yield* asked(() => page.goto(at("/account/contacts"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main").getByRole("link", { name: "Neuer Kontakt" }).click());
      const form = page.locator("dialog[open]");
      yield* asked(() => form.getByLabel("Name oder Firma").fill(contact));
      yield* asked(() => form.getByLabel("E-Mail-Adresse").fill("nord@example.com"));
      yield* asked(() => form.getByRole("checkbox", { name: "Support" }).check());
      yield* asked(() => form.getByRole("switch", { name: "Name auf Rechnungen" }).check());
      yield* asked(() => form.getByRole("button", { name: "Speichern" }).click());
      // Without an address nobody can write an invoice to them.
      yield* asked(() => form.locator("[aria-invalid=true]").first().waitFor());
      yield* asked(() => form.getByLabel("Straße und Hausnummer").fill("Hafenstraße 3"));
      yield* asked(() => form.getByLabel("Postleitzahl").fill("50667"));
      yield* asked(() => form.locator("[autocomplete=address-level2]").fill("Köln"));
      yield* asked(() => form.getByRole("button", { name: "Speichern" }).click());

      const row = page.locator("main tbody tr").filter({ hasText: contact });
      yield* asked(() => row.waitFor());
      const payer = page.locator("main").getByLabel("Name auf Rechnungen");
      const chosen = asked(() => payer.locator("option:checked").innerText());
      assert.strictEqual(yield* chosen, contact);

      const box = (kind: string, name: string) => page.getByRole("checkbox", { name: `${kind} an ${name}` });
      // The whole cell belongs to the box.
      const press = (kind: string, name: string) => asked(() => page.getByTitle(`${kind} an ${name}`).click());
      const toast = (text: string) => page.locator(".toasts .toast", { hasText: text });
      assert.isTrue(yield* asked(() => box("Support", contact).isChecked()));
      yield* press("Domains", contact);
      yield* asked(() => toast(`${contact} erhält jetzt: Domains`).waitFor());
      yield* press("Support", contact);
      const stopped = toast(`${contact} erhält nicht mehr: Support`);
      yield* asked(() => stopped.getByRole("button", { name: "Rückgängig" }).click());
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.isTrue(yield* asked(() => box("Domains", contact).isChecked()));
      assert.isTrue(yield* asked(() => box("Support", contact).isChecked()));
      // The operator leaves no choice, so the address of the account gets everything.
      assert.isTrue(yield* asked(() => page.getByTitle("Domains: immer an diese Adresse").isDisabled()));

      yield* asked(() => payer.selectOption({ label: "Lena Schmidt" }));
      yield* asked(() => page.locator("main").getByRole("button", { name: "Speichern" }).click());
      yield* asked(() => toast("Gespeichert").waitFor());
      yield* asked(() => row.getByRole("button", { name: contact }).click());
      yield* asked(() => row.getByRole("button", { name: "Löschen" }).click());
      yield* asked(() => page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click());
      yield* asked(() => row.waitFor({ state: "detached" }));
      assert.strictEqual(yield* chosen, "Lena Schmidt");
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("show one account in each tab, and change nothing in another one", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const email = yield* newcomer("Robin");
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", email);
      const first = yield* opened(context);
      const problems = listenTo(first);
      const club = "Rowing club";
      yield* asked(() => first.goto(at("/accounts?do=new"), { waitUntil: "networkidle" }));
      const form = first.locator("dialog[open]");
      yield* asked(() => form.getByLabel("Name", { exact: true }).fill(club));
      yield* asked(() => form.getByRole("button", { name: "Create" }).click());
      yield* asked(() => menuOf(first, `Robin · ${club}`).waitFor());
      assert.isTrue(new URL(first.url()).searchParams.has("account"));

      // The first of both goes on in the next tab, and is the one that was chosen last from then on.
      const next = yield* opened(context);
      yield* asked(() => next.goto(at("/accounts"), { waitUntil: "networkidle" }));
      const row = (name: string) => next.locator("main tbody tr").filter({ hasText: name });
      assert.include(yield* asked(() => row(club).innerText()), "Owner");
      assert.deepStrictEqual(yield* obstacles(next), []);
      yield* asked(() => row("Robin").getByRole("link", { name: "Robin", exact: true }).first().click());
      yield* asked(() => menuOf(next, "Robin").waitFor());

      const renamed = "Rowing club of 1890";
      yield* asked(() => first.goto(at("/account"), { waitUntil: "networkidle" }));
      yield* asked(() => menuOf(first, "Robin").waitFor());
      yield* asked(() => menuOf(first, "Robin").click());
      yield* asked(() => first.getByRole("link", { name: club }).click());
      yield* asked(() => menuOf(first, `Robin · ${club}`).waitFor());
      yield* asked(() => next.reload({ waitUntil: "networkidle" }));
      yield* asked(() => menuOf(next, "Robin").waitFor());

      yield* asked(() => first.getByRole("link", { name: "Account", exact: true }).first().click());
      const profile = first.locator("main");
      yield* asked(() => profile.getByLabel("Name", { exact: true }).fill(renamed));
      yield* asked(() => profile.getByRole("button", { name: "Save" }).click());
      yield* asked(() => first.locator(".toasts .toast", { hasText: "Saved" }).waitFor());
      yield* asked(() => first.reload({ waitUntil: "networkidle" }));
      yield* asked(() => menuOf(first, `Robin · ${renamed}`).waitFor());
      yield* asked(() => next.reload({ waitUntil: "networkidle" }));
      yield* asked(() => menuOf(next, "Robin").click());
      yield* asked(() => next.getByRole("link", { name: renamed }).waitFor());
      yield* thereAre(next.locator(".menu-entry[aria-current]"), 1);
      assert.include(yield* asked(() => next.locator(".menu-entry[aria-current]").innerText()), "Robin");
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("ask who came in by a link who they are, before they do what weighs much", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const page = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en" }));
      const entry = yield* entryOf();
      yield* asked(() => page.goto(entry));
      yield* asked(() => page.waitForURL("**/invoices"));
      // It lets nobody in again, and says that it was used.
      yield* asked(() => page.goto(entry));
      yield* asked(() => page.locator("main .status-bad").waitFor());
      yield* asked(() => page.goto(at("/account"), { waitUntil: "networkidle" }));
      const allowed = page.getByRole("switch", { name: "Anmeldelinks" });
      const dialog = page.locator("dialog[open]:has([name=password])");
      const before = yield* asked(() => allowed.isChecked());
      const turn = asked(() => allowed.click());
      const confirming = (shown: string) =>
        Effect.andThen(
          asked(() => dialog.locator("[name=password]").fill(shown)),
          asked(() => dialog.locator("button[type=submit]").click()),
        );
      yield* turn;
      yield* asked(() => dialog.getByRole("button", { name: "Abbrechen" }).click());
      yield* asked(() => page.locator(".toasts .toast").waitFor());
      assert.strictEqual(yield* asked(() => allowed.isChecked()), before);
      yield* turn;
      yield* confirming("something else");
      yield* asked(() => dialog.getByRole("alert").waitFor());
      yield* confirming(password);
      yield* asked(() => page.locator(".toasts .toast", { hasText: before ? "Nicht erlaubt" : "Erlaubt" }).waitFor());
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => allowed.isChecked()), !before);
      // From now on they are the person whom the link was made for.
      yield* asked(() => page.goto(at("/account/security")));
      yield* asked(() => page.getByRole("heading", { level: 1, name: "Anmeldung und Sicherheit" }).waitFor());
    }).pipe(Effect.scoped),
  );
});
