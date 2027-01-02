/** What visitors do in the store, from the first look to an order. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Function, Record, Schedule, String } from "effect";
import type { Locator, Page } from "playwright-core";

import { password } from "#demo/Browser";
import { joao, lena, staffEmail } from "#demo/Sample";

import { edKey } from "../support/keys.ts";
import { Installation, path } from "./installation.ts";
import {
  asked,
  brokenWords,
  browsers,
  cutOff,
  isInSight,
  listenTo,
  narrow,
  obstacles,
  opened,
  settled,
  signIn,
  thereAre,
  visitor,
  wide,
} from "./person.ts";
import { affiliateOf, agree, answerTo, at, checkOut, fillCart, firstOf, looks, send, services } from "./walk.ts";

/** What a domain says and has to say that somebody has elsewhere. The installation has none, so it is played. */
const elsewhere = [
  { type: "NS", now: ["ns1.other.example", "ns2.other.example"], target: ["ns1.example.net", "ns2.example.net"] },
  { type: "A", now: null, target: ["203.0.113.10"] },
];

/** What a registry says of a name that another registrar has. */
const registered = (name: string, ...statuses: ReadonlyArray<string>) => ({
  _tag: "Registered",
  name,
  answer: `Domain Name: ${name}`,
  askedAt: "2026-12-23T10:30:00Z",
  registrar: "Another Registrar",
  abuseContact: "abuse@registrar.example",
  registrant: null,
  registeredOn: "2019-04-02",
  changedOn: null,
  transferredOn: null,
  expiresOn: "2099-04-02",
  statuses,
  nameservers: [],
  isSigned: false,
});

/** The taxes that are told beside the prices of names, where a test plays what the registries answer. */
const untaxed = { areIncluded: false, kinds: [], country: null, followAddress: false };

/** Notes what a page has said to pay each time that this was another amount, from the first picture of it on. */
const watchDue = `window.wsctlDue = [];
const look = () => {
  const due = document.querySelector("main .order-due strong")?.textContent;
  if (due !== window.wsctlDue.at(-1)) window.wsctlDue.push(due ?? null);
  requestAnimationFrame(look);
};
look();`;

const fieldOf = (page: Page, name: string) => page.locator(`main form [name="${name}"]`);

layer(services, {
  timeout: "2 minutes",
  excludeTestServices: true,
})("The store", (it) => {
  it.effect("have a reduced price in line with all others, and what it was below it", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/store"), { waitUntil: "networkidle" }));
      const places = yield* asked(() =>
        page
          .locator("main table tbody tr:has(.before)")
          .first()
          .evaluate((row) => {
            const range = document.createRange();
            const ends = globalThis.Array.from(row.parentElement?.querySelectorAll("td.number > div") ?? [], (cell) => {
              range.selectNode(cell.firstChild ?? cell);
              const { bottom, right } = range.getBoundingClientRect();
              const was = cell.querySelector("s")?.getBoundingClientRect();
              return {
                column: cell.parentElement instanceof HTMLTableCellElement ? cell.parentElement.cellIndex : -1,
                right: Math.round(right),
                isBelow: was === undefined || was.top >= bottom - 1,
              };
            });
            return ends;
          }),
      );
      assert.isNotEmpty(places);
      assert.isTrue(Array.every(places, ({ isBelow }) => isBelow));
      const columns = Record.values(Array.groupBy(places, ({ column }) => `${column}`));
      assert.deepStrictEqual(
        Array.map(columns, (cells) => Array.dedupe(Array.map(cells, ({ right }) => right)).length),
        Array.map(columns, () => 1),
      );
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("take a stranger from the link of an affiliate to a service that is paid for", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const { code } = yield* affiliateOf(browser, url);
      const page = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB" }));
      const problems = listenTo(page);
      // They have a flyer as well.
      yield* asked(() => page.goto(at("/l/fair")));
      yield* asked(() => page.waitForURL("**/domain-search"));
      yield* asked(() => page.goto(at(`/a/${code}`)));
      yield* asked(() => page.waitForURL("**/store"));
      yield* fillCart(page);
      yield* checkOut(page);
      yield* asked(() => page.locator('main form [name="account.address.country"]').selectOption("GB"));
      // Who they are and what they order is one form, so nobody is held back for something that is not sent.
      yield* send(
        page,
        { "account.name": "Sam Reed", email: "sam@example.com", "order.notes": "The old site goes on 1 March." },
        "**/orders/*",
      );
      const awaited = page.getByText(/^Order goes ahead once .* has arrived$/u);
      yield* asked(() => awaited.waitFor());
      // There is nothing else to pay with.
      assert.strictEqual(yield* asked(() => page.getByRole("link", { name: "Change payment method" }).count()), 0);
      const bill = page.locator("main .figures a[href*='/invoices/']");
      const invoice = String.slice(path.length)(
        yield* asked(() => bill.evaluate((link: HTMLAnchorElement) => new URL(link.href).pathname)),
      );

      const office = yield* visitor(browser, { baseURL: url, locale: "en" });
      yield* signIn(office, url, "staff", staffEmail);
      const desk = yield* opened(office);
      yield* asked(() => desk.goto(at(`/admin${invoice}`)));
      yield* asked(() => desk.getByRole("link", { name: "Record payment", exact: true }).click());
      const receipt = desk.getByRole("dialog");
      yield* asked(() => receipt.locator("[name=reference]").fill("BACS 1"));
      yield* asked(() => receipt.locator("button[type=submit]").click());
      // The log of the invoice names it as well, a moment sooner or later.
      yield* asked(() => desk.getByText("BACS 1", { exact: true }).waitFor());
      yield* asked(() => desk.goto(at("/admin/tracking-links")));
      yield* asked(() => desk.getByRole("link", { name: "Flyer at the trade fair" }).click());
      yield* asked(() => desk.getByRole("link", { name: "Sam Reed" }).waitFor());
      for (const figure of ["Visitors", "Carts started", "Orders", "Paid orders"]) {
        const shown = desk.locator("main .figures > *", { hasText: new RegExp(`^${figure}`, "u") });
        assert.match(yield* asked(() => shown.first().innerText()), /\b1$/u);
      }

      yield* asked(() => page.reload());
      yield* asked(() => page.getByRole("link", { name: "Receipt" }).waitFor());
      // Nothing but a mail lets them in as yet.
      const keys = page.locator("main section", { has: page.getByRole("heading", { name: "Sign-in methods" }) });
      yield* asked(() =>
        keys
          .getByRole("row", { name: /^Passkeys/u })
          .getByRole("link", { name: "Set up" })
          .waitFor(),
      );
      yield* asked(() => page.goto(at("/products")));
      yield* asked(() => page.getByText("flow.example").waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("keep the cart in front of every page, where one thing at a time is taken out and put back", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/store?currency=EUR")));
      yield* fillCart(page);
      const cart = page.getByRole("dialog", { name: "Cart" });
      const plan = cart.getByRole("row", { name: /^Starter flow\.example Existing domain Monthly €5\.00/u });
      // Whoever does not see it hears its name first, and goes on from there.
      const focus = page.locator(":focus");
      yield* asked(() => cart.getByRole("heading", { name: "Cart", exact: true }).and(focus).waitFor());
      yield* asked(() => plan.waitFor());
      // There is one way on, whatever else can be done with the cart.
      assert.deepStrictEqual(yield* asked(() => cart.locator(".button-main").allInnerTexts()), ["Checkout €15.40"]);

      // A code that is worth nothing stands in nobody's way.
      yield* asked(() => cart.getByRole("textbox", { name: "Promotion code" }).fill("NOTHING"));
      yield* asked(() => page.keyboard.press("Enter"));
      yield* asked(() => cart.getByText("Promotion code unknown or no longer valid").waitFor());
      yield* asked(() => cart.getByRole("link", { name: "Checkout €15.40" }).waitFor());

      yield* asked(() => cart.getByRole("button", { name: /^Remove Starter .*flow\.example$/u }).click());
      yield* asked(() => cart.getByRole("heading", { name: "Cart empty" }).and(focus).waitFor());
      yield* asked(() => cart.getByRole("button", { name: "Undo" }).click());
      yield* asked(() => plan.waitFor());

      yield* asked(() => page.keyboard.press("Escape"));
      yield* asked(() => cart.waitFor({ state: "detached" }));
      assert.strictEqual(new URL(page.url()).pathname, at("/store/web-hosting/starter"));

      // Whoever looks into it goes on reading where they were.
      const where = asked(() => page.evaluate(() => window.scrollY));
      yield* asked(() => page.evaluate(() => window.scrollTo({ top: 200, behavior: "instant" })));
      // A click of Playwright scrolls to where the bar would be if it did not stay in sight.
      yield* asked(() => page.locator("header").getByRole("link", { name: /^Cart/u }).dispatchEvent("click"));
      yield* asked(() => plan.waitFor());
      yield* settled(page);
      assert.strictEqual(yield* where, 200, "while it is open");
      yield* asked(() => page.keyboard.press("Escape"));
      yield* asked(() => cart.waitFor({ state: "detached" }));
      yield* settled(page);
      assert.strictEqual(yield* where, 200, "once it is closed");

      yield* asked(() => page.goto(at("/news")));
      yield* asked(() => page.locator("header").getByRole("link", { name: /^Cart/u }).click());
      yield* asked(() => plan.waitFor());

      // It is configured again from there as it is, and takes its own place.
      yield* asked(() => cart.getByRole("link", { name: /^Edit Starter .*flow\.example$/u }).click());
      yield* asked(() => page.waitForURL(`**${at("/store/web-hosting/starter")}?item=*`));
      const domain = page.locator('main form [name="domain.name"]');
      yield* asked(() => domain.waitFor());
      assert.strictEqual(yield* asked(() => domain.inputValue()), "flow.example");
      yield* asked(() => page.getByRole("radio", { name: "Yearly" }).check());
      yield* asked(() => domain.fill("https://www.tide.example/"));
      yield* asked(() => page.getByRole("button", { name: "Update cart" }).click());
      yield* asked(() =>
        cart.getByRole("row", { name: /^Starter tide\.example Existing domain Yearly €50\.00/u }).waitFor(),
      );
      assert.strictEqual(yield* asked(() => plan.count()), 0);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("cost somebody new the same wherever they look, and lose nothing that they have filled in", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en-GB", viewport: wide }));
      const problems = listenTo(page);
      const sum = page.locator("main .order-due strong");
      yield* asked(() => page.goto(at("/store")));
      yield* fillCart(page);
      yield* checkOut(page);
      // They are taken to be where the company is until they say where they are.
      yield* asked(() => sum.getByText("JP¥").waitFor());
      yield* asked(() => fieldOf(page, "account.address.country").selectOption("FR"));
      yield* asked(() => sum.getByText("€14.00").waitFor());
      yield* asked(() => page.locator("main .order-sum").getByRole("link", { name: "Edit: Order" }).click());
      const cart = page.getByRole("dialog", { name: "Cart" });
      yield* asked(() => cart.getByRole("link", { name: "Checkout €14.00" }).waitFor());
      yield* asked(() => page.keyboard.press("Escape"));
      yield* asked(() => cart.waitFor({ state: "detached" }));

      yield* asked(() => fieldOf(page, "account.buyer").selectOption("company"));
      const written = {
        "account.name": "Camille Moreau",
        email: "camille@example.net",
        "account.company": "Moulin SARL",
        "account.address.lines": "12 rue de la République",
        "account.address.postcode": "69002",
        "order.notes": "After ten, please.",
      };
      yield* Effect.forEach(Record.toEntries(written), ([name, value]) => asked(() => fieldOf(page, name).fill(value)));
      const holds = Effect.gen(function* () {
        yield* asked(() => fieldOf(page, "account.address.postcode").waitFor());
        const values = yield* Effect.forEach(Record.keys(written), (name) =>
          asked(() => fieldOf(page, name).inputValue()),
        );
        assert.deepStrictEqual(values, Record.values(written));
        assert.strictEqual(yield* asked(() => fieldOf(page, "account.address.country").inputValue()), "FR");
      });
      // Nobody is asked whether to leave, as nothing is lost with that.
      yield* asked(() => page.locator("header").getByRole("link", { name: "Help", exact: true }).click());
      yield* asked(() => page.waitForURL(`**${at("/help")}`));
      yield* asked(() => page.goto(at("/checkout"), { waitUntil: "networkidle" }));
      yield* holds;
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      yield* holds;

      // The store goes on with the country as well.
      yield* asked(() => page.goto(at("/store/web-hosting/starter"), { waitUntil: "networkidle" }));
      yield* asked(() => sum.getByText("€14.00").waitFor());
      assert.strictEqual(yield* asked(() => page.locator("main [name=country]").inputValue()), "FR");
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("let somebody sign in at the checkout, and go on there with the same cart", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en-GB" }));
      yield* asked(() => page.goto(at("/store")));
      yield* fillCart(page);
      yield* checkOut(page);
      // Besides what is in it, the browser keeps whether the account knows that.
      const kept = asked(() => page.evaluate(() => localStorage.getItem("wsctl-cart") ?? "")).pipe(
        Effect.map(String.replace(/"isUntold":(?:true|false)/u, "")),
      );
      const cart = yield* kept;
      // Nobody else is asked to pay for somebody whom nobody knows.
      assert.strictEqual(yield* asked(() => page.locator("main a[href*='form=handOn']").count()), 0);
      // Whoever has an account and forgot about it signs in where they are, with the address that they typed.
      yield* asked(() => page.locator('main form [name="account.address.country"]').selectOption("DE"));
      yield* send(
        page,
        { "account.name": "Lena", email: lena, "order.notes": "As before, please." },
        `**${at("/checkout?form=signIn")}`,
      );
      const own = page.locator("main form:visible");
      yield* asked(() => own.locator("[name=password]").waitFor());
      assert.strictEqual(yield* asked(() => own.locator("[name=email]").inputValue()), lena);
      // Whoever goes back stays there while they write, and is led here again only if they order with that address again.
      yield* asked(() => page.locator("main").getByRole("link", { name: "New account" }).click());
      yield* asked(() => fieldOf(page, "order.notes").fill("As before, please, and soon."));
      yield* asked(() => fieldOf(page, "order.notes").fill("As before, please."));
      yield* settled(page);
      assert.strictEqual(new URL(page.url()).search, "");
      yield* send(page, {}, `**${at("/checkout?form=signIn")}`);
      yield* asked(() => own.locator("[name=password]").fill(password));
      yield* asked(() => own.locator("button[type=submit]").click());
      // What was filled in for a new account is not needed any more, and what belongs to the order stays.
      yield* asked(() => page.locator('main form:not(:has([name="email"])) [name="order.notes"]').waitFor());
      assert.strictEqual(new URL(page.url()).pathname, at("/checkout"));
      assert.strictEqual(yield* kept, cart);
      const notes = page.locator('main form [name="order.notes"]');
      assert.strictEqual(yield* asked(() => notes.inputValue()), "As before, please.");
      // It also does while they change something in their account.
      yield* asked(() => notes.fill("As before, and soon."));
      yield* asked(() => page.locator("main").getByRole("button", { name: "Bearbeiten" }).click());
      yield* asked(() => page.waitForURL(`**${at("/account")}`));
      yield* asked(() => page.goBack());
      yield* asked(() => notes.waitFor());
      assert.strictEqual(yield* asked(() => notes.inputValue()), "As before, and soon.");
      yield* asked(() => notes.fill("As before, please."));

      // Somebody else is asked to pay, and then not. What was filled in stays all the while.
      const sum = page.locator("main .order-sum");
      const usual = yield* asked(() => sum.locator(".button-main").innerText());
      yield* asked(() => sum.locator("a[href*='form=handOn']").click());
      const payer = page.getByRole("dialog");
      yield* asked(() => payer.locator("[name=recipient]").fill("books@example.net"));
      yield* asked(() => payer.locator("button[type=submit]").click());
      const named = page.locator("main section", { has: page.getByText("books@example.net") });
      yield* asked(() => named.last().waitFor());
      assert.notStrictEqual(yield* asked(() => sum.locator(".button-main").innerText()), usual);
      yield* asked(() => named.last().getByRole("button").click());
      yield* asked(() => page.locator("main input[name=way]").first().waitFor());
      assert.strictEqual(yield* asked(() => sum.locator(".button-main").innerText()), usual);
      assert.strictEqual(yield* asked(() => notes.inputValue()), "As before, please.");
      yield* send(page, {}, "**/orders/*");
      yield* asked(() => page.getByText("flow.example").first().waitFor());
      // To pay by transfer was chosen, so the order says where the money goes.
      yield* asked(() => page.locator("main .payee").waitFor());
      // So does the page of the website, beside what its domain needs where it is. The name servers have to be played.
      yield* asked(() =>
        page.route("**/api/store/products/*/directions*", (route) => route.fulfill({ json: elsewhere })),
      );
      yield* asked(() => page.goto(at("/sites/flow.example")));
      yield* asked(() => page.locator("main .payee").waitFor());
      yield* asked(() => page.getByRole("row", { name: /Domain auf 203\.0\.113\.10 .*Zeigt woandershin/u }).waitFor());
      yield* looks(page, listenTo(page));
    }).pipe(Effect.scoped),
  );

  it.effect("make a quote of a cart for whoever decides, with which somebody orders who may do that", () =>
    Effect.gen(function* () {
      const { invitationTo, url } = yield* Installation;
      const theirs = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(theirs, url, "customer", lena);
      const page = yield* opened(theirs);
      const problems = listenTo(page);
      const inFront = page.locator("dialog[open]");
      const sum = page.locator("main .order-sum");
      yield* asked(() => page.goto(at("/store")));
      yield* fillCart(page);
      yield* asked(() => page.goto(at("/store/virtual-servers/vps-s"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main [name=hosts]").fill("box.flow.example\nmail.flow.example"));
      yield* asked(() => page.locator("main [name=sshKey]").fill("ssh-ed25519 AAAA"));
      yield* asked(() => page.locator("main .order-ways button[type=button]").click());
      yield* looks(page, problems);
      yield* asked(() => page.locator("main [name=sshKey]").fill(edKey));
      yield* asked(() => page.locator("main .order-ways button[type=button]").click());
      yield* checkOut(page);
      yield* asked(() => page.locator("[name='order.notes']").fill("Vor Montag, bitte."));
      yield* asked(() => sum.locator("a[href*='form=handOn']").click());
      yield* asked(() => inFront.getByRole("radio", { name: "Angebot" }).check());
      yield* asked(() => inFront.locator("[name=recipient]").fill("books@example.net"));
      yield* looks(page, problems);
      yield* asked(() => inFront.locator("button[type=submit]").click());
      yield* asked(() => page.locator("main").getByText("books@example.net").waitFor());
      // Whoever accepts it says what number the order has with them.
      assert.strictEqual(yield* asked(() => page.locator("[name='order.purchaseOrder']").count()), 0);
      yield* looks(page, problems);
      yield* asked(() => sum.getByRole("button", { name: "Angebot senden" }).click());
      yield* asked(() => page.waitForURL("**/quotes/*"));
      yield* asked(() => page.locator("main").getByText("Vor Montag, bitte.").waitFor());
      yield* thereAre(page.locator("main").getByText(edKey), 2);
      yield* looks(page, problems);
      yield* asked(() => page.getByRole("link", { name: "Annehmen" }).click());
      yield* asked(() => inFront.locator("[name=purchaseOrder]").fill("PO-7"));
      yield* looks(page, problems);
      yield* agree(page);
      yield* asked(() => inFront.getByRole("button", { name: "Annehmen" }).click());
      yield* asked(() => page.waitForURL("**/invoices/*"));
      yield* asked(() => page.goto(at("/products")));
      yield* asked(() => page.locator("main").getByText("flow.example").first().waitFor());

      // One of the family may see what is ordered, and has the owner of the account order it.
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "de" });
      const other = yield* opened(context);
      const wrong = listenTo(other);
      const link = yield* invitationTo("jonas@example.com");
      yield* asked(() => other.goto(link, { waitUntil: "networkidle" }));
      yield* asked(() => other.getByRole("radio", { name: "Passwort" }).check());
      yield* asked(() => other.locator("main [name=password]").fill(password));
      yield* asked(() => other.getByRole("button", { name: "Annehmen" }).click());
      yield* asked(() => other.waitForURL((address) => !String.includes("/invitation/")(address.pathname)));
      yield* asked(() => other.goto(at("/store"), { waitUntil: "networkidle" }));
      yield* fillCart(other);
      yield* checkOut(other);
      yield* asked(() => other.locator("main").getByText("Kontoinhaber/‑in").waitFor());
      assert.strictEqual(yield* asked(() => other.locator("main input[name=way]").count()), 0);
      yield* looks(other, wrong);
      yield* asked(() => other.getByRole("button", { name: "Angebot senden" }).click());
      yield* asked(() => other.waitForURL("**/quotes/*"));
      yield* asked(() => other.getByRole("button", { name: "Ablehnen" }).waitFor());
      assert.strictEqual(yield* asked(() => other.getByRole("link", { name: "Annehmen" }).count()), 0);
    }).pipe(Effect.scoped),
  );

  it.effect("have a visitor and a customer wait for what is sold out, and keep it for them once it is there", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const staff = yield* visitor(browser, { baseURL: url, locale: "en" });
      yield* signIn(staff, url, "staff", staffEmail);
      const desk = yield* opened(staff);
      const ownProblems = listenTo(desk);
      const setStock = Effect.fnUntraced(function* (stock: string, arrivesOn: string) {
        yield* asked(() => desk.getByRole("link", { name: "Change stock" }).click());
        const form = desk.locator("dialog[open]");
        yield* asked(() => form.locator("[name=stock]").fill(stock));
        yield* asked(() => form.locator("[name=arrivesOn]").fill(arrivesOn));
        yield* looks(desk, ownProblems);
        yield* asked(() => form.locator("button[type=submit]").click());
        yield* asked(() => form.waitFor({ state: "detached" }));
      });
      yield* asked(() => desk.goto(at("/admin/products")));
      yield* asked(() => desk.getByRole("link", { name: "VPS S", exact: true }).click());
      yield* asked(() => desk.getByRole("link", { name: "Setup" }).click());
      yield* setStock("0", "2099-01-08");

      const stranger = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB" }));
      const strangerProblems = listenTo(stranger);
      yield* asked(() => stranger.goto(at("/store/virtual-servers/vps-s")));
      yield* asked(() => stranger.locator("main").getByText("8 Jan 2099").waitFor());
      yield* looks(stranger, strangerProblems);
      yield* asked(() => stranger.locator("main [name=email]").fill("rafael@example.com"));
      yield* asked(() => stranger.getByRole("button", { name: "Join waiting list" }).click());
      yield* asked(() => stranger.getByText("Confirmation link sent to rafael@example.com").waitFor());

      const context = yield* visitor(browser, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/store/virtual-servers/vps-s")));
      yield* asked(() => page.locator("main [name=quantity]").fill("2"));
      yield* asked(() => page.getByRole("button", { name: "Auf Warteliste setzen" }).click());
      yield* asked(() => page.getByText("Auf der Warteliste").waitFor());
      yield* looks(page, problems);

      yield* setStock("3", "");
      // It is kept for them by itself after some seconds, and the page is asked for anew.
      const isKept = Effect.andThen(
        asked(() => page.reload({ waitUntil: "networkidle" })),
        asked(() => page.getByText("Reserviert bis").isVisible()),
      );
      yield* Effect.repeat(isKept, { until: (is) => is, schedule: Schedule.spaced("1 second"), times: 20 });
      // Every one of them has a name of its own.
      const names = page.locator("main [name=hosts]");
      assert.strictEqual(yield* asked(() => names.inputValue()), "\n");
      yield* asked(() => names.fill("shop.example.com\nmail.example.com"));
      yield* asked(() => page.getByRole("radio", { name: "Passwort" }).check());
      yield* looks(page, problems);
      yield* asked(() => page.locator("main .order-ways button[type=button]").click());
      yield* asked(() => page.getByRole("dialog", { name: "Warenkorb" }).getByText("VPS S").first().waitFor());
      // Somebody else has only an old link.
      yield* asked(() => stranger.goto(at("/store/virtual-servers/vps-s?kept=01a2ae5f-2521-76bc-82ba-3beabf7b4473")));
      yield* asked(() => stranger.getByText("Reservation ended").waitFor());
      yield* looks(stranger, strangerProblems);
    }).pipe(Effect.scoped),
  );

  it.effect("give a stranger and a customer what costs nothing on its own page", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const stranger = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB" }));
      const strangerProblems = listenTo(stranger);
      const card = stranger.locator("main .order-sum");
      // Another website has led them here.
      const referer = "https://www.example.org/hosts?of=2026";
      yield* asked(() => stranger.goto(at("/store/web-hosting/trial"), { referer }));
      yield* asked(() => stranger.locator("main [name='configuration.domain.name']").fill("www"));
      yield* asked(() => card.getByText("Address not available").waitFor());
      yield* asked(() => stranger.locator("main [name='configuration.domain.name']").fill("Camille"));
      yield* asked(() => card.getByText("Address not available").waitFor({ state: "detached" }));
      yield* asked(() => stranger.locator("main").getByText("Reminder").waitFor());
      yield* looks(stranger, strangerProblems);
      // Where they are is nothing that their browser could say for them.
      yield* asked(() => stranger.locator('main form [name="newcomer.account.address.country"]').selectOption("GB"));
      yield* send(
        stranger,
        { "newcomer.email": "moreau@example.com", "newcomer.account.name": "Camille Moreau" },
        "**/orders/*",
      );
      yield* asked(() => stranger.getByText("camille.tokyo1.example.net").first().waitFor());

      const office = yield* visitor(browser, { baseURL: url, locale: "en" });
      yield* signIn(office, url, "staff", staffEmail);
      const { id } = yield* firstOf(office, "customers?search=moreau@example.com");
      const desk = yield* opened(office);
      yield* asked(() => desk.goto(at(`/admin/customers/${id}`)));
      const registration = desk.locator("section", { has: desk.getByRole("heading", { name: "Registration" }) });
      yield* asked(() => registration.getByText("Email code").waitFor());
      yield* asked(() => registration.getByText("www.example.org", { exact: true }).waitFor());

      const context = yield* visitor(browser, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/store/web-hosting/trial")));
      const name = page.locator("main [name='configuration.domain.name']");
      yield* asked(() => name.fill("camille"));
      yield* asked(() => page.locator("main .order-sum").getByText("Adresse nicht verfügbar").waitFor());
      yield* asked(() => name.fill("toechter"));
      yield* asked(() =>
        page.locator("main .order-sum").getByText("Adresse nicht verfügbar").waitFor({ state: "detached" }),
      );
      yield* looks(page, problems);
      yield* send(page, {}, "**/orders/*");
      yield* asked(() => page.getByText("toechter.tokyo1.example.net").first().waitFor());
      yield* looks(page, problems);
    }).pipe(Effect.scoped),
  );

  it.effect("go on with another name if somebody was faster, with all that was filled in", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en-GB" }));
      yield* asked(() => page.goto(at("/store/web-hosting/business"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator('main form [name="domain.wanted"]').fill("camille-cuisine"));
      const found = page.getByRole("row", { name: /camille-cuisine\.com/u });
      yield* asked(() => found.getByRole("button", { name: "Select" }).click());
      yield* asked(() => page.locator("main .order-ways button[type=button]").click());
      yield* asked(() => page.getByRole("dialog", { name: "Cart" }).getByText("camille-cuisine.com").first().waitFor());
      // The name was free when it was looked for.
      const free = yield* asked(() => page.evaluate(() => localStorage.getItem("wsctl-cart") ?? ""));
      const taken = String.replaceAll("camille-cuisine.com", "schmidt-und-toechter.com")(free);
      yield* asked(() => page.evaluate((cart) => localStorage.setItem("wsctl-cart", cart), taken));
      yield* asked(() => page.goto(at("/checkout"), { waitUntil: "networkidle" }));

      // The domain is for somebody else.
      yield* asked(() => page.getByLabel("Registrant of the domains").selectOption({ label: "Other details" }));
      const sheet = page.getByRole("dialog", { name: "Registrant of the domains" });
      const person = { givenName: "Elif", familyName: "Aydin", email: "elif@example.com", phone: "+49301234567" };
      yield* Effect.forEach(Record.toEntries(person), ([name, value]) =>
        asked(() => sheet.locator(`[name="registrant.${name}"]`).fill(value)),
      );
      yield* asked(() => sheet.locator('[name="registrant.address.country"]').selectOption("DE"));
      yield* asked(() => sheet.locator("textarea").first().fill("Marktplatz 9"));
      yield* asked(() => sheet.locator("button[type=submit]").click());
      // A registry wants the whole address.
      yield* asked(() => sheet.getByText("Required", { exact: true }).first().waitFor());
      yield* asked(() => sheet.locator('[name="registrant.address.locality"]').fill("Hamburg"));
      yield* asked(() => sheet.locator('[name="registrant.address.postcode"]').fill("20095"));
      // Nobody gets a domain who has not agreed to that.
      yield* asked(() => sheet.locator("button[type=submit]").click());
      yield* asked(() => sheet.getByText("Consent of the registrant missing").first().waitFor());
      yield* asked(() => sheet.getByRole("checkbox", { name: "The registrant has agreed" }).check());
      yield* asked(() => sheet.locator("button[type=submit]").click());
      yield* asked(() => sheet.waitFor({ state: "detached" }));

      const field = (name: string) => page.locator(`main form [name="${name}"]`);
      yield* asked(() => field("account.name").fill("Camille Moreau"));
      yield* asked(() => field("email").fill("camille@example.com"));
      yield* asked(() => field("account.address.country").selectOption("FR"));
      /** What they have filled in, which stays whatever comes in above it. */
      const written = Effect.forEach(["account.name", "email", "account.address.country"], (name) =>
        asked(() => field(name).inputValue()),
      );
      const all = ["Camille Moreau", "camille@example.com", "FR"];
      const place = page.locator("main .order-sum button[type=submit]");
      // The code of a promotion stands within the order, but Enter only tries it.
      yield* asked(() => field("promotion").fill("NOTHING"));
      yield* asked(() => field("promotion").press("Enter"));
      yield* asked(() => page.locator("main").getByText("Promotion code unknown or no longer valid").waitFor());
      assert.strictEqual(yield* asked(() => page.getByText("Nothing charged").count()), 0);
      yield* agree(page);
      yield* asked(() => place.click());
      yield* asked(() => page.getByText("Nothing charged, 1 item cannot be ordered").waitFor());
      assert.deepStrictEqual(yield* written, all);
      assert.isTrue(yield* asked(() => place.getAttribute("aria-disabled").then((is) => is === "true")));
      const others = page.locator("main .order-wrong");
      yield* asked(() => others.getByRole("searchbox").fill("camille-cuisine"));
      yield* asked(() => others.getByRole("button", { name: "Replace by camille-cuisine.org" }).click());
      yield* asked(() => others.waitFor({ state: "detached" }));
      yield* asked(() => page.locator("main .order-sum").getByText("camille-cuisine.org").waitFor());
      assert.deepStrictEqual(yield* written, all);
      yield* asked(() => place.click());
      yield* asked(() => page.waitForURL("**/orders/*"));
    }).pipe(Effect.scoped),
  );

  it.effect("ask a customer for whom a domain is if their account does not say it, and only once", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      // A registry wants a phone number, which the account lacks.
      yield* signIn(context, url, "customer", joao);
      const page = yield* opened(context);
      yield* asked(() => page.goto(at("/store/web-hosting/business"), { waitUntil: "networkidle" }));
      yield* asked(() => fieldOf(page, "domain.wanted").fill("souza-cozinha"));
      const found = page.getByRole("row", { name: /souza-cozinha\.com/u });
      yield* asked(() => found.getByRole("button").first().click());
      yield* asked(() => page.locator("main .order-ways button[type=submit]").click());
      yield* asked(() => page.waitForURL(`**${at("/checkout")}`));
      yield* send(page, {}, `**${at("/checkout?form=registrant")}`);
      const sheet = page.getByRole("dialog");
      const person = { givenName: "João", familyName: "Souza", phone: "+5511987654321" };
      yield* Effect.forEach(Record.toEntries(person), ([name, value]) =>
        asked(() => sheet.locator(`[name="registrant.${name}"]`).fill(value)),
      );
      yield* asked(() => sheet.locator("button[type=submit]").click());
      yield* asked(() => sheet.waitFor({ state: "detached" }));
      yield* settled(page);
      assert.strictEqual(yield* asked(() => sheet.count()), 0);
      assert.strictEqual(new URL(page.url()).search, "");
      yield* send(page, {}, "**/orders/*");
    }).pipe(Effect.scoped),
  );

  it.effect("say what a domain needs that stays where it is", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      const problems = listenTo(page);
      yield* asked(() =>
        page.route("**/api/store/products/*/directions*", (route) => route.fulfill({ json: elsewhere })),
      );
      yield* asked(() => page.goto(at("/store/web-hosting/starter?domain=own")));
      yield* asked(() => page.locator('main form [name="domain.name"]').fill("flow.example"));
      const rows = page.locator("main form table", { hasText: "Target" }).locator("tbody tr");
      yield* asked(() => rows.nth(2).waitFor());
      assert.deepStrictEqual(yield* asked(() => rows.getByRole("rowheader").allTextContents()), ["NS", "NS", "A"]);
      yield* asked(() => rows.nth(2).getByText("203.0.113.10").waitFor());
      yield* looks(page, problems);
    }).pipe(Effect.scoped),
  );

  it.effect("tell a company whose number it has entered, and leave alone what it has written itself", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      yield* asked(() => page.goto(at("/store")));
      yield* fillCart(page);
      yield* checkOut(page);
      // The installation asks no authority, so what one would say is put into the answer on its way.
      const lyon = { area: "", locality: "LYON", district: "", postcode: "69001", sortingCode: "" };
      const found = {
        name: "CAMILLE CUISINE",
        address: { ...lyon, country: "FR", lines: ["12 RUE DE LA REPUBLIQUE"] },
      };
      yield* asked(() =>
        page.route("**/api/store/quotes*", (route) => {
          const asks = String.includes("FR00123456789")(route.request().postData() ?? "");
          const taxId = asks ? { state: "confirmed", ...found } : null;
          return route
            .fetch()
            .then((response) => response.json().then((quote) => route.fulfill({ response, json: { ...quote, taxId } })))
            // A page that was closed meanwhile wants no answer any more.
            .catch(Function.constVoid);
        }),
      );
      const field = (name: string) => page.locator(`main form [name="${name}"]`);
      const holds = (name: string) => asked(() => field(`account.${name}`).inputValue());
      yield* asked(() => page.getByRole("combobox", { name: "Buyer" }).selectOption({ label: "Company" }));
      yield* asked(() => field("account.taxId").fill("FR00123456789"));
      yield* asked(() => page.getByText("Confirmed by the tax authority").waitFor());
      assert.deepStrictEqual(
        yield* Effect.forEach(["company", "address.country", "address.lines", "address.postcode"], holds),
        ["CAMILLE CUISINE", "FR", "12 RUE DE LA REPUBLIQUE", "69001"],
      );
      // The address belongs to that country alone, and the name was changed by hand.
      yield* asked(() => field("account.company").fill("Camille Cuisine SARL"));
      yield* asked(() => field("account.address.country").selectOption("BE"));
      yield* settled(page);
      assert.deepStrictEqual(yield* Effect.forEach(["company", "address.lines"], holds), ["Camille Cuisine SARL", ""]);
      // What is still on its way would be asked of a browser that is closed.
      yield* asked(() => page.unrouteAll({ behavior: "wait" }));
    }).pipe(Effect.scoped),
  );

  it.effect("keep what somebody new has written while nobody says what it costs", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en-GB" }));
      yield* asked(() => page.goto(at("/store")));
      yield* fillCart(page);
      yield* checkOut(page);
      const field = (name: string) => page.locator(`main form [name="${name}"]`);
      yield* asked(() => field("account.name").fill("Sam Reed"));
      yield* asked(() => page.getByRole("combobox", { name: "Buyer" }).selectOption({ label: "Company" }));
      // The price depends on the number, so it is asked for anew.
      const quotes = "**/api/store/quotes*";
      yield* asked(() => page.route(quotes, (route) => route.abort()));
      yield* asked(() => field("account.taxId").fill("GB123456789"));
      const wrong = page.locator("main form").getByRole("alert");
      yield* asked(() => wrong.waitFor());
      assert.strictEqual(yield* asked(() => field("account.name").inputValue()), "Sam Reed");
      yield* asked(() => page.unroute(quotes));
      yield* asked(() => field("account.taxId").fill(""));
      yield* asked(() => wrong.waitFor({ state: "detached" }));
      assert.strictEqual(yield* asked(() => field("account.name").inputValue()), "Sam Reed");

      // The same holds for whoever renews a domain without an account.
      yield* asked(() => page.goto(at("/domains?renew=schmidt-und-toechter.org"), { waitUntil: "networkidle" }));
      yield* asked(() => field("account.name").fill("Noah Reed"));
      yield* asked(() => page.route(quotes, (route) => route.abort()));
      yield* asked(() => field("account.address.country").selectOption("FR"));
      yield* asked(() => page.locator("main .order-sum").getByRole("alert").waitFor());
      assert.strictEqual(yield* asked(() => field("account.name").inputValue()), "Noah Reed");
      assert.strictEqual(yield* asked(() => field("account.address.country").inputValue()), "FR");
    }).pipe(Effect.scoped),
  );

  it.effect("renew a domain for whoever has it without an account, and say nothing of them", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en-GB", viewport: wide }));
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/domain-search")));
      yield* asked(() => page.locator("main").getByRole("link", { name: "Renew domain" }).click());
      yield* asked(() => page.waitForURL(`**${at("/domains")}`));
      const name = page.getByLabel("Domain name");
      const add = (text: string) =>
        Effect.andThen(
          asked(() => name.fill(text)),
          asked(() => name.press("Enter")),
        );
      // Whoever presses the button without a name is led to where one belongs.
      yield* asked(() => page.locator("main").getByRole("button", { name: "Add", exact: true }).click());
      yield* asked(() => page.locator("main [name=name][aria-invalid]:focus").waitFor());
      yield* add("no name");
      yield* asked(() => page.getByText("Format: example.com").waitFor());
      yield* add("nobody.org");
      const order = page.locator(".order-sum");
      const due = order.locator(".order-due strong");
      yield* asked(() => order.getByText("Domain cannot be renewed here at present").waitFor());
      yield* add("schmidt-und-toechter.org");
      yield* asked(() => order.getByText("Renewal of schmidt-und-toechter.org for 1 year").waitFor());
      // The names are in the address, and whoever types goes on where they were.
      assert.isTrue(String.endsWith("/domains?renew=nobody.org&renew=schmidt-und-toechter.org")(page.url()));
      assert.isTrue(yield* asked(() => name.evaluate((field) => field === document.activeElement)));
      // The next one is asked for, and nothing is wrong with that.
      assert.isFalse(yield* asked(() => name.evaluate((field) => field.matches(":user-invalid"))));
      const pay = order.getByRole("button", { name: /^Order and pay/u });
      assert.isTrue(yield* asked(() => pay.isDisabled()));
      yield* asked(() => page.getByRole("button", { name: "Remove nobody.org" }).click());
      yield* asked(() => order.getByText("nobody.org").waitFor({ state: "detached" }));

      const before = yield* asked(() => due.innerText());
      yield* asked(() => page.getByRole("combobox", { name: /^Years for/u }).selectOption("2"));
      yield* asked(() => order.getByText("Renewal of schmidt-und-toechter.org for 2 years").waitFor());
      assert.notStrictEqual(yield* asked(() => due.innerText()), before);
      assert.notMatch(yield* asked(() => page.locator("main").innerText()), /Lena|lena@example/u);

      yield* asked(() => page.locator('main form [name="account.address.country"]').selectOption("GB"));
      yield* asked(() => fieldOf(page, "account.name").fill("Noah Reed"));
      yield* asked(() => fieldOf(page, "email").fill("noah@example.com"));
      yield* agree(page);
      // The field for one more domain is a form of its own.
      yield* asked(() => pay.click());
      yield* asked(() => page.waitForURL("**/orders/*"));
      yield* asked(() => page.locator("main").getByText("schmidt-und-toechter.org").first().waitFor());
      yield* asked(() => page.locator("main").getByText("Not applied yet").waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("keep the cart of somebody for each of their devices, and lead there from a mail", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const home = yield* visitor(browser, { baseURL: url, locale: "en" });
      yield* signIn(home, url, "customer", lena);
      // What she has left there before is no part of this.
      const headers = { "sec-fetch-site": "same-origin" };
      yield* asked(() =>
        home.request.put(`${url}/api/cart`, { headers, data: { items: [], domains: [], promotion: null } }),
      );
      const laptop = yield* opened(home);
      yield* asked(() => laptop.goto(at("/store")));
      const told = laptop.waitForResponse(
        (answer) => String.endsWith("/api/cart")(answer.url()) && answer.request().method() === "PUT",
      );
      yield* fillCart(laptop);
      yield* asked(() => told);

      const phone = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en", viewport: narrow }));
      const problems = listenTo(phone);
      yield* asked(() => phone.goto(at("/checkout?own=yes")));
      yield* asked(() => phone.waitForURL("**/login?**"));
      yield* asked(() => phone.locator("main [name=email]").fill(lena));
      yield* asked(() => phone.locator("main [name=password]").fill(password));
      yield* asked(() => phone.locator("main form button[type=submit]").first().click());
      yield* asked(() => phone.waitForURL(`**${at("/checkout?own=yes")}`));
      const plan = phone.locator("main").getByText("flow.example").first();
      yield* asked(() => plan.waitFor());
      yield* looks(phone, problems);

      // What is taken out on one of them is gone from the other as soon as somebody comes back to it.
      yield* asked(() =>
        phone
          .locator("main .order-sum, main")
          .getByRole("button", { name: /Starter.*entfernen/u })
          .first()
          .click(),
      );
      yield* asked(() => phone.getByRole("link", { name: "Zum Shop", exact: true }).waitFor());
      yield* asked(() => laptop.evaluate(() => window.dispatchEvent(new Event("focus"))));
      yield* asked(() => laptop.getByRole("dialog").getByText("Warenkorb leer").waitFor());
    }).pipe(Effect.scoped),
  );

  it.effect("lead on from an empty cart", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      yield* Effect.forEach([at("/news#cart"), at("/checkout")], (address) =>
        Effect.gen(function* () {
          yield* asked(() => page.goto(address));
          yield* asked(() => page.getByRole("link", { name: "Go to the store", exact: true }).click());
          yield* asked(() => page.waitForURL(`**${at("/store")}`));
        }),
      );
    }).pipe(Effect.scoped),
  );

  it.effect("compare plans line by line beside each other, for the time that somebody wants to pay at once", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide }));
      yield* asked(() => page.goto(at("/store/web-hosting?currency=EUR"), { waitUntil: "networkidle" }));
      const table = page.locator("main .compared");
      const texts = (selector: string) => asked(() => table.locator(selector).allInnerTexts());
      assert.deepStrictEqual(yield* texts("thead th"), ["Trial", "Starter", "Business\nMost popular"]);
      // All of them have a certificate and backups, which says nothing about which one to take.
      const names = ["Storage", "Websites", "Mailboxes", "TLS certificate", "Daily backups"];
      assert.deepStrictEqual((yield* texts("tbody th")).slice(2, 7), names);
      assert.deepStrictEqual(yield* texts(".compared-price"), ["€0", "€5", "€12"]);

      const order = table.getByRole("link", { name: "Order Business", exact: true });
      yield* asked(() => page.getByRole("link", { name: "Yearly", exact: true }).click());
      yield* asked(() => table.getByText("€120", { exact: true }).waitFor());
      // What cannot be paid for like that shows how it can.
      assert.deepStrictEqual(yield* texts(".compared-price"), ["€0", "€50", "€120"]);

      yield* asked(() => page.setViewportSize({ width: 390, height: 900 }));
      const columns = Effect.forEach(yield* asked(() => table.locator("thead th").all()), (name) =>
        asked(() => name.boundingBox()),
      );
      const [first, second, third] = yield* columns;
      assert.isTrue(first?.y === second?.y && second?.y === third?.y, "the plans stay beside each other");
      yield* asked(() => order.click());
      yield* asked(() => page.getByRole("radio", { name: "Yearly", checked: true }).waitFor());
    }).pipe(Effect.scoped),
  );

  it.effect(
    "leave prices and words whole where plans are compared on a small phone, in any language and currency",
    () =>
      Effect.gen(function* () {
        const { url } = yield* Installation;
        const browser = yield* browsers;
        yield* Effect.forEach(
          [
            ["pt-BR", "USD"],
            ["ja", "JPY"],
            ["zh-CN", "USD"],
            ["de", "EUR"],
          ] as const,
          ([locale, currency]) =>
            Effect.gen(function* () {
              const page = yield* opened(yield* visitor(browser, { baseURL: url, locale, viewport: wide }));
              yield* asked(() => page.goto(at(`/store/web-hosting?currency=${currency}`)));
              yield* asked(() => page.setViewportSize({ width: 320, height: 900 }));
              yield* settled(page);
              assert.deepStrictEqual(yield* brokenWords(page), [], locale);
              // What there is no room for is moved there, without the page.
              const beyond = yield* asked(() => page.evaluate("document.documentElement.scrollWidth - innerWidth"));
              assert.strictEqual(beyond, 0, locale);
            }),
        );
      }).pipe(Effect.scoped),
  );

  it.effect("find a product by its name, and say what it costs with taxes from the next page on as well", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide }));
      yield* asked(() => page.goto(at("/store?currency=EUR"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("searchbox", { name: "Name" }).fill("busi"));
      yield* asked(() => page.getByRole("link", { name: "Starter", exact: true }).waitFor({ state: "detached" }));
      yield* asked(() => page.getByRole("link", { name: "Business", exact: true }).waitFor());
      yield* asked(() => page.getByRole("combobox", { name: "Prices" }).selectOption({ label: "With taxes" }));
      yield* asked(() => page.getByRole("cell", { name: "€13.20", exact: true }).waitFor());
      yield* asked(() => page.goto(at("/")));
      yield* asked(() => page.getByRole("cell", { name: "€13.20", exact: true }).waitFor());

      // The search of a page that is missing finds products and domains besides the articles.
      yield* asked(() => page.goto(at("/nothing")));
      const search = page.locator("main").getByRole("searchbox");
      yield* asked(() => search.fill("business"));
      yield* asked(() => search.press("Enter"));
      yield* asked(() => page.waitForURL(`**${at("/help")}?search=business`));
      yield* asked(() => page.locator("main").getByRole("link", { name: "Business", exact: true }).waitFor());
      assert.strictEqual(yield* asked(() => page.locator("main").getByText("Nothing found").count()), 0);
      yield* asked(() => page.goto(at("/help?search=xylophone")));
      yield* asked(() => page.locator("main").getByText("Nothing found").waitFor());
      yield* asked(() => page.goto(at("/help?search=cuisine.com")));
      yield* asked(() => page.locator("main").getByRole("link", { name: "cuisine.com" }).click());
      yield* asked(() => page.waitForURL(`**${at("/domain-search")}?name=cuisine.com`));
    }).pipe(Effect.scoped),
  );

  it.effect("keep the words of the list of products whole on a tablet, in languages with longer ones as well", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      yield* Effect.forEach(["en", "de", "fr"], (locale) =>
        Effect.gen(function* () {
          const page = yield* opened(yield* visitor(browser, { baseURL: url, locale, viewport: wide }));
          yield* asked(() => page.goto(at("/")));
          const list = page.locator("main .scroll").first();
          yield* Effect.forEach([1024, 820, 700, 620], (width) =>
            Effect.gen(function* () {
              yield* asked(() => page.setViewportSize({ width, height: 900 }));
              yield* settled(page);
              assert.deepStrictEqual(yield* brokenWords(page), [], `${locale} at ${width}`);
              const beyond = yield* asked(() => list.evaluate((all) => all.scrollWidth - all.clientWidth));
              assert.strictEqual(beyond, 0, `the list fits in ${locale} at ${width}`);
            }),
          );
        }),
      );
    }).pipe(Effect.scoped),
  );

  it.effect("keep what a plan costs in sight while it is configured, where there is room beside the form", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide }));
      const due = page.locator("main .order-due");
      const way = page.locator("main").getByRole("button", { name: "Checkout" });
      // The scripts draw the page anew once they have started, and again as a price comes in.
      const inSight = (part: Locator) => Effect.andThen(settled(page), isInSight(page, part));
      yield* asked(() => page.goto(at("/store/web-hosting/starter?currency=EUR"), { waitUntil: "networkidle" }));
      // The sum is on the page before it has its amount.
      yield* asked(() => due.getByText("€15.40").waitFor());
      // What is paid for by use is said before an order.
      const use = page.getByRole("row", { name: /^Disk space.*10 GB.*€0\.10/su });
      yield* asked(() => use.waitFor());
      assert.isTrue(yield* inSight(due));

      yield* asked(() => page.getByRole("radio", { name: "Yearly" }).check());
      yield* asked(() => due.getByText("€55.00").waitFor());
      yield* asked(() => use.scrollIntoViewIfNeeded());
      assert.isTrue(yield* inSight(due));
      assert.isTrue(yield* inSight(way));
    }).pipe(Effect.scoped),
  );

  it.effect("show the price that the server has sent until somebody changes something", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* asked(() => context.addInitScript(watchDue));
      const page = yield* opened(context);
      yield* Effect.forEach(
        [
          ["/store/web-hosting/starter?currency=EUR", "€15.40"],
          ["/store/web-hosting/trial", "€0.00"],
        ] as const,
        ([address, due]) =>
          Effect.gen(function* () {
            yield* asked(() => page.goto(at(address), { waitUntil: "networkidle" }));
            yield* settled(page);
            // Before the server has sent it, there is nothing.
            const said = yield* asked(() => page.evaluate("window.wsctlDue.filter((due) => due !== null)"));
            assert.deepStrictEqual(said, [due], address);
          }),
      );
    }).pipe(Effect.scoped),
  );

  it.effect("find a new name where a plan is configured, and tell what all of it costs in a year", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en", viewport: wide }));
      const problems = listenTo(page);
      const checkout = page.locator("main").getByRole("button", { name: "Checkout" });
      const wanted = page.locator('main form [name="domain.wanted"]');
      const due = page.locator("main .order-due");
      yield* asked(() => page.goto(at("/store/web-hosting/business?currency=EUR"), { waitUntil: "networkidle" }));
      yield* asked(() => wanted.fill("camille-cuisine"));
      const found = page.getByRole("row", { name: /camille-cuisine\.com/u });
      yield* asked(() => found.waitFor());
      // What is found is found by itself, and Enter orders nothing.
      yield* asked(() => wanted.press("Enter"));
      yield* settled(page);
      const unnamed = page.locator("main form").getByText("Choose a name");
      assert.strictEqual(yield* asked(() => unnamed.count()), 0);
      // Without a name it is not ordered.
      yield* asked(() => checkout.click());
      yield* asked(() => unnamed.waitFor());

      // Whoever does not see the list hears that it is there, and which name each button is for.
      yield* asked(() =>
        page
          .getByRole("status")
          .filter({ hasText: /^\d+ domains, \d+ available$/u })
          .waitFor(),
      );
      yield* asked(() => found.getByRole("button", { name: "Select camille-cuisine.com", exact: true }).click());
      yield* asked(() => found.getByRole("button", { name: "Selected: camille-cuisine.com" }).waitFor());
      // The plan brings the domain along.
      yield* asked(() => due.getByText("€13.20").waitFor());
      // What a domain can have beside its name stands with the add-ons.
      yield* asked(() => page.getByRole("checkbox", { name: /^ID protection/u }).check());
      yield* asked(() => due.getByText("€16.50").waitFor());

      yield* asked(() => page.getByRole("link", { name: "12-month total" }).click());
      const year = page.getByRole("dialog");
      const rows = asked(() => year.getByRole("table").first().locator("tbody tr, tfoot tr").allInnerTexts());
      yield* asked(() => year.getByRole("columnheader", { name: "Yearly" }).waitFor());
      assert.deepStrictEqual(Array.map(yield* rows, String.replaceAll(/\s+/gu, " ")), [
        "Business €144.00 €120.00",
        "camille-cuisine.com €0.00 €0.00",
        "ID protection €3.00 €3.00",
        "Consumption tax 10%, Japan €14.70 €12.30",
        "Total €161.70 €135.30",
      ]);
      yield* asked(() => page.keyboard.press("Escape"));
      yield* asked(() => year.waitFor({ state: "detached" }));
      // What was filled in is still there.
      assert.strictEqual(yield* asked(() => wanted.inputValue()), "camille-cuisine");
      yield* asked(() => checkout.click());
      yield* asked(() => page.waitForURL("**/checkout"));
      yield* asked(() => page.getByText("camille-cuisine.com").first().waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("follow a link that has chosen for them, up to the order, and copy one to what they have chosen", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const wishes = { baseURL: url, locale: "en", viewport: wide };
      const [browser, permissions] = [yield* browsers, ["clipboard-read", "clipboard-write"]];
      const page = yield* opened(yield* visitor(browser, { ...wishes, permissions }));
      const problems = listenTo(page);
      const main = page.locator("main");
      const sum = main.locator(".order-sum");
      yield* asked(() => page.goto(at("/store?promotion=WELCOME&currency=EUR"), { waitUntil: "networkidle" }));
      yield* asked(() => main.getByText("Promotion code WELCOME in the cart").waitFor());

      const plan = at("/store/web-hosting/starter");
      const wanted = "cycle=annually&domain=own&name=flow.example";
      yield* asked(() => page.goto(`${plan}?${wanted}`, { waitUntil: "networkidle" }));
      const yearly = main.locator('[name="cycle"][value="annually"]');
      assert.isTrue(yield* asked(() => yearly.isChecked()));
      assert.strictEqual(yield* asked(() => main.locator('[name="domain.name"]').inputValue()), "flow.example");
      // The code of the other link is still in the cart, and says here what it takes off.
      yield* asked(() => sum.getByRole("listitem").filter({ hasText: "WELCOME" }).getByText("−€").waitFor());
      yield* asked(() => main.getByRole("checkbox", { name: /^Hourly backups/u }).check());
      yield* asked(() => sum.getByText("Hourly backups").waitFor());
      yield* asked(() => main.getByRole("button", { name: "Copy link" }).click());
      yield* asked(() => page.getByText("Copied", { exact: true }).first().waitFor());
      const copied = new URL(yield* asked(() => page.evaluate(() => navigator.clipboard.readText())));
      assert.deepInclude(Record.fromEntries(Array.fromIterable(copied.searchParams)), {
        cycle: "annually",
        domain: "own",
        name: "flow.example",
        promotion: "WELCOME",
      });

      const other = yield* opened(yield* visitor(browser, wishes));
      const troubles = listenTo(other);
      yield* asked(() => other.goto(copied.href, { waitUntil: "networkidle" }));
      assert.isTrue(
        yield* asked(() =>
          other
            .locator("main")
            .getByRole("checkbox", { name: /^Hourly backups/u })
            .isChecked(),
        ),
      );
      copied.searchParams.set("to", "checkout");
      // Twice, as somebody does who opens a mail again.
      yield* Effect.forEach([1, 2], () =>
        Effect.gen(function* () {
          yield* asked(() => other.goto(copied.href));
          yield* asked(() => other.waitForURL(`**${at("/checkout")}`));
          yield* asked(() => other.locator("main .order-sum").getByText("WELCOME").waitFor());
          const plans = other
            .locator("main .order-sum")
            .getByRole("listitem")
            .filter({ hasText: /^Starter/u });
          assert.strictEqual(yield* asked(() => plans.count()), 1);
        }),
      );

      // What is not offered any more is said where it can be chosen anew, and nothing is ordered instead.
      yield* asked(() => other.goto(`${plan}?cycle=triennially&domain=own&name=flow.example&to=checkout`));
      yield* asked(() => other.getByText("No longer offered as linked: Term").waitFor());
      assert.strictEqual(new URL(other.url()).pathname, plan);
      assert.deepStrictEqual([...problems, ...troubles], []);
    }).pipe(Effect.scoped),
  );

  it.effect("change the country, the currency and the language, and nothing else that was chosen", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const page = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB", viewport: wide }));
      const problems = listenTo(page);
      const visits = Array.empty<string>();
      page.on("request", (request) => {
        if (request.isNavigationRequest()) visits.push(request.url());
      });
      const main = page.locator("main");
      const due = main.locator(".order-due strong");
      const country = main.getByRole("combobox", { name: /^(?:Country|Land)/u });
      const backups = main.getByRole("checkbox", { name: /^(?:Hourly backups|Stündliche Sicherungen)/u });
      const foot = page.locator("footer");
      // Whoever has come by a link for another country can still say that they are elsewhere.
      yield* asked(() =>
        page.goto(at("/store/web-hosting/starter?country=JP&domain=own"), { waitUntil: "networkidle" }),
      );
      yield* asked(() => main.locator('[name="domain.name"]').fill("flow.example"));
      yield* asked(() => main.locator('[name="cycle"][value="annually"]').check());
      yield* asked(() => backups.check());
      yield* asked(() => due.getByText("JP¥14,080").waitFor());
      const before = visits.length;
      const isKept = Effect.gen(function* () {
        assert.strictEqual(yield* asked(() => main.locator('[name="domain.name"]').inputValue()), "flow.example");
        assert.isTrue(yield* asked(() => main.locator('[name="cycle"][value="annually"]').isChecked()));
        assert.isTrue(yield* asked(() => backups.isChecked()));
      });

      yield* asked(() => country.selectOption("DE"));
      yield* asked(() =>
        main
          .getByText(/19%.*Germany/u)
          .first()
          .waitFor(),
      );
      yield* isKept;
      // What they pay with follows the country until they have chosen something else.
      yield* asked(() => due.getByText("€").waitFor());
      yield* asked(() => main.getByRole("combobox", { name: "Currency" }).selectOption("JPY"));
      yield* asked(() => due.getByText("JP¥").waitFor());
      yield* asked(() => foot.getByRole("link", { name: "USD" }).click());
      yield* asked(() => due.getByText("$").waitFor());
      yield* isKept;
      yield* asked(() => foot.getByRole("link", { name: "Deutsch" }).click());
      yield* asked(() => main.getByRole("button", { name: "Zur Kasse" }).waitFor());
      yield* asked(() =>
        main
          .getByText(/19\s%.*Deutschland/u)
          .first()
          .waitFor(),
      );
      yield* isKept;
      assert.strictEqual(yield* asked(() => page.locator("html").getAttribute("lang")), "de");
      assert.strictEqual(yield* asked(() => country.inputValue()), "DE");
      assert.lengthOf(visits, before);
      yield* looks(page, problems);

      // It is so from the next page on as well, and what the link has said does not come back.
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => page.locator("html").getAttribute("lang")), "de");
      assert.strictEqual(yield* asked(() => country.inputValue()), "DE");
    }).pipe(Effect.scoped),
  );

  it.effect("speak another language to a visitor and to a customer who are filling something in", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const stranger = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en-GB", viewport: wide }));
      const strangerProblems = listenTo(stranger);
      yield* asked(() => stranger.goto(at("/store")));
      yield* fillCart(stranger);
      yield* checkOut(stranger);
      yield* asked(() => fieldOf(stranger, "account.name").fill("Sam Reed"));
      yield* asked(() => fieldOf(stranger, "order.notes").fill("Not before March."));
      yield* asked(() => stranger.locator("footer").getByRole("link", { name: "Deutsch" }).click());
      yield* asked(() => stranger.getByRole("heading", { name: "Kasse" }).waitFor());
      assert.strictEqual(yield* asked(() => fieldOf(stranger, "account.name").inputValue()), "Sam Reed");
      assert.strictEqual(yield* asked(() => fieldOf(stranger, "order.notes").inputValue()), "Not before March.");
      assert.deepStrictEqual(strangerProblems, []);

      const context = yield* visitor(browser, { baseURL: url, locale: "en", viewport: wide });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const speak = (language: string) => page.locator("footer").getByRole("button", { name: language }).click();
      yield* asked(() => page.goto(at("/account"), { waitUntil: "networkidle" }));
      yield* asked(() => fieldOf(page, "company").fill("Analytical Engines"));
      yield* asked(() => speak("English"));
      yield* asked(() => page.locator("html[lang=en]").waitFor());
      yield* asked(() => page.getByRole("button", { name: "Save" }).first().waitFor());
      assert.strictEqual(yield* asked(() => fieldOf(page, "company").inputValue()), "Analytical Engines");
      yield* asked(() => speak("Deutsch"));
      yield* asked(() => page.locator("html[lang=de]").waitFor());
      assert.strictEqual(yield* asked(() => fieldOf(page, "company").inputValue()), "Analytical Engines");
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("say what keeps a domain from moving here, and take its transfer code after the order", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en-GB", viewport: wide });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      // No test asks a registry, so what one says is put in here.
      const say = (name: string, json: unknown) =>
        asked(() => page.route(`**/api/store/whois/${name}*`, (route) => route.fulfill({ json })));
      yield* say("sold-by-nobody.com", { _tag: "Unregistered", name: "sold-by-nobody.com" });
      yield* say("held-tight.com", registered("held-tight.com", "server transfer prohibited"));
      yield* say("good-bread.com", registered("good-bread.com", "client transfer prohibited"));

      const order = page.locator("main .order-sum .button-main");
      const name = page.locator('main form [name="domain.name"]');
      yield* asked(() => page.goto(at("/store/web-hosting/business?domain=transfer"), { waitUntil: "networkidle" }));
      yield* asked(() => name.fill("sold-by-nobody.com"));
      yield* asked(() => page.getByText("Nicht registriert", { exact: true }).waitFor());
      assert.isTrue(yield* asked(() => order.isDisabled()));
      yield* asked(() => name.fill("held-tight.com"));
      yield* asked(() =>
        page.getByRole("row", { name: /^Transfersperre server transfer prohibited Nicht/u }).waitFor(),
      );
      assert.isTrue(yield* asked(() => order.isDisabled()));

      yield* asked(() => name.fill("good-bread.com"));
      // Whoever has a name takes its lock off at their registrar, which can wait until it is ordered.
      yield* asked(() =>
        page.getByRole("row", { name: /^Transfersperre client transfer prohibited Beim bisherigen/u }).waitFor(),
      );
      assert.isFalse(yield* asked(() => order.isDisabled()));
      yield* asked(() => order.click());
      yield* asked(() => page.waitForURL("**/checkout"));
      yield* agree(page);
      yield* asked(() => order.click());
      yield* asked(() => page.waitForURL("**/orders/**"));
      const ordered = page.getByRole("row", { name: /good-bread\.com Transfer/u });
      yield* asked(() => ordered.getByText("Transfercode fehlt").waitFor());
      yield* asked(() => ordered.getByText("Mit Transfersperre").waitFor());
      yield* asked(() => ordered.getByRole("link", { name: "good-bread.com" }).click());
      const unlocking = page.getByRole("row", { name: /^Aufhebung der Transfersperre von good-bread\.com/u });
      yield* asked(() => unlocking.getByText("Mit Transfersperre").waitFor());

      const code = page.locator('main [name="authCode"]');
      yield* asked(() => code.fill("EPP-1234"));
      yield* asked(() => page.locator("main form").getByRole("button", { name: "Speichern" }).click());
      yield* asked(() => code.waitFor({ state: "detached" }));
      yield* asked(() => page.getByText("Transfercode gespeichert").waitFor());

      // All of the order goes with it, and the page of one domain says so before.
      yield* asked(() => page.getByRole("button", { name: "Bestellung stornieren" }).click());
      const question = page.getByRole("alertdialog");
      yield* asked(() => question.getByRole("listitem").filter({ hasText: "Business" }).waitFor());
      yield* asked(() => question.getByRole("listitem").filter({ hasText: "good-bread.com" }).last().waitFor());
      yield* asked(() => question.getByRole("button", { name: "Bestellung stornieren" }).click());
      const figures = page.locator("main .figures");
      yield* asked(() => page.locator("main .status").getByText("Storniert").first().waitFor());
      assert.include(yield* asked(() => figures.innerText()), "Bestellt");
      assert.notInclude(yield* asked(() => figures.innerText()), "Registriert");
      yield* asked(() =>
        page
          .locator(".log")
          .getByText(/^Bestellung .* storniert$/u)
          .waitFor(),
      );
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("say who has a name, and have a mail sent on the day on which it is free", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "de" });
      const page = yield* opened(context);
      const problems = listenTo(page);
      const name = "brot-und-salz.com";
      yield* asked(() =>
        page.route(`**/api/store/whois/${name}`, (route) =>
          route.fulfill({ json: registered(name, "client transfer prohibited") }),
        ),
      );
      const record = `/domain-search/${name}`;
      yield* asked(() => page.goto(at(record)));
      yield* asked(() => page.getByText("abuse@registrar.example").waitFor());
      yield* asked(() => page.getByText(`Domain Name: ${name}`).waitFor());
      yield* asked(() => page.getByText("Mit Transfersperre").waitFor());
      yield* asked(() => page.getByRole("link", { name: "Benachrichtigen, sobald frei" }).click());
      yield* asked(() => page.waitForURL("**/login?next=*"));

      yield* signIn(context, url, "customer", lena);
      yield* asked(() => page.goto(at(record)));
      yield* asked(() => page.getByRole("button", { name: "Benachrichtigen, sobald frei" }).click());
      yield* asked(() => page.getByRole("button", { name: "Benachrichtigung beenden" }).waitFor());
      yield* asked(() => page.goto(at("/domain-search")));
      const watched = page.getByRole("row", { name });
      yield* asked(() => watched.getByRole("button", { name: "Beenden" }).click());
      yield* asked(() => watched.waitFor({ state: "detached" }));

      yield* asked(() => page.goto(at(record)));
      yield* asked(() => page.getByRole("link", { name: /^Übertragen für/u }).click());
      yield* asked(() => page.getByRole("dialog").getByText("client transfer prohibited").waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("bring somebody by the link of a partner, which they can take back", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const { code } = yield* affiliateOf(browser, url);
      const page = yield* opened(yield* visitor(browser, { baseURL: url, locale: "en" }));
      yield* asked(() => page.goto(at(`/a/${code}?to=${encodeURIComponent(at("/store/web-hosting/business"))}`)));
      yield* asked(() => page.waitForURL("**/store/web-hosting/business"));
      const brought = page.locator("main .order-sum").getByText(`Recommended by ${code}`);
      yield* asked(() => brought.waitFor());
      yield* asked(() => page.getByRole("button", { name: `Remove Recommended by ${code}` }).click());
      yield* asked(() => brought.waitFor({ state: "detached" }));
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => brought.count()), 0);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "begin at the checkout with the country that a visitor has chosen, and offer that of the operator first",
    () =>
      Effect.gen(function* () {
        const { url } = yield* Installation;
        const browser = yield* browsers;
        const proposed = Effect.fnUntraced(function* (address: string) {
          const page = yield* opened(yield* visitor(browser, { baseURL: url, locale: "de-DE" }));
          yield* asked(() => page.goto(at(address)));
          yield* fillCart(page);
          yield* checkOut(page);
          const country = page.getByRole("combobox", { name: "Land" });
          // The list has only what is chosen until the page is alive.
          yield* asked(() => country.locator("option[value=FR]").waitFor({ state: "attached" }));
          const first = yield* asked(() => country.locator("option:not([value=''])").first().textContent());
          return { first, chosen: yield* asked(() => country.inputValue()) };
        });
        // Who reads German need not be in Germany, so they are asked.
        assert.deepStrictEqual(yield* proposed("/store"), { first: "Japan", chosen: "" });
        assert.deepStrictEqual(yield* proposed("/store?country=AT"), { first: "Japan", chosen: "AT" });
      }).pipe(Effect.scoped),
  );

  it.effect("tell a visitor the taxes where the operator is until they choose a country, and that there are none", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "de-DE", viewport: wide }));
      const taxes = (text: string) => page.getByText(text, { exact: false }).first();
      const said = taxes("Konsumsteuer 10 %, Japan");
      yield* asked(() => page.goto(at("/")));
      yield* asked(() => said.waitFor());
      yield* asked(() => page.goto(at("/store/web-hosting/starter"), { waitUntil: "networkidle" }));
      yield* asked(() => said.waitFor());
      const land = page.getByRole("combobox", { name: "Land oder Region" });
      assert.strictEqual(yield* asked(() => land.inputValue()), "JP");
      const due = asked(() => page.locator("main .order-due strong").innerText());
      const before = yield* due;
      yield* asked(() => land.selectOption("DE"));
      yield* asked(() => taxes("USt. 19 %, Deutschland").waitFor());
      yield* asked(() => said.waitFor({ state: "detached" }));
      assert.notStrictEqual(yield* due, before);
      // Domains are taxed as well, and for the country that was chosen.
      yield* asked(() => page.goto(at("/domain-search"), { waitUntil: "networkidle" }));
      yield* asked(() => taxes("USt. 19 %, Deutschland").waitFor());
      // Where nobody pays any, that is said as well.
      yield* asked(() => page.goto(at("/store?country=US"), { waitUntil: "networkidle" }));
      yield* asked(() => taxes("Keine Steuern, Vereinigte Staaten").waitFor());
    }).pipe(Effect.scoped),
  );

  it.effect("gather names beside what was found, and take them to the checkout", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en-GB" }));
      yield* asked(() => page.goto(at("/domain-search?name=tokyo-ramen"), { waitUntil: "networkidle" }));
      // Until its registry has answered, that of a name is off.
      const add = page.getByRole("button", { name: /^Add tokyo-ramen\./u, disabled: false });
      const order = page.getByRole("region", { name: "Order" });
      const chosen = yield* asked(() => add.first().getAttribute("aria-label"));
      const name = String.replace("Add ", "")(chosen ?? "");

      yield* asked(() => add.first().click());
      yield* asked(() => page.getByRole("link", { name: "In the cart", exact: true }).waitFor());
      yield* asked(() => order.getByText(name, { exact: true }).waitFor());
      yield* asked(() => order.getByRole("button", { name: `Remove ${name}` }).click());
      yield* asked(() => page.getByRole("button", { name: `Add ${name}` }).click());
      // It is in the cart at once, and stays there on the way to the plans.
      yield* asked(() => order.getByRole("link", { name: "Add hosting" }).click());
      yield* asked(() => page.waitForURL("**/store"));
      yield* asked(() => page.getByRole("link", { name: "Cart, 1 item" }).waitFor());
      // A plan is for the domain that has none yet, without asking for it again.
      yield* asked(() => page.locator("main a[href$='/web-hosting/business']").first().click());
      const domain = page.locator('[name="domain.name"]');
      yield* asked(() => domain.waitFor());
      assert.strictEqual(yield* asked(() => domain.inputValue()), name);
      yield* asked(() => page.goBack());
      yield* asked(() => page.waitForURL("**/store"));
      yield* asked(() => page.goBack());
      yield* asked(() => page.setViewportSize({ width: 390, height: 844 }));
      const below = page.locator("main .chosen-cart");
      yield* asked(() => below.getByText("Cart, 1 item").waitFor());
      assert.deepStrictEqual([...(yield* obstacles(page)), ...(yield* cutOff(page))], []);
      yield* asked(() => page.setViewportSize({ width: 390, height: 844 }));
      yield* asked(() => below.getByRole("link", { name: "Checkout" }).click());
      yield* asked(() => page.waitForURL("**/checkout"));
      yield* asked(() => page.getByRole("region", { name: "Order" }).getByText(name, { exact: true }).waitFor());
    }).pipe(Effect.scoped),
  );

  it.effect("look up a whole list, and order what can be had of it together", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en-GB" }));
      const problems = listenTo(page);
      const offered = yield* answerTo(page, at("/api/store/extensions?language=en"));
      const sold = yield* asked(() => offered.json());
      const com = { extension: sold.extensions.find((one: { extension: string }) => one.extension === ".com") };
      const domains = [
        { ...com, name: "weber-physio.com", state: "available", premium: null },
        { ...com, name: "weber-praxis.com", state: "available", premium: null },
        { ...com, name: "weber-berlin.com", state: "taken", premium: null },
        { extension: null, name: "ada.example", state: "not_offered", premium: null },
      ];
      yield* asked(() =>
        page.route("**/api/store/domains/answers?*", (route) =>
          route.fulfill({
            contentType: "application/x-ndjson",
            json: {
              currency: sold.currency,
              taxes: untaxed,
              domains: Array.filter(domains, ({ name }) => String.includes(name)(route.request().postData() ?? "")),
              awaited: [],
            },
          }),
        ),
      );
      const order = page.getByRole("region", { name: "Order" });
      const box = (name: string) => page.getByRole("checkbox", { name: `Select ${name}`, exact: true });

      yield* asked(() => page.goto(at("/domain-search"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Bulk search" }).click());
      yield* asked(() =>
        page
          .getByRole("textbox", { name: "Domains" })
          .fill("weber-physio\nweber-praxis\nweber-berlin\nada.example\n!?"),
      );
      yield* asked(() => page.getByRole("button", { name: "Search", exact: true }).click());
      yield* asked(() => page.getByText("Not domain names: !?").waitFor());
      yield* asked(() => order.getByText("Registration, 2 domains").waitFor());
      yield* asked(() => order.getByText("Transfer, 1 domain").waitFor());
      assert.isTrue(yield* asked(() => box("weber-berlin.com").isChecked()));
      assert.isTrue(yield* asked(() => box("ada.example").isDisabled()), "nobody can have it here");

      const [file] = yield* asked(() =>
        Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "CSV" }).click()]),
      );
      const stream = yield* asked(() => file.createReadStream());
      const lines = yield* asked(() => stream.setEncoding("utf8").toArray());
      assert.match(
        Array.join(lines, ""),
        /^\uFEFF?Domain name,Action,Status,Price\r\nweber-physio\.com,Registration,/u,
      );

      const bar = page.getByRole("group", { name: "Selection" });
      yield* asked(() => bar.getByRole("button", { name: "Transfer 1" }).click());
      yield* asked(() => bar.getByText("1 selected").waitFor());
      yield* asked(() => bar.getByRole("button", { name: "Remove" }).click());
      yield* asked(() => box("weber-berlin.com").waitFor({ state: "detached" }));
      yield* asked(() => box("weber-physio.com").check());
      yield* asked(() => order.getByText("Registration, 1 domain").waitFor());
      yield* asked(() => order.getByRole("button", { name: "Checkout" }).click());
      yield* asked(() => page.waitForURL("**/checkout"));
      yield* asked(() =>
        page.getByRole("region", { name: "Order" }).getByText("weber-physio.com", { exact: true }).waitFor(),
      );
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("say of a name that it is being checked until its registry has answered", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      const currency = { code: "EUR", decimals: 2 };
      const found = { name: "ada.org", state: "unknown", extension: null, premium: null };
      yield* asked(() =>
        page.route("**/api/store/domains/answers?*", (route) =>
          route.fulfill({
            contentType: "application/x-ndjson",
            json: { currency, taxes: untaxed, domains: [found], awaited: [found.name] },
          }),
        ),
      );
      yield* asked(() => page.goto(at("/domain-search?name=ada"), { waitUntil: "networkidle" }));
      const row = page.getByRole("row", { name: /ada\.org/u });
      yield* asked(() => row.getByText("Being checked").waitFor());
      // Its button is there as well, so that the row does not grow once there is an answer.
      const add = row.getByRole("button", { name: "Add ada.org" });
      assert.strictEqual(yield* asked(() => add.getAttribute("aria-disabled")), "true");
    }).pipe(Effect.scoped),
  );

  it.effect("propose no name that the search rules out, while new proposals are still on their way", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const page = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      const currency = { code: "EUR", decimals: 2 };
      const long = "tokyoramenshoponline.org";
      // What the registries would say is put in here, and proposals under a length are never answered.
      yield* asked(() =>
        page.route("**/api/store/domains/answers?*", (route) =>
          route.fulfill({
            contentType: "application/x-ndjson",
            json: { currency, taxes: untaxed, domains: [], awaited: [] },
          }),
        ),
      );
      yield* asked(() =>
        page.route("**/api/store/suggestions?*", (route) =>
          String.includes("longest=")(route.request().url())
            ? undefined
            : route.fulfill({
                json: {
                  currency,
                  taxes: untaxed,
                  domains: [{ name: long, state: "available", extension: null, premium: null }],
                },
              }),
        ),
      );
      yield* asked(() => page.goto(at("/domain-search"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("textbox", { name: "Name or words" }).fill("tokyo ramen shop"));
      yield* asked(() => page.getByRole("button", { name: "Search", exact: true }).click());
      const proposed = page.locator("main tbody").getByText(long, { exact: true });
      yield* asked(() => proposed.waitFor());
      yield* asked(() => page.getByRole("combobox", { name: "Length" }).selectOption({ label: "Up to 10 characters" }));
      yield* asked(() => proposed.waitFor({ state: "detached", timeout: 5000 }));
    }).pipe(Effect.scoped),
  );
});
