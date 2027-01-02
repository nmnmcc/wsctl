/** What our look at a page makes of one that changes while it looks. */
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Effect listens on a server of Node's.
import { createServer } from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it, layer } from "@effect/vitest";
import { Array, Effect, Layer, Logger, String } from "effect";
import { HttpRouter, HttpServer, HttpServerResponse } from "effect/http";

import { asked, brokenWords, browsers, cutOff, lost, obstacles, opened, visitor, wide } from "./person.ts";

/** A page with a notice that begins to leave once Axe is there to look, and is gone after a while. */
const leaving = `<!doctype html>
<html lang="en">
  <title>Mailboxes</title>
  <style>
    @keyframes leave { from, to { opacity: 0.4; } }
    .leaving { animation: leave 1.5s; }
  </style>
  <main>
    <h1>Mailboxes</h1>
    <p>The mailbox is there now.</p>
  </main>
  <script>
    const notice = document.querySelector("p");
    notice.addEventListener("animationend", () => notice.remove());
    let known;
    Object.defineProperty(window, "axe", {
      get: () => known,
      set: (axe) => {
        known = axe;
        notice.classList.add("leaving");
      },
    });
  </script>
</html>`;

/** A page whose only button lies under something. */
const under = (above: string) => `<!doctype html>
<html lang="en">
  <title>Backups</title>
  <main>
    <h1>Backups</h1>
    <button type="button" style="position: fixed; inset: auto 0 0 auto; padding: 1rem">Download</button>
    <div class="${above}" style="position: fixed; inset: auto 0 0 auto; padding: 2rem; background: white">Saved</div>
  </main>
</html>`;

/** A page with a chart, which has such attributes, as has what is around it. */
const charted = (attributes: string, around = "") => `<!doctype html>
<html lang="en">
  <title>Sales</title>
  <main>
    <h1>Sales</h1>
    <div${around}><figure${attributes}><figcaption>Orders</figcaption><p>12</p></figure></div>
  </main>
</html>`;

describe("What keeps people from using a page", () => {
  it.live("is what lies over a button, unless it is a message that goes by itself", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const page = yield* opened(yield* visitor(yield* browsers, { viewport: wide }));
        yield* asked(() => page.setContent(under("banner")));
        const [found = "", ...others] = yield* obstacles(page);
        assert.match(found, /^lies below something else: .*Download/u);
        assert.deepStrictEqual(others, []);
        yield* asked(() => page.setContent(under("toasts")));
        assert.deepStrictEqual(yield* obstacles(page), []);
      }),
    ),
  );

  it.live("is a chart that a list of all charts has no name for", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const page = yield* opened(yield* visitor(yield* browsers, { viewport: wide }));
        yield* asked(() => page.setContent(charted("")));
        const [found = "", ...others] = yield* obstacles(page);
        assert.match(found, /^has no name: .*Orders/u);
        assert.deepStrictEqual(others, []);
        yield* asked(() => page.setContent(charted(' aria-label="Orders"')));
        assert.deepStrictEqual(yield* obstacles(page), []);
        // A picture is heard as one, whatever it is made of.
        yield* asked(() => page.setContent(charted("", ' role="img" aria-label="Sales of a year"')));
        assert.deepStrictEqual(yield* obstacles(page), []);
      }),
    ),
  );

  it.live("is not what is half gone while it is looked for", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const page = yield* opened(yield* visitor(yield* browsers, { viewport: wide }));
        yield* asked(() => page.setContent(leaving));
        assert.deepStrictEqual(yield* obstacles(page), []);
      }),
    ),
  );
});

/** Two lists that are wider than a phone, of which the first is gone once somebody makes its place narrower. */
const ending = `<!doctype html>
<html lang="en">
  <title>Backups</title>
  <main>
    <div class="scroll"><table class="list"><tr><td>Under way</td></tr></table></div>
    <div class="scroll"><table class="list" style="width: 50rem"><tr><td>Done</td></tr></table></div>
  </main>
  <script>
    const place = document.querySelector(".scroll");
    new MutationObserver(() => place.replaceChildren("No backups")).observe(place, { attributeFilter: ["style"] });
  </script>
</html>`;

describe("What does not fit between a phone and a large screen", () => {
  it.live("is a list that is still there", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const page = yield* opened(yield* visitor(yield* browsers, { viewport: wide }));
        yield* asked(() => page.setContent(ending));
        const found = yield* cutOff(page);
        assert.isNotEmpty(Array.filter(found, String.startsWith("a list does not fit")));
        assert.isEmpty(Array.filter(found, String.includes("No backups")));
      }),
    ),
  );
});

/** A narrow list with an address in it. */
const listing = (address: string) =>
  `<table class="list"><tr><td style="display: block; width: 6rem; overflow-wrap: anywhere">${address}</td></tr></table>`;

describe("What goes on in another line", () => {
  it.live("is an address where one of its parts ends, and not within them", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const page = yield* opened(yield* visitor(yield* browsers, { viewport: wide }));
        yield* asked(() => page.setContent(listing("office@example.com")));
        assert.deepStrictEqual(yield* brokenWords(page), ["office@example.com"]);
        yield* asked(() => page.setContent(listing("office@<wbr>example.<wbr>com")));
        assert.deepStrictEqual(yield* brokenWords(page), []);
      }),
    ),
  );

  it.live("is no day in Chinese, no number of a paper, no number without its unit, and no part of an amount", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const page = yield* opened(yield* visitor(yield* browsers, { viewport: wide }));
        const days = "2026年12月30日至2027年1月29日";
        yield* asked(() => page.setContent(listing(days)));
        assert.isNotEmpty(yield* brokenWords(page));
        yield* asked(() => page.setContent(listing("10 GB")));
        assert.deepStrictEqual(yield* brokenWords(page), []);
        yield* asked(() => page.setContent(listing("Backup, 10 GB")));
        assert.deepStrictEqual(yield* brokenWords(page), ["10 GB"]);
        yield* asked(() => page.setContent(listing("Backup, 10&nbsp;GB")));
        assert.deepStrictEqual(yield* brokenWords(page), []);
        for (const amount of ["US$\u00a013.120,20", "￥1,234,567", "1.234.567,89\u00a0€", "CHF\u00a01’234’567.89"]) {
          yield* asked(() => page.setContent(listing(`<b style="font-size: 2rem">${amount}</b>`)));
          assert.include(yield* brokenWords(page), amount);
          yield* asked(() => page.setContent(listing(`<span style="white-space: nowrap">${amount}</span>`)));
          assert.deepStrictEqual(yield* brokenWords(page), []);
        }
      }),
    ),
  );
});

/** A grey bar with a mark that begins so far from its upper edge. In forced colours both are dark. */
const marked = (from: string) => `<!doctype html>
<style>
  i { display: block; position: relative; width: 2rem; height: 2rem; background: lightgrey; }
  i::after { content: ""; position: absolute; inset: ${from} 0 auto; height: 4px; background: black; }
  @media (forced-colors: active) {
    i, i::after { forced-color-adjust: none; }
    i { background: GrayText; }
    i::after { background: CanvasText; }
  }
</style>
<i></i>`;

describe("What is lost in forced colours", () => {
  it.live("is a mark on a bar that is as dark, and not one that lies on the page below it", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const page = yield* opened(yield* visitor(yield* browsers, { viewport: wide }));
        yield* asked(() => page.setContent(marked("1rem")));
        assert.deepStrictEqual(yield* lost(page), ["is not seen in forced colours: ::after<i></i>"]);
        yield* asked(() => page.setContent(marked("2.5rem")));
        assert.deepStrictEqual(yield* lost(page), []);
      }),
    ),
  );
});

/**
 * A page that asks for something, and no longer wants to know by the time that the answer is there. As the client of our
 * pages does, it gives the answer up once it is garbage.
 */
const asking = `<!doctype html><title>Departments</title><script>
const unread = new FinalizationRegistry((controller) => controller.abort());
const controller = new AbortController();
fetch("/answer", { signal: controller.signal }).then((answer) => {
  unread.register(answer, controller);
  document.title = "Answered";
});
</script>`;

/** What is asked for there is answered as by our API, whose answers no browser keeps. */
const answering = HttpRouter.addAll([
  HttpRouter.route("GET", "/", Effect.succeed(HttpServerResponse.html(asking))),
  HttpRouter.route(
    "GET",
    "/answer",
    HttpServerResponse.json({ name: "Support" }, { headers: { "cache-control": "no-store" } }),
  ),
]);

const host = HttpRouter.serve(answering, { disableLogger: true }).pipe(
  Layer.provideMerge(NodeHttpServer.layer(() => createServer(), { port: 0, host: "127.0.0.1" })),
);

layer(host, { excludeTestServices: true })("A page that is left", (test) => {
  test.effect("waits for no answer that is there already and that nobody reads", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const url = HttpServer.formatAddress((yield* HttpServer.HttpServer).address);
        const page = yield* opened(yield* visitor(yield* browsers, {}));
        yield* asked(() => page.goto(url));
        yield* asked(() => page.waitForFunction(`document.title === "Answered"`));
        assert.isNotNull(yield* asked(() => page.goto(url)));
      }),
    ),
  );
});

/** A script that asks to be called again before the browser gets its turn, for ever. */
const endless = `<!doctype html><title>Endless</title><script>
const again = () => queueMicrotask(again);
setTimeout(again, 300);
</script>`;

describe("What is told of a page whose test fails", () => {
  it.live("names the script that keeps it from answering", () =>
    Effect.gen(function* () {
      const told = Array.empty<unknown>();
      const listening = Logger.make<unknown, void>(({ message }) => void told.push(message));
      yield* Effect.gen(function* () {
        const page = yield* opened(yield* visitor(yield* browsers, {}));
        yield* asked(() => page.setContent(endless));
        yield* Effect.sleep("1 second");
        return yield* Effect.fail("The test found something wrong.");
      }).pipe(Effect.scoped, Effect.ignore, Effect.provideService(Logger.CurrentLoggers, new Set([listening])));
      assert.include(
        Array.join(Array.map(told, globalThis.String), "\n"),
        "const again = () => queueMicrotask(again);",
      );
    }),
  );
});
