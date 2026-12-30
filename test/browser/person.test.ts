/** What our look at a page makes of one that changes while it looks. */
import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Logger } from "effect";

import { asked, brokenWords, browsers, obstacles, opened, visitor, wide } from "./person.ts";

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

  it.live("is no day in Chinese, no number of a paper, and no number without its unit", () =>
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
