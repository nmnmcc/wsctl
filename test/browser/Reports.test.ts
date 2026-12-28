/** What staff do with reports and exports: put a table together, and have both go out by themselves. */
import { assert, layer } from "@effect/vitest";
import { Array, Clock, DateTime, Effect, HashMap, Layer, Ref, Schedule } from "effect";

import * as CalendarDate from "#domain/CalendarDate";

import { SftpServer, user } from "../support/sftp.ts";
import { asked, entryIn, listenTo, obstacles, opened, thereAre, wide } from "./person.ts";
import { at, Office, services } from "./walk.ts";

layer(Layer.provideMerge(SftpServer.layer, services), {
  timeout: "2 minutes",
  excludeTestServices: true,
})("Reports and exports", (it) => {
  it.effect("go out regularly to whom staff choose, until they pause that or end it", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const inFront = page.locator("dialog[open]");
      const row = page.locator("main tr", { hasText: "bookkeeper@example.net" });
      const menu = (entry: string) =>
        Effect.andThen(
          asked(() => row.getByRole("button", { name: "Taxes" }).click()),
          asked(() => entryIn(page, entry).click()),
        );
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/reports/taxes"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Send regularly" }).click());
      yield* asked(() => inFront.getByText("Money · 1").waitFor());
      // Another rhythm is about the time since the last mail.
      yield* asked(() => inFront.getByLabel("Frequency").selectOption({ label: "Weekly" }));
      yield* asked(() => inFront.getByLabel("Weekday").selectOption({ label: "Thursday" }));
      const period = yield* asked(() => inFront.getByLabel("Period").evaluate((field) => field.textContent));
      assert.include(period, "Last 7 days");
      assert.strictEqual(yield* asked(() => inFront.getByLabel("Period").inputValue()), "seven_days");
      yield* asked(() => inFront.getByLabel("Other addresses").fill("bookkeeper@example.net"));
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => inFront.getByRole("button", { name: "Save" }).click());

      yield* asked(() => page.waitForURL("**/admin/reports"));
      yield* asked(() => row.getByText("Every Thursday, 8:00 am").waitFor());
      yield* menu("Pause");
      yield* asked(() => row.getByText("Paused", { exact: true }).waitFor());
      yield* menu("Resume");
      yield* asked(() => row.getByText("Paused", { exact: true }).waitFor({ state: "detached" }));
      yield* menu("Delete");
      yield* asked(() => inFront.getByRole("button", { name: "Delete" }).click());
      yield* asked(() => row.waitFor({ state: "detached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("show the first rows while an export is put together, with its columns in the order that is wanted", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const heads = page.locator("main thead th");
      const seen = (...names: ReadonlyArray<string>) =>
        asked(() =>
          page.waitForFunction(
            (wanted) =>
              // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
              [...document.querySelectorAll("main thead th")].map((head) => head.textContent).join() === wanted,
            Array.join(names, ","),
          ),
        );
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/exports/new"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByLabel("Name", { exact: true }).fill("Who pays in euros"));
      for (const column of ["Company", "Phone", "Country", "Language", "Customer group", "VAT number", "Status"]) {
        yield* asked(() => page.getByRole("checkbox", { name: column, exact: true }).uncheck());
      }
      for (const column of [
        "Currency",
        "Credit",
        "Wants news and offers",
        "Registered on",
        "Last sign-in",
        "Name in kana",
      ]) {
        yield* asked(() => page.getByRole("checkbox", { name: column, exact: true }).uncheck());
      }
      yield* seen("Customer", "Email");
      const rows = yield* asked(() => page.locator("main tbody tr").count());
      assert.isAbove(rows, 1);

      yield* asked(() => page.getByRole("button", { name: "Add filter" }).click());
      yield* asked(() => page.getByText("Preview once every filter has a value").waitFor());
      yield* asked(() => page.getByLabel("contains").fill("Lena"));
      yield* asked(() => page.locator("main tbody tr").nth(1).waitFor({ state: "detached" }));
      yield* asked(() => page.locator("main tbody").getByText("lena@example.com").waitFor());

      // Any of the values that are ticked is enough.
      yield* asked(() => page.getByRole("button", { name: "Add filter" }).click());
      yield* asked(() => page.getByLabel("Column").nth(1).selectOption({ label: "Status" }));
      yield* asked(() => page.getByText("Preview once every filter has a value").waitFor());
      for (const status of ["Active", "Closed"]) {
        yield* asked(() => page.getByRole("checkbox", { name: status, exact: true }).check());
      }
      yield* asked(() => page.locator("main tbody").getByText("lena@example.com").waitFor());

      // The grip works with the keys.
      const grip = page.getByRole("button", { name: /Email/u });
      yield* asked(() => grip.focus());
      for (const key of ["Space", "ArrowUp", "Space"]) yield* asked(() => page.keyboard.press(key));
      yield* seen("Email", "Customer");
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.getByRole("button", { name: "Save" }).click());
      yield* asked(() => page.getByRole("heading", { name: "Who pays in euros" }).waitFor());
      yield* seen("Email", "Customer");
      yield* thereAre(heads, 2);

      yield* asked(() => page.goto(at("/admin/exports"), { waitUntil: "networkidle" }));
      const row = page.locator("main tr", { hasText: "Who pays in euros" });
      yield* asked(() => row.getByText("Customer contains Lena").waitFor());
      yield* asked(() => row.getByText("Active and Closed").waitFor());
      // Who takes its file stands beside it from then on, and what goes out by itself can be told from it.
      const download = row.getByRole("link", { name: "Download (CSV)" });
      yield* asked(() => Promise.all([page.waitForEvent("download"), download.click()]));
      yield* asked(() => page.goto(at("/admin/exports?search=euros"), { waitUntil: "networkidle" }));
      yield* asked(() => row.getByText(/^Ada\b/u).waitFor());
      yield* asked(() => page.getByLabel("Regular reports").selectOption({ label: "Sent regularly" }));
      yield* asked(() => row.waitFor({ state: "detached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("tell what is to be filed about taxes, and note that it was", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const inFront = page.locator("dialog[open]");
      const today = CalendarDate.fromMidnight(DateTime.makeUnsafe(yield* Clock.currentTimeMillis));
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/tax-returns"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "New tax return" }).click());
      yield* asked(() => inFront.getByLabel("Name").fill("Monthly VAT"));
      yield* asked(() => inFront.getByLabel("Period", { exact: true }).selectOption({ label: "Monthly" }));
      yield* asked(() => inFront.getByLabel("First period").fill(CalendarDate.addMonths(today, -2, 1)));
      yield* asked(() => inFront.getByLabel("Taxes").selectOption({ label: "Charged in these countries" }));
      yield* asked(() => inFront.getByLabel("Day of the month").fill("10"));
      yield* asked(() => inFront.getByRole("button", { name: "Save" }).click());
      // It has to name one.
      yield* asked(() => inFront.locator(".field-problem").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => inFront.getByLabel("Taxes").selectOption({ label: "Reverse charge" }));
      yield* asked(() => inFront.getByRole("button", { name: "Save" }).click());
      yield* asked(() => inFront.waitFor({ state: "detached" }));

      yield* asked(() => page.getByRole("link", { name: "Monthly VAT" }).click());
      yield* asked(() => page.getByLabel("Note").fill("Reference 4711"));
      yield* asked(() => page.getByRole("button", { name: "Mark as filed" }).click());
      // The next one is that of last month.
      yield* asked(() => page.locator("main tr", { hasText: "Filed" }).getByRole("link").click());
      yield* asked(() => page.getByText("Reference 4711").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.locator("main section section .row-apart").getByRole("button").last().click());
      yield* asked(() => entryIn(page, "Undo filing").click());
      yield* asked(() => inFront.getByRole("button", { name: "Undo filing" }).click());
      yield* asked(() => page.getByRole("button", { name: "Mark as filed" }).waitFor());

      yield* asked(() => page.getByRole("button", { name: "Monthly VAT" }).click());
      yield* asked(() => entryIn(page, "Delete").click());
      yield* asked(() => inFront.getByRole("button", { name: "Delete" }).click());
      yield* asked(() => page.getByRole("link", { name: "Monthly VAT" }).waitFor({ state: "detached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("go to a server as files, once wsctl has tried it", () =>
    Effect.gen(function* () {
      const server = yield* SftpServer;
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const inFront = page.locator("dialog[open]");
      const press = (name: string) => asked(() => inFront.getByRole("button", { name, exact: true }).click());
      const fill = (label: string, value: string) =>
        asked(() => inFront.getByRole("textbox", { name: label }).first().fill(value));
      const row = page.locator("main tr", { hasText: "SFTP server" });
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/exports"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "SFTP server" }).click());
      yield* press("Create key");
      yield* server.authorize(yield* asked(() => inFront.getByText(/^ssh-ed25519 /u).innerText()));
      yield* fill("Server", "127.0.0.1");
      yield* fill("Port", `${server.port}`);
      yield* fill("Username", user);
      yield* fill("Folder", "reports");
      yield* fill("Fingerprint of the server", server.hostKey);
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* press("Save");
      yield* asked(() => inFront.waitFor({ state: "detached" }));

      yield* asked(() => page.goto(at("/admin/reports/customers?do=send"), { waitUntil: "networkidle" }));
      yield* asked(() => inFront.getByLabel("To the SFTP server 127.0.0.1").check());
      yield* asked(() => inFront.getByLabel("Ada").uncheck());
      yield* press("Save");
      yield* asked(() => row.getByRole("button").click());
      yield* asked(() => entryIn(page, "Send now").click());
      yield* Ref.get(server.files).pipe(
        Effect.map((files) => Array.fromIterable(HashMap.keys(files))),
        Effect.repeat({
          until: Array.some((name) => /^reports\/customers-[\d-]+\.csv$/u.test(name)),
          schedule: Schedule.spaced("200 millis"),
        }),
        Effect.timeout("20 seconds"),
      );

      yield* asked(() => row.getByRole("button").click());
      yield* asked(() => entryIn(page, "Delete").click());
      yield* press("Delete");
      yield* asked(() => row.waitFor({ state: "detached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
