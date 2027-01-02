/** Moving in from another system on the pages: what a trial does not know is told there, and then it is done. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect } from "effect";

import { asked, cutOff, listenTo, obstacles, opened, strays } from "./person.ts";
import { answerTo, at, Office, services } from "./walk.ts";

const csv = (name: string, ...lines: ReadonlyArray<string>) => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(Array.join(lines, "\n")),
});

const customers = csv(
  "customers.csv",
  "ID,E-mail,Name,VAT number,Balance,Country,Registered On",
  "1,kim@old.example,Kim Lee,DE123456789,0,Germania,01.04.2021",
  "2,lena@example.com,Lena,,5.00,Germany,01.04.2021",
);
/** Its name does not say what is in it. */
const hosting = csv(
  "tblhosting.csv",
  "id,customer,product,status,cycle,recurringAmount,registeredOn,paidUntil",
  "10,1,Basic 5 GB,Active,Monthly,10.00,01.04.2021,01.01.2031",
);
/** Of two invoices that wsctl would write until the last day, the other system has written one. */
const invoices = csv("invoices.csv", "id,customer,number,status,issuedOn,total", "1,1,2030-1,Unpaid,18.12.2030,10.00");
const lines = csv("lines.csv", "invoice,description,amount,service", "1,Basic 5 GB,10.00,10");
const plan = { ...csv("import.json", '{"source": "old-panel", "days": "dmy"}'), mimeType: "application/json" };

layer(services, {
  timeout: "2 minutes",
  excludeTestServices: true,
})("An import", (it) => {
  it.effect("asks for what nobody knows, and is done as it was tried", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      const main = page.getByRole("main");
      const tried = (state: string) =>
        Effect.gen(function* () {
          yield* asked(() => page.getByRole("button", { name: "Try", exact: true }).click());
          yield* asked(() => main.getByText(state, { exact: true }).waitFor());
        });
      const choose = (name: string, label: string) =>
        asked(() => page.getByRole("combobox", { name, exact: true }).selectOption({ label }));

      yield* asked(() => page.goto(at("/admin/first-steps"), { waitUntil: "networkidle" }));
      yield* asked(() => main.getByRole("link", { name: "Move from another system", exact: true }).click());
      // What can be read says with which command, and every other system gives files.
      yield* asked(() => main.getByText("wsctl import sample moving", { exact: true }).waitFor());
      yield* choose("Other system", "WHMCS");
      yield* asked(() =>
        main.getByText(/WSCTL_IMPORT_SECRET=.*\s+wsctl import from whmcs moving --with address=/u).waitFor(),
      );
      assert.strictEqual(new URL(page.url()).search, "?system=whmcs");
      yield* asked(() => main.getByRole("link", { name: "Manual", exact: true }).waitFor());

      yield* asked(() => main.locator("input[type=file]").setInputFiles([customers, hosting, plan]));
      yield* choose("Contents: tblhosting.csv", "Services");
      const source = page.getByLabel("Source");
      assert.strictEqual(yield* asked(() => source.inputValue()), "old-panel");

      yield* tried("Some rejected");
      // What came of it stands far below all that is asked by then, so it is told as well.
      yield* asked(() => page.getByText(/^Some rejected · New: \d+ · Rejected: \d+ · Problems: \d+$/u).waitFor());
      yield* choose("Balance", "Credit");
      // What a heading can mean is chosen already, and can be corrected.
      const recognized = page.getByRole("combobox", { name: "VAT number", exact: true });
      assert.strictEqual(yield* asked(() => recognized.inputValue()), "taxId");
      yield* choose("Germania", "Germany");
      // Also of a line whose customer is rejected.
      yield* choose("Basic 5 GB", "Starter");
      // Somebody has ordered here before the move is over.
      yield* asked(() => main.getByRole("checkbox", { name: "Same customer" }).check());
      // With all of its parts, which the walk through the pages never sees.
      const front = page.getByRole("dialog", { name: "Columns" });
      yield* asked(() => main.getByRole("link", { name: "Columns", exact: true }).click());
      yield* asked(() => front.getByRole("combobox", { name: "Contents" }).selectOption({ label: "Invoices" }));
      yield* asked(() => front.getByRole("row").filter({ hasText: "Invoice date" }).getByText("Required").waitFor());
      const sample = yield* asked(() => front.getByRole("link", { name: "Sample file" }).getAttribute("href"));
      const file = yield* answerTo(office, new URL(sample ?? "", page.url()).href);
      assert.include(yield* asked(() => file.text()), "issuedOn");
      yield* asked(() => page.keyboard.press("Escape"));
      yield* asked(() => front.waitFor({ state: "detached" }));
      const wrong = [...(yield* strays(page)), ...(yield* obstacles(page)), ...(yield* cutOff(page))];
      assert.deepStrictEqual(wrong, []);
      yield* tried("Nothing rejected");

      // It is done as it was tried, so once the plan says something else, it has to be tried again.
      const done = main.getByRole("button", { name: "Import", exact: true });
      yield* asked(() => done.waitFor());
      yield* choose("Balance", "Company");
      yield* asked(() => done.waitFor({ state: "detached" }));
      yield* asked(() => main.getByText("Changed since the trial", { exact: true }).waitFor());
      yield* choose("Balance", "Credit");
      yield* asked(() => done.waitFor());

      // Both systems invoice the same days, before anything is done in earnest.
      const both = main
        .locator("section.card")
        .filter({ has: page.getByRole("heading", { name: "Days with both systems" }) });
      yield* asked(() => both.getByLabel("Files from", { exact: true }).fill("2030-12-01"));
      yield* asked(() => both.getByLabel("Later files from").fill("2031-01-31"));
      yield* asked(() => both.locator("input[type=file]").first().setInputFiles([invoices]));
      yield* asked(() => both.locator("input[type=file]").last().setInputFiles([lines]));
      yield* asked(() => both.getByRole("button", { name: "Compare" }).click());
      yield* asked(() =>
        both.getByRole("row").filter({ hasText: "Kim Lee" }).filter({ hasText: "No invoice" }).waitFor(),
      );
      assert.deepStrictEqual([...(yield* strays(page)), ...(yield* obstacles(page)), ...(yield* cutOff(page))], []);

      yield* asked(() => main.getByRole("button", { name: "Import", exact: true }).click());
      const doubt = page.getByRole("alertdialog", { name: "Import 3 records" });
      yield* asked(() => doubt.getByRole("button", { name: "Import", exact: true }).click());
      yield* asked(() => page.waitForURL("**/admin/imports"));
      yield* asked(() => main.getByText("Customers 2 · Services 1", { exact: true }).waitFor());

      yield* asked(() => page.goto(at("/admin/customers?search=kim@old.example"), { waitUntil: "networkidle" }));
      yield* asked(() => main.getByRole("link", { name: "Kim Lee" }).first().waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
