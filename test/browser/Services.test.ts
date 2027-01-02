/** What customers do with what they have, and where a page leads that has nothing for them. */
import { NodeHttpClient } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Deferred, Effect, Function, Layer, Ref, Schema, String, Struct } from "effect";
import { Digest } from "effect/crypto";
import type { BrowserContextOptions, Locator, Page } from "playwright-core";

import { open, password, signIn as enter } from "#demo/Browser";
import { hanako, joao, lena, staffEmail } from "#demo/Sample";
import { Reinstallation } from "#domain/Machines";
import { HostName } from "#domain/Text";

import { edKey } from "../support/keys.ts";
import { Installation, path } from "./installation.ts";
import {
  asked,
  browsers,
  cutOff,
  entryIn,
  isInSight,
  listenTo,
  obstacles,
  opened,
  settled,
  signIn,
  thereAre,
  visitor,
  wide,
} from "./person.ts";
import { newcomer, Office, serverOf } from "./walk.ts";

const at = (page: string) => `${path}${page}`;
const phone = { width: 390, height: 844 };

/** The buttons of a page that stand out, without those of a form in front of it. */
const outstanding = "main .button-main:visible";

/** Somebody at the first page, signed in if they are named. */
const arriving = Effect.fn("arriving")(function* (email: string | null, options: BrowserContextOptions = {}) {
  const { url } = yield* Installation;
  // The panel has a certificate that it signed itself.
  const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", ignoreHTTPSErrors: true, ...options });
  if (email !== null) yield* signIn(context, url, "customer", email);
  const page = yield* opened(context);
  return { page, problems: listenTo(page) };
});

const go = (page: Page, address: string) => asked(() => page.goto(at(address)));
const press = (page: Page, name: string) => asked(() => page.getByRole("button", { name, exact: true }).click());
const follow = (page: Page, name: string) => asked(() => page.getByRole("link", { name, exact: true }).click());
const pathOf = (page: Page) => String.slice(path.length)(new URL(page.url()).pathname);

/** Whether a page is right on a phone and on a wide screen. A form in front of it has a main button of its own. */
const looksRightOn = (page: Page, problems: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const most = (yield* asked(() => page.locator("dialog[open]").count())) + 1;
    for (const viewport of [phone, wide]) {
      yield* asked(() => page.setViewportSize(viewport));
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page)), ...(yield* cutOff(page))], [], page.url());
      assert.isAtMost(yield* asked(() => page.locator(outstanding).count()), most, page.url());
    }
  });

/** Where links lead. */
const leadsOf = (links: Locator) =>
  asked(() =>
    // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
    links.evaluateAll((all) => all.map((link) => link.getAttribute("href") ?? "")),
  );

/** The sample, whose customers read English here, as this file does. */
const reading = Layer.effectDiscard(
  Effect.gen(function* () {
    const { url } = yield* Installation;
    yield* Effect.forEach(
      [
        { email: lena, name: "Lena Schmidt" },
        { email: joao, name: "João Souza" },
      ],
      Effect.fnUntraced(function* ({ email, name }) {
        const client = yield* open(url);
        yield* enter(client, "customer", email);
        yield* client.customer.self.edit({ payload: { name, language: "en" } });
      }),
    );
  }),
);

const services = Layer.merge(reading, Office.layer).pipe(
  Layer.provideMerge(Installation.layer),
  Layer.provideMerge(Layer.merge(NodeHttpClient.layerNodeHttp, Digest.layerWebCrypto)),
);

layer(services, { timeout: "2 minutes", excludeTestServices: true })("Customers", (it) => {
  it.effect("get into the panel of a service from the top of its page, on a wide screen and on a phone", () =>
    Effect.gen(function* () {
      for (const viewport of [wide, phone]) {
        const { page, problems } = yield* arriving(lena, { viewport });
        yield* go(page, "/sites");
        yield* asked(() => page.getByRole("link", { name: "toechter.example", exact: true }).click());
        const entrance = page.getByRole("button", { name: "Control panel" });
        yield* asked(() => entrance.waitFor());
        assert.isTrue(yield* isInSight(page, entrance));
        assert.deepStrictEqual(yield* asked(() => page.locator(outstanding).allInnerTexts()), ["Control panel"]);
        assert.deepStrictEqual([...problems, ...(yield* obstacles(page)), ...(yield* cutOff(page))], []);
        yield* asked(() => entrance.click());
        yield* asked(() => page.waitForURL("https://127.0.0.1:*/cpsess/**"));
      }
    }).pipe(Effect.scoped),
  );

  it.effect("let somebody else into the panel of a website for a while, who needs no account", () =>
    Effect.gen(function* () {
      const nora = "nora@example.net";
      const { passOf, url } = yield* Installation;
      const { page, problems } = yield* arriving(lena);
      const main = page.locator("main");
      yield* go(page, "/sites/toechter.example/access");
      const given = main.locator("section", { has: page.getByRole("heading", { name: "Temporary access" }) });
      yield* asked(() => given.getByRole("textbox", { name: /^Email address/u }).fill(nora));
      yield* asked(() => given.getByRole("combobox", { name: "Duration" }).selectOption({ label: "3 days" }));
      yield* press(page, "Send link");
      yield* asked(() => page.getByText("Link sent", { exact: true }).waitFor());
      // The address is blank again, which is nothing that anybody has done wrong.
      yield* asked(() => given.locator("input:user-invalid").waitFor({ state: "detached" }));
      const row = given.getByRole("row", { name: nora });
      yield* asked(() => row.getByText("Valid").waitFor());
      yield* asked(() => page.locator(".toasts .toast").first().waitFor({ state: "detached" }));
      yield* looksRightOn(page, problems);

      const link = yield* passOf(nora);
      const { page: guest, problems: theirs } = yield* arriving(null);
      yield* asked(() => guest.goto(link));
      yield* asked(() => guest.getByText("Lena Schmidt").waitFor());
      yield* looksRightOn(guest, theirs);
      yield* press(guest, "Control panel");
      yield* asked(() => guest.waitForURL("https://127.0.0.1:*/cpsess/**"));

      yield* go(page, "/sites/toechter.example/access");
      yield* asked(() => row.getByRole("cell", { name: "1", exact: true }).waitFor());
      yield* asked(() => row.getByRole("button", { name: /^End access/u }).click());
      yield* asked(() => row.getByText("Ended").waitFor());
      yield* asked(() => guest.goto(new URL(link, url).href));
      yield* asked(() => guest.getByText("Link expired or already used").waitFor());
      assert.deepStrictEqual([...problems, ...theirs], []);
    }).pipe(Effect.scoped),
  );

  it.effect("see on their first page what they have, what they owe, what they asked and what is paid for next", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      const main = page.locator("main");
      for (const viewport of [wide, phone]) {
        yield* asked(() => page.setViewportSize(viewport));
        yield* go(page, "/");
        yield* asked(() => page.locator("body:not(:has(.loading)) main h2").first().waitFor());
        const parts = yield* asked(() => main.getByRole("heading", { level: 2 }).allInnerTexts());
        assert.deepStrictEqual(Array.take(parts, 4), [
          "Websites and services",
          "Unpaid invoices",
          "Tickets",
          "Renewals",
        ]);
        yield* asked(() => main.getByRole("link", { name: "toechter.example" }).first().waitFor());
        yield* asked(() => main.getByRole("button", { name: "Control panel" }).waitFor());
        assert.deepStrictEqual([...problems, ...(yield* obstacles(page)), ...(yield* cutOff(page))], []);
      }
    }).pipe(Effect.scoped),
  );

  it.effect("make a mailbox and a forward, delete one of them, and say what becomes of mail to unknown addresses", () =>
    Effect.gen(function* () {
      const { forwardTo } = yield* Installation;
      const { page, problems } = yield* arriving(lena);
      const inFront = page.locator("dialog[open]");
      const main = page.locator("main");
      const looksRight = looksRightOn(page, problems);
      yield* go(page, "/sites/toechter.example/mail");
      yield* asked(() => main.getByRole("heading", { name: "Email apps" }).waitFor());
      yield* looksRight;

      const typed = (name: string | RegExp) => inFront.getByRole("textbox", { name });
      const edits = (address: string) => main.getByRole("link", { name: `Edit: ${address}` });
      const focus = page.locator(":focus");
      yield* follow(page, "New");
      yield* asked(() =>
        typed(/^Address/u)
          .and(focus)
          .waitFor(),
      );
      yield* asked(() => typed(/^Address/u).fill("orders"));
      yield* asked(() => typed(/^Password/u).fill(password));
      yield* looksRight;
      yield* asked(() => inFront.getByRole("button", { name: "Create mailbox" }).click());
      yield* asked(() => main.getByRole("cell", { name: "orders@toechter.example" }).waitFor());
      yield* asked(() => inFront.waitFor({ state: "detached" }));
      yield* looksRight;

      yield* follow(page, "New");
      yield* asked(() => inFront.getByRole("link", { name: "Forward" }).click());
      yield* asked(() =>
        typed(/^Address/u)
          .and(focus)
          .waitFor(),
      );
      yield* asked(() => typed(/^Address/u).fill("team"));
      yield* asked(() => typed(/^Targets/u).fill("lena@example.com\nkim@example.com"));
      // Kim is nobody of the account, and is asked before anything comes.
      yield* asked(() => inFront.getByRole("listitem").getByText("kim@example.com").waitFor());
      yield* thereAre(inFront.getByRole("listitem"), 1);
      yield* looksRight;
      yield* asked(() => inFront.getByRole("button", { name: "Add" }).click());
      yield* asked(() => edits("team@toechter.example").waitFor());
      yield* asked(() => main.getByRole("cell", { name: /lena@example\.com\s*kim@example\.com/u }).waitFor());
      yield* asked(() => main.getByText("Waits for consent until").waitFor());
      const { page: guest, problems: theirs } = yield* arriving(null);
      const link = yield* forwardTo("kim@example.com");
      yield* asked(() => guest.goto(link));
      yield* asked(() => guest.getByText("team@toechter.example").waitFor());
      yield* looksRightOn(guest, theirs);
      yield* press(guest, "Agree");
      yield* asked(() => guest.getByText("Agreed; emails are forwarded from now on").waitFor());
      assert.deepStrictEqual(theirs, []);
      yield* asked(() => inFront.waitFor({ state: "detached" }));
      yield* asked(() => edits("orders@toechter.example").click());
      yield* asked(() => inFront.getByRole("button", { name: "Delete" }).click());
      yield* asked(() =>
        page
          .getByRole("alertdialog", { name: "Delete orders@toechter.example" })
          .getByRole("button", { name: "Delete" })
          .click(),
      );
      yield* asked(() => edits("orders@toechter.example").waitFor({ state: "detached" }));
      yield* asked(() => inFront.waitFor({ state: "detached" }));
      yield* asked(() =>
        main.getByRole("combobox", { name: "Email to them" }).selectOption({ label: "Deliver to a mailbox" }),
      );
      yield* asked(() => main.getByRole("button", { name: "Save" }).click());
      yield* asked(() => page.getByText("Unknown addresses saved", { exact: true }).waitFor());
      yield* asked(() => page.locator(".toasts .toast").first().waitFor({ state: "detached" }));
      yield* looksRight;
    }).pipe(Effect.scoped),
  );

  it.effect("go back to a backup of a website, whose files and mail the panel always brings back", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      const inFront = page.locator("dialog[open]");
      const main = page.locator("main");
      const looksRight = looksRightOn(page, problems);
      yield* go(page, "/sites/toechter.example/backups");
      const each = main.getByRole("link", { name: /^Restore: /u });
      yield* asked(() => each.first().waitFor());
      yield* thereAre(each, 5);
      yield* looksRight;
      yield* asked(() => each.first().click());
      yield* asked(() => inFront.getByText("Restored in any case: Files and Email").waitFor());
      // Whoever restores after a break-in learns before that the passwords of that day come back, and what to do then.
      const passwords = inFront.getByRole("status");
      yield* asked(() => passwords.getByText(/ valid again: Control panel, FTP and Mailboxes$/u).waitFor());
      yield* asked(() => passwords.getByText(/^After a break-in, new passwords are needed/u).waitFor());
      yield* asked(() => inFront.getByRole("checkbox", { name: "Databases" }).check());
      yield* asked(() => passwords.getByText(/ valid again: Control panel, FTP, Databases and Mailboxes$/u).waitFor());
      yield* looksRight;
      yield* asked(() => inFront.getByRole("button", { name: "Restore" }).click());
      yield* asked(() => inFront.waitFor({ state: "detached" }));
      yield* asked(() => main.getByText(/^Being restored from the backup of /u).waitFor());
      // Nothing else begins meanwhile.
      yield* asked(() => each.first().waitFor({ state: "detached" }));
      yield* asked(() => page.locator(".toasts .toast").first().waitFor({ state: "detached" }));
      yield* looksRight;
    }).pipe(Effect.scoped),
  );

  it.effect("read what is used of a website, set a limit, and find how to get in", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      const inFront = page.locator("dialog[open]");
      const main = page.locator("main");
      const looksRight = looksRightOn(page, problems);
      yield* go(page, "/sites/toechter.example");
      yield* asked(() => main.getByRole("row", { name: /^Hosting/u }).waitFor());
      // Nothing has been counted yet, and the panel tells all the same how much is there.
      yield* asked(() =>
        main
          .locator(".meter")
          .filter({ hasText: /^Files/u })
          .waitFor(),
      );
      yield* looksRight;

      yield* follow(page, "Usage");
      yield* press(page, "Refresh");
      yield* asked(() => page.getByText("Usage updated", { exact: true }).waitFor());
      yield* asked(() => main.getByRole("row", { name: /^Disk space/u }).waitFor());
      yield* asked(() => main.getByRole("listitem").filter({ hasText: "Databases" }).getByText("Limit 5").waitFor());
      // It lies over the end of a short page for a moment.
      yield* asked(() => page.locator(".toasts .toast").first().waitFor({ state: "detached" }));
      yield* looksRight;
      yield* follow(page, "Set limit");
      yield* asked(() => inFront.getByRole("textbox", { name: /^Limit per month/u }).fill("5"));
      yield* asked(() => inFront.locator("label", { hasText: "Suspend at the limit" }).click());
      yield* asked(() => inFront.getByRole("button", { name: "Save" }).click());
      yield* asked(() => main.getByText("Suspension at €5.00").waitFor());
      yield* asked(() => inFront.waitFor({ state: "detached" }));
      yield* looksRight;
      yield* follow(page, "Access");
      yield* asked(() => main.getByRole("heading", { name: "Sign-in details" }).waitFor());
      yield* looksRight;
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("read before they pay for a new domain that it does not lead to their website, if it does not", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      const name = "toechter-backen.com";
      // No registrar is connected here, so nothing can lead it on.
      yield* go(page, `/sites/toechter.example/domains/new?name=${name}`);
      const told = page.locator("main .notice", { hasText: `${name} will not lead to toechter.example` });
      yield* asked(() => told.waitFor());
      yield* looksRightOn(page, problems);
      yield* asked(() => told.getByRole("link", { name: "New ticket" }).click());
      yield* asked(() => page.waitForURL("**/tickets/new?*"));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("order another plan and take that back before it is paid", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      const main = page.locator("main");
      const looksRight = looksRightOn(page, problems);
      yield* go(page, "/sites/toechter.example");
      yield* follow(page, "Plan");
      yield* asked(() => main.locator("label", { hasText: "Business" }).click());
      const change = main.getByRole("button", { name: /^Change and pay /u });
      yield* asked(() => change.waitFor());
      yield* looksRight;
      yield* asked(() => change.click());
      // It is paid where that is begun, and the invoice with what it is for is behind that.
      yield* asked(() => page.waitForURL("**/invoices/*?form=pay"));
      const ways = page.locator("[open]", { has: page.getByRole("heading", { name: "Pay", exact: true }) });
      yield* asked(() => ways.getByRole("button", { name: /^Pay /u }).waitFor());
      yield* looksRight;
      yield* asked(() =>
        ways
          .getByRole("button", { name: "Cancel" })
          .or(ways.getByRole("link", { name: "Cancel" }))
          .click(),
      );
      // Lena's invoices are written in German, whatever language she reads the page in.
      yield* asked(() => main.getByText(/^Wechsel von Starter zu Business/u).waitFor());
      yield* looksRight;
      yield* follow(page, "Calculation");
      yield* asked(() => main.getByRole("row", { name: /^Starter, ungenutzte Tage/u }).waitFor());
      yield* looksRight;

      const waits = main.locator(".notice", { hasText: "Change from Starter to Business" });
      yield* go(page, "/sites/toechter.example");
      yield* asked(() => waits.getByRole("link", { name: /^Pay /u }).waitFor());
      yield* looksRight;
      yield* follow(page, "Plan");
      yield* asked(() => waits.waitFor());
      assert.strictEqual(yield* asked(() => main.getByRole("radio").count()), 0, "one change after the other");
      yield* looksRight;
      yield* asked(() => waits.getByRole("button", { name: "Cancel order" }).click());
      yield* asked(() => page.getByRole("alertdialog").getByRole("button", { name: "Cancel order" }).click());
      yield* asked(() => main.locator("label", { hasText: "Business" }).waitFor());
      assert.strictEqual(yield* asked(() => waits.count()), 0);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("cancel a website and keep it after all", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      const main = page.locator("main");
      const looksRight = looksRightOn(page, problems);
      yield* go(page, "/sites/toechter.example");
      yield* press(page, "More actions");
      yield* asked(() => entryIn(page, "Cancel service").click());
      const end = main.getByRole("button", { name: "Cancel service" });
      yield* asked(() => end.waitFor());
      yield* looksRight;
      yield* asked(() => end.click());
      const keep = main.getByRole("button", { name: "Withdraw cancellation" });
      yield* asked(() => keep.waitFor());
      yield* looksRight;
      yield* asked(() => keep.click());
      yield* asked(() => main.getByRole("button", { name: "Control panel" }).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("have their statement sent by itself, and read on which day the next one comes", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      const next = page.getByText(/^Next statement by email on /u);
      const choose = Effect.fnUntraced(function* (rhythm: string) {
        yield* follow(page, "Regular statements");
        const chosen = page.locator("dialog").getByLabel("Statement");
        yield* asked(() => chosen.waitFor());
        yield* looksRightOn(page, problems);
        yield* asked(() => chosen.selectOption({ label: rhythm }));
        yield* press(page, "Save");
        yield* asked(() => chosen.waitFor({ state: "hidden" }));
      });
      yield* go(page, "/statement");
      yield* choose("Every 3 months");
      yield* asked(() => next.waitFor());
      yield* looksRightOn(page, problems);
      yield* choose("Not sent");
      yield* asked(() => next.waitFor({ state: "detached" }));
    }).pipe(Effect.scoped),
  );

  it.effect("switch whether something renews itself, take that back once, and renew it before it is due", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena, { viewport: phone });
      yield* go(page, "/renewals");
      const renewing = page.getByRole("switch", { name: "Auto-renewal: schmidt-und-toechter.org" });
      const undo = page.getByRole("button", { name: "Undo" });
      const isOn = () => asked(() => renewing.isChecked());
      yield* asked(() => renewing.waitFor());
      assert.isTrue(yield* isOn());
      yield* asked(() => renewing.click());
      const row = page.locator("main .list tr", { hasText: "schmidt-und-toechter.org" });
      yield* asked(() => row.getByText(/^Ends on /u).waitFor());
      assert.strictEqual(yield* asked(() => row.getByText("€").count()), 0, "nothing is paid for what ends");
      yield* asked(() => undo.click());
      yield* asked(() => page.getByText("Undone", { exact: true }).waitFor());
      assert.isTrue(yield* isOn());
      // It goes long before it would go by itself.
      yield* asked(() => undo.waitFor({ state: "detached", timeout: 3000 }));

      yield* asked(() => page.reload());
      yield* asked(() => renewing.waitFor());
      assert.isTrue(yield* isOn(), "the server has it too");
      const inFront = page.getByRole("dialog");
      yield* asked(() => page.getByRole("link", { name: "Renew: toechter.example" }).click());
      yield* asked(() => inFront.getByRole("button", { name: /^Pay /u }).waitFor());
      // There are 1: its add-on goes with it.
      yield* thereAre(inFront.getByRole("radio"), 1);
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page)), ...(yield* cutOff(page))], []);
      yield* asked(() => inFront.getByRole("button", { name: /^Pay /u }).click());
      yield* asked(() => page.waitForURL("**/invoices/*"));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("see in the list of invoices what is left to pay, as in its sum", () =>
    Effect.gen(function* () {
      const { page } = yield* arriving(lena);
      yield* go(page, "/invoices");
      const corrected = page.locator("main .list tr", { hasText: "of €267.75" });
      yield* asked(() => corrected.waitFor());
      assert.include(yield* asked(() => corrected.innerText()), "€214.20");
    }).pipe(Effect.scoped),
  );

  it.effect("read which name servers a domain has, and enter those of the host with one press", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      yield* go(page, "/domains");
      yield* follow(page, "schmidt-und-toechter.org");
      yield* follow(page, "DNS records");
      const main = page.locator("main");
      yield* asked(() => main.getByText("ns1.example.net, ns2.example.net").waitFor());
      assert.strictEqual(yield* asked(() => main.locator("form:visible").count()), 0);
      yield* follow(page, "Change: Name servers");
      yield* asked(() => main.locator("label", { hasText: "Other" }).click());
      yield* asked(() => main.locator("[name='nameservers.0']").fill("ns1.dns.example"));
      yield* asked(() => main.locator("[name='nameservers.1']").fill("ns2.dns.example"));
      yield* press(page, "Save");
      yield* asked(() => main.getByText("ns1.dns.example, ns2.dns.example").waitFor());
      yield* follow(page, "Change: Name servers");
      yield* asked(() => main.locator("label", { hasText: "Aoi Hosting" }).click());
      yield* press(page, "Save");
      yield* asked(() => main.getByText("ns1.example.net, ns2.example.net").waitFor());
      assert.strictEqual(yield* asked(() => main.getByText("Unknown", { exact: true }).count()), 0);
      // What is told in passing lies over the end of the page for a while.
      yield* asked(() => page.locator(".toasts .toast").first().waitFor({ state: "detached" }));
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "work on several products at once: they stop what renews itself, and pay for some together, one for longer",
    () =>
      Effect.gen(function* () {
        const { page, problems } = yield* arriving(lena, { viewport: phone });
        const inFront = page.getByRole("dialog");
        const box = (name: string) => page.getByRole("checkbox", { name: `Select ${name}` });
        yield* go(page, "/products");
        const automatic = page
          .locator("main .list tr", { hasText: "schmidt-und-toechter.org" })
          .locator("[data-name=Auto]");
        yield* asked(() => automatic.waitFor());
        assert.strictEqual(yield* asked(() => automatic.innerText()), "On");
        yield* asked(() => box("schmidt-und-toechter.org").click());
        yield* press(page, "Turn off auto-renewal");
        yield* asked(() =>
          page.getByRole("alertdialog").getByRole("button", { name: "Turn off auto-renewal" }).click(),
        );
        yield* asked(() => automatic.getByText("Off", { exact: true }).waitFor());
        assert.deepStrictEqual([...problems, ...(yield* obstacles(page)), ...(yield* cutOff(page))], []);

        yield* asked(() => box("schmidt-und-toechter.org").click());
        yield* asked(() => box("toechter.example").first().click());
        yield* follow(page, "Renew");
        const pay = inFront.getByRole("button", { name: /^Pay /u });
        yield* asked(() => pay.waitFor());
        const before = yield* asked(() => pay.innerText());
        yield* asked(() =>
          inFront.getByRole("combobox", { name: "Term: schmidt-und-toechter.org" }).selectOption({ label: "2 years" }),
        );
        yield* asked(() => inFront.getByRole("button", { name: before }).waitFor({ state: "detached" }));
        assert.deepStrictEqual([...problems, ...(yield* obstacles(page)), ...(yield* cutOff(page))], []);
        yield* asked(() => pay.click());
        yield* asked(() => page.waitForURL("**/invoices/*"));
        assert.deepStrictEqual(problems, []);
      }).pipe(Effect.scoped),
  );

  it.effect("who have nothing yet find on each list how to get something", () =>
    Effect.gen(function* () {
      const { signUp } = yield* Installation;
      const email = "kim@example.com";
      yield* signUp({
        name: "Kim",
        reading: "",
        company: "",
        email,
        phone: null,
        taxId: "",
        language: "en",
        currency: "EUR",
        timeZone: null,
        marketing: "none",
        answers: {},
        address: {
          country: "DE",
          area: "",
          locality: "Berlin",
          district: "",
          postcode: "10115",
          sortingCode: "",
          lines: ["Invalidenstraße 1"],
        },
      });
      const { page, problems } = yield* arriving(email);
      yield* go(page, "/");
      yield* asked(() => page.locator("body:not(:has(.loading)) main .empty").first().waitFor());
      const parts = yield* asked(() => page.locator("main .empty").count());
      assert.strictEqual(parts, 4, "every part of the first page keeps its place");
      yield* thereAre(page.locator(outstanding), 1);
      const leads = Effect.forEach(["/services", "/domains", "/tickets"], (address) =>
        Effect.gen(function* () {
          yield* go(page, address);
          yield* asked(() => page.locator("body:not(:has(.loading)) main .empty").waitFor());
          const ways = yield* leadsOf(page.locator("main .empty a"));
          return [address, ...Array.map(ways, String.replace(path, ""))];
        }),
      );
      assert.deepStrictEqual(yield* leads, [
        ["/services", "/store"],
        ["/domains", "/domain-search"],
        ["/tickets", "/tickets/new"],
      ]);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("see what their server does, how they get into it, and what can be done to it now", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      // Nobody here has a panel of machines, so what one would tell is put into the answer.
      const running = {
        readAt: "2026-03-01T12:00:00.000Z",
        isRunning: true,
        cores: 2,
        load: 0.034,
        memoryMegabytes: 1434,
        memoryLimit: 4096,
        diskMegabytes: 38_912,
        diskLimit: 40_960,
        addresses: [
          { address: "203.0.113.24", reverse: "vps1.toechter.example" },
          { address: "2001:db8:24::/64", reverse: null },
        ],
        connections: { outgoing: false, ssh: true, incoming: true },
      };
      const off = { ...running, isRunning: false, load: null, memoryMegabytes: null, diskMegabytes: null };
      const address = yield* serverOf();
      const main = page.locator("main");
      const shown = Effect.fnUntraced(function* (machine: typeof off | typeof running) {
        yield* asked(() => page.route("**/api/services/*/machine", (route) => route.fulfill({ json: machine })));
        yield* asked(() => page.goto(address));
        yield* asked(() => main.getByText("ssh root@203.0.113.24").waitFor());
      });

      yield* shown(running);
      const bars = main.locator("progress");
      // There are 3: the processors, the memory and the disk.
      yield* thereAre(bars, 3);
      yield* asked(() => main.getByText("2001:db8:24::/64").waitFor());
      yield* asked(() => main.getByText("Outgoing connections", { exact: true }).waitFor());
      yield* asked(() => page.getByRole("button", { name: "Restart", exact: true }).waitFor());
      assert.strictEqual(yield* asked(() => page.getByRole("button", { name: "Start", exact: true }).count()), 0);
      yield* looksRightOn(page, problems);

      yield* shown(off);
      yield* asked(() => main.getByText("Off", { exact: true }).waitFor());
      yield* asked(() => page.getByRole("button", { name: "Start", exact: true }).waitFor());
      assert.strictEqual(yield* asked(() => page.getByRole("button", { name: "Restart", exact: true }).count()), 0);
      assert.strictEqual(yield* asked(() => bars.count()), 0);
      yield* looksRightOn(page, problems);
    }).pipe(Effect.scoped),
  );

  it.effect("make their server anew only once they have typed its name, with another system and another key", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      yield* asked(() => page.route("**/api/services/*/machine", (route) => route.fulfill({ json: null })));
      const address = yield* serverOf();
      yield* asked(() => page.goto(address));
      yield* asked(() => page.locator("main").getByRole("link", { name: "Reinstall", exact: true }).first().click());
      const inFront = page.locator("dialog[open]");
      const send = inFront.getByRole("button", { name: "Reinstall", exact: true });
      yield* asked(() => inFront.getByRole("combobox", { name: "Operating system" }).selectOption("Ubuntu 24.04"));
      yield* asked(() => inFront.getByRole("combobox", { name: "SSH key" }).selectOption("Another key"));
      yield* asked(() => inFront.getByRole("textbox", { name: "Public key" }).fill(edKey));
      const host = inFront.getByRole("textbox", { name: "Host name to confirm" });
      const orders = Array.empty<string>();
      page.on("request", (request) => {
        if (request.method() === "POST" && String.endsWith("/reinstallation")(request.url()))
          orders.push(request.url());
      });
      yield* asked(() => host.fill("vps2.toechter.example"));
      assert.isTrue(yield* asked(() => send.isDisabled()), "nobody has said that they mean it");
      // What is off does nothing, whatever it is pressed with.
      yield* asked(() => send.click({ force: true }));
      yield* asked(() => host.press("Enter"));
      yield* asked(() => host.press("Control+Enter"));
      yield* settled(page);
      assert.deepStrictEqual(orders, []);
      yield* asked(() => host.fill("vps1.toechter.example"));
      yield* looksRightOn(page, problems);

      // The panel does not answer here, and whoever asks is told so. After that it is played to have done it.
      yield* asked(() => send.click());
      yield* asked(() => inFront.getByRole("alert").waitFor());
      const sent = yield* Deferred.make<unknown>();
      yield* asked(() =>
        page.route("**/api/services/*/reinstallation", (route) => {
          // The page may ask there at the same time what can be chosen.
          if (route.request().method() !== "POST") return route.fallback();
          Deferred.doneUnsafe(sent, Effect.succeed(route.request().postDataJSON()));
          return route.fulfill({ status: 204 });
        }),
      );
      yield* asked(() => send.click());
      const { sshKey, system } = yield* Schema.decodeUnknownEffect(Reinstallation)(yield* Deferred.await(sent));
      assert.strictEqual(sshKey, edKey);
      assert.isNotNull(system);
      yield* asked(() => inFront.waitFor({ state: "detached" }));
    }).pipe(Effect.scoped),
  );

  it.effect("let a key into their website and take it away again, where the panel keeps keys", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      const main = page.locator("main");
      const inFront = page.locator("dialog[open]");
      const old = { id: "1", name: "office", type: "RSA", fingerprint: "SHA256:47DEQpj8HBSa", addedAt: null };
      // The panel of the sample keeps none that wsctl can change, so this is what it would be with another one.
      const kept = yield* Ref.make<ReadonlyArray<unknown>>([old]);
      yield* asked(() =>
        page.route("**/api/sites/toechter.example", (route) =>
          route
            .fetch()
            .then((response) =>
              response
                .json()
                .then((site) =>
                  route.fulfill({ response, json: { ...site, abilities: { ...site.abilities, keys: true } } }),
                ),
            )
            // A page that was closed meanwhile wants no answer any more.
            .catch(Function.constVoid),
        ),
      );
      const sent = yield* Deferred.make<unknown>();
      yield* asked(() =>
        page.route("**/api/services/*/ssh-keys", (route) => {
          if (route.request().method() === "GET") return route.fulfill({ json: { keys: Ref.getUnsafe(kept) } });
          Deferred.doneUnsafe(sent, Effect.succeed(route.request().postDataJSON()));
          return route.fulfill({ status: 204 });
        }),
      );
      yield* asked(() => page.route("**/api/services/*/ssh-keys/1", (route) => route.fulfill({ status: 204 })));

      // The first page comes from the server with all that it says, and every other one asks for it.
      yield* go(page, "/sites");
      yield* follow(page, "toechter.example");
      yield* follow(page, "Access");
      yield* asked(() => main.getByRole("cell", { name: "RSA", exact: true }).waitFor());
      yield* looksRightOn(page, problems);
      yield* asked(() => page.setViewportSize(phone));
      yield* asked(() => page.setViewportSize(wide));
      yield* follow(page, "New: SSH key");
      const name = inFront.getByRole("textbox", { name: "Name" });
      yield* asked(() => inFront.getByRole("textbox", { name: "Public key" }).fill(edKey));
      yield* asked(() => name.fill("Büro"));
      yield* looksRightOn(page, problems);
      yield* asked(() => inFront.getByRole("button", { name: "Add" }).click());
      // A name that the panel could not write is told before anything is sent.
      yield* asked(() => inFront.locator("[aria-invalid=true]").waitFor());
      yield* asked(() => name.fill("laptop"));
      yield* Ref.set(kept, [
        old,
        { ...old, id: "2", name: "laptop", type: "ED25519", fingerprint: "SHA256:ZIxlVWCs1hjC" },
      ]);
      yield* asked(() => inFront.getByRole("button", { name: "Add" }).click());
      assert.deepStrictEqual(yield* Deferred.await(sent), { name: "laptop", key: edKey });
      yield* asked(() => main.getByRole("cell", { name: "ED25519", exact: true }).waitFor());

      const removal = main.getByRole("button", { name: "Delete: office" });
      yield* asked(() => removal.click());
      yield* Ref.set(kept, []);
      yield* asked(() => page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click());
      yield* asked(() => main.getByText("No SSH keys").waitFor());
      yield* looksRightOn(page, problems);
    }).pipe(Effect.scoped),
  );

  it.effect("come to the one address of a website, also where a link knows only its ID", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(lena);
      yield* go(page, "/orders");
      yield* asked(() => page.getByRole("row").filter({ hasText: "Starter" }).getByRole("link").first().click());
      yield* asked(() =>
        page
          .locator(`main table a[href^="${at("/services/")}"]`)
          .first()
          .click(),
      );
      yield* asked(() => page.waitForURL(`**${at("/sites/toechter.example")}`));
      yield* asked(() => page.getByRole("heading", { level: 1, name: "toechter.example" }).waitFor());
      // The other one is not among those that were seen.
      yield* asked(() => page.goBack());
      yield* asked(() => page.waitForURL(`**${at("/orders/")}*`));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("are led on from a page that is missing, and are not told what others have", () =>
    Effect.gen(function* () {
      const { page: own } = yield* arriving(lena);
      yield* go(own, "/services");
      yield* asked(() => own.getByRole("link", { name: "vps1.toechter.example", exact: true }).click());
      yield* asked(() => own.waitForURL("**/services/*"));
      const theirs = pathOf(own);

      const { page } = yield* arriving(hanako);
      const seen = Effect.fnUntraced(function* (address: string) {
        yield* go(page, address);
        const main = page.locator("main");
        yield* asked(() => main.getByRole("heading", { level: 1 }).waitFor());
        const ways = yield* leadsOf(main.locator("a"));
        assert.isAtLeast(ways.length, 2, address);
        // Each says which address was asked for, and nothing else that tells them apart.
        return { text: String.replace(at(address), "")(yield* asked(() => main.innerText())), ways };
      });
      const nobodys = yield* seen(`${String.slice(0, -4)(theirs)}0000`);
      assert.deepStrictEqual(yield* seen(theirs), nobodys);
      assert.deepStrictEqual(yield* seen("/sites/toechter.example"), yield* seen("/sites/nobodys.example"));

      yield* go(page, "/moving-my-website");
      const search = page.locator("main").getByRole("searchbox");
      assert.strictEqual(yield* asked(() => search.inputValue()), "moving my website");
    }).pipe(Effect.scoped),
  );

  it.effect("who are not signed in are offered to sign in where a page of an account may be meant", () =>
    Effect.gen(function* () {
      const { page } = yield* arriving(null);
      yield* go(page, "/account/nothing-here");
      const ways = yield* leadsOf(page.locator("main a"));
      assert.isAtLeast(ways.length, 2);
      assert.isTrue(Array.some(ways, (way) => String.startsWith(at("/login"))(way)));
    }).pipe(Effect.scoped),
  );

  it.effect("read that they pay each invoice by itself where no way to pay keeps payment methods", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(joao);
      yield* go(page, "/account/payment-methods");
      yield* asked(() => page.locator("main .empty a").waitFor());
      assert.strictEqual(yield* asked(() => page.locator("main .empty a").getAttribute("href")), at("/invoices"));
      assert.strictEqual(yield* asked(() => page.getByRole("link", { name: "Payment methods" }).count()), 0);
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }).pipe(Effect.scoped),
  );

  it.effect("say something about an order that waits for its payment, and cancel it with its invoice", () =>
    Effect.gen(function* () {
      const { page, problems } = yield* arriving(joao);
      yield* go(page, "/orders?part=open");
      yield* asked(() => page.locator("body:not(:has(.loading)) main tbody a").first().click());
      yield* follow(page, "Edit");
      const inFront = page.getByRole("dialog");
      yield* asked(() => inFront.getByRole("textbox", { name: "Notes" }).fill("Not before Monday."));
      yield* asked(() => inFront.getByRole("button", { name: "Save" }).click());
      yield* asked(() => inFront.waitFor({ state: "hidden" }));
      yield* asked(() => page.locator("main").getByText("Not before Monday.").waitFor());
      yield* asked(() => page.locator(".log").getByText("Changed the notes").waitFor());

      yield* press(page, "More actions");
      yield* asked(() => entryIn(page, "Cancel order").click());
      yield* asked(() => page.getByRole("alertdialog").getByRole("button", { name: "Cancel order" }).click());
      yield* asked(() => page.locator("main .status").getByText("Cancelled").first().waitFor());
      // Without the message that says so, which lies above the page for a moment.
      yield* asked(() => page.reload());
      yield* asked(() => page.locator("body:not(:has(.loading)) .log").waitFor());
      assert.strictEqual(yield* asked(() => page.getByRole("button", { name: "More actions" }).count()), 0);
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page)), ...(yield* cutOff(page))], []);
    }).pipe(Effect.scoped),
  );

  it.effect("hand a domain over to somebody else, who reads before what it costs them", () =>
    Effect.gen(function* () {
      const domain = "schmidt-und-toechter.org";
      const heir = yield* newcomer("Noor");
      const { page, problems } = yield* arriving(lena);
      yield* go(page, `/domains/${domain}/transfer`);
      // No registrar tells its code here, so the staff are asked for it.
      yield* follow(page, "Request transfer code");
      const subject = page.getByRole("textbox", { name: "Subject" });
      assert.strictEqual(yield* asked(() => subject.inputValue()), `Transfer code for ${domain}`);
      yield* looksRightOn(page, problems);
      yield* go(page, `/domains/${domain}/transfer`);
      yield* asked(() => page.getByRole("textbox", { name: "Email address of the customer" }).fill(heir));
      yield* press(page, "Hand over");
      yield* asked(() => page.getByRole("button", { name: "Withdraw offer" }).waitFor());
      yield* asked(() => page.locator("main").getByText(heir, { exact: true }).waitFor());
      yield* looksRightOn(page, problems);

      const { page: other, problems: others } = yield* arriving(heir);
      // It is the first thing that they see here, as somebody waits for their answer.
      yield* go(other, "/");
      yield* asked(() => other.getByRole("link", { name: domain }).first().waitFor());
      yield* looksRightOn(other, others);
      yield* go(other, "/domains");
      yield* follow(other, domain);
      const inFront = other.getByRole("dialog");
      yield* asked(() => inFront.getByText("Lena Schmidt", { exact: true }).waitFor());
      yield* asked(() => inFront.getByText("Billed from").waitFor());
      yield* looksRightOn(other, others);
      yield* press(other, "Accept");
      yield* asked(() => other.waitForURL(`**/domains/${domain}`));
      yield* asked(() => other.locator("main h1").getByText(domain).waitFor());

      yield* go(page, "/domains");
      yield* asked(() => page.locator("main .list").getByText("toechter.de").first().waitFor());
      assert.strictEqual(yield* asked(() => page.locator("main .list").getByText(domain).count()), 0);
      assert.deepStrictEqual([...problems, ...others], []);
    }).pipe(Effect.scoped),
  );

  it.effect("lead a path of their website on to a shop, and try where an address goes", () =>
    Effect.gen(function* () {
      const domain = "toechter.de";
      const { url } = yield* Installation;
      const { staff } = yield* open(url).pipe(Effect.tap((api) => enter(api, "staff", staffEmail)));
      const { entries } = yield* staff.staffServices.list({ query: { search: "toechter.example" } });
      // The website of the sample moves to the domain that its customer has here.
      yield* Effect.forEach(
        Array.filter(entries, (one) => one.domain === "toechter.example"),
        Effect.fnUntraced(function* ({ id }) {
          const service = yield* staff.staffServices.get({ params: { id } });
          const payload = {
            ...Struct.omit(service, ["billing"]),
            domain: HostName.make(domain),
            firstAmount: service.first.amount,
          };
          yield* staff.staffServices.edit({ params: { id }, payload });
        }),
      );
      const { page, problems } = yield* arriving(lena);
      const main = page.locator("main");
      const inFront = page.locator("dialog[open]");
      const typed = (name: string | RegExp) => inFront.getByRole("textbox", { name });
      const looksRight = looksRightOn(page, problems);
      yield* go(page, `/domains/${domain}/forwarding`);
      yield* follow(page, "New");
      yield* asked(() => typed(/^Path/u).fill("/catalogue"));
      yield* asked(() => typed("Target").fill("https://shop.example.com/2027"));
      yield* asked(() => inFront.getByRole("combobox", { name: "Type" }).selectOption({ label: "Permanent (301)" }));
      yield* looksRight;
      yield* asked(() => inFront.getByRole("button", { name: "Add" }).click());
      yield* asked(() => main.getByRole("cell", { name: `${domain}/catalogue` }).waitFor());
      yield* asked(() => inFront.waitFor({ state: "detached" }));

      const trial = main.getByRole("textbox", { name: "Address" });
      yield* asked(() => trial.fill(`https://www.${domain}/catalogue/Winter`));
      yield* asked(() => main.getByText("https://shop.example.com/2027/Winter").waitFor());
      yield* looksRight;
      yield* asked(() => trial.fill(`${domain}/catalogues`));
      yield* asked(() => main.getByText("No forward for this address").waitFor());

      yield* asked(() => main.getByRole("link", { name: `Edit: ${domain}/catalogue` }).click());
      yield* asked(() =>
        inFront.getByRole("combobox", { name: "Applies to" }).selectOption({ label: "This path only" }),
      );
      yield* asked(() => inFront.getByRole("button", { name: "Save" }).click());
      yield* asked(() => main.getByRole("cell", { name: "This path only" }).waitFor());
      yield* asked(() => main.getByRole("link", { name: `Edit: ${domain}/catalogue` }).click());
      yield* asked(() => inFront.getByRole("button", { name: "Delete" }).click());
      yield* asked(() =>
        page
          .getByRole("alertdialog", { name: /catalogue/u })
          .getByRole("button", { name: "Delete" })
          .click(),
      );
      yield* asked(() => main.getByRole("cell", { name: `${domain}/catalogue` }).waitFor({ state: "detached" }));
      yield* asked(() => inFront.waitFor({ state: "detached" }));
      yield* looksRight;
    }).pipe(Effect.scoped),
  );
});
