/** How staff write the help: an article from its draft to its translations, and the sections that it stands in. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import { Installation } from "./installation.ts";
import { asked, browsers, entryIn, listenTo, opened, visitor, wide } from "./person.ts";
import { at, looks, Office, services } from "./walk.ts";

layer(services, { timeout: "2 minutes", excludeTestServices: true })("The help", (it) => {
  it.effect("is a draft until it is published, and says which paragraphs of a translation are outdated", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const looksRight = looks(page, problems);
      const main = page.getByRole("main");
      const press = (name: string) => asked(() => main.getByRole("button", { name, exact: true }).first().click());
      const fill = (label: string, text: string) =>
        asked(() => main.getByRole("textbox", { name: label, exact: true }).first().fill(text));
      const figure = (text: string) => asked(() => main.locator(".figures").getByText(text, { exact: true }).waitFor());
      yield* asked(() => page.setViewportSize(wide));

      yield* asked(() => page.goto(at("/admin/articles/new"), { waitUntil: "networkidle" }));
      yield* looksRight;
      yield* asked(() => main.getByLabel("Category").selectOption({ label: "Mail" }));
      yield* fill("Title", "How to print a mail");
      yield* fill("Text", "Open the mail.\n\nPress **Print**.");
      yield* press("Save");
      yield* asked(() => page.waitForURL(/articles\/[0-9a-f-]{36}$/u));
      yield* asked(() => main.getByText("Draft", { exact: true }).waitFor());
      const address = page.url();
      yield* asked(() => main.getByRole("textbox", { name: "Page address" }).waitFor());
      assert.strictEqual(
        yield* asked(() => main.getByRole("textbox", { name: "Page address" }).inputValue()),
        "how-to-print-a-mail",
      );

      // Nobody reads it yet, so its translation needs no publishing either.
      yield* asked(() => page.goto(`${address}?language=de`, { waitUntil: "networkidle" }));
      yield* figure("0 of 2");
      yield* fill("Title", "Eine Mail drucken");
      yield* fill("Paragraph: 1", "Öffnen Sie die Mail.");
      yield* press("Save");
      yield* figure("1 of 2");
      // It saves itself once nobody types any more.
      yield* fill("Paragraph: 2", "Drücken Sie **Drucken**.");
      yield* figure("2 of 2");
      yield* looksRight;
      yield* press("Publish");
      yield* asked(() => main.getByText("Published", { exact: true }).first().waitFor());

      // From now on what is written waits until it is published.
      yield* asked(() => page.goto(address, { waitUntil: "networkidle" }));
      yield* fill("Text", "Open the mail.\n\nPress **Print** at the top.");
      yield* press("Save");
      yield* asked(() => main.getByText("Unpublished", { exact: true }).waitFor());
      yield* looksRight;
      const { url } = yield* Installation;
      const guest = yield* opened(yield* visitor(yield* browsers, { baseURL: url, locale: "en" }));
      const problemsOfGuest = listenTo(guest);
      const read = asked(() => guest.goto(at("/help/how-to-print-a-mail"), { waitUntil: "networkidle" })).pipe(
        Effect.andThen(asked(() => guest.getByText("Open the mail.").waitFor())),
        Effect.andThen(asked(() => guest.getByRole("main").innerText())),
      );
      assert.notInclude(yield* read, "at the top");
      yield* press("Publish");
      yield* asked(() => main.getByText("Unpublished", { exact: true }).waitFor({ state: "detached" }));
      assert.include(yield* read, "at the top");
      assert.deepStrictEqual(problemsOfGuest, []);

      // The translation lacks that, until somebody says that it fits or changes it.
      yield* asked(() => page.goto(at("/admin/articles?state=outdated"), { waitUntil: "networkidle" }));
      yield* looksRight;
      yield* asked(() => main.getByRole("link", { name: "How to print a mail" }).click());
      yield* asked(() =>
        main
          .getByRole("link", { name: /^Deutsch/u })
          .first()
          .click(),
      );
      yield* figure("1 of 2");
      yield* looksRight;
      yield* press("Mark as up to date");
      yield* press("Undo");
      yield* asked(() => main.getByRole("button", { name: "Mark as up to date" }).waitFor());
      yield* fill("Paragraph: 2", "Drücken Sie oben **Drucken**.");
      yield* press("Save");
      yield* figure("2 of 2");
      yield* press("Publish");
      yield* asked(() => main.getByText("Unpublished", { exact: true }).waitFor({ state: "detached" }));
      yield* figure("Up to date");
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("has sections that are put in order beside the articles, and give away what is in them when they go", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const looksRight = looks(page, problems);
      const main = page.getByRole("main");
      const front = page.locator("dialog[open]");
      const shelf = main.locator(".rubrics");
      const names = asked(() => shelf.locator(".sorting > li").allInnerTexts());
      const closed = asked(() => front.waitFor({ state: "detached" }));
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/articles"), { waitUntil: "networkidle" }));

      yield* asked(() => main.getByRole("link", { name: "New category" }).click());
      yield* asked(() => front.getByRole("textbox", { name: "Name" }).first().fill("For staff"));
      yield* asked(() => front.getByLabel("Staff only").check());
      yield* looksRight;
      yield* asked(() => front.getByRole("button", { name: "Save" }).click());
      yield* closed;
      // It comes after those that are there.
      yield* asked(() => shelf.locator(".sorting > li").last().getByText("For staff", { exact: true }).waitFor());
      const before = yield* names;

      // Moving it is done with the keyboard as well.
      const grip = shelf.locator(".sorting > li").last().getByRole("button").first();
      yield* asked(() => grip.focus());
      for (const key of ["Space", "ArrowUp", "ArrowUp", "ArrowUp", "Space"])
        yield* asked(() => page.keyboard.press(key));
      yield* asked(() => shelf.locator(".sorting > li").first().getByText("For staff", { exact: true }).waitFor());

      // Whoever deletes one with something in it says where that goes, and sees for whom that changes something.
      yield* asked(() => main.getByRole("link", { name: "Edit category: Mail", exact: true }).click());
      yield* asked(() => front.getByRole("link", { name: "Delete" }).click());
      yield* asked(() => front.getByLabel("Move contents to").waitFor());
      yield* asked(() => front.getByRole("button", { name: "Delete" }).click());
      yield* asked(() => front.getByText("Required").waitFor());
      yield* asked(() => front.getByLabel("Move contents to").selectOption({ label: "For staff" }));
      yield* asked(() => front.getByText("Effects").waitFor());
      yield* looksRight;
      yield* asked(() => front.getByRole("button", { name: "Delete" }).click());
      yield* closed;
      yield* asked(() =>
        main.getByRole("link", { name: "Edit category: Mail", exact: true }).waitFor({ state: "detached" }),
      );
      assert.lengthOf(yield* names, before.length - 1);
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("says that nothing fits a search, and offers no first article to whoever looks for one", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const nothing = page.getByRole("main").locator(".empty");
      for (const list of ["articles", "announcements", "downloads", "pictures"]) {
        yield* asked(() => page.goto(at(`/admin/${list}?search=zebra`), { waitUntil: "networkidle" }));
        assert.strictEqual(yield* asked(() => nothing.innerText()), "Nothing found", list);
      }
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );

  it.effect("begins with the answer in a ticket, and stays linked to it", () =>
    Effect.gen(function* () {
      const page = yield* opened(yield* Office);
      const problems = listenTo(page);
      const looksRight = looks(page, problems);
      const main = page.getByRole("main");
      const field = (label: string) => main.getByRole("textbox", { name: label, exact: true }).first();
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => page.goto(at("/admin/tickets?as=table&search=Umlaute"), { waitUntil: "networkidle" }));
      yield* asked(() => page.getByRole("link", { name: "Umlaute im Domainnamen" }).first().click());
      yield* asked(() => page.waitForURL(/tickets\/[0-9a-f-]{36}/u));
      const address = page.url();
      const related = page
        .locator("section", { has: page.getByRole("heading", { name: "Related", exact: true }) })
        .last();
      yield* asked(() => related.getByRole("button", { name: "Add", exact: true }).click());
      yield* asked(() => entryIn(page, "New help article").click());
      yield* asked(() => main.getByText(/^Text from ticket /u).waitFor());
      yield* looksRight;
      assert.strictEqual(yield* asked(() => field("Title").inputValue()), "Umlaute im Domainnamen");
      // It is what the customer was told, and neither the note of a colleague after it nor the thanks for it.
      assert.match(yield* asked(() => field("Text").inputValue()), /^Ja, gern: /u);
      yield* asked(() => main.getByLabel("Category").selectOption({ index: 1 }));
      yield* asked(() => main.getByRole("button", { name: "Save", exact: true }).first().click());
      yield* asked(() => page.waitForURL(/articles\/[0-9a-f-]{36}$/u));
      const row = main.getByRole("row", { name: /Lena Schmidt/u });
      yield* asked(() => row.waitFor());
      yield* looksRight;
      yield* asked(() => page.setViewportSize(wide));
      yield* asked(() => row.getByRole("link").click());
      yield* asked(() => page.waitForURL(address));
      yield* asked(() => related.getByRole("link", { name: "Umlaute im Domainnamen" }).waitFor());
      yield* asked(() => page.goBack());
      yield* asked(() => row.getByRole("button", { name: "Unlink" }).click());
      yield* asked(() => row.waitFor({ state: "detached" }));
      assert.deepStrictEqual(problems, []);
    }).pipe(Effect.scoped),
  );
});
