/** The demo, as a host for files serves it: the server with its database runs in the browser. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, Layer, String } from "effect";
import type { Locator, Page, Response } from "playwright-core";

import * as Demo from "#demo/Demo";
import { lena, staffEmail } from "#demo/Sample";

import { Host } from "./Host.ts";
import { asked, browsers, listenTo, narrow, obstacles, opened, visitor, wide } from "./person.ts";
import { agree } from "./walk.ts";

const host = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped();
    yield* Demo.make(root);
    return Host.layer(root, "/wsctl/demo");
  }),
).pipe(Layer.provideMerge(NodeServices.layer));

/**
 * Chooses to look as a customer, and waits until the first page of that side is wholly there. Until its styles have
 * arrived, which a browser waits for before it shows anything but a test does not, a page has the navigation of small
 * screens as well as that of wide ones.
 */
const asCustomer = Effect.fnUntraced(function* (page: Page) {
  yield* asked(() => page.getByRole("button", { name: /^Customer/u }).click());
  yield* asked(() =>
    page.waitForFunction(() => {
      const side = document.querySelector<HTMLIFrameElement>("iframe[title=Customer]")?.contentDocument;
      return side?.readyState === "complete" && side.querySelector("h1") !== null;
    }),
  );
});

/**
 * Has every page that a customer sees ask without a pause, for as long as it is there, for what it asks now and then, and
 * keeps how that was answered. It is only a moment in which one session has ended and the next has not begun, or in which
 * somebody else has come in and the page of the one before is still there, so several ask at once.
 */
const pester = Effect.fnUntraced(function* (page: Page) {
  const question = "/api/cart";
  const isAnswer = (response: Response) => String.endsWith(question)(response.url());
  const answers = Array.empty<number>();
  page.on("response", (response) => {
    if (isAnswer(response)) answers.push(response.status());
  });
  yield* asked(() =>
    page.addInitScript((path) => {
      const ask = window.fetch;
      window.fetch = (what, how) => {
        const again = (): Promise<void> => ask(what, { ...how, signal: null }).then(again);
        // oxlint-disable-next-line effecttsgo/prefer-effect-string -- This runs in the page, which does not have it.
        if (`${what instanceof Request ? what.url : what}`.endsWith(path))
          for (let asker = 0; asker < 8; asker += 1) void again();
        return ask(what, how);
      };
    }, question),
  );
  return { answers, next: asked(() => page.waitForResponse(isAnswer)) };
});

/** Waits for the day after the one that the calendar of the demo shows. One that never comes is named by the day before it. */
const dayAfter = (page: Page, shown: string) =>
  asked(() => page.locator(".stage-time p").filter({ hasNotText: shown }).waitFor());
const dayNow = (page: Page) => asked(() => page.locator(".stage-time p").innerText());

const passDay = Effect.fnUntraced(function* (page: Page) {
  const before = yield* dayNow(page);
  yield* asked(() => page.getByRole("button", { name: "Next day" }).click());
  yield* dayAfter(page, before);
});

/** Lets a month pass. That takes a while, so each of its days is waited for by itself. */
const passMonth = Effect.fnUntraced(function* (page: Page) {
  const passing = page.getByRole("progressbar", { name: "Time passes" });
  yield* asked(() => page.getByRole("button", { name: "30 days later" }).click());
  yield* asked(() => passing.waitFor());
  yield* Effect.gen(function* () {
    const before = yield* dayNow(page);
    const isOver = (yield* asked(() => passing.count())) === 0;
    if (!isOver) yield* dayAfter(page, before);
    return isOver;
  }).pipe(Effect.repeat({ until: (isOver) => isOver }));
  yield* asked(() => page.getByText(/^Meanwhile – invoices: [1-9]/u).waitFor());
});

/** Opens the latest of some mails as the one who got it, and presses its button. */
const follow = Effect.fnUntraced(function* (page: Page, mails: Locator) {
  yield* asked(() => mails.getByRole("button").first().click());
  yield* asked(() => page.frameLocator("article iframe").locator("a.button").click());
});

layer(host, { timeout: "3 minutes", excludeTestServices: true })("The demo", (it) => {
  it.effect("names the packages that are in it, also those that only its thread has, with their licenses", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { locale: "en", viewport: wide }));
      yield* asked(() => page.goto(`${url}/licenses.txt`));
      const shown = yield* asked(() => page.locator("body").innerText());
      // The page, its thread, the pages of wsctl in it, and the fonts.
      for (const name of [
        "@effect/platform-browser",
        "@electric-sql/pglite",
        "@novnc/novnc",
        "@fontsource-variable/inter",
      ])
        assert.include(shown, `\n${name} `);
      assert.include(shown, "PostgreSQL Global Development Group");
    }),
  );

  it.effect("sells, writes mails and lets time pass without a server", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { locale: "en", viewport: wide }));
      const problems = listenTo(page);
      const places = page.locator(".stage-places .views button");
      const shop = page.frameLocator("iframe[title=Customer]");
      const office = page.frameLocator("iframe[title=Staff]");
      const fs = yield* FileSystem.FileSystem;
      /** What the browser keeps when something is pressed. */
      const kept = Effect.fnUntraced(function* (pressed: Locator) {
        const [file] = yield* asked(() => Promise.all([page.waitForEvent("download"), pressed.click()]));
        return yield* fs.readFileString(yield* asked(() => file.path()));
      });

      yield* asked(() => page.goto(`${url}/`));
      // Chosen while the world opens, which is there as soon as it can be.
      yield* asCustomer(page);
      yield* asked(() => shop.getByRole("link", { name: /^INV-/u }).first().click());
      yield* asked(() => shop.getByRole("link", { name: /^Pay €/u }).click());
      yield* asked(() => shop.getByRole("radio", { name: "Pay by card" }).check());
      yield* asked(() => shop.getByRole("button", { name: /^Pay €/u }).click());
      yield* asked(() => shop.getByRole("heading", { name: "Payment provider of the demo" }).waitFor());
      yield* asked(() => shop.getByRole("button", { name: /^Pay €/u }).click());
      yield* asked(() => shop.locator("main .head .status", { hasText: /^Paid$/u }).waitFor());
      assert.match(yield* kept(shop.getByRole("link", { name: "PDF" })), /^%PDF-/u);

      yield* asked(() => places.filter({ hasText: "Emails" }).click());
      // The contacts who want invoices get copies, each in their own language.
      yield* asked(() =>
        page
          .getByRole("button", { name: /^Invoice INV-.*, paid/u })
          .first()
          .click(),
      );
      yield* asked(() => page.getByRole("heading", { name: /^Invoice INV-.*, paid$/u }).waitFor());
      assert.match(yield* kept(page.getByRole("button", { name: /\.pdf$/u }).first()), /^%PDF-/u);

      // A month brings bills, and a customer from Japan reads hers in her language.
      yield* passMonth(page);
      yield* follow(page, page.locator(".mails-list li", { hasText: "aoi@example.com" }).filter({ hasText: "請求書" }));
      yield* asked(() => shop.getByRole("heading", { level: 1, name: /請求書/u }).waitFor());

      yield* asked(() => places.filter({ hasText: "Staff" }).click());
      yield* asked(() => office.getByRole("heading", { level: 1, name: "To do" }).waitFor());
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }).pipe(Effect.scoped),
  );

  it.effect("knows who is signed in also while days pass, and when somebody opens a mail", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { locale: "en", viewport: wide }));
      const { answers, next } = yield* pester(page);
      const shop = page.frameLocator("iframe[title=Customer]");
      const office = page.frameLocator("iframe[title=Staff]");
      const mails = page.locator(".mails-list li");
      const toMails = asked(() => page.locator(".stage-places .views button").filter({ hasText: "Emails" }).click());
      yield* asked(() => page.goto(`${url}/`));
      yield* asCustomer(page);
      yield* toMails;
      // Every day ends the sessions and begins new ones. Then the page is shown anew, and has yet to ask before the next.
      const anew = asked(() =>
        page.waitForEvent("framenavigated", (frame) => String.startsWith(`${url}/at/`)(frame.url())),
      );
      const day = Effect.andThen(next, Effect.all([anew, passDay(page)], { concurrency: "unbounded", discard: true }));
      yield* Effect.replicateEffect(day, 3, { discard: true });
      // Who is written to about an invoice on which day depends on the calendar. It takes some days at most.
      const others = mails.filter({ hasText: "INV-", hasNotText: lena }).filter({ hasNotText: staffEmail });
      yield* Effect.gen(function* () {
        const isTold = (yield* asked(() => others.count())) > 0;
        if (!isTold) yield* day;
        return isTold;
      }).pipe(Effect.repeat({ until: (isTold) => isTold }));
      yield* next;
      assert.deepStrictEqual(Array.dedupe(answers), [200]);

      // Staff who read a mail of theirs take nobody's place.
      yield* follow(page, mails.filter({ hasText: staffEmail }).filter({ hasText: "Daily work" }));
      yield* asked(() => office.getByRole("heading", { level: 1, name: /\d{4}/u }).waitFor());
      assert.deepStrictEqual(Array.dedupe(answers), [200]);

      yield* toMails;
      yield* follow(page, others);
      yield* asked(() => shop.getByRole("heading", { level: 1, name: /INV-/u }).waitFor());
      assert.deepStrictEqual(Array.dedupe(answers), [200]);
    }).pipe(Effect.scoped),
  );

  it.effect("keeps on a phone all places in sight, and the time where it can be pressed", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      // The language with the longest words.
      const page = yield* opened(yield* visitor(yield* browsers, { locale: "de", viewport: narrow }));
      yield* asked(() => page.goto(`${url}/`));
      yield* asked(() => page.getByRole("button", { name: /^E-Mails/u }).click());
      const next = page.getByRole("button", { name: "Nächster Tag" });
      yield* asked(() => next.click());
      yield* asked(() => page.getByText(/^Inzwischen – Rechnungen: /u).waitFor());
      // A click waits until nothing lies above what it is for.
      yield* asked(() => next.click({ trial: true }));
      yield* asked(() => page.getByRole("button", { name: "30 Tage später" }).click({ trial: true }));
      const places = yield* asked(() =>
        page.locator(".stage-places .views").evaluate(({ clientWidth, scrollWidth }) => ({ clientWidth, scrollWidth })),
      );
      assert.isAtMost(places.scrollWidth, places.clientWidth);
    }).pipe(Effect.scoped),
  );

  it.effect("has a telephone that pays a code on the screen, which the page of the invoice then sees", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { locale: "en", viewport: wide }));
      const problems = listenTo(page);
      const shop = page.frameLocator("iframe[title=Customer]");

      yield* asked(() => page.goto(`${url}/`));
      yield* asked(() => page.getByRole("button", { name: /^Customer/u }).click());
      yield* asked(() => shop.getByRole("link", { name: /^INV-/u }).first().click());
      yield* asked(() => shop.getByRole("link", { name: /^Pay €/u }).click());
      yield* asked(() => shop.getByRole("radio", { name: "Pay with Alipay" }).check());
      yield* asked(() => shop.getByRole("button", { name: /^Pay /u }).click());
      yield* asked(() => shop.getByText("Scan the code with Alipay.").waitFor());
      yield* asked(() => page.getByRole("button", { name: "Phone" }).click());
      // The sample paid with Alipay before, and Antom names each payment once.
      yield* asked(() => page.getByRole("dialog", { name: "Phone" }).getByRole("button", { name: /^Pay /u }).click());
      yield* asked(() => shop.locator("main .head .status", { hasText: /^Paid$/u }).waitFor());
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }).pipe(Effect.scoped),
  );

  it.effect("finds a domain for a few words, and narrows down what it proposes", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { locale: "en", viewport: wide }));
      const problems = listenTo(page);
      const shop = page.frameLocator("iframe[title=Customer]");
      const names = shop.locator("main tbody th");
      const found = (name: string) => names.getByText(name, { exact: true });
      const listed = asked(() => names.allInnerTexts()).pipe(
        Effect.map(Array.map((text) => Array.headNonEmpty(String.split(text, "\n")))),
      );
      const choose = (name: string, choice: string) =>
        asked(() => shop.getByRole("combobox", { name }).selectOption(choice));

      yield* asked(() => page.goto(`${url}/`));
      yield* asCustomer(page);
      yield* asked(() => shop.getByRole("link", { name: "Find a domain" }).click());
      yield* asked(() => shop.locator("main .finding-line input").fill("Tokyo Ramen Shop"));
      yield* asked(() => shop.locator("main").getByRole("button", { name: "Search", exact: true }).click());
      yield* asked(() => found("tokyo-ramen-shop.com").waitFor());
      const all = yield* listed;
      assert.strictEqual(all[0], "tokyoramenshop.com");
      assert.isAtLeast(all.length, 6);

      yield* choose("Extension", ".org");
      yield* asked(() => found("tokyoramenshop.com").waitFor({ state: "detached" }));
      yield* asked(() => found("tokyoramen.org").waitFor());
      assert.isTrue(Array.every(yield* listed, String.endsWith(".org")));
      yield* choose("Length", "Up to 10 characters");
      yield* asked(() => found("tokyoramenshop.org").waitFor({ state: "detached" }));
      yield* asked(() => found("tokyoramen.org").waitFor());
      assert.isTrue(Array.every(yield* listed, (name) => name.length <= "tokyoramen.org".length));
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "has staff change several records of a domain, take one of the changes back and publish the others at once",
    () =>
      Effect.gen(function* () {
        const { url } = yield* Host;
        const page = yield* opened(yield* visitor(yield* browsers, { locale: "en", viewport: wide }));
        const problems = listenTo(page);
        const office = page.frameLocator("iframe[title=Staff]");
        const link = (name: string) => office.getByRole("link", { name, exact: true });

        yield* asked(() => page.goto(`${url}/`));
        yield* asked(() => page.getByRole("button", { name: /^Staff/u }).click());
        // The menu says how many wait there, too.
        yield* asked(() =>
          office
            .getByRole("link", { name: /^Sales/u })
            .first()
            .click(),
        );
        yield* asked(() => link("Domains").click());
        yield* asked(() => link("toechter.de").first().click());
        yield* asked(() => link("DNS and email").click());
        const main = office.locator("main");
        const inFront = office.locator("dialog[open]");
        const row = (text: string) => main.getByRole("row").filter({ hasText: text });
        const done = Effect.andThen(
          asked(() => inFront.locator(".front-body").getByRole("button", { name: "Close" }).click()),
          asked(() => inFront.waitFor({ state: "detached" })),
        );

        yield* asked(() => main.getByRole("button", { name: "Edit: A @" }).click());
        yield* asked(() => inFront.getByRole("textbox", { name: "IP address" }).fill("192.0.2.10"));
        yield* done;
        yield* asked(() => row("192.0.2.10").getByText("Changed").waitFor());
        yield* asked(() => row("192.0.2.10").getByText("203.0.113.10").waitFor());

        yield* asked(() => main.getByRole("button", { name: "New record" }).click());
        yield* asked(() => inFront.getByRole("combobox", { name: "Type" }).selectOption("TXT"));
        yield* asked(() => inFront.getByRole("textbox", { name: "Name", exact: true }).fill("_dmarc"));
        yield* done;
        // As long as something of it is missing, nothing can be published.
        yield* asked(() => row("Incomplete").waitFor());
        assert.strictEqual(yield* asked(() => main.getByRole("button", { name: /^Publish/u }).count()), 0);
        yield* asked(() => row("Incomplete").getByRole("button", { name: /^Edit/u }).click());
        yield* asked(() => inFront.getByRole("textbox", { name: "Text" }).fill("v=DMARC1; p=none"));
        yield* done;

        yield* asked(() => main.getByRole("button", { name: "Delete: A mail" }).click());
        yield* asked(() => main.getByRole("button", { name: "Publish 3 changes" }).waitFor());
        yield* asked(() => main.getByRole("button", { name: "Undo: A mail" }).click());
        yield* asked(() => main.getByRole("button", { name: "Publish 2 changes" }).click());
        yield* asked(() => office.getByText("Records saved; in effect within hours").waitFor());
        yield* asked(() => main.getByRole("button", { name: /^Publish/u }).waitFor({ state: "detached" }));
        yield* asked(() => row("203.0.113.10").waitFor({ state: "detached" }));
        for (const kept of ["192.0.2.10", "v=DMARC1; p=none", "203.0.113.11"]) yield* asked(() => row(kept).waitFor());
        assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
      }).pipe(Effect.scoped),
  );

  it.effect("has a registrar that keeps the records, the forwards and the contacts of a domain", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { locale: "en", viewport: wide }));
      const problems = listenTo(page);
      const shop = page.frameLocator("iframe[title=Customer]");
      const link = (name: string) => shop.getByRole("link", { name, exact: true });

      yield* asked(() => page.goto(`${url}/`));
      yield* asCustomer(page);
      yield* asked(() => link("My products").click());
      const kinds = shop.getByRole("navigation", { name: "Type" });
      yield* asked(() => kinds.getByRole("link", { name: "Domains" }).click());
      yield* asked(() => link("toechter.de").click());
      yield* asked(() => link("DNS records").click());
      const back = { name: "Use name servers of the registrar" };
      yield* asked(() => shop.getByRole("button", back).click());
      yield* asked(() => shop.getByRole("alertdialog").getByRole("button", back).click());
      yield* asked(() => shop.getByText("No effect").waitFor({ state: "detached" }));
      const main = shop.locator("main");
      const inFront = shop.locator("dialog[open]");
      const closed = asked(() => inFront.waitFor({ state: "detached" }));
      const row = (name: string) =>
        main.getByRole("row").filter({ has: shop.getByRole("cell", { name, exact: true }) });

      yield* asked(() => main.getByRole("link", { name: "New", exact: true }).click());
      yield* asked(() => inFront.getByRole("combobox", { name: "Type" }).selectOption("CNAME"));
      yield* asked(() => inFront.getByRole("textbox", { name: "Canonical name" }).fill("host.example.org"));
      const called = inFront.getByRole("textbox", { name: "Name", exact: true });
      yield* asked(() => called.fill("www"));
      yield* asked(() => inFront.getByText("Conflicts with CNAME www toechter.de").waitFor());
      yield* asked(() => called.fill("docs"));
      yield* asked(() => inFront.getByRole("button", { name: "Add" }).click());
      yield* closed;
      yield* asked(() => row("host.example.org").waitFor());

      // An authority issues nothing where it cannot read what stands there.
      yield* asked(() => main.getByRole("link", { name: "New", exact: true }).click());
      yield* asked(() => inFront.getByRole("combobox", { name: "Type" }).selectOption("CAA"));
      yield* asked(() => called.fill("@"));
      const authority = inFront.getByRole("textbox", { name: "Certificate authority" });
      yield* asked(() => authority.fill("https://ca.example"));
      yield* asked(() => inFront.getByRole("button", { name: "Add" }).click());
      yield* asked(() => inFront.getByText("Format: letsencrypt.org, or ; for none").waitFor());
      yield* asked(() => authority.fill("ca.example"));
      yield* asked(() => inFront.getByRole("button", { name: "Add" }).click());
      yield* closed;
      yield* asked(() => row('0 issue "ca.example"').waitFor());

      // What the mail needs is not changed by mistake.
      yield* asked(() => main.getByRole("link", { name: /^Edit: MX/u }).click());
      yield* asked(() => inFront.getByRole("textbox", { name: "Mail server" }).fill("mail.example.net"));
      yield* asked(() => inFront.getByRole("button", { name: "Save" }).click());
      yield* asked(() => inFront.getByText("Confirmation required").waitFor());
      yield* asked(() => inFront.locator("label", { hasText: "Email may no longer arrive" }).click());
      yield* asked(() => inFront.getByRole("button", { name: "Save" }).click());
      yield* closed;
      yield* asked(() => row("mail.example.net").waitFor());

      yield* asked(() => main.getByRole("button", { name: "Restore" }).first().click());
      yield* asked(() => shop.getByRole("alertdialog").getByRole("button", { name: "Restore" }).click());
      yield* asked(() => row("mail.example.net").waitFor({ state: "detached" }));
      yield* asked(() => row("host.example.org").waitFor());

      yield* asked(() => main.getByRole("link", { name: "Import" }).click());
      const file = "www IN A 203.0.113.9\napi 600 IN A 203.0.113.12\n@ IN NS ns1.example.net.";
      yield* asked(() => inFront.getByRole("textbox", { name: "Zone file" }).fill(file));
      yield* asked(() => inFront.getByText("@ IN NS ns1.example.net.", { exact: true }).waitFor());
      yield* asked(() => inFront.getByRole("button", { name: "Add 1 record" }).click());
      yield* closed;
      yield* asked(() => row("203.0.113.12").waitFor());

      yield* asked(() => main.getByRole("link", { name: "Edit: Private name servers" }).click());
      yield* asked(() => main.getByRole("textbox", { name: "Name", exact: true }).fill("ns1"));
      yield* asked(() => main.getByRole("textbox", { name: /^IP address/u }).fill("203.0.113.53"));
      yield* asked(() => main.getByRole("button", { name: "Add", exact: true }).click());
      yield* asked(() => main.getByRole("rowheader", { name: "ns1.toechter.de" }).waitFor());

      yield* asked(() => link("DNS").click());
      yield* asked(() => main.getByRole("link", { name: "Change: Name servers" }).click());
      yield* asked(() => main.locator("label", { hasText: "Another provider" }).click());
      yield* asked(() => main.getByText("Records at the registrar no longer used").waitFor());
      yield* asked(() => main.getByRole("textbox", { name: "Name server 1" }).fill("ns1.example.org"));
      yield* asked(() => main.getByRole("textbox", { name: "Name server 2" }).fill("ns2.example.org"));
      yield* asked(() => main.getByRole("button", { name: "Check" }).click());
      yield* asked(() => main.getByRole("row", { name: /^MX @/u }).getByText("Different").waitFor());
      yield* asked(() =>
        main
          .getByRole("row", { name: /^TXT @/u })
          .getByText("Missing")
          .waitFor(),
      );

      yield* asked(() => link("Forwarding").click());
      yield* asked(() => shop.getByRole("alertdialog").getByRole("button", { name: "Discard" }).click());
      yield* asked(() => main.getByRole("textbox", { name: "Address" }).fill("anybody@toechter.de"));
      yield* asked(() => main.getByRole("status").getByText("*@toechter.de").waitFor());

      yield* asked(() => link("Contacts").click());
      yield* asked(() => main.getByRole("textbox", { name: "Email address" }).fill("office@example.com"));
      yield* asked(() => main.getByText("Consent, if requested").nth(1).waitFor());
      yield* asked(() => main.locator("label", { hasText: "schmidt-und-toechter.org" }).click());
      yield* asked(() => main.getByRole("button", { name: "Save" }).click());
      yield* asked(() => shop.getByText("Contacts saved").waitFor());
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }).pipe(Effect.scoped),
  );

  it.effect("lets staff answer a dispute once with all that the bank asks for", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { locale: "en", viewport: wide }));
      const problems = listenTo(page);
      const office = page.frameLocator("iframe[title=Staff]");
      const main = office.locator("main");
      const button = (name: string) => main.getByRole("button", { name, exact: true });
      const fill = (name: RegExp, text: string) => asked(() => main.getByRole("textbox", { name }).fill(text));

      yield* asked(() => page.goto(`${url}/`));
      yield* asked(() => page.getByRole("button", { name: /^Staff/u }).click());
      yield* asked(() =>
        office
          .getByRole("link", { name: /^Billing/u })
          .first()
          .click(),
      );
      yield* asked(() => office.getByRole("link", { name: "Disputes", exact: true }).click());
      yield* asked(() => main.locator("table").getByRole("link", { name: /^dp_/u }).click());

      // Nobody knows the rules of the operator yet, and the bank reads what it gets only once.
      yield* asked(() => main.getByText("From the invoice", { exact: true }).waitFor());
      yield* fill(/^Use of the service/u, "Signed in on 27 December");
      yield* fill(/^Cancellation terms/u, "At any time, part 6 of the terms");
      yield* asked(() => main.getByText("5 / 6").waitFor());
      assert.isTrue(yield* asked(() => button("Send to the bank").isDisabled()));
      yield* asked(() => button("Save").click());
      yield* asked(() => office.getByText("Saved", { exact: true }).waitFor());
      yield* fill(/^Refund terms/u, "Within 14 days, part 7 of the terms");

      // What was typed stays while a file is added in front of it.
      const front = office.locator("dialog[open]");
      const receipt = { name: "receipt.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 a receipt") };
      yield* asked(() => main.getByRole("link", { name: "Add file" }).click());
      yield* asked(() => front.locator("input[type=file]").setInputFiles(receipt));
      yield* asked(() => front.getByRole("button", { name: "Add file" }).click());
      yield* asked(() => main.getByText("receipt.pdf").waitFor());
      yield* asked(() => button("Send to the bank").click());
      yield* asked(() => main.getByText("Evidence sent").waitFor());
      yield* asked(() => main.getByText("Within 14 days, part 7 of the terms").waitFor());
      assert.strictEqual(yield* asked(() => main.getByRole("textbox").count()), 0);
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }).pipe(Effect.scoped),
  );

  it.effect("compares for staff what other name servers would answer, and reads a zone file for them", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { locale: "en", viewport: wide }));
      const problems = listenTo(page);
      const office = page.frameLocator("iframe[title=Staff]");
      const link = (name: string) => office.getByRole("link", { name, exact: true });
      const main = office.locator("main");
      const inFront = office.locator("dialog[open]");
      const provider = (name: string) => main.getByRole("radio", { name });

      yield* asked(() => page.goto(`${url}/`));
      yield* asked(() => page.getByRole("button", { name: /^Staff/u }).click());
      yield* asked(() =>
        office
          .getByRole("link", { name: /^Sales/u })
          .first()
          .click(),
      );
      yield* asked(() => link("Domains").click());
      yield* asked(() => link("toechter.de").first().click());
      yield* asked(() => link("Name servers").click());
      yield* asked(() => main.locator("label", { hasText: "The registrar" }).click());
      yield* asked(() => main.getByRole("button", { name: "Save" }).click());
      yield* asked(() => office.getByText("Name servers saved").waitFor());

      // They are those of the registrar now, and are not taken for somebody else's.
      yield* asked(() => link("Overview").click());
      yield* asked(() => link("Name servers").click());
      yield* asked(() => main.getByRole("radio", { name: "The registrar", checked: true }).waitFor());
      assert.isFalse(yield* asked(() => provider("Another provider").isChecked()));
      yield* asked(() => main.locator("label", { hasText: "Aoi Hosting" }).click());
      yield* asked(() => main.getByText("Records at the registrar no longer used").waitFor());
      // Those of the hosting are asked at once.
      yield* asked(() => main.getByRole("row", { name: /^MX @/u }).getByText("Different").waitFor());
      yield* asked(() =>
        main
          .getByRole("row", { name: /^TXT @/u })
          .getByText("Missing")
          .waitFor(),
      );

      yield* asked(() => link("DNS and email").click());
      yield* asked(() => office.getByRole("alertdialog").getByRole("button", { name: "Discard" }).click());
      yield* asked(() => main.getByRole("link", { name: "Import" }).click());
      yield* asked(() => inFront.getByRole("textbox", { name: "Zone file" }).fill("api 600 IN A 203.0.113.12"));
      yield* asked(() => inFront.getByRole("button", { name: "Add 1 record" }).click());
      yield* asked(() => inFront.waitFor({ state: "detached" }));
      yield* asked(() => main.getByText("203.0.113.12").first().waitFor());
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);

      // Once a website here has the domain, what its server lacks is copied there before the domain follows.
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => link("Services").click());
      const website = main.locator("tbody tr", { hasText: "Lena Schmidt" });
      yield* asked(() => website.getByRole("link", { name: "Starter", exact: true }).click());
      yield* asked(() => link("Edit: Billing").click());
      yield* asked(() => main.getByRole("textbox", { name: "Domain" }).fill("toechter.de"));
      yield* asked(() => main.getByRole("button", { name: "Save" }).click());
      yield* asked(() => office.getByRole("heading", { level: 1, name: "Starter – toechter.de" }).waitFor());
      yield* asked(() => link("Domains").click());
      yield* asked(() => link("toechter.de").first().click());
      yield* asked(() => link("Name servers").click());
      yield* asked(() => main.locator("label", { hasText: "Aoi Hosting" }).click());
      yield* asked(() => main.getByRole("checkbox", { name: "Copy 1 missing record", checked: true }).waitFor());
      yield* asked(() => main.getByRole("button", { name: "Save" }).click());
      yield* asked(() => office.getByText("Name servers saved").first().waitFor());
      yield* asked(() => link("Overview").click());
      yield* asked(() =>
        main
          .getByText(/^Copied DNS records of toechter.de to its hosting: TXT/u)
          .first()
          .waitFor(),
      );
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }).pipe(Effect.scoped),
  );

  it.effect("orders a domain for a website on one page, and the mail to it goes on to the same names there", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { locale: "en", viewport: wide }));
      const problems = listenTo(page);
      const shop = page.frameLocator("iframe[title=Customer]");
      const link = (name: string) => shop.getByRole("link", { name, exact: true });
      const main = shop.locator("main");

      yield* asked(() => page.goto(`${url}/`));
      yield* asCustomer(page);
      yield* asked(() => link("My products").click());
      yield* asked(() =>
        shop.getByRole("navigation", { name: "Type" }).getByRole("link", { name: "Websites" }).click(),
      );
      yield* asked(() => main.getByRole("link", { name: "toechter.example" }).first().click());
      yield* asked(() => main.getByRole("button", { name: "More actions" }).first().click());
      yield* asked(() => link("New domain").click());
      yield* asked(() => main.getByRole("heading", { level: 1, name: "New domain" }).waitFor());
      const radio = (name: string) => main.getByRole("radio", { name });
      assert.isTrue(yield* asked(() => radio("Registration").isDisabled()));

      yield* asked(() => main.getByRole("textbox", { name: "Name or words" }).fill("toechter-werkstatt"));
      yield* asked(() => main.getByRole("button", { name: "Search", exact: true }).click());
      yield* asked(() => main.getByRole("link", { name: "toechter-werkstatt.org" }).click());
      const sum = main.locator(".order-sum");
      const order = sum.getByRole("button", { name: /^Order and pay/u });
      yield* asked(() => order.waitFor());
      assert.isTrue(yield* asked(() => radio("Registration").isChecked()));
      assert.isTrue(yield* asked(() => radio("Transfer").isDisabled()));
      yield* asked(() => sum.getByText("Email forwarding").waitFor());
      yield* asked(() => main.locator("label", { hasText: "Auto-renewal" }).click());
      yield* asked(() => sum.getByText("Renewals").waitFor({ state: "detached" }));
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => sum.getByRole("combobox", { name: "Payment method" }).selectOption("stripe"));
      yield* agree(shop);
      yield* asked(() => order.click());
      yield* asked(() => shop.getByRole("heading", { name: "Payment provider of the demo" }).waitFor());
      yield* asked(() => shop.getByRole("button", { name: /^Pay €/u }).click());
      yield* asked(() => main.getByRole("heading", { level: 1, name: /^Order/u }).waitFor());

      yield* asked(() => link("Domains").click());
      yield* asked(() => link("toechter-werkstatt.org").click());
      yield* asked(() => link("Forwarding").click());
      yield* asked(() => main.getByText("info@toechter.example").waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("has a domain signed with the keys that its name servers have", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { locale: "en", viewport: wide }));
      const problems = listenTo(page);
      const shop = page.frameLocator("iframe[title=Customer]");
      const link = (name: string) => shop.getByRole("link", { name, exact: true });
      const main = shop.locator("main");

      yield* asked(() => page.goto(`${url}/`));
      yield* asCustomer(page);
      yield* asked(() => link("My products").click());
      yield* asked(() => shop.getByRole("navigation", { name: "Type" }).getByRole("link", { name: "Domains" }).click());
      yield* asked(() => link("toechter.de").click());
      yield* asked(() => link("Security").click());
      const signing = main.locator("section", { has: shop.getByRole("heading", { name: "DNSSEC" }) });
      yield* asked(() => signing.getByText("Off", { exact: true }).waitFor());
      yield* asked(() => signing.getByRole("heading", { name: "Key of the name servers" }).waitFor());

      const turn = main.getByRole("switch", { name: "DNSSEC" });
      yield* asked(() => turn.click());
      yield* asked(() => signing.getByText("Active", { exact: true }).waitFor());
      yield* asked(() => signing.getByRole("heading", { name: "Key at the registry" }).waitFor());
      assert.isTrue(yield* asked(() => turn.isChecked()));

      yield* asked(() => turn.click());
      yield* asked(() => signing.getByText("Off", { exact: true }).waitFor());
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }).pipe(Effect.scoped),
  );
});
