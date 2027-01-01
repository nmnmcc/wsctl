/** The website without the demo, which has a test of its own. To make it runs the examples in the comments. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Context, Effect, FileSystem, Layer, String } from "effect";
import type { Page } from "playwright-core";

import { homeIn } from "#demo/Texts";
import { OwnLanguage } from "#domain/Language";
import * as Links from "#website/Links";
import { site } from "#website/Project";
import * as Website from "#website/Website";

import { Host } from "./Host.ts";
import { asked, browsers, listenTo, obstacles, opened, visitor, wide } from "./person.ts";

/** The folder that the pages are written to. */
class Pages extends Context.Service<Pages, string>()("Pages") {}

const host = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* fs.makeTempDirectoryScoped();
    yield* Website.pages(root);
    return Layer.merge(Host.layer(root, "/wsctl"), Layer.succeed(Pages, root));
  }),
).pipe(Layer.provideMerge(NodeServices.layer));

/** The demo is made by its own test. */
const isMadeElsewhere = ({ link, page }: { readonly link: string; readonly page: string }) =>
  String.startsWith(`${site.pathname}demo/`)(new URL(link, new URL(page, site)).pathname);

/** The first page in every language, as large words are of another length in each, and one page of each other kind. */
const places = [
  ...Array.map(OwnLanguage.literals, homeIn),
  "docs/",
  "docs/billing/",
  "docs/performance/",
  "docs/api/reference/",
  "docs/api/reference/staff/staffQuotes/",
  "docs/modules/",
  "docs/modules/domain/Amount/",
  "404.html",
];

/** Whether a text has letters that no font of the site has to have, as every system in that part of the world has them. */
const isEastAsian = (text: string) => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);

/** The texts of a page that are drawn with a font of the machine, though the site brings one for their letters. */
const strangeLetters = Effect.fnUntraced(function* (page: Page) {
  const devtools = yield* asked(() => page.context().newCDPSession(page));
  yield* asked(() => devtools.send("DOM.enable"));
  yield* asked(() => devtools.send("CSS.enable"));
  const { root } = yield* asked(() => devtools.send("DOM.getDocument"));
  const { nodeIds } = yield* asked(() =>
    devtools.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "body :is(a, h1, h2, li, p, span)" }),
  );
  const found = yield* Effect.forEach(nodeIds, (nodeId) =>
    Effect.gen(function* () {
      const { fonts } = yield* asked(() => devtools.send("CSS.getPlatformFontsForNode", { nodeId }));
      const { node } = yield* asked(() => devtools.send("DOM.describeNode", { nodeId, depth: 1 }));
      // Only what it says itself, as what is in it is asked for as well.
      const text = Array.join(
        Array.map(node.children ?? [], ({ nodeValue }) => nodeValue),
        "",
      );
      const isDrawn = text === "" || isEastAsian(text) || Array.every(fonts, ({ isCustomFont }) => isCustomFont);
      return isDrawn ? [] : [text];
    }),
  );
  return Array.flatten(found);
});

/** The browser of the tests draws without hardware for it, for which the scene leaves its place to the pictures. */
const hideWhoDraws = `
  const { getExtension } = WebGL2RenderingContext.prototype;
  WebGL2RenderingContext.prototype.getExtension = function (name) {
    return name === "WEBGL_debug_renderer_info" ? null : getExtension.call(this, name);
  };
`;

/**
 * The scene gives up on a slow machine, which the one that tests may be. Here it is told of thirty pictures a second,
 * and `twoPicturesLater` waits until it has had its turn once more.
 */
const steadyClock = `
  const draw = window.requestAnimationFrame.bind(window);
  let at = 0;
  let last;
  window.requestAnimationFrame = (callback) =>
    draw((now) => {
      if (now !== last) at += 1000 / 30;
      last = now;
      callback(at);
    });
  window.twoPicturesLater = () => new Promise((done) => draw(() => draw(done)));
`;

layer(host, { timeout: "3 minutes", excludeTestServices: true })("The website", (it) => {
  it.effect("can be read by everyone, on every screen, in light and in darkness", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const browser = yield* browsers;
      const found = yield* Effect.forEach(places, (place, index) =>
        Effect.gen(function* () {
          const colorScheme = index % 2 === 0 ? "light" : "dark";
          const page = yield* opened(yield* visitor(browser, { viewport: wide, colorScheme }));
          const problems = listenTo(page);
          yield* asked(() => page.goto(`${url}/${place}`, { waitUntil: "networkidle" }));
          return [...problems, ...(yield* obstacles(page))];
        }).pipe(Effect.scoped, Effect.map(Array.map((problem) => `${place}: ${problem}`))),
      );
      assert.deepStrictEqual(Array.flatten(found), []);
    }),
  );

  it.effect("has every letter of its first page, in all languages", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { viewport: wide }));
      const found = yield* Effect.forEach(OwnLanguage.literals, (language) =>
        Effect.gen(function* () {
          yield* asked(() => page.goto(`${url}/${homeIn(language)}`, { waitUntil: "networkidle" }));
          return yield* strangeLetters(page);
        }),
      );
      assert.deepStrictEqual(Array.flatten(found), []);
    }),
  );

  it.effect("tells everything without a scene, with a picture for each screen", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { viewport: wide, javaScriptEnabled: false }));
      yield* asked(() => page.goto(`${url}/`));
      yield* Effect.forEach(["WebSystem Control 268", "Stripe", "Rehearsal", "10,000"], (text) =>
        asked(() => page.locator("main").getByText(text).first().waitFor()),
      );
      const pictures = yield* asked(() => page.locator("main img").all());
      yield* Effect.forEach(pictures, (picture) =>
        Effect.gen(function* () {
          yield* asked(() => picture.scrollIntoViewIfNeeded());
          yield* asked(() => picture.evaluate((image: HTMLImageElement) => image.decode()));
        }),
      );
      assert.strictEqual(pictures.length, 8);
    }),
  );

  it.effect("draws its scene, which moves for whoever does not mind, and is whole again when it cannot", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const browser = yield* browsers;
      const live = (reducedMotion: "no-preference" | "reduce") =>
        Effect.gen(function* () {
          const page = yield* opened(yield* visitor(browser, { viewport: { width: 320, height: 640 }, reducedMotion }));
          const problems = listenTo(page);
          yield* asked(() => page.addInitScript(hideWhoDraws));
          yield* asked(() => page.addInitScript(steadyClock));
          yield* asked(() => page.goto(`${url}/`));
          yield* asked(() => page.locator("html[data-ground]").waitFor());
          const first = yield* asked(() => page.screenshot());
          yield* asked(() => page.evaluate("twoPicturesLater()"));
          const second = yield* asked(() => page.screenshot());
          return { page, problems, moves: !first.equals(second) };
        });
      assert.isTrue((yield* live("no-preference")).moves);

      const { moves, page, problems } = yield* live("reduce");
      assert.isFalse(moves);
      yield* asked(() =>
        page.evaluate(() => scrollTo(0, (document.querySelector<HTMLElement>(".connections")?.offsetTop ?? 0) + 400)),
      );
      yield* asked(() => page.locator("html[data-ground='pale']").waitFor());
      yield* asked(() => page.locator("[data-mark='connection'][style*='matrix']").first().waitFor());

      yield* asked(() =>
        page.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
          canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
        }),
      );
      yield* asked(() => page.locator("canvas").waitFor({ state: "detached" }));
      assert.deepStrictEqual([...problems, ...(yield* obstacles(page))], []);
    }),
  );

  it.effect("leads somewhere with every link", () =>
    Effect.gen(function* () {
      const dead = yield* Links.check(yield* Pages).pipe(
        Effect.as(Array.empty<Links.DeadLinks["links"][number]>()),
        Effect.catchTag("DeadLinks", ({ links }) => Effect.succeed(links)),
      );
      assert.deepStrictEqual(
        Array.filter(dead, (link) => !isMadeElsewhere(link)),
        [],
      );
    }),
  );

  it.effect("finds the call or the part of a guide that somebody means, whatever they call it", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { viewport: wide }));
      yield* asked(() => page.goto(`${url}/docs/api/`));
      yield* asked(() => page.getByRole("button", { name: /Search/u }).click());
      const first = Effect.fnUntraced(function* (words: string, title: RegExp) {
        yield* asked(() => page.getByRole("searchbox").fill(words));
        yield* asked(() => page.getByRole("dialog").getByRole("link").first().getByText(title).waitFor());
      });
      yield* first("create order", /^Place order · /u);
      yield* first("create customer", /^Add customer · Customers \(Staff\)$/u);
      // Below it stands what it does, and not what else it could be called.
      yield* asked(() =>
        page
          .getByRole("dialog")
          .getByText(/^Makes a customer/u)
          .waitFor(),
      );
      yield* first("list invoices", /^Invoices? · /u);
      yield* first("rate limit", /^Rate limits · API$/u);
      yield* first("pagination", /^Lists and pagination · API$/u);
      yield* first("webhook", /^Webhooks · Notifications$/u);
      yield* first("invoice paid", /^InvoicePaid · Events$/u);
      // What only wsctl itself has to do with is found from its own pages.
      yield* asked(() => page.goto(`${url}/docs/modules/server/Limits/`));
      yield* asked(() => page.getByRole("button", { name: /Search the source/u }).click());
      yield* asked(() => page.getByRole("searchbox").fill("rate limit"));
      yield* asked(() =>
        page
          .getByRole("dialog")
          .getByRole("link", { name: /server\/Limits/u })
          .first()
          .waitFor(),
      );
    }),
  );

  it.effect("keeps names in code whole, and what is in its bar and beside the text in sight", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const browser = yield* browsers;
      const phone = yield* opened(yield* visitor(browser, { viewport: { width: 390, height: 800 } }));
      yield* asked(() => phone.goto(`${url}/docs/configuration/`));
      const names = yield* asked(() => phone.locator("p > code.short").all());
      const lines = yield* Effect.forEach(names, (name) =>
        asked(() => name.evaluate((code) => code.getClientRects().length)),
      );
      assert.isNotEmpty(lines);
      assert.deepStrictEqual(Array.dedupe(lines), [1]);
      const endOf = (selector: string) => asked(() => phone.locator(selector).boundingBox());
      const [brand, search] = [yield* endOf(".top-brand"), yield* endOf(".search-place")];
      assert.isAtLeast((search?.x ?? 0) - ((brand?.x ?? 0) + (brand?.width ?? 0)), 8);

      const desk = yield* opened(yield* visitor(browser, { viewport: wide }));
      yield* asked(() => desk.goto(`${url}/docs/billing/`));
      const contents = desk.getByRole("navigation", { name: "On this page" });
      const heading = contents.getByRole("heading");
      const isShown = Effect.map(
        Effect.all([asked(() => contents.boundingBox()), asked(() => heading.boundingBox())]),
        ([list, title]) => (title?.y ?? 0) >= (list?.y ?? 0),
      );
      assert.isTrue(yield* isShown);
      yield* asked(() => desk.goto(`${url}/docs/billing/#correcting-an-invoice`));
      yield* asked(() => contents.getByRole("link", { name: "Correcting an invoice" }).click({ trial: true }));
    }),
  );

  it.effect("finds what someone looks for", () =>
    Effect.gen(function* () {
      const { url } = yield* Host;
      const page = yield* opened(yield* visitor(yield* browsers, { viewport: wide }));
      // Below others, as the search has to find its own files from everywhere.
      yield* asked(() => page.goto(`${url}/docs/api/reference/`));
      yield* asked(() => page.getByRole("button", { name: /Search/u }).click());
      yield* asked(() => page.getByRole("searchbox").fill("late fee"));
      yield* asked(() => page.getByRole("dialog").getByRole("link", { name: "Late fee · Billing" }).first().click());
      yield* asked(() => page.waitForURL(/\/wsctl\/docs\/billing\//u));
      assert.strictEqual(yield* asked(() => page.getByRole("heading", { level: 1 }).textContent()), "Billing");
    }),
  );
});
