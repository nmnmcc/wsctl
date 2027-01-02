/** What customers do with their invoices, and how they pay them. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, String, Struct } from "effect";
import type { Locator } from "playwright-core";

import { given, open } from "#demo/Browser";
import { signIn as enter } from "#demo/Browser";
import * as Company from "#demo/Company";
import { joao, lena, staffEmail } from "#demo/Sample";
import { Amount, Positive } from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { InvoiceId } from "#domain/Ids";
import { OwnAmount } from "#domain/OwnAmount";
import { ReceivedPayment } from "#domain/Payments";

import { Installation } from "./installation.ts";
import { owing } from "./owing.ts";
import { asked, browsers, entryIn, listenTo, narrow, obstacles, opened, signIn, visitor, wide } from "./person.ts";
import { offerStripe } from "./stripe.ts";
import { at, firstUnpaid, Office, services } from "./walk.ts";

layer(services, {
  timeout: "2 minutes",
  excludeTestServices: true,
})("The invoices of customers", (it) => {
  it.effect("lead from the first page to the payment of everything that is open with one click", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/"), { waitUntil: "networkidle" }));
      const invoices = yield* asked(() => page.locator("main .list th a[href*='/invoices/']").allInnerTexts());
      assert.isAbove(invoices.length, 1);
      yield* asked(() => page.locator("main").getByRole("button").filter({ hasText: "€" }).click());
      yield* asked(() => page.waitForURL("**/joint-payments/*"));
      yield* Effect.forEach(invoices, (number) =>
        asked(() => page.getByRole("rowheader", { name: number, exact: true }).waitFor()),
      );
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("choose invoices in their list, and pay for these, let somebody else pay or keep them in one file", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/invoices?status=unpaid"), { waitUntil: "networkidle" }));
      const rows = page.locator("main .several tbody tr");
      const boxes = rows.getByRole("checkbox");
      const all = yield* asked(() => rows.count());
      assert.isAbove(all, 1);
      const bar = page.locator("main .chosen");

      // One is paid on its page, also by somebody else.
      yield* asked(() => boxes.first().click());
      yield* asked(() => bar.locator("a[href*='/invoices/'][href$='?form=pay']").waitFor());
      yield* asked(() => bar.locator("a[href*='/invoices/'][href$='?form=share']").waitFor());
      yield* asked(() => boxes.nth(1).click());
      const file = page.waitForEvent("download");
      yield* asked(() => bar.locator("a[download]").click());
      assert.match((yield* asked(() => file)).suggestedFilename(), /\.pdf$/);
      yield* asked(() => bar.getByRole("button").filter({ hasText: "€" }).click());
      yield* asked(() => page.waitForURL("**/joint-payments/*"));

      yield* asked(() => page.goto(at("/invoices"), { waitUntil: "networkidle" }));
      // A name that may be divided keeps the space behind it.
      assert.include(yield* asked(() => page.locator("main .several tbody").innerText()), "toechter.example, ");
      const unpaid = page.locator("main .several tbody tr").filter({ has: page.locator("a[href$='?form=pay']") });
      yield* asked(() => unpaid.nth(0).getByRole("checkbox").click());
      yield* asked(() => unpaid.nth(1).getByRole("checkbox").click());
      yield* asked(() => bar.getByRole("button", { name: "Zahlungslink" }).click());
      yield* asked(() => page.waitForURL("**/joint-payments/*?form=share"));
      yield* asked(() => page.locator("dialog[open]").getByRole("heading", { name: "Zahlungslink" }).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("pay with what there is of credit and the rest in another way, all in one form", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const office = yield* open(url);
      yield* enter(office, "staff", staffEmail);
      const { staffBilling } = office.staff;

      const context = yield* visitor(browser, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/invoices?status=unpaid"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main a[href$='?form=pay']").first().click());
      const form = page.locator("dialog[open]");
      const pay = form.locator(".button-main");
      const withCredit = yield* asked(() => pay.innerText());
      // The field for the receipt has whoever gets it anyway. Another address gets it as well, if it is one.
      const receipt = form.locator('[name="receiptTo"]');
      assert.strictEqual(yield* asked(() => receipt.inputValue()), lena);
      yield* asked(() => receipt.fill("books"));
      yield* asked(() => pay.click());
      yield* asked(() => form.locator('[name="receiptTo"][aria-invalid="true"]').waitFor());
      yield* asked(() => receipt.fill("books@example.net"));
      yield* asked(() => form.getByText("books@example.net").waitFor());
      yield* asked(() => form.getByRole("switch").click());
      yield* asked(() => pay.filter({ hasNotText: withCredit }).waitFor());
      yield* asked(() => form.getByRole("switch").click());
      yield* asked(() => pay.filter({ hasText: withCredit }).waitFor());
      assert.isTrue(yield* asked(() => form.getByRole("radio").first().isChecked()));
      yield* asked(() => pay.click());

      // The credit is used by then, and a page says where the rest is to be sent.
      yield* asked(() => page.waitForURL("**/transfers/**"));
      const id = InvoiceId.make(String.replace(/^.*\/transfers\/|\/.*$/gu, "")(new URL(page.url()).pathname));
      const standing = Effect.map(staffBilling.invoice({ params: { id } }), Struct.pick(["status", "credit", "hold"]));
      assert.deepStrictEqual(yield* standing, { status: "unpaid", credit: Amount.make(500), hold: null });
      yield* asked(() => page.locator("main").getByRole("img").waitFor());
      yield* asked(() => page.locator("main .button-main").click());
      yield* asked(() => page.locator("main .head .status").waitFor());
      assert.strictEqual((yield* standing).hold?._tag, "Transfer");

      yield* asked(() => page.locator(`main a[href$='/invoices/${id}']`).click());
      yield* asked(() => page.locator("main .head a[href*='/transfers/']").click());
      yield* asked(() => page.locator("main .head button").click());
      yield* asked(() => page.locator("main .head .status").waitFor({ state: "detached" }));
      assert.isNull((yield* standing).hold);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "wait for a payment that was begun only until it is known to have failed, and can be paid again meanwhile",
    () =>
      Effect.gen(function* () {
        const { decline, url } = yield* Installation;
        const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
        yield* signIn(context, url, "customer", lena);
        const page = yield* opened(context);
        const problems = listenTo(page);
        const main = page.locator("main");
        const { id } = yield* firstUnpaid(context);
        const pay = main.getByRole("link", { name: /€ bezahlen$/ });
        // So they come back from a provider that says nothing yet.
        yield* asked(() => page.goto(at(`/invoices/${id}?payment=pending`), { waitUntil: "networkidle" }));
        yield* asked(() => main.getByText("Zahlung unterwegs").waitFor());
        assert.strictEqual(yield* asked(() => pay.count()), 0);
        assert.deepStrictEqual(yield* obstacles(page), []);

        yield* decline(id);
        yield* asked(() => main.getByText("Zahlung fehlgeschlagen").first().waitFor());
        yield* asked(() => pay.waitFor());
        yield* asked(() => page.reload({ waitUntil: "networkidle" }));
        yield* asked(() => pay.waitFor());
        assert.strictEqual(yield* asked(() => main.getByText("Zahlung unterwegs").count()), 0);
        assert.deepStrictEqual(problems, []);
      }).pipe(Effect.scoped),
  );

  it.effect("leave the wait for a payment that they gave up, and pay", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", joao);
      const page = yield* opened(context);
      const main = page.locator("main");
      const { id } = yield* firstUnpaid(context);
      yield* asked(() => page.goto(at(`/invoices/${id}?payment=pending`), { waitUntil: "networkidle" }));
      yield* asked(() => main.getByRole("link", { name: "Pagar novamente" }).click());
      yield* asked(() => page.locator("dialog[open]").waitFor());
      assert.strictEqual(new URL(page.url()).searchParams.get("payment"), null);
    }).pipe(Effect.scoped),
  );

  it.effect("add credit of their own, and decide whether it pays by itself", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/credit"), { waitUntil: "networkidle" }));
      const automatic = page.locator("main").getByRole("switch");
      assert.isFalse(yield* asked(() => automatic.isChecked()));
      const decided = page.waitForResponse((answer) => answer.request().method() === "PUT");
      yield* asked(() => automatic.click());
      assert.strictEqual((yield* asked(() => decided)).status(), 204);
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.isTrue(yield* asked(() => automatic.isChecked()));

      yield* asked(() => page.locator("main .head .button-main").click());
      const form = page.locator("dialog[open]");
      const add = form.locator(".button-main");
      const amount = form.getByRole("textbox");
      yield* asked(() => form.getByRole("group").getByRole("button").nth(1).click());
      yield* asked(() => add.filter({ hasText: "50,00" }).waitFor());
      yield* asked(() => amount.fill("5"));
      yield* asked(() => form.locator(".button-main[aria-disabled=true]").waitFor());
      // Without any amount, the form says what is missing instead of being off.
      yield* asked(() => amount.fill(""));
      yield* asked(() => add.click());
      yield* asked(() => form.locator("input[aria-invalid=true]").waitFor());
      yield* asked(() => amount.fill("30"));
      yield* asked(() => add.filter({ hasText: "30,00" }).click());
      yield* asked(() => page.waitForURL("**/transfers/**"));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("let somebody else pay with a link, who has no account, until it is taken back", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const context = yield* visitor(browser, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/invoices?status=unpaid"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main tbody th a[href*='/invoices/']").last().click());
      yield* asked(() => page.locator("main .head .menu > button").click());
      yield* asked(() => page.locator("a[href$='?form=share']").click());
      const form = page.locator("dialog[open]");
      yield* asked(() => form.locator("textarea").fill("Bitte bis Freitag."));
      yield* asked(() => form.locator(".button-main").click());
      const address = yield* asked(() => form.locator(".copyable").innerText());

      const other = yield* visitor(browser, { baseURL: url, locale: "en" });
      const theirs = yield* opened(other);
      const wrong = listenTo(theirs);
      yield* asked(() => theirs.goto(address, { waitUntil: "networkidle" }));
      yield* asked(() => theirs.getByText("Bitte bis Freitag.").waitFor());
      const file = theirs.waitForEvent("download");
      yield* asked(() => theirs.locator("main .head a[download]").click());
      assert.match((yield* asked(() => file)).suggestedFilename(), /\.pdf$/);
      yield* asked(() => theirs.locator("main [name=email]").fill("books@example.net"));
      yield* asked(() => theirs.locator("main .button-main").click());
      yield* asked(() => theirs.waitForURL("**/pay/*/transfer/banktransfer"));
      // A telephone cannot scan what it shows itself, so its apps get the code as a picture.
      yield* asked(() => theirs.setViewportSize(narrow));
      const picture = theirs.waitForEvent("download");
      yield* asked(() => theirs.getByRole("button", { name: "Send code to an app" }).click());
      assert.strictEqual((yield* asked(() => picture)).suggestedFilename(), "qr-code.png");
      yield* asked(() => theirs.setViewportSize(wide));
      yield* asked(() => theirs.locator("main .button-main").click());
      yield* asked(() => theirs.locator("main .head .status").waitFor());
      yield* asked(() => theirs.goto(address, { waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => theirs.locator("main .button-main").count()), 0);
      yield* asked(() => theirs.locator("main .head a[href$='/transfer/banktransfer']").waitFor());

      yield* asked(() => form.locator("a.button").last().click());
      yield* asked(() => form.waitFor({ state: "detached" }));
      // Staff have sent the sample customer another one before, which stays.
      const links = page.locator("aside").getByRole("button", { name: "Link zurückziehen" });
      yield* asked(() => links.nth(1).waitFor());
      yield* asked(() => links.first().click());
      yield* asked(() => page.locator("dialog[open] .button-bad").click());
      yield* asked(() => links.nth(1).waitFor({ state: "detached" }));
      yield* asked(() => theirs.goto(address, { waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => theirs.locator("main table").count()), 0);
      yield* asked(() => theirs.locator("main .notice").waitFor());
      assert.deepStrictEqual([...problems, ...wrong], []);
    }).pipe(Effect.scoped),
  );

  it.effect("say what is wrong with an invoice, which leads to the ticket about it from then on", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const office = yield* open(url);
      yield* enter(office, "staff", staffEmail);
      const { desk, setup, staffBilling } = office.staff;
      const [department] = yield* desk.departments();
      const departmentId = yield* Effect.fromNullishOr(department?.id);
      yield* setup.saveSettings({ payload: { objections: { departmentId, days: 7 } } });

      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/invoices?status=unpaid"), { waitUntil: "networkidle" }));
      // For the last one somebody has announced a transfer before.
      yield* asked(() => page.locator("main tbody th a[href*='/invoices/']").first().click());
      yield* asked(() => page.locator("main .head .menu > button").click());
      yield* asked(() => page.locator("a[href$='?form=objection']").click());
      const form = page.locator("dialog[open]");
      yield* asked(() => form.locator("select").nth(1).selectOption({ index: 1 }));
      yield* asked(() => form.locator("textarea").fill("Das war anders vereinbart."));
      yield* asked(() => form.locator(".button-main").click());
      yield* asked(() => form.waitFor({ state: "detached" }));

      const id = InvoiceId.make(String.replace(/^.*\//u, "")(new URL(page.url()).pathname));
      const {
        hold,
        tickets: [objection],
      } = yield* staffBilling.invoice({ params: { id } });
      assert.strictEqual(hold?._tag, "Objection");
      yield* asked(() => page.locator(`main a[href$='/tickets/${objection?.number}']`).click());
      yield* asked(() => page.locator(`main a[href$='/invoices/${id}']`).waitFor());
      yield* asked(() => page.getByText("Das war anders vereinbart.").waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("lead from what was corrected to the invoice before and after it, and to its documents", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const kept = (link: Locator) =>
        Effect.gen(function* () {
          const file = page.waitForEvent("download");
          yield* asked(() => link.click());
          return (yield* asked(() => file)).suggestedFilename();
        });
      yield* asked(() => page.goto(at("/corrections"), { waitUntil: "networkidle" }));
      const note = page.locator("main .list th a").first();
      const number = yield* asked(() => note.innerText());
      assert.match(yield* kept(page.locator("main .head a[download]")), /\.csv$/);
      yield* asked(() => note.click());
      yield* asked(() => page.getByRole("heading", { level: 1 }).filter({ hasText: number }).waitFor());
      assert.include(yield* kept(page.locator("main .head a[download]").first()), number);
      const total = page.locator("main table").last().locator("tbody tr").last().getByRole("cell");
      const [was, change, now] = yield* asked(() => total.allInnerTexts());
      assert.notStrictEqual(was, now);
      assert.include(change, "€");
      yield* asked(() => page.locator("main .figures a[href*='/invoices/']").click());
      yield* asked(() => page.waitForURL("**/invoices/*"));
      yield* asked(() => page.locator("main a[href*='/corrections/']").filter({ hasText: number }).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("join the affiliates with a code of their own, and choose where their link leads", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const permissions = ["clipboard-read", "clipboard-write"];
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en", permissions });
      yield* signIn(context, url, "customer", joao);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const main = page.locator("main");
      yield* asked(() => page.goto(at("/account/affiliate"), { waitUntil: "networkidle" }));
      // Whoever has not joined sees what each product earns.
      assert.isAbove(yield* asked(() => main.locator(".list tbody tr").count()), 0);
      const code = main.locator("form").getByRole("textbox");
      const send = main.locator("form button[type=submit]");
      yield* asked(() => code.fill("lena"));
      yield* asked(() => send.click());
      yield* asked(() => main.locator("form [role=alert]").waitFor());
      yield* asked(() => code.fill("joao"));
      yield* asked(() => send.click());
      yield* asked(() => main.getByText(`${url}/a/joao`, { exact: true }).waitFor());

      const choice = main.locator("select[name=to]");
      const product = yield* asked(() => choice.locator("option").nth(1).getAttribute("value"));
      yield* asked(() => choice.selectOption(product));
      yield* asked(() => main.getByText(`${url}/a/joao?to=${encodeURIComponent(product ?? "")}`).waitFor());
      yield* asked(() => page.goto(at(`/a/joao?to=${product}`)));
      yield* asked(() => page.waitForURL(`**${product}`));

      // The store has the link to just what they have chosen there, in the language that they read.
      yield* asked(() => page.goto(at("/store/web-hosting/business?cycle=annually"), { waitUntil: "networkidle" }));
      yield* asked(() => main.getByRole("button", { name: "Copiar link de afiliado" }).click());
      yield* asked(() => page.getByText("Copiado", { exact: true }).first().waitFor());
      const copied = yield* asked(() => page.evaluate(() => navigator.clipboard.readText()));
      assert.strictEqual(new URL(copied).pathname, at("/a/joao"));
      yield* asked(() => page.goto(copied));
      yield* asked(() => page.waitForURL("**/store/web-hosting/business?cycle=annually"));
      // Nothing but the store is behind it.
      yield* asked(() => page.goto(at(`/a/joao?to=${encodeURIComponent("https://elsewhere.example/")}`)));
      yield* asked(() => page.waitForURL(`**${at("/store")}`));
      // The browser tells of the code that was taken as well.
      assert.deepStrictEqual(
        Array.filter(problems, (problem) => !String.includes(problem, "409")),
        [],
      );
    }).pipe(Effect.scoped),
  );

  it.effect("read what staff have set for all affiliates, which is on the page of these", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const office = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(office, url, "staff", staffEmail);
      const page = yield* opened(office);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/admin/affiliates"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main").getByRole("link", { name: "Settings", exact: true }).click());
      const form = page.locator("dialog[open]");
      yield* asked(() => form.getByLabel("Applies to").selectOption({ label: "First payment and renewals" }));
      yield* asked(() => form.getByLabel("Attribution period").fill("30"));
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => form.getByRole("button", { name: "Save and publish" }).click());
      yield* asked(() => page.getByText("Saved, in use now").waitFor());

      const account = yield* open(url);
      yield* enter(account, "customer", "hanako@example.com");
      const { recurring, remembersFor } = yield* account.customer.affiliate.program();
      assert.deepStrictEqual({ recurring, remembersFor }, { recurring: true, remembersFor: 30 });
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("pay commission to an affiliate, with the reference of what was sent", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const office = yield* open(url);
      yield* enter(office, "staff", staffEmail);
      const { staffAffiliates, staffBilling, staffOrders } = office.staff;
      const [affiliate] = (yield* staffAffiliates.list({ query: { search: "lena" } })).entries;
      const { id } = yield* Effect.fromNullishOr(affiliate);
      const terms = { commission: { _tag: "Fixed", amount: OwnAmount.make(5000) }, recurring: false } as const;
      yield* staffAffiliates.edit({
        params: { id },
        payload: { code: "lena", terms, startsOn: yield* Company.today, toBank: null, notify: false },
      });
      const [order] = (yield* staffOrders.list({ query: { search: joao } })).entries;
      const bought = yield* Effect.fromNullishOr(order);
      yield* staffOrders.attribute({
        params: { id: bought.id },
        payload: { customerId: affiliate?.customer.id ?? null },
      });
      const invoice = yield* Effect.fromNullishOr(bought.invoice);
      if (invoice.status !== "paid") {
        yield* staffBilling.addPayment({
          params: { id: invoice.id },
          payload: yield* given(ReceivedPayment, {
            paidOn: bought.placedOn,
            gateway: "banktransfer",
            reference: "Transfer 7",
            amount: bought.total.amount,
            fee: 0,
            note: "",
            notify: false,
          }),
        });
      }
      // What still waits for its days to pass is let through one by one.
      const { entries: earned } = yield* staffAffiliates.commissions({ params: { id }, query: {} });
      yield* Effect.forEach(earned, (one) => staffAffiliates.approve({ params: { id: one.id } }));

      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "staff", staffEmail);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/admin/affiliates"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Pay out", exact: true }).click());
      const form = page.locator("dialog[open]");
      yield* asked(() => form.getByRole("heading", { name: "Pay out" }).waitFor());
      // Somebody without an account at a bank gets credit, unless they were paid in another way.
      yield* asked(() => form.getByLabel("Payment", { exact: true }).selectOption("elsewhere"));
      yield* asked(() => form.getByLabel("Reference").fill("PP-7788"));
      assert.deepStrictEqual(yield* obstacles(page), []);
      // The first commission brings what there was for joining along.
      yield* asked(() => form.getByRole("button", { name: "Pay out €60.00" }).click());
      yield* asked(() => form.waitFor({ state: "detached" }));
      // Nobody is left who is to be paid, so the affiliate is among all of them only.
      yield* asked(() => page.getByRole("link", { name: "Lena Schmidt" }).waitFor({ state: "detached" }));
      yield* asked(() => page.goto(at("/admin/affiliates"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Lena Schmidt" }).first().click());
      yield* asked(() => page.waitForURL("**/admin/affiliates/*"));
      yield* asked(() => page.getByRole("cell", { name: "PP-7788" }).waitFor());

      // From a day on they earn a share, of which the form tells what it was before.
      yield* asked(() => page.locator("main").getByRole("link", { name: "Edit", exact: true }).click());
      const agreeing = page.locator("dialog[open]");
      yield* asked(() => agreeing.getByLabel("Calculation").selectOption({ label: "Share of each payment" }));
      yield* asked(() => agreeing.getByLabel("Commission", { exact: true }).fill("25"));
      const nextMonth = CalendarDate.addDays(yield* Company.today, 30);
      yield* asked(() => agreeing.getByLabel("Effective from").fill(nextMonth));
      yield* asked(() => agreeing.locator(".effects").getByText("25%").waitFor());
      assert.include(yield* asked(() => agreeing.locator(".effects").innerText()), "€50.00");
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => agreeing.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => agreeing.waitFor({ state: "detached" }));
      yield* asked(() => page.locator(".timeline-next").getByText("Commission 25%").waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("have credit sent to a bank account, and keep it after all", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const browser = yield* browsers;
      const office = yield* open(url);
      yield* enter(office, "staff", staffEmail);
      const { customers, staffBilling } = office.staff;
      const [customer] = (yield* customers.list({ query: { search: joao } })).entries;
      const params = { id: yield* Effect.fromNullishOr(customer?.id) };
      // What is open would take the credit at once if João did not decide about it.
      const account = yield* open(url);
      yield* enter(account, "customer", joao);
      const { billing } = account.customer;
      const charging = Struct.omit(yield* billing.charging(), ["currency", "isByHand"]);
      yield* billing.chooseCharging({ payload: { ...charging, usesCredit: false } });
      yield* staffBilling.adjustCredit({
        params,
        payload: {
          _tag: "Given",
          cause: "compensation",
          amount: Positive.make(3000),
          note: "For the trouble",
          notify: false,
        },
      });
      const credit = Effect.map(staffBilling.credit({ params, query: {} }), ({ entries }) =>
        Array.reduce(entries, 0, (sum, { amount }) => sum + amount.amount),
      );

      const context = yield* visitor(browser, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", joao);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const main = page.locator("main");
      yield* asked(() => page.goto(at("/credit"), { waitUntil: "networkidle" }));
      yield* asked(() => main.locator(".head a[href*='form=payout']").click());
      const form = page.locator("dialog[open]");
      yield* asked(() => form.locator("input[name=amount]").fill("10"));
      yield* asked(() => form.locator("input[name='account.holder']").fill("João Souza"));
      const number = form.locator("input[name='account.number']");
      yield* asked(() => number.fill("DE89 3704 0044 0532 0130 01"));
      yield* asked(() => form.locator(".button-main").click());
      yield* asked(() => form.locator("input[aria-invalid=true]").waitFor());
      yield* asked(() => number.fill("DE89 3704 0044 0532 0130 00"));
      yield* asked(() => form.locator(".button-main").click());
      yield* asked(() => form.waitFor({ state: "hidden" }));
      const waiting = main.locator(".lines li").filter({ hasText: "3000" });
      yield* asked(() => waiting.waitFor());
      assert.strictEqual(yield* credit, 2000);
      // Nobody loses it with one press, and whoever takes it back is told so and stays where they were on the page.
      yield* asked(() => waiting.getByRole("button").press("Enter"));
      const question = page.locator("dialog[open]");
      yield* asked(() => question.locator("button:focus").press("Enter"));
      yield* asked(() => question.waitFor({ state: "hidden" }));
      assert.strictEqual(yield* credit, 2000);
      yield* asked(() => waiting.getByRole("button").press("Enter"));
      yield* asked(() => question.locator(".button-bad").press("Enter"));
      yield* asked(() => waiting.waitFor({ state: "detached" }));
      yield* asked(() => page.locator(".toasts").getByText("Solicitação de saque cancelada").waitFor());
      yield* asked(() => main.locator("h1:focus").waitFor());
      assert.strictEqual(yield* credit, 3000);
      assert.deepStrictEqual(problems, []);

      // Staff can tell why his credit pays no invoice.
      const theirs = yield* opened(yield* Office);
      const facts = theirs.locator("main .facts").filter({ hasText: /Use credit for new invoices\s*No/u });
      yield* asked(() => theirs.goto(at(`/admin/customers/${params.id}/billing`), { waitUntil: "networkidle" }));
      yield* asked(() => facts.waitFor());
    }).pipe(Effect.scoped),
  );

  it.effect("tell the staff of a quote that its reader has opened it", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const office = yield* open(url);
      yield* enter(office, "staff", staffEmail);
      const { staffQuotes } = office.staff;
      const { entries } = yield* staffQuotes.list({ query: { stage: "delivered" } });
      const { id, openings } = yield* Effect.fromOption(
        Array.findFirst(entries, ({ recipient }) => recipient._tag === "Customer"),
      );
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const kept = page.waitForResponse("**/openings");
      yield* asked(() => page.goto(at(`/quotes/${id}`), { waitUntil: "networkidle" }));
      assert.isTrue((yield* asked(() => kept)).ok());
      assert.strictEqual((yield* staffQuotes.get({ params: { id } })).openings, openings + 1);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("ask for a change of a quote, and accept it with the number of an order of their own", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const main = page.locator("main");
      const front = page.locator("dialog[open]");
      yield* asked(() => page.goto(at("/quotes"), { waitUntil: "networkidle" }));
      yield* asked(() => main.locator(".list tbody th a").first().click());
      yield* asked(() => page.waitForURL("**/quotes/*"));
      yield* asked(() => main.locator("textarea[name=message]").fill("Does mail go on meanwhile?"));
      yield* asked(() => main.locator("aside form button[type=submit]").click());
      yield* asked(() => main.locator(".message").filter({ hasText: "Does mail go on meanwhile?" }).waitFor());
      assert.strictEqual(yield* asked(() => main.locator("textarea[name=message]").inputValue()), "", "sent once");

      const { pathname } = new URL(page.url());
      yield* asked(() => page.goto(`${pathname}?form=change`, { waitUntil: "networkidle" }));
      yield* asked(() => front.locator("input[name=quantity]").fill("4"));
      yield* asked(() => front.locator("textarea[name=message]").fill("There is one more."));
      yield* asked(() => front.locator(".button-main").click());
      yield* asked(() => front.waitFor({ state: "hidden" }));
      yield* asked(() => main.locator(".message").filter({ hasText: "There is one more." }).waitFor());

      yield* asked(() => main.locator(".head a[href*='form=accept']").click());
      yield* asked(() => front.locator("input[name=purchaseOrder]").fill("KA-2026-31"));
      yield* asked(() => front.locator("input[name=isAgreed]").check());
      yield* asked(() => front.locator(".button-main").click());
      yield* asked(() => page.waitForURL("**/invoices/*"));
      yield* asked(() => page.getByText("KA-2026-31").first().waitFor({ state: "attached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("put their payment methods in order, and decide how they are charged", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "customer", lena);
      const page = yield* opened(context);
      const problems = listenTo(page);
      const saved = <A>(press: () => Promise<A>) =>
        Effect.gen(function* () {
          const answer = page.waitForResponse((each) => each.request().method() === "PUT");
          yield* asked(press);
          return (yield* asked(() => answer)).status();
        });
      const cards = page.locator("main .list").first().getByRole("rowheader");
      const labels = asked(() => cards.locator("div > :first-child, div").first().innerText());
      const rules = page.locator("main form").getByRole("switch");
      yield* asked(() => page.goto(at("/account/payment-methods"), { waitUntil: "networkidle" }));
      // Nothing can be charged without a payment provider, so there is nothing to decide but whether credit pays.
      yield* asked(() => page.getByText("Keine Zahlungsmittel zum Hinzufügen").waitFor());
      assert.strictEqual(yield* asked(() => rules.count()), 1);
      yield* offerStripe("");
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.include(yield* labels, "Visa");
      const down = page.locator(".order").first().getByRole("button").last();
      assert.strictEqual(yield* saved(() => down.click()), 204);
      yield* asked(() => cards.first().filter({ hasText: "Mastercard" }).waitFor());

      const limit = page.locator("main form").getByRole("textbox").last();
      const automatic = rules.first();
      yield* asked(() => limit.fill("50"));
      yield* asked(() => automatic.click());
      assert.strictEqual(yield* saved(() => page.locator("main form button[type=submit]").click()), 204);
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.include(yield* labels, "Mastercard");
      assert.match(yield* asked(() => limit.inputValue()), /^50/u);
      assert.isFalse(yield* asked(() => automatic.isChecked()));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});

layer(services, { timeout: "2 minutes", excludeTestServices: true })("Several invoices of a customer", (it) => {
  it.effect("are asked for with one link, which goes to whoever pays, or become one invoice", () =>
    Effect.gen(function* () {
      const { id, invoices, staff } = yield* owing(
        { name: "Nadia Haddad", email: "nadia@example.com" },
        [2000, 1500, 700],
      );
      const [one, two, three] = invoices;
      assert(one !== undefined && two !== undefined && three !== undefined);
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const main = page.locator("main");
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at(`/admin/invoices/${one.id}`), { waitUntil: "networkidle" }));
      yield* asked(() => main.locator(".head").getByRole("button").last().click());
      yield* asked(() => entryIn(page, "One payment with other invoices").click());

      // The one that they come from is ticked, and the sum follows the boxes.
      const row = (number: string | null) => main.locator("tbody tr").filter({ hasText: number ?? "" });
      const sum = (amount: string) => asked(() => main.locator("tfoot").getByText(amount, { exact: true }).waitFor());
      yield* sum("€20.00");
      yield* asked(() => row(two.number).getByRole("checkbox").check());
      yield* sum("€35.00");
      assert.strictEqual(yield* asked(() => main.getByLabel("Recipient").inputValue()), "nadia@example.com");
      yield* asked(() => main.getByLabel("Recipient").fill("office@example.net"));
      yield* asked(() => main.getByLabel("Valid for").selectOption({ label: "30 days" }));
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => main.getByRole("button", { name: "Send link" }).click());
      yield* asked(() => main.getByText("Sent to office@example.net").waitFor());

      // What is still open becomes one invoice, on the same page.
      yield* asked(() => page.goto(at(`/admin/customers/${id}/joint-payments`), { waitUntil: "networkidle" }));
      yield* sum("€42.00");
      yield* asked(() => main.getByRole("radio", { name: "Merge invoices" }).check());
      yield* asked(() => page.waitForURL("**/joint-payments?way=merge"));
      yield* asked(() => row(three.number).getByRole("checkbox").uncheck());
      yield* sum("€35.00");
      yield* asked(() => main.getByRole("button", { name: "Merge", exact: true }).click());
      yield* asked(() => page.waitForURL("**/admin/invoices/*"));
      yield* asked(() => main.getByText("€35.00").first().waitFor());
      assert.strictEqual((yield* staff.staffBilling.invoice({ params: { id: one.id } })).status, "cancelled");
      assert.strictEqual((yield* staff.staffBilling.invoice({ params: { id: three.id } })).status, "unpaid");
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
