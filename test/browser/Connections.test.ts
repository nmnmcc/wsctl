/** What wsctl is connected with, whether that works, and what else could be connected. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Schema, String, Struct } from "effect";
import type { Page } from "playwright-core";

import { Amount } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { AccountConnection } from "#domain/Connections";
import { CustomerId, InvoiceId } from "#domain/Ids";
import { WayView } from "#domain/Payments";
import { CurrencyCode, Email } from "#domain/Text";

import { asked, listenTo, opened, settled, thereAre, wide } from "./person.ts";
import { answerTo, at, looks, Office, services } from "./walk.ts";

const go = (page: Page, address: string) => asked(() => page.goto(at(address), { waitUntil: "networkidle" }));
const seen = (page: Page, text: string) => asked(() => page.getByText(text, { exact: true }).first().waitFor());
const count = (page: Page, name: string) => asked(() => page.getByRole("link", { name, exact: true }).count());
/** How an account does of which nothing more is known than that it works. */
const wellAt = (now: DateTime.Utc): NonNullable<AccountConnection["standing"]> => ({
  state: "good",
  trouble: null,
  secretEndsOn: null,
  days: [
    { day: CalendarDate.make("2026-12-28"), worked: 0, failed: 0 },
    { day: CalendarDate.make("2026-12-29"), worked: 3, failed: 1 },
  ],
  succeededAt: now,
  test: null,
  today: { calls: 4, unanswered: 0 },
  took: 380,
  secrets: [],
  formerUntil: null,
  funds: null,
  use: null,
  documents: null,
  submitted: null,
  subscribers: null,
});
const readConnection = Schema.decodeEffect(Schema.fromJsonString(Schema.toCodecJson(AccountConnection)));

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The connections", (it) => {
  it.effect("are one list, in which each can be tested", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* go(page, "/admin/connections");
      const row = (name: string) => page.getByRole("row").filter({ hasText: name });
      const test = (name: string) =>
        asked(() =>
          row(name)
            .getByRole("button", { name: `Test: ${name}` })
            .click(),
        );

      yield* test("Orders and tickets");
      yield* seen(page, "Orders and tickets works");

      yield* asked(() => page.getByLabel("Type", { exact: true }).selectOption({ label: "Payment providers" }));
      yield* asked(() => row("Orders and tickets").waitFor({ state: "detached" }));
      assert.strictEqual(yield* count(page, "Bank transfer"), 1);
      // Nobody can be asked there, so there is no button that says no more than that.
      assert.strictEqual(yield* asked(() => row("Bank transfer").getByRole("button").count()), 0);
      assert.include(page.url(), "kind=gateway");

      yield* asked(() => page.getByRole("button", { name: "Test all", exact: true }).click());
      yield* asked(() => page.getByText(/^\d+ connections? tested$/u).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("are made from a list of all services, which leads to the form of each", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* go(page, "/admin/connections");
      yield* asked(() => page.getByRole("link", { name: "New connection", exact: true }).click());
      yield* asked(() => page.getByRole("searchbox", { name: "Name or service" }).fill("moll"));
      yield* asked(() =>
        page.getByRole("link", { name: "Set up: Stripe", exact: true }).waitFor({ state: "detached" }),
      );
      yield* asked(() => page.getByRole("link", { name: "Set up: Mollie", exact: true }).click());
      yield* asked(() => page.getByLabel("API key").first().waitFor());
      assert.include(page.url(), "/admin/connections/gateway/mollie");

      // What is filled in can be tested before it is saved. Of a transfer there is nobody to ask, so no button says that.
      yield* asked(() => page.getByLabel("API key").first().fill("test_example"));
      yield* asked(() => page.getByRole("button", { name: "Test", exact: true }).waitFor());
      yield* asked(() => page.getByLabel("API key").first().fill(""));
      yield* go(page, "/admin/connections/gateway/banktransfer");
      yield* asked(() => page.getByRole("link", { name: "Edit", exact: true }).click());
      const inFront = page.locator("dialog[open]");
      const account = inFront.getByLabel("Account number");
      yield* asked(() => account.waitFor());
      assert.strictEqual(yield* asked(() => page.getByRole("button", { name: "Test", exact: true }).count()), 0);
      assert.strictEqual(yield* asked(() => page.getByRole("heading", { name: "Last test" }).count()), 0);

      assert.deepStrictEqual(problems, []);

      // What is wrong with one field is said there, and it has the focus.
      yield* asked(() => account.fill("DE02 1203 0000 0000 2020 52"));
      yield* asked(() => inFront.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => inFront.locator("[aria-invalid=true]:focus").waitFor());
      assert.strictEqual(yield* asked(() => account.getAttribute("aria-invalid")), "true");
      yield* asked(() => inFront.getByText("Check digits of the IBAN do not match", { exact: true }).waitFor());
      assert.strictEqual(yield* asked(() => inFront.getByRole("alert").count()), 1);
    }).pipe(Effect.scoped),
  );

  it.effect("are applications too, which keep their former secret for some days when they get another one", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* go(page, "/admin/connections/new");
      yield* asked(() => page.getByRole("link", { name: "Set up: Application", exact: true }).click());
      yield* asked(() => page.getByLabel("Name", { exact: true }).fill("Status page"));
      yield* asked(() => page.getByLabel("Address", { exact: true }).fill("https://status.example"));
      yield* asked(() => page.getByLabel("Redirect URLs").fill("http://localhost:3000/back"));
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* seen(page, "Shown only once");
      yield* asked(() => page.getByRole("link", { name: "Continue", exact: true }).click());
      yield* asked(() => page.getByRole("heading", { name: "Status page", level: 1 }).waitFor());

      const secrets = page.locator("section").filter({ hasText: "Client secret" }).locator("tbody tr");
      yield* asked(() => page.getByRole("link", { name: "Replace", exact: true }).click());
      const front = page.locator("dialog[open]");
      yield* asked(() => front.getByLabel("Previous secret").selectOption({ value: "30" }));
      yield* asked(() => front.getByRole("button", { name: "Replace", exact: true }).click());
      yield* asked(() => front.getByText("Shown only once", { exact: true }).waitFor());
      yield* asked(() => front.getByRole("button", { name: "Done", exact: true }).click());
      yield* asked(() => front.waitFor({ state: "detached" }));
      yield* thereAre(secrets, 2);

      yield* asked(() => page.getByRole("button", { name: "End now", exact: true }).click());
      yield* asked(() => page.getByRole("alertdialog").getByRole("button", { name: "End now" }).click());
      yield* asked(() => page.getByRole("button", { name: "End now", exact: true }).waitFor({ state: "detached" }));
      yield* thereAre(secrets, 1);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("are services to sign in with too, which nobody is offered before the staff say so", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* go(page, "/admin/connections/new?kind=signIn");
      yield* asked(() => page.getByRole("link", { name: "Set up: GitHub", exact: true }).click());
      // The service asks for it before it gives a client ID.
      yield* asked(() => page.getByText(/\/login\/with\/github$/u).waitFor());
      yield* asked(() => page.getByLabel("Client ID").fill("Iv1.example"));
      yield* asked(() => page.getByLabel("Client secret").fill("a secret"));
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => page.getByRole("heading", { name: "GitHub", level: 1 }).waitFor());

      const offers = Effect.gen(function* () {
        yield* settled(page);
        const response = yield* answerTo(page, at("/login"));
        return yield* asked(() => response.text());
      });
      assert.notInclude(yield* offers, "GitHub");
      yield* asked(() => page.getByRole("button", { name: "Offer", exact: true }).click());
      yield* asked(() => page.getByRole("link", { name: "Stop offering", exact: true }).waitFor());
      assert.include(yield* offers, "GitHub");

      yield* asked(() => page.getByRole("link", { name: "Stop offering", exact: true }).click());
      const front = page.locator("dialog[open]");
      yield* asked(() => front.getByRole("button", { name: "Stop offering", exact: true }).click());
      yield* asked(() => front.waitFor({ state: "detached" }));
      yield* asked(() => page.getByRole("button", { name: "Offer", exact: true }).waitFor());
      assert.notInclude(yield* offers, "GitHub");
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("are programs for accounting too, which say what they have got and are sent earlier documents", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const address = "/admin/connections/bookkeeper/lexware";
      const response = yield* answerTo(page, at("/api/staff/connections/bookkeeper/lexware"));
      const { account } = yield* readConnection(yield* asked(() => response.text()));
      const now = yield* DateTime.now;
      const invoiceId = InvoiceId.make("019b3a5e-0000-7000-8000-00000000002a");
      const known = { id: CustomerId.make("019b3a5e-0000-7000-8000-00000000002b"), name: "Lena Schmidt" };
      const about = { invoiceId, customer: known, settledAt: now };
      // The program does not answer here, so only what the server says of it is played.
      const json = yield* Schema.encodeEffect(Schema.toCodecJson(AccountConnection))({
        account: { ...account, settings: {} },
        standing: {
          ...wellAt(now),
          submitted: {
            waiting: 2,
            failed: 1,
            entered: 3,
            latest: [
              {
                ...about,
                kind: "credit_note",
                number: "G-7",
                payment: null,
                state: "entered",
                address: new URL("https://app.lexware.de/g-7"),
              },
              {
                ...about,
                kind: "invoice",
                number: "R-12",
                payment: { amount: Amount.make(11_90), currency: { code: CurrencyCode.make("EUR"), decimals: 2 } },
                state: "failed",
                address: null,
              },
            ],
          },
        },
      });
      const sent: Array<unknown> = [];
      yield* asked(() => page.route("**/api/staff/connections/bookkeeper/lexware", (route) => route.fulfill({ json })));
      yield* asked(() =>
        page.route("**/api/staff/bookkeepers/lexware/submissions", (route) => {
          sent.push(route.request().postDataJSON());
          return route.fulfill({ json: 2 });
        }),
      );
      yield* asked(() => page.setViewportSize(wide));
      // The first page comes from the server with what is on it, and any other asks for that.
      yield* go(page, "/admin/connections/new?kind=bookkeeper");
      yield* asked(() => page.getByRole("link", { name: "Set up: Lexware Office", exact: true }).click());
      const paid = page
        .getByRole("row")
        .filter({ hasText: "Invoice R-12" })
        .getByText("Payment: €11.90", { exact: true });
      yield* asked(() => paid.waitFor());
      const row = page.getByRole("row").filter({ hasText: "Credit note G-7" });
      const leads = asked(() => row.getByRole("link", { name: "Open in the program: G-7" }).getAttribute("href"));
      assert.strictEqual(yield* leads, "https://app.lexware.de/g-7");
      // Nothing but the key is told to it, and that is no configuration.
      assert.strictEqual(yield* asked(() => page.getByRole("heading", { name: "Configuration" }).count()), 0);
      const failed = page.locator(".figures > div").filter({ hasText: "Failed" }).getByRole("link");
      assert.include(yield* asked(() => failed.getAttribute("href")), "/admin/health");
      yield* looks(page, problems);

      yield* asked(() => page.getByRole("link", { name: "Send earlier documents", exact: true }).click());
      const front = page.locator("dialog[open]");
      yield* asked(() => front.getByLabel("Issued since").fill("2026-07-01"));
      yield* asked(() => front.getByRole("button", { name: "Send documents", exact: true }).click());
      yield* seen(page, "Sending 2 documents");
      assert.deepStrictEqual(sent, [{ since: "2026-07-01" }]);
      yield* asked(() => page.waitForURL(`**${address}`));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "are programs for newsletters too, which say whom they know and are compared when somebody asks for it",
    () =>
      Effect.gen(function* () {
        const page = yield* opened(yield* Office);
        const problems = listenTo(page);
        const response = yield* answerTo(page, at("/api/staff/connections/mailingList/brevo"));
        const { account } = yield* readConnection(yield* asked(() => response.text()));
        const now = yield* DateTime.now;
        const json = yield* Schema.encodeEffect(Schema.toCodecJson(AccountConnection))({
          account: { ...account, settings: { list: "7" } },
          standing: {
            ...wellAt(now),
            subscribers: {
              comparedAt: now,
              subscribed: 1204,
              left: 31,
              refused: 1,
              refusals: [
                {
                  email: Email.make("lena@example.com"),
                  customer: { id: CustomerId.make("019b3a5e-0000-7000-8000-00000000002b"), name: "Lena Schmidt" },
                  trouble: "This address looks fake.",
                },
              ],
            },
          },
        });
        const ordered: Array<string> = [];
        yield* asked(() =>
          page.route("**/api/staff/connections/mailingList/brevo", (route) => route.fulfill({ json })),
        );
        yield* asked(() =>
          page.route("**/api/staff/mailing-lists/*/comparison", (route) => {
            ordered.push(new URL(route.request().url()).pathname);
            return route.fulfill({ status: 204 });
          }),
        );
        yield* asked(() => page.setViewportSize(wide));
        yield* go(page, "/admin/connections/new?kind=mailingList");
        yield* asked(() => page.getByRole("link", { name: "Set up: Brevo", exact: true }).click());
        const row = page.getByRole("row").filter({ hasText: "lena@example.com" });
        yield* asked(() => row.getByText("This address looks fake.", { exact: true }).waitFor());
        yield* asked(() => row.getByRole("link", { name: "Lena Schmidt", exact: true }).waitFor());
        yield* seen(page, "1,204");
        yield* looks(page, problems);

        yield* asked(() => page.getByRole("button", { name: "Compare now", exact: true }).click());
        yield* settled(page);
        assert.deepStrictEqual(ordered, [at("/api/staff/mailing-lists/brevo/comparison")]);
        assert.deepStrictEqual(problems, []);
      }).pipe(Effect.scoped),
  );

  it.effect("are mailboxes too, whose address comes first, and whose key says until when it is good", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* go(page, "/admin/mail-accounts/new");
      yield* asked(() => page.getByLabel("Email address").fill("letters@nowhere.example"));
      yield* asked(() => page.getByRole("button", { name: "Continue", exact: true }).click());
      // Nobody can tell who keeps it, so somebody has to say so.
      yield* asked(() => page.getByLabel("Provider").selectOption({ label: "SendGrid" }));
      assert.strictEqual(yield* asked(() => page.getByLabel("Email address").inputValue()), "letters@nowhere.example");
      yield* asked(() => page.getByLabel("API key").fill("first"));
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => page.getByRole("heading", { name: "letters@nowhere.example", level: 1 }).waitFor());

      const row = page.getByRole("row").filter({ hasText: "API key" });
      yield* asked(() => row.getByRole("link", { name: "Replace", exact: true }).click());
      const front = page.locator("dialog[open]");
      yield* asked(() => front.getByLabel("New value").fill("second"));
      yield* asked(() => front.getByLabel("Valid until").fill("2031-05-04"));
      yield* asked(() => front.getByRole("button", { name: "Replace", exact: true }).click());
      yield* asked(() => front.waitFor({ state: "detached" }));
      yield* asked(() => row.getByText(/2031/u).waitFor());

      // Only whoever sends signs, and so has a key in the DNS.
      yield* asked(() => page.getByRole("link", { name: "Edit", exact: true }).first().click());
      const selector = front.getByLabel("DKIM selector");
      yield* asked(() => front.getByLabel("Email address").waitFor());
      assert.strictEqual(yield* asked(() => selector.count()), 0);
      yield* asked(() => front.getByLabel("Send all emails from this account").click());
      yield* asked(() => selector.fill("no key"));
      yield* asked(() => front.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => front.getByText("Letters, digits, hyphens and dots: selector1", { exact: true }).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("send what has not arrived again, and show a message before it is ever sent", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* go(page, "/admin/connections?kind=hook");
      yield* asked(() => page.locator("main").getByRole("link", { name: "Orders and tickets", exact: true }).click());
      yield* asked(() => page.getByRole("heading", { name: "Orders and tickets", level: 1 }).waitFor());

      // Its events are chosen in front of the page, with how often each has happened and what a message says.
      yield* asked(() => page.getByRole("link", { name: "Edit", exact: true }).click());
      const front = page.locator("dialog[open]");
      yield* asked(() => front.getByText(/^Selected · \d+$/u).waitFor());
      yield* asked(() => front.getByRole("heading", { name: /^Preview: /u }).waitFor());
      yield* asked(() => front.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => front.waitFor({ state: "detached" }));

      yield* asked(() => page.getByRole("button", { name: "Test: Orders and tickets", exact: true }).click());
      yield* seen(page, "Orders and tickets works");
      yield* asked(() =>
        page.getByRole("navigation", { name: "Deliveries" }).getByRole("link", { name: "All" }).click(),
      );
      yield* asked(() => page.getByRole("row").nth(1).getByRole("link").first().click());
      yield* asked(() => page.getByRole("heading", { name: "Attempts", exact: true }).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("are told of the events that a table ticks for them, as colleagues are", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const box = (name: string) => page.getByTitle(name, { exact: true }).first();
      const isTicked = (name: string) =>
        asked(() => page.getByRole("checkbox", { name, exact: true }).first().isChecked());
      yield* asked(() => page.setViewportSize(wide));
      yield* go(page, "/admin/notifications");
      const row = page.getByRole("row").filter({ hasText: "Payment received" });
      yield* asked(() => row.locator(".late").waitFor());
      yield* asked(() => box("Orders and tickets: Payment received").click());
      yield* asked(() => row.locator(".late").waitFor({ state: "detached" }));
      // Two events of one topic have one box.
      yield* asked(() => box("Ada: Failed jobs").click());
      yield* seen(page, "2 changes");
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* seen(page, "Saved");

      yield* go(page, "/admin/notifications?find=backup");
      yield* asked(() => page.getByRole("link", { name: "All events" }).last().click());
      yield* asked(() => page.getByRole("row").filter({ hasText: "Backup created" }).waitFor());
      assert.include(page.url(), "view=all");
      yield* go(page, "/admin/notifications");
      assert.isTrue(yield* isTicked("Orders and tickets: Payment received"));
      assert.isFalse(yield* isTicked("Ada: Failed jobs"));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("have a page of their own, on which one secret is replaced without the others", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const save = (name: string) => asked(() => page.getByRole("button", { name, exact: true }).last().click());
      yield* asked(() => page.setViewportSize(wide));
      yield* go(page, "/admin/connections/gateway/stripe");
      yield* asked(() => page.getByLabel("Restricted key").fill("rk_test_1"));
      // Whoever enters no secret of the webhook has wsctl make one, unless the address is told by hand.
      yield* asked(() => page.getByText("Set up automatically at Stripe if the field below stays empty").waitFor());
      yield* asked(() => page.getByText("Set up manually", { exact: true }).click());
      yield* asked(() => page.getByText("/api/gateways/stripe/notifications").waitFor());
      yield* asked(() => page.getByLabel("Webhook signing secret").fill("whsec_1"));
      // One that is not offered yet is not tried, and Stripe is not asked by a test.
      yield* asked(() => page.getByLabel("Offer to customers").uncheck());
      yield* save("Save");
      yield* asked(() => page.getByRole("heading", { name: "Credentials", exact: true }).waitFor());

      const row = page.getByRole("row").filter({ hasText: "Webhook signing secret" });
      yield* asked(() => row.getByRole("link", { name: "Replace", exact: true }).click());
      yield* asked(() => page.getByLabel("New value").fill("whsec_2"));
      yield* asked(() => page.getByLabel("Previous value").selectOption({ label: "Valid for 1 day" }));
      yield* save("Replace");
      yield* asked(() => page.getByText(/^Previous value valid until/u).waitFor());
      assert.isFalse(String.includes("secret=")(page.url()));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("are ways to pay that the operator names, puts in order, and offers to some", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      const stored = Effect.gen(function* () {
        const response = yield* answerTo(office, at("/api/staff/ways"));
        return yield* Schema.decodeUnknownEffect(Schema.Array(WayView))(yield* asked(() => response.json()));
      });
      const order = Effect.map(stored, (all) =>
        Array.filter(Array.map(all, Struct.get("gateway")), (name) => name === "stripe" || name === "banktransfer"),
      );
      yield* asked(() => page.setViewportSize(wide));
      yield* go(page, "/admin/payment-methods");
      yield* asked(() => page.locator("main").getByRole("link", { name: "Bank transfer" }).first().click());
      yield* asked(() => page.getByLabel("Name for customers").first().fill("By bank"));
      yield* asked(() => page.getByRole("checkbox", { name: "Agencies", exact: true }).check());
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => page.locator("main").getByRole("link", { name: "By bank", exact: true }).waitFor());
      yield* settled(page);

      // A box holds at once, and can be taken back.
      const isAtOrder = Effect.map(stored, (all) =>
        Array.some(all, ({ atOrder, gateway }) => gateway === "banktransfer" && atOrder),
      );
      yield* asked(() => page.getByTitle("By bank: Orders", { exact: true }).click());
      yield* asked(() => page.getByRole("button", { name: "Undo" }).waitFor());
      assert.isFalse(yield* isAtOrder);
      yield* asked(() => page.getByRole("button", { name: "Undo" }).click());
      yield* seen(page, "Undone");
      yield* settled(page);
      assert.isTrue(yield* isAtOrder);

      // With the keyboard: lift it, up by one, put it down.
      assert.deepStrictEqual(yield* order, ["banktransfer", "stripe"]);
      const handle = page.getByRole("row").filter({ hasText: "Stripe" }).getByRole("button");
      yield* asked(() => handle.focus());
      yield* asked(() => page.keyboard.press("Space"));
      yield* asked(() => page.keyboard.press("ArrowUp"));
      yield* asked(() => page.keyboard.press("Space"));
      yield* settled(page);
      assert.deepStrictEqual(yield* order, ["stripe", "banktransfer"]);

      // What a customer is offered depends on their group. A way that is off is offered to nobody.
      const pick = Effect.fnUntraced(function* (name: string) {
        yield* asked(() => page.getByRole("combobox", { name: "Customer", exact: true }).fill(name));
        yield* asked(() => page.getByRole("option").filter({ hasText: name }).first().click());
        yield* asked(() => page.getByRole("link", { name, exact: true }).waitFor());
        return yield* asked(() => page.getByRole("row").filter({ hasText: "By bank" }).last().innerText());
      });
      assert.include(yield* pick("Lena Schmidt"), "Available");
      assert.include(yield* pick("João Souza"), "Other customer groups");
      yield* asked(() => page.locator(".toast").first().waitFor({ state: "detached" }));
      yield* looks(page, problems);
    }).pipe(Effect.scoped),
  );
});
