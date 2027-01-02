/** The rules of the operator on the pages: they wait in a draft, are published as a version, and can be restored. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, Predicate, Schema, String, Struct } from "effect";
import type { Page } from "playwright-core";

import { password } from "#demo/Browser";
import { colleagueEmail, staffEmail } from "#demo/Sample";
import { partOf as partOfList } from "#domain/Page";
import { SettingsForm } from "#domain/Settings";
import { SettingsDraft, SettingsVersion } from "#domain/SettingsVersions";
import { VersionNumber } from "#domain/Versions";
import * as Colors from "#style/Colors";

import { Installation } from "./installation.ts";
import {
  asked,
  browsers,
  cutOff,
  giveDevice,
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
import { answerTo, at, Office, services } from "./walk.ts";

/** Gives somebody who is signed in a passkey on the computer whose page that is. */
const keep = Effect.fnUntraced(function* (own: Page, name: string) {
  yield* giveDevice(own);
  yield* asked(() => own.goto(at("/admin/profile/security?edit=passkey"), { waitUntil: "networkidle" }));
  yield* asked(() => own.locator("dialog[open] [name=name]").fill(name));
  yield* asked(() => own.locator("dialog[open] button[type=submit]").click());
  yield* asked(() => own.locator("dialog[open] li code").first().waitFor());
});

const teal = {
  name: "teal.svg",
  mimeType: "image/svg+xml",
  buffer: Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 30"><path fill="teal" d="M0 0h90v30H0z"/></svg>',
  ),
};

/** Waits until something that somebody typed has got into the draft. */
const isKept = (tab: Page) =>
  asked(() =>
    tab.waitForResponse(
      (response) => String.endsWith("/settings/draft")(response.url()) && response.request().method() === "PUT",
    ),
  );

/** A part of the pages for customers. */
const partOf = (part: string) => `[data-part=${part}]`;

layer(services, {
  timeout: "2 minutes",
  excludeTestServices: true,
})("The settings", (it) => {
  it.effect("hold once they are published, and as before once that is taken back", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      const now = Effect.gen(function* () {
        const response = yield* answerTo(office, at("/api/staff/settings"));
        return yield* Schema.decodeUnknownEffect(SettingsForm)(yield* asked(() => response.json()));
      });
      const press = (name: string) => asked(() => page.getByRole("button", { name, exact: true }).click());
      // The sample has published some versions, and more as it grows.
      const before = yield* Effect.gen(function* () {
        const response = yield* answerTo(office, at("/api/staff/settings/versions"));
        const { entries } = yield* Schema.decodeUnknownEffect(
          Schema.toCodecJson(partOfList(SettingsVersion, VersionNumber)),
        )(yield* asked(() => response.json()));
        return Array.head(entries).pipe(Option.match({ onNone: () => 0, onSome: ({ number }) => number }));
      });
      // What a version is about stands in the list, and at the version itself.
      const seen = (text: string) => asked(() => page.getByText(text, { exact: true }).first().waitFor());

      yield* asked(() => page.goto(at("/admin/setup/services"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByLabel("Length of new passwords").fill("24"));
      yield* press("Save");
      // Three rules of the sample wait already.
      yield* seen("4 settings in the draft, not in use yet");
      assert.strictEqual((yield* now).panelPasswordLength, 20);

      // Who gets in is chosen by hand, and so the way there does not count it either.
      yield* asked(() => page.goto(at("/admin/setup"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: /^Publish/u }).click());
      yield* asked(() => page.getByRole("button", { name: "Publish 3 changes", exact: true }).waitFor());
      const box = (rule: string) => page.getByRole("checkbox", { name: `Select ${rule}` });
      assert.isFalse(yield* asked(() => box("Minimum length of passwords").isChecked()));
      yield* asked(() => box("Suspend unpaid services").click());
      yield* asked(() => page.getByLabel("Note").fill("Longer passwords"));
      const { promise: isTaken, resolve: come } = Promise.withResolvers<void>();
      const version = `**/api/staff/settings/versions/${before + 1}`;
      yield* asked(() => page.route(version, (route) => isTaken.then(() => route.continue()), { times: 1 }));
      yield* press("Publish 2 changes");
      yield* seen(`Version ${before + 1} published`);
      yield* asked(() => page.getByRole("link", { name: `Version\u00A0${before + 1}` }).waitFor());
      yield* seen("Longer passwords");
      const published = yield* now;
      assert.deepStrictEqual(
        [published.panelPasswordLength, published.suspendAfter, published.terminateAfter],
        [24, 3, 60],
      );

      // The press counts although what the version changed has not arrived on the page.
      yield* press("Undo");
      yield* seen(`Version ${before + 2} published`);
      come();
      const restored = yield* now;
      assert.deepStrictEqual([restored.panelPasswordLength, restored.terminateAfter], [20, null]);

      // An older version says what would be another before it holds again, and who hears of it.
      yield* asked(() => page.goto(at(`/admin/setup/versions?number=${before + 1}`), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Restore 2 settings" }).click());
      const inFront = page.getByRole("dialog", { name: "Restore 2 settings" });
      const row = inFront.getByRole("row", { name: "Length of new passwords" });
      assert.include(yield* asked(() => row.innerText()), "24");
      yield* asked(() => inFront.getByLabel("Note").fill("Longer once more"));
      yield* asked(() => inFront.getByRole("button", { name: "Restore 2 settings" }).click());
      yield* seen(`Version ${before + 3} published`);
      yield* asked(() => inFront.waitFor({ state: "detached" }));
      yield* seen("Longer once more");
      assert.strictEqual((yield* now).panelPasswordLength, 24);
      yield* press("Undo");
      yield* seen(`Version ${before + 4} published`);
      assert.strictEqual((yield* now).panelPasswordLength, 20);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("go into the draft by themselves, and leave there what a colleague wants at the same page", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const other = yield* opened(office);
      const problems = listenTo(page);
      const wanted = Effect.gen(function* () {
        const response = yield* answerTo(office, at("/api/staff/settings/draft"));
        const { rules } = yield* Schema.decodeUnknownEffect(Schema.toCodecJson(SettingsDraft))(
          yield* asked(() => response.json()),
        );
        return Struct.pick(rules, ["panelPasswordLength", "panelPasswordSigns"]);
      });
      const before = yield* wanted;
      for (const tab of [page, other])
        yield* asked(() => tab.goto(at("/admin/setup/services"), { waitUntil: "networkidle" }));

      yield* Effect.all([isKept(page), asked(() => page.getByLabel("Length of new passwords").fill("28"))], {
        concurrency: 2,
      });
      assert.deepStrictEqual(yield* wanted, { ...before, panelPasswordLength: 28 });
      // Nobody has told the other page of it, which wants something else.
      yield* Effect.all([isKept(other), asked(() => other.getByLabel("Special characters in new passwords").click())], {
        concurrency: 2,
      });
      const both = yield* wanted;
      assert.strictEqual(both.panelPasswordLength, 28);
      assert.isDefined(both.panelPasswordSigns);

      for (const rule of ["panelPasswordLength", "panelPasswordSigns"])
        yield* asked(() =>
          office.request.delete(at(`/api/staff/settings/draft/${rule}`), {
            headers: { "sec-fetch-site": "same-origin" },
          }),
        );
      assert.deepStrictEqual(yield* wanted, before);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("say in the draft which of them do not fit, and leave those there", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/admin/setup/draft"), { waitUntil: "networkidle" }));
      yield* asked(() =>
        office.request.put(at("/api/staff/settings/draft"), {
          headers: { "sec-fetch-site": "same-origin" },
          data: { terminateAfter: 2 },
        }),
      );
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      const box = page.getByRole("checkbox", { name: "Select Terminate unpaid services" });
      assert.isTrue(yield* asked(() => box.isDisabled()));
      // It says what does not fit what.
      const row = page.getByRole("row", { name: /Terminate unpaid services/ });
      yield* asked(() => row.getByText("Termination before the suspension", { exact: true }).waitFor());
      yield* asked(() => row.getByRole("link", { name: "Suspend unpaid services" }).waitFor());
      yield* asked(() => page.getByRole("link", { name: "Errors" }).click());
      yield* asked(() => page.getByRole("button", { name: "Undo: Terminate unpaid services" }).click());
      yield* asked(() => box.waitFor({ state: "detached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("open while some that wait do not fit others, and say there what is wrong", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      const headers = { "sec-fetch-site": "same-origin" };
      const draft = at("/api/staff/settings/draft");
      const waiting = Effect.gen(function* () {
        const response = yield* answerTo(office, draft);
        const { rules } = yield* Schema.decodeUnknownEffect(Schema.toCodecJson(SettingsDraft))(
          yield* asked(() => response.json()),
        );
        return Struct.pick(rules, ["panelPasswordLength", "terminateAfter"]);
      });
      yield* asked(() => office.request.put(draft, { headers, data: { terminateAfter: 2 } }));

      // A page about something else opens as ever, and what is changed there gets into the draft.
      yield* asked(() => page.goto(at("/admin/setup/services"), { waitUntil: "networkidle" }));
      yield* Effect.all([isKept(page), asked(() => page.getByLabel("Length of new passwords").fill("31"))], {
        concurrency: 2,
      });
      assert.deepStrictEqual(yield* waiting, { panelPasswordLength: 31, terminateAfter: 2 });

      yield* asked(() => page.goto(at("/admin/setup/flow"), { waitUntil: "networkidle" }));
      const days = page.getByRole("textbox", { name: "Terminate unpaid services" });
      const wrong = page.getByText("Termination before the suspension", { exact: true });
      assert.strictEqual(yield* asked(() => days.inputValue()), "2");
      yield* asked(() => wrong.waitFor());
      assert.strictEqual(yield* asked(() => days.getAttribute("aria-invalid")), "true");
      assert.deepStrictEqual(yield* obstacles(page), []);
      // Whoever looks for the rule reads the same beside it.
      yield* asked(() => page.goto(at("/admin/setup?find=terminate"), { waitUntil: "networkidle" }));
      yield* asked(() => wrong.waitFor());

      yield* asked(() => page.goto(at("/admin/setup/flow"), { waitUntil: "networkidle" }));
      yield* Effect.all([isKept(page), asked(() => days.fill("90"))], { concurrency: 2 });
      yield* asked(() => wrong.waitFor({ state: "detached" }));
      assert.deepStrictEqual(yield* waiting, { panelPasswordLength: 31, terminateAfter: 90 });

      for (const rule of ["panelPasswordLength", "terminateAfter"])
        yield* asked(() => office.request.delete(`${draft}/${rule}`, { headers }));
      assert.deepStrictEqual(yield* waiting, {});
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("can wait in the draft for a time, until somebody takes that back", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      yield* asked(() =>
        office.request.put(at("/api/staff/settings/draft"), {
          headers: { "sec-fetch-site": "same-origin" },
          data: { firstInvoiceDays: 44 },
        }),
      );
      yield* asked(() => page.goto(at("/admin/setup/draft"), { waitUntil: "networkidle" }));
      const all = page.getByRole("checkbox", { name: /^Select (all|none)$/ });
      // What others have left there is not to go with it.
      yield* asked(() => all.check());
      yield* asked(() => all.uncheck());
      yield* asked(() => page.getByRole("checkbox", { name: "Select Time to pay for an order" }).check());
      yield* asked(() => page.getByLabel(/^Publish at/).fill("2099-01-01T00:00"));
      yield* asked(() => page.getByRole("button", { name: "Schedule 1 change", exact: true }).click());
      const row = page.getByRole("row", { name: /Time to pay for an order/ });
      yield* asked(() => row.getByText(/^Scheduled: /).waitFor());
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      yield* asked(() => row.getByRole("button", { name: "Cancel schedule" }).click());
      yield* asked(() => row.getByText(/^Scheduled: /).waitFor({ state: "detached" }));
      yield* asked(() => row.getByRole("button", { name: "Undo: Time to pay for an order" }).click());
      yield* asked(() => row.waitFor({ state: "detached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("keep the field with the focus in sight in a low window, also while something waits in the draft", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const headers = { "sec-fetch-site": "same-origin" };
      yield* asked(() =>
        office.request.put(at("/api/staff/settings/draft"), { headers, data: { firstInvoiceDays: 45 } }),
      );
      yield* asked(() => page.goto(at("/admin/setup/company"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator(".draft-notice").waitFor());
      // A window of a laptop whose reader has everything four times as large.
      yield* asked(() => page.setViewportSize({ width: 320, height: 256 }));
      const fields = page.locator("main form :is(input:not([type=checkbox], [type=radio]), select, textarea)");
      yield* asked(() => fields.first().focus());
      const hidden = yield* Effect.forEach(Array.range(1, 12), () =>
        Effect.gen(function* () {
          yield* asked(() => page.keyboard.press("Tab"));
          yield* settled(page);
          return yield* asked(() =>
            page.locator(":focus").evaluate((field) => {
              const { bottom, height, left, top } = field.getBoundingClientRect();
              const isSeen = (y: number) => field.contains(document.elementFromPoint(left + 4, y));
              return height > 64 || (isSeen(top + 2) && isSeen(bottom - 2)) ? "" : field.outerHTML;
            }),
          );
        }),
      );
      assert.deepStrictEqual(Array.filter(hidden, String.isNonEmpty), []);
      yield* asked(() => office.request.delete(at("/api/staff/settings/draft/firstInvoiceDays"), { headers }));
    }).pipe(Effect.scoped),
  );

  it.effect("show how the pages would look, while colours are chosen and once they wait", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      yield* asked(() => page.setViewportSize(wide));
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/admin/setup/look"), { waitUntil: "networkidle" }));
      const colour = page.locator("[name=brandColor]");
      const corners = (shape: string) => page.getByRole("radio", { name: shape }).check();
      /**
       * The colour of the button for the search on the first page, and how round it is where no field joins it. Another
       * frame may come in the place of one at any moment, so the page around them is asked, which stays.
       */
      const becomes = (mode: "Dark" | "Light", look: string) =>
        asked(() =>
          page.waitForFunction(
            ([title, wanted]) => {
              const frame = document.querySelector<HTMLIFrameElement>(`iframe[title="${title}"]`);
              const button = frame?.contentDocument?.querySelector("main form button");
              if (button === null || button === undefined) return false;
              const { backgroundColor, borderEndEndRadius } = getComputedStyle(button);
              return `${backgroundColor} ${borderEndEndRadius}` === wanted;
            },
            [`Preview · Home · ${mode}`, look] as const,
          ),
        );
      yield* becomes("Light", "rgb(10, 10, 10) 0px");
      yield* becomes("Dark", "rgb(255, 255, 255) 0px");

      yield* asked(() => colour.fill("#0a6549"));
      yield* asked(() => corners("Slightly rounded"));
      yield* becomes("Light", "rgb(10, 101, 73) 5px");
      yield* asked(() => page.getByText("Published: #0a0a0a").waitFor());

      // What waits is there without the form as well, and nobody else sees it.
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => page.getByText("Saved as a draft, not in use yet", { exact: true }).first().waitFor());
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      yield* becomes("Light", "rgb(10, 101, 73) 5px");
      const { url } = yield* Installation;
      const stranger = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      yield* asked(() => stranger.goto(at("/"), { waitUntil: "networkidle" }));
      const theirs = stranger.getByRole("button", { name: "Search" }).first();
      assert.strictEqual(
        yield* asked(() => theirs.evaluate((shown) => getComputedStyle(shown).backgroundColor)),
        "rgb(10, 10, 10)",
      );

      yield* asked(() => page.getByRole("button", { name: "Undo", exact: true }).click());
      yield* asked(() => corners("Square"));
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* becomes("Light", "rgb(10, 10, 10) 0px");
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("have the files of the look in the draft, where the preview shows them", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      yield* asked(() => page.setViewportSize(wide));
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/admin/setup/look"), { waitUntil: "networkidle" }));
      const shown = (mode: "Dark" | "Light") =>
        page.frameLocator(`iframe[title="Preview · Home · ${mode}"]`).locator(".brand-logo").first();
      yield* asked(() => page.getByLabel("Logo · Choose file", { exact: true }).setInputFiles(teal));
      yield* asked(() => page.getByRole("link", { name: "teal.svg" }).waitFor());
      yield* asked(() => shown("Light").waitFor());
      yield* asked(() => shown("Dark").waitFor());
      // What is no picture says so beside its name, and leaves the others alone.
      const wrong = { name: "logo.png", mimeType: "image/png", buffer: Buffer.from("no picture") };
      yield* asked(() => page.getByLabel("Icon · Choose file", { exact: true }).setInputFiles(wrong));
      yield* asked(() => page.getByRole("alert").first().waitFor());

      const { url } = yield* Installation;
      const stranger = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      yield* asked(() => stranger.goto(at("/"), { waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => stranger.locator(".brand-logo").count()), 0);

      yield* asked(() => page.getByRole("button", { name: "Logo · Undo" }).click());
      yield* asked(() => page.getByRole("link", { name: "teal.svg" }).waitFor({ state: "detached" }));
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      assert.deepStrictEqual(yield* obstacles(page), []);
      // The browser reports what was turned down, and so does whoever listens to it.
      assert.lengthOf(problems, 2);
    }).pipe(Effect.scoped),
  );

  it.effect("wear a theme in the preview, and leave as a file that brings it back", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      yield* asked(() => page.setViewportSize(wide));
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/admin/setup/look"), { waitUntil: "networkidle" }));
      /** Waits until the first page is drawn on some grounds in the preview, and set in the typeface that goes with them. */
      const becomes = (grounds: string) =>
        asked(() =>
          page.waitForFunction((wanted) => {
            const inside = document.querySelector<HTMLIFrameElement>('iframe[title="Preview · Home · Light"]');
            const shown = inside?.contentDocument?.querySelector("main");
            if (shown === null || shown === undefined) return false;
            const drawnOn = getComputedStyle(shown).getPropertyValue("--base");
            return drawnOn === wanted && shown.ownerDocument.fonts.check("16px Own");
          }, grounds),
        );
      const paper = "light-dark(#f1ebdf,#120f0b)";
      const plain = `light-dark(${Colors.schemeOf(Colors.usual, false).base},${Colors.schemeOf(Colors.usual, true).base})`;
      const colour = page.locator("[name=brandColor]");
      const save = Effect.gen(function* () {
        yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
        yield* asked(() => page.getByText("Saved as a draft, not in use yet", { exact: true }).first().waitFor());
      });

      yield* becomes(plain);
      yield* asked(() => page.getByRole("radio", { name: "Paper" }).check());
      yield* becomes(paper);
      // It fills in what belongs to it, which can be another one afterwards.
      assert.strictEqual(yield* asked(() => colour.inputValue()), "#7a3e1d");
      yield* save;

      const [download] = yield* asked(() =>
        Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Export" }).click()]),
      );
      const file = yield* asked(() => download.path());
      const plainly = Effect.gen(function* () {
        yield* asked(() => page.getByRole("radio", { name: "No theme" }).check());
        yield* becomes(plain);
        assert.strictEqual(yield* asked(() => colour.inputValue()), "#0a0a0a");
        yield* save;
      });
      yield* plainly;

      yield* asked(() => page.getByLabel("As a file · Import", { exact: true }).setInputFiles(file));
      yield* becomes(paper);
      assert.strictEqual(yield* asked(() => colour.inputValue()), "#7a3e1d");

      const damaged = { name: "look.json", mimeType: "application/json", buffer: Buffer.from("{}") };
      yield* asked(() => page.getByLabel("As a file · Import", { exact: true }).setInputFiles(damaged));
      yield* asked(() => page.getByText("Not a look that wsctl exported, or damaged").first().waitFor());

      yield* plainly;
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      assert.deepStrictEqual(yield* obstacles(page), []);
      // The browser reports what was turned down, and so does whoever listens to it.
      assert.lengthOf(problems, 2);
    }).pipe(Effect.scoped),
  );

  it.effect("hold at once where somebody wants that, and what waits is told above the work", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      const days = page.getByRole("textbox", { name: "Time to pay for an order" });
      const link = page.locator("main").getByRole("link", { name: "Draft", exact: true });
      const held = Effect.gen(function* () {
        const response = yield* answerTo(office, at("/api/staff/settings"));
        return (yield* Schema.decodeUnknownEffect(SettingsForm)(yield* asked(() => response.json()))).firstInvoiceDays;
      });
      const before = yield* held;
      yield* asked(() => page.setViewportSize(wide));

      yield* asked(() => page.goto(at("/admin/setup/services"), { waitUntil: "networkidle" }));
      yield* asked(() => days.fill("33"));
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => page.getByText("Saved as a draft, not in use yet", { exact: true }).first().waitFor());
      yield* asked(() => page.goto(at("/admin"), { waitUntil: "networkidle" }));
      yield* asked(() => link.waitFor());
      yield* asked(() => link.click());
      yield* asked(() => page.waitForURL(at("/admin/setup/draft")));
      assert.strictEqual(yield* held, before);

      yield* asked(() => page.goto(at("/admin/setup/services"), { waitUntil: "networkidle" }));
      yield* asked(() => page.setViewportSize(narrow));
      yield* asked(() => days.fill("34"));
      assert.deepStrictEqual(yield* cutOff(page), []);
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.getByRole("button", { name: "Save and publish", exact: true }).click());
      yield* asked(() => page.getByText("Saved, in use now", { exact: true }).waitFor());
      assert.strictEqual(yield* held, 34);

      yield* asked(() => days.fill(`${before}`));
      // It is there once the page has what holds since a moment ago, from which this differs.
      const undo = page.getByRole("button", { name: "Undo", exact: true });
      yield* asked(() => undo.waitFor());
      const publish = page.getByRole("button", { name: "Save and publish", exact: true });
      const itself = page.getByText("Saved automatically", { exact: true });
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => itself.waitFor());
      yield* asked(() => publish.click());
      yield* asked(() => undo.waitFor({ state: "detached" }));
      yield* asked(() => itself.waitFor({ state: "detached" }));
      assert.strictEqual(yield* held, before);

      // The end of the page can be reached beside the message that it is saved.
      yield* asked(() => page.keyboard.press("End"));
      const toast = page.locator(".toasts .toast").filter({ hasText: "Saved, in use now" }).first();
      const boxes = yield* asked(() => Promise.all([publish.boundingBox(), toast.boundingBox()]));
      assert.isTrue(Array.every(boxes, Predicate.isNotNull));
      const [button, said] = boxes;
      assert.isAtMost((button?.y ?? 0) + (button?.height ?? 0), said?.y ?? 0);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("are reached with the keyboard without going through the list of all places", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/setup/company"), { waitUntil: "networkidle" }));
      const press = (key: string) => asked(() => page.keyboard.press(key));
      const name = page.locator('[name="companyName"]');
      const isThere = asked(() => name.evaluate((field) => field === document.activeElement));
      yield* press("Tab");
      yield* asked(() => page.locator(".skip:focus").waitFor());
      yield* press("Enter");
      // The first page has nothing before its first field but what its head holds.
      yield* Effect.andThen(press("Tab"), isThere).pipe(Effect.repeat({ until: (found) => found, times: 2 }));
      assert.isTrue(yield* isThere);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("have all plugins in a table, in which one is looked for by what it is", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const rows = page.locator("main table").first().locator("tbody tr");
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/plugins"), { waitUntil: "networkidle" }));
      // The names of the columns are there as long as it is not folded into one thing below the other.
      const version = page.getByRole("columnheader", { name: "Version", exact: true }).first();
      assert.isTrue(yield* asked(() => version.isVisible()));
      const all = yield* asked(() => rows.count());
      const kind = page.locator("main").getByRole("combobox", { name: "Type" });
      yield* asked(() => kind.selectOption({ label: "Registrar" }));
      yield* asked(() => page.waitForURL(/kind=registrar/u));
      yield* asked(() => rows.filter({ hasText: "Payment provider" }).first().waitFor({ state: "detached" }));
      const some = yield* asked(() => rows.count());
      assert.isTrue(some > 0 && some < all);

      yield* asked(() => rows.getByRole("link", { name: "Namecheap", exact: true }).click());
      const more = page.locator("#plugin");
      yield* asked(() => more.getByRole("link", { name: "Set up", exact: true }).click());
      yield* asked(() => page.waitForURL(/registrar/u));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("are found by their name, and changed there", () =>
    Effect.gen(function* () {
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      const seen = (text: string) => asked(() => page.getByText(text, { exact: true }).first().waitFor());
      const find = (text: string) =>
        asked(() => page.getByRole("searchbox", { name: "Search settings" }).first().fill(text));
      const row = (name: string) => page.getByRole("row").filter({ hasText: name });
      yield* asked(() => page.setViewportSize(wide));

      // From any page of the settings.
      yield* asked(() => page.goto(at("/admin/setup/company"), { waitUntil: "networkidle" }));
      yield* find("network status");
      yield* asked(() => page.getByRole("link", { name: "1 setting", exact: true }).click());
      yield* asked(() =>
        page.getByRole("combobox", { name: "Visibility of the network status" }).selectOption({ label: "Staff only" }),
      );
      // What was changed stays while something else is looked for.
      yield* find("unpaid orders");
      yield* asked(() => page.getByRole("textbox", { name: "Cancel unpaid orders" }).fill("21"));
      yield* asked(() => row("Cancel unpaid orders").getByRole("button", { name: "Undo" }).waitFor());
      yield* seen("2 changes");
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* seen("Saved as a draft, not in use yet");
      const response = yield* answerTo(office, at("/api/staff/settings/draft"));
      const { rules } = yield* Schema.decodeUnknownEffect(Schema.toCodecJson(SettingsDraft))(
        yield* asked(() => response.json()),
      );
      assert.deepStrictEqual([rules.networkReaders, rules.cancelOrdersAfter], ["nobody", 21]);

      yield* find("departments");
      yield* asked(() => page.locator("main").getByRole("link", { name: "Departments", exact: true }).waitFor());
      yield* find("service suspended");
      yield* asked(() => page.getByRole("link", { name: "Service suspended", exact: true }).waitFor());
      // Other systems have other words for it, and not everything that somebody looks for there is a setting.
      yield* find("currency");
      yield* asked(() => page.locator("main").getByRole("link", { name: "Currencies", exact: true }).first().waitFor());
      yield* find("timezone");
      yield* seen("1 setting");
      yield* find("backup");
      yield* asked(() => page.locator("main").getByText("Pages", { exact: true }).first().waitFor());
      yield* asked(() => page.locator("main").getByRole("link", { name: "Backups", exact: true }).waitFor());
      yield* find("nothing like this");
      yield* seen("Nothing found");
      yield* asked(() => page.locator("main").getByRole("link", { name: "Search everything", exact: true }).click());
      yield* asked(() => page.waitForURL(at("/admin/search?q=nothing+like+this")));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("say at the field what is wrong with it, all at once and not at the end of the form", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/setup/company"), { waitUntil: "networkidle" }));
      const code = page.locator('[name="companyAddress.postcode"]');
      const usual = yield* asked(() => code.inputValue());
      const wrong = page.getByText("Postal code not of the country of the address", { exact: true });
      const email = page.locator('[name="companyEmail"]');
      const written = yield* asked(() => email.inputValue());
      const save = asked(() => page.getByRole("button", { name: "Save", exact: true }).click());

      yield* asked(() => code.fill("24"));
      yield* asked(() => email.fill("nobody"));
      yield* save;
      yield* asked(() => wrong.waitFor());
      assert.strictEqual(yield* asked(() => code.getAttribute("aria-invalid")), "true");
      assert.strictEqual(yield* asked(() => email.getAttribute("aria-invalid")), "true");

      // The server is the one that refuses it, once nothing else is wrong.
      yield* asked(() => email.fill(written));
      yield* save;
      yield* asked(() => page.locator("[aria-invalid=true]:focus").waitFor());
      assert.strictEqual(yield* asked(() => wrong.count()), 1);
      assert.strictEqual(yield* asked(() => page.locator("main").getByRole("alert").count()), 1);
      yield* asked(() => code.fill(usual));
      yield* asked(() => wrong.waitFor({ state: "detached" }));
      assert.deepStrictEqual(
        Array.filter(problems, (problem) => !String.includes("409")(problem)),
        [],
      );
    }).pipe(Effect.scoped),
  );

  it.effect("say beside the country of the company that wsctl cannot be used there, before anybody saves it", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/setup/company"), { waitUntil: "networkidle" }));
      const country = page.locator('[name="companyAddress.country"]');
      const usual = yield* asked(() => country.inputValue());
      const closed = page.getByText("Companies in Spain cannot use wsctl");

      yield* asked(() => country.selectOption({ label: "Spain" }));
      yield* asked(() => closed.waitFor());
      assert.strictEqual(yield* asked(() => country.getAttribute("aria-invalid")), "true");
      yield* asked(() => page.locator('[name="companyAddress.postcode"]').fill("28013"));
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => page.locator("[aria-invalid=true]:focus").waitFor());
      assert.strictEqual(yield* asked(() => closed.count()), 1);
      yield* asked(() => country.selectOption(usual));
      yield* asked(() => closed.waitFor({ state: "detached" }));
      assert.deepStrictEqual(
        Array.filter(problems, (problem) => !String.includes("409")(problem)),
        [],
      );
    }).pipe(Effect.scoped),
  );

  it.effect("show around the expiry of a domain what happens when, each with its day and its mail", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/setup/domains"), { waitUntil: "networkidle" }));
      const line = page.getByRole("group", { name: "Domains", exact: true });
      const notices = page.getByLabel("Expiry notice", { exact: true });
      const enough = page.getByText("Notices as required by ICANN", { exact: true });
      const before = yield* asked(() => notices.count());
      yield* asked(() => enough.waitFor());

      // The line and what ICANN demands follow what is typed.
      yield* asked(() => page.getByRole("button", { name: "Add notice after expiry" }).click());
      yield* asked(() => notices.last().fill("12"));
      yield* asked(() => line.getByText("+12 days", { exact: true }).waitFor());
      yield* asked(() => page.getByRole("button", { name: "Remove expiry notice" }).first().click());
      yield* asked(() => page.getByText("Fewer notices than required by ICANN", { exact: true }).waitFor());
      assert.strictEqual(yield* asked(() => notices.count()), before);
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      assert.deepStrictEqual(yield* obstacles(page), []);

      yield* asked(() => page.getByRole("button", { name: "Undo", exact: true }).last().click());
      yield* asked(() => enough.waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("show on a line when an unpaid invoice is pursued, and what the draft would change of it", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/setup/flow"), { waitUntil: "networkidle" }));
      const on = (day: string) => page.getByRole("listitem").filter({ hasText: day });
      const notices = page.getByLabel("Overdue notice", { exact: true });
      const before = yield* asked(() => notices.count());

      // The line follows what is typed, before anything is saved.
      yield* asked(() => page.getByRole("button", { name: "Add overdue notice" }).click());
      yield* asked(() => notices.last().fill("21"));
      yield* asked(() => on("+21 days").getByText("Overdue notice").waitFor());
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => page.getByText("Saved as a draft, not in use yet", { exact: true }).waitFor());

      yield* asked(() => page.getByRole("link", { name: "Simulation" }).click());
      yield* asked(() => page.getByRole("link", { name: "By date" }).click());
      const rows = page.getByRole("row");
      const cells = (day: string) => asked(() => rows.filter({ hasText: day }).getByRole("cell").allInnerTexts());
      // The day has nothing yet by the rules that hold.
      assert.deepStrictEqual(yield* cells("+21 days"), ["+21 days", "", "Overdue notice"]);
      yield* asked(() => page.getByLabel("Outcome of charges").selectOption({ label: "Successful" }));
      yield* asked(() => rows.filter({ hasText: "+21 days" }).waitFor({ state: "detached" }));

      yield* asked(() => page.goto(at("/admin/setup/flow"), { waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => notices.count()), before + 1);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("number documents, and say before that a number would be given twice", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/numbers"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Debit note", exact: true }).click());
      const form = page.getByRole("dialog");
      yield* asked(() => form.getByLabel("Numbering").selectOption({ label: "Restarts every year" }));
      yield* asked(() => form.getByText("Used twice").first().waitFor());
      yield* asked(() => form.getByLabel("Format").fill("D-{NUMBER}-"));
      yield* asked(() => form.getByRole("button", { name: "{YEAR}" }).click());
      yield* asked(() => form.getByText("Used twice").first().waitFor({ state: "detached" }));
      yield* asked(() => form.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => page.getByRole("row").filter({ hasText: "D-{NUMBER}-{YEAR}" }).waitFor());

      // What has no numbers of its own counts with the invoices, and stands in the list all the same.
      const own = page.getByRole("switch", { name: "Separate numbers: Credit note" });
      yield* asked(() => own.click());
      yield* asked(() => page.getByText("Numbered with the invoices").waitFor());
      yield* asked(() => own.click());
      yield* asked(() => page.getByText("Numbered with the invoices").waitFor({ state: "detached" }));
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("offer the currencies that there are to be added, by their names", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/currencies?edit=new"), { waitUntil: "networkidle" }));
      const form = page.getByRole("dialog");
      yield* asked(() => form.getByLabel("Currency", { exact: true }).selectOption({ label: "Kuwaiti Dinar (KWD)" }));
      // The standard knows how many decimals it has.
      yield* asked(() => form.locator("[name=decimals]").waitFor());
      assert.strictEqual(yield* asked(() => form.locator("[name=decimals]").inputValue()), "3");
      yield* asked(() => form.locator("[name=rate]").fill("0.35"));
      yield* asked(() => form.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => page.getByRole("row").filter({ hasText: "Kuwaiti Dinar" }).waitFor());
      yield* asked(() => page.goto(at("/admin/currencies?edit=new"), { waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => form.locator("option[value=KWD]").count()), 0);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("show what another default currency converts, and ask for its code", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/currencies"), { waitUntil: "networkidle" }));
      const row = (name: string) => page.getByRole("row").filter({ hasText: name });
      yield* asked(() => row("USD").getByRole("link", { name: "Make default" }).click());
      const form = page.getByRole("dialog");
      yield* asked(() => form.getByRole("row", { name: /^Rate per hour/ }).waitFor());
      yield* asked(() => form.getByLabel("Type USD to confirm").fill("eur"));
      yield* asked(() => form.getByRole("button", { name: "Make default" }).click());
      yield* asked(() => form.getByText("Confirmation required").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.keyboard.press("Escape"));
      yield* asked(() => row("EUR").getByText("Default", { exact: true }).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("say who pays which tax for a product, by the country that is chosen", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/tax-rules"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("main").getByLabel("Country").selectOption({ label: "Germany" }));
      const row = (name: string) => page.getByRole("row").filter({ hasText: name });
      yield* asked(() => row("Germany, private person").getByText("VAT 19%").waitFor());
      yield* asked(() => row("Germany, company, number confirmed").getByText("Reverse charge").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("keep what a mail said, and put it beside the text of today, to be taken back in parts", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      const press = (name: string) => asked(() => page.getByRole("button", { name, exact: true }).click());
      const saved = asked(() => page.getByText("Saved", { exact: true }).waitFor());
      const add = page.getByRole("button", { name: "Text", exact: true });
      // Two are there already: the greeting, and where the money goes.
      const text = page.getByRole("textbox", { name: "Text", exact: true });

      // The way that leads there is the one of an invoice.
      yield* asked(() => page.goto(at("/admin/mail-templates"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Payment reminder" }).click());
      yield* asked(() => add.click());
      yield* asked(() => text.last().fill("We are closed on Sundays."));
      yield* press("Save");
      yield* saved;

      // One passage of two goes back to what comes with wsctl.
      yield* asked(() => page.getByRole("textbox", { name: "Title" }).fill("Good day"));
      yield* press("Save");
      yield* asked(() => page.getByRole("heading", { name: "Earlier versions" }).waitFor());
      yield* asked(() => page.getByRole("link", { name: "Compare with default text" }).click());
      const row = (passage: string) => page.getByRole("row").filter({ hasText: passage });
      yield* asked(() => row("Sundays").getByText("Removed").waitFor());
      // What was said about saving lies over the page for a while.
      yield* asked(() => page.reload({ waitUntil: "networkidle" }));
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => row("Sundays").getByRole("checkbox").check());
      yield* press("Save");
      yield* asked(() => page.waitForURL((url) => url.searchParams.get("form") === null));
      yield* asked(() => text.nth(2).waitFor({ state: "detached" }));
      assert.strictEqual(yield* asked(() => page.getByRole("textbox", { name: "Title" }).inputValue()), "Good day");

      // It is known by whom it was changed, and all of it can be taken back at once.
      yield* asked(() => page.goto(at("/admin/mail-templates?view=all&state=changed"), { waitUntil: "networkidle" }));
      yield* asked(() => row("Payment reminder").getByRole("checkbox").check());
      yield* press("Restore default text");
      const doubt = page.locator("dialog[open]");
      yield* asked(() => doubt.getByRole("button", { name: "Restore default text" }).click());
      yield* asked(() => row("Payment reminder").waitFor({ state: "detached" }));
      yield* asked(() => page.goto(at("/admin/mail-templates/InvoiceReminder"), { waitUntil: "networkidle" }));
      assert.strictEqual(yield* asked(() => page.getByRole("textbox", { name: "Title" }).inputValue()), "");
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("are as another role sees them, until one goes back", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      // It is a matter of one browser, so the others stay as they are.
      const context = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(context, url, "staff", staffEmail);
      const page = yield* opened(context);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      const menu = page.getByRole("navigation").first();
      yield* asked(() => page.goto(at("/admin/roles"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Support", exact: true }).last().click());
      yield* asked(() => page.getByRole("button", { name: "View as this role" }).click());
      yield* asked(() => page.getByText("Role Support, read-only").waitFor());
      yield* asked(() => menu.getByRole("link", { name: "Billing" }).waitFor({ state: "detached" }));
      yield* asked(() => menu.getByRole("link", { name: "Customers" }).click());
      yield* asked(() => page.locator("main table").first().waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));

      yield* asked(() => page.getByRole("button", { name: "Exit" }).click());
      yield* asked(() => menu.getByRole("link", { name: "Billing" }).waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("let a colleague in who has lost the second step, by the number that they say on the phone", () =>
    Effect.gen(function* () {
      const { url } = yield* Installation;
      const office = yield* Office;
      const page = yield* opened(office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      const come = (to: string) => asked(() => page.goto(at(to), { waitUntil: "networkidle" }));

      // She has a key on one computer.
      const laptop = yield* visitor(yield* browsers, { baseURL: url, locale: "en" });
      yield* signIn(laptop, url, "staff", colleagueEmail);
      const own = yield* opened(laptop);
      yield* keep(own, "Laptop");

      // Another one has none of it.
      const other = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      yield* asked(() => other.goto(at("/admin/login"), { waitUntil: "networkidle" }));
      yield* asked(() => other.locator("main [name=email]").fill(colleagueEmail));
      yield* asked(() => other.locator("main [name=password]").fill(password));
      yield* asked(() => other.locator("main form button[type=submit]").click());
      yield* asked(() => other.getByRole("link", { name: "Recover sign-in" }).click());
      yield* asked(() => other.getByRole("button", { name: "Request approval" }).click());
      const number = yield* asked(() => other.locator(".waiting-number").innerText());
      yield* asked(() => other.getByRole("rowheader", { name: "Ada" }).waitFor());
      yield* asked(() => other.getByText(`recover ${colleagueEmail}`).waitFor());
      assert.deepStrictEqual(yield* obstacles(other), []);

      // The bell leads there.
      yield* come("/admin/admins");
      yield* asked(() => page.getByRole("button", { name: "Notifications" }).click());
      yield* asked(() => page.getByRole("link", { name: "Approve sign-in of Grace Hopper" }).click());
      yield* asked(() => page.waitForURL(/\/recovery$/u));
      const main = page.locator("main");
      yield* asked(() => main.getByText("Waiting for approval").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => main.locator("label", { hasText: number }).click());
      yield* asked(() => main.getByRole("button", { name: "Approve", exact: true }).click());
      yield* asked(() => main.getByRole("status").filter({ hasText: "has to be set up again" }).waitFor());
      yield* asked(() => other.waitForURL(/\/admin$/u));

      // There is no other step any more, nor anybody who waits.
      yield* asked(() => main.getByText("Nobody waiting").waitFor({ state: "detached" }));
      yield* come("/admin/admins");
      const row = page.getByRole("row", { name: /Grace Hopper/u });
      const without = row.getByRole("cell", { name: "None", exact: true });
      yield* asked(() => without.waitFor());

      // The next one can be taken away while nobody waits.
      yield* keep(other, "Phone");
      yield* come("/admin/admins");
      yield* asked(() => row.getByRole("cell", { name: "Passkey", exact: true }).waitFor());
      yield* asked(() => row.getByRole("link", { name: "Grace Hopper" }).click());
      yield* asked(() => page.locator("main .head").getByRole("button", { name: "Grace Hopper" }).click());
      yield* asked(() => page.getByRole("link", { name: "Approve", exact: true }).click());
      yield* asked(() => main.getByText("Nobody waiting").waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(wide));
      const lesser = main.getByRole("button", { name: "Turn off two-step sign-in" });
      yield* asked(() => lesser.click());
      yield* asked(() => page.locator("dialog[open]").getByText("the password alone is enough").waitFor());
      yield* asked(() => page.locator("dialog[open] button", { hasText: "Turn off two-step sign-in" }).click());
      yield* asked(() => lesser.waitFor({ state: "detached" }));
      yield* come("/admin/admins");
      yield* asked(() => without.waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("keep out networks and mail domains, and say what is closed to an address", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      yield* asked(() => page.setViewportSize(wide));
      const problems = listenTo(page);
      const list = page.locator("section table").last();
      const form = page.locator("dialog[open]");
      const whom = form.getByLabel("Network or email domain");
      const save = asked(() => form.getByRole("button", { name: "Save" }).click());

      // One field takes both, letter by letter, and only a network has something closed to it.
      yield* asked(() => page.goto(at("/admin/block-list?edit=new"), { waitUntil: "networkidle" }));
      yield* asked(() => whom.pressSequentially("spam.example"));
      assert.strictEqual(yield* asked(() => form.getByRole("checkbox").count()), 0);
      yield* save;
      yield* asked(() => page.getByRole("link", { name: "spam.example" }).waitFor());

      yield* asked(() => page.getByRole("link", { name: "New rule" }).click());
      yield* asked(() => whom.pressSequentially("192.0.2.64/27"));
      yield* asked(() => form.getByText("192.0.2.64 to 192.0.2.95").waitFor());
      yield* asked(() => form.getByLabel("Staff sign-in").check());
      yield* save;
      yield* asked(() => page.getByRole("link", { name: "192.0.2.64/27" }).waitFor());

      yield* asked(() => page.getByRole("searchbox", { name: /IP address/ }).fill("192.0.2.70"));
      yield* asked(() => page.getByRole("button", { name: "Test", exact: true }).click());
      yield* asked(() => page.getByRole("columnheader", { name: "Result" }).waitFor());
      const results = page.locator("table").first().getByRole("row");
      assert.deepStrictEqual(
        yield* asked(() => results.filter({ hasText: "192.0.2.64/27" }).getByRole("rowheader").allInnerTexts()),
        ["Registration and orders", "Staff sign-in"],
      );

      // What is on the allow list is never closed to.
      yield* asked(() => page.getByRole("link", { name: "Allow network" }).first().click());
      assert.strictEqual(yield* asked(() => form.getByLabel("Address or network").inputValue()), "192.0.2.70");
      yield* asked(() => form.getByLabel("Name", { exact: true }).fill("Branch"));
      yield* save;
      yield* asked(() => list.getByText("Branch").waitFor());
      yield* asked(() => page.goto(at("/admin/block-list?address=192.0.2.70"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByText("On the allow list").waitFor());
      assert.strictEqual(yield* asked(() => results.filter({ hasText: "Blocked" }).count()), 0);

      // Several rules go at once.
      yield* asked(() => page.goto(at("/admin/block-list"), { waitUntil: "networkidle" }));
      const rules = page.getByRole("link", { name: /^(spam\.example|192\.0\.2\.64\/27)$/u });
      yield* thereAre(rules, 2);
      yield* asked(() => page.getByRole("checkbox", { name: "spam.example" }).check());
      yield* asked(() => page.getByRole("checkbox", { name: "192.0.2.64/27" }).check());
      const chosen = page.getByRole("group", { name: "Selection" });
      yield* asked(() => chosen.getByRole("button", { name: "Delete", exact: true }).click());
      const doubt = page.getByRole("alertdialog", { name: "Delete 2 rules" });
      yield* asked(() => doubt.getByRole("button", { name: "Delete", exact: true }).click());
      yield* asked(() => rules.first().waitFor({ state: "detached" }));
      assert.strictEqual(yield* asked(() => rules.count()), 0);

      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      assert.deepStrictEqual(problems, []);
    }),
  );

  it.effect("close the pages for visitors with the text that stands there, until somebody opens them", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const press = (name: string) => asked(() => page.getByRole("button", { name, exact: true }).click());
      yield* asked(() => page.goto(at("/admin/maintenance"), { waitUntil: "networkidle" }));
      yield* asked(() => page.locator("textarea").first().fill("Back at **nine**"));
      yield* asked(() => page.locator("aside strong", { hasText: "nine" }).waitFor());
      yield* press("Close now");
      yield* asked(() => page.locator("dialog[open]").getByRole("button", { name: "Close now" }).click());
      const open = page.getByRole("button", { name: "Open the pages" });
      yield* asked(() => open.waitFor());
      assert.deepStrictEqual(yield* obstacles(page), []);

      const { url } = yield* Installation;
      const outside = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      const answer = yield* asked(() => outside.goto(at("/store")));
      assert.strictEqual(answer?.status(), 503);
      yield* asked(() => outside.locator("strong", { hasText: "nine" }).waitFor());

      yield* asked(() => open.click());
      yield* asked(() => page.getByRole("button", { name: "Close now" }).waitFor());
      assert.strictEqual((yield* asked(() => outside.goto(at("/store"))))?.status(), 200);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("say what e-invoices lack, and show documents on paper before they wait", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const paper = page.locator("svg.print");
      const named = (name: RegExp) => asked(() => page.getByRole("img", { name }).waitFor());
      yield* asked(() => page.goto(at("/admin/setup/einvoicing"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Contact for invoices" }).click());
      yield* asked(() => page.getByLabel("Account holder").waitFor());

      yield* asked(() => page.goto(at("/admin/setup/documents"), { waitUntil: "networkidle" }));
      yield* named(/^Rechnung /);
      const before = yield* asked(() => paper.getAttribute("viewBox"));
      yield* asked(() => page.getByLabel("Paper", { exact: true }).selectOption("Letter"));
      yield* asked(() => page.locator('svg.print[viewBox="0 0 612 792"]').waitFor());
      assert.notStrictEqual(before, "0 0 612 792");
      yield* asked(() => page.getByRole("button", { name: "Quote", exact: true }).click());
      yield* named(/^Quote /);
      assert.deepStrictEqual(yield* obstacles(page), []);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("take several scripts of other makers, and show what visitors would be asked about them", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/setup/web"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: /^\d+ pages in the site map$/ }).waitFor());
      const asking = page.getByRole("complementary").filter({ hasText: "Consent window" });
      const add = asked(() => page.getByRole("button", { name: "Add script" }).click());
      const fill = (label: string, text: string) =>
        asked(() =>
          page
            .getByRole("textbox", { name: new RegExp(`^${label}`, "u") })
            .last()
            .fill(text),
        );
      yield* add;
      yield* fill("Name", "Live chat");
      yield* fill("Code", "window.chat = 1;");
      yield* fill("Hosts", "chat.example.net");
      yield* asked(() => asking.getByText("Live chat").waitFor());
      // Another one that is not complete yet does not hide the first.
      yield* add;
      yield* fill("Hosts", "heat.example.net");
      yield* asked(() => asking.getByText("chat.example.net").waitFor());
      yield* fill("Name", "Heat map");
      yield* fill("Code", "window.heat = 1;");
      yield* asked(() => asking.getByText("heat.example.net").waitFor());
      yield* asked(() => page.getByRole("checkbox", { name: "On", exact: true }).last().click());
      yield* asked(() => asking.getByText("heat.example.net").waitFor({ state: "detached" }));
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.getByRole("button", { name: "Undo", exact: true }).click());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("let a text be pressed where it stands, and said in other words beside it", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/setup/pages"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Edit text", exact: true }).click());
      yield* asked(() => page.getByText("No text selected", { exact: true }).waitFor());
      const shown = page.frameLocator('iframe[title="Preview · Home · Light"]');
      const buttons = shown.locator("main a, main button").filter({ hasText: /^(Order|Begin)\P{L}*$/u });
      yield* asked(() => buttons.first().waitFor());
      const box = yield* asked(() => buttons.first().boundingBox());
      yield* asked(() => page.mouse.click((box?.x ?? 0) + 5, (box?.y ?? 0) + 5));
      yield* asked(() => page.waitForURL(/text=pages\.store\.order/u));
      const field = page.locator(".page-parts").getByLabel(/^English/u);
      yield* asked(() => field.fill("Begin"));
      yield* asked(() => page.locator(".page-parts").getByRole("button", { name: "Save", exact: true }).click());
      // It waits in the draft, and the preview has it wherever it stands. Visitors read it once it is published.
      yield* asked(() => page.getByText("Saved as a draft, not in use yet", { exact: true }).waitFor());
      yield* asked(() => shown.locator("[data-marked]").filter({ hasText: "Begin" }).first().waitFor());
      const { url } = yield* Installation;
      const stranger = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      yield* asked(() => stranger.goto(at("/"), { waitUntil: "networkidle" }));
      yield* asked(() => stranger.locator("main").getByText("Order", { exact: true }).first().waitFor());
      assert.strictEqual(yield* asked(() => stranger.getByText("Begin", { exact: true }).count()), 0);

      yield* asked(() => page.locator(".toasts .toast").waitFor({ state: "detached" }));
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => field.fill(""));
      yield* asked(() => page.locator(".page-parts").getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => shown.locator("[data-marked]").filter({ hasText: "Order" }).first().waitFor());
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("of the pages are changed part by part beside a picture of them", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      yield* asked(() => page.setViewportSize(wide));
      const problems = listenTo(page);
      yield* asked(() => page.goto(at("/admin/setup/pages"), { waitUntil: "networkidle" }));
      const list = page.locator(".page-parts");
      const picture = page.locator(".preview-window");
      const shown = page.frameLocator('iframe[title="Preview · Home · Light"]');

      const framed = (part: string) =>
        asked(() =>
          shown
            .locator(`${partOf(part)}[data-marked]`)
            .first()
            .waitFor(),
        );

      const inOrder = (...parts: ReadonlyArray<string>) =>
        asked(() => shown.locator(Array.join(Array.map(parts, partOf), " ~ ")).waitFor({ state: "attached" }));
      yield* inOrder("domains", "products", "status", "news");

      // One is chosen in the list, or where it is seen.
      yield* asked(() => list.getByRole("link", { name: "News" }).click());
      yield* framed("news");
      const over = yield* asked(() =>
        picture.evaluate((around) => {
          const frame = around.querySelector("iframe");
          const products = frame?.contentDocument?.querySelector("[data-part=products]")?.getBoundingClientRect();
          return ((products?.top ?? 0) * (frame?.getBoundingClientRect().width ?? 0)) / (frame?.offsetWidth ?? 1);
        }),
      );
      yield* asked(() => picture.click({ position: { x: 60, y: over + 10 } }));
      yield* framed("products");
      yield* asked(() => page.waitForURL(/part=products/));

      // It is off in the picture, and nobody else sees that.
      yield* asked(() => list.getByRole("switch", { name: "Products" }).click());
      yield* asked(() => shown.locator(partOf("products")).waitFor({ state: "detached" }));
      // With the keyboard: lift it, up by one, put it down.
      yield* asked(() => list.getByRole("listitem").filter({ hasText: "News" }).getByRole("button").focus());
      yield* asked(() => page.keyboard.press("Space"));
      yield* asked(() => page.keyboard.press("ArrowUp"));
      yield* asked(() => page.keyboard.press("Space"));
      yield* inOrder("domains", "news", "status");
      const { url } = yield* Installation;
      const stranger = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      yield* asked(() => stranger.goto(at("/"), { waitUntil: "networkidle" }));
      yield* thereAre(stranger.locator("[data-part=products]"), 1);

      // What is written for one part is not lost for another.
      yield* asked(() => list.getByRole("link", { name: "Announcement" }).click());
      const text = page.getByRole("textbox", { name: "Text", exact: true });
      yield* asked(() => text.fill("Two months for free"));
      yield* asked(() => list.getByRole("link", { name: "Menu" }).click());
      const question = page.getByRole("alertdialog", { name: "Unsaved changes" });
      yield* asked(() => question.getByRole("button", { name: "Cancel" }).click());
      yield* asked(() => page.getByLabel("Last day").fill("2099-01-15"));
      yield* asked(() => page.getByRole("button", { name: "Save", exact: true }).click());
      yield* asked(() => list.getByText("Until 15 Jan 2099").waitFor());
      yield* asked(() => shown.getByText("Two months for free").waitFor());
      yield* framed("header");

      yield* asked(() => page.locator(".toast").first().waitFor({ state: "detached" }));
      assert.deepStrictEqual(yield* obstacles(page), []);
      yield* asked(() => page.setViewportSize(narrow));
      assert.deepStrictEqual(yield* cutOff(page), []);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "can be published right away where their link leads, also if somebody has to say for them who they are",
    () =>
      Effect.gen(function* () {
        const office = yield* Office;
        const page = yield* opened(office);
        const problems = listenTo(page);
        const headers = { "sec-fetch-site": "same-origin" };
        const draft = at("/api/staff/settings/draft");
        const wait = (path: string, data: object) =>
          Effect.map(
            asked(() => office.request.put(`${draft}${path}`, { headers, data })),
            (answer) => assert.isTrue(answer.ok()),
          );
        const publish = page.getByRole("button", { name: /^Publish \d+ changes?$/ });
        yield* asked(() => office.request.delete(draft, { headers }));
        yield* wait("/safeguards", { entryLinks: true });
        yield* asked(() => page.goto(at("/admin/setup/draft"), { waitUntil: "networkidle" }));
        yield* asked(() => page.getByText("Confirmation required").waitFor());
        assert.strictEqual(yield* asked(() => publish.innerText()), "Publish 1 change");

        // Beside something else it waits to be chosen, as that needs nobody to say who they are.
        yield* wait("", { firstInvoiceDays: 41 });
        yield* asked(() => page.reload({ waitUntil: "networkidle" }));
        const box = (name: string) => page.getByRole("checkbox", { name: `Select ${name}` });
        assert.isTrue(yield* asked(() => box("Time to pay for an order").isChecked()));
        assert.isFalse(yield* asked(() => box("Sign-in links for customers").isChecked()));
        assert.strictEqual(yield* asked(() => publish.innerText()), "Publish 1 change");
        yield* asked(() => office.request.delete(draft, { headers }));
        assert.deepStrictEqual(problems, []);
      }).pipe(Effect.scoped),
  );
});
