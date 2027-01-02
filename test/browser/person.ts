/** Someone with a browser, who notices what is wrong with a page. */
import { assert } from "@effect/vitest";
import axe, { type RuleObject } from "axe-core";
import { Array, Cause, Effect, MutableRef, pipe, Record, Schedule, Schema, String, Struct } from "effect";
import {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type BrowserType,
  chromium,
  type Locator,
  type Page,
  type Request,
  type Route,
} from "playwright-core";

import { password } from "#demo/Browser";
import type { Realm } from "#domain/Access";

import { proofFor } from "../support/proof.ts";
import { isAnswered, requestsOf, telling } from "./diary.ts";

declare global {
  interface Window {
    /** Once its source has run in the page. */
    readonly axe: typeof axe;
  }
}

/** Something that a browser is asked. One that never answers is named with its place, while the test still has time for it. */
export const asked = <A>(ask: () => Promise<A>) => {
  const unanswered = new Cause.TimeoutError("The browser never answered.");
  return Effect.promise(ask).pipe(
    Effect.timeoutOrElse({ duration: "40 seconds", orElse: () => Effect.die(unanswered) }),
  );
};

export const running = (browser: BrowserType) =>
  Effect.acquireRelease(
    asked(() => browser.launch()),
    (started) => asked(() => started.close()),
  );

export const browsers = running(chromium);

const visitors = MutableRef.make(0);

/**
 * A browser of somebody who was never there. They come from an address of their own, as people do: from one address wsctl
 * lets only so many register, or try something else, within an hour, and a file has more of them than that.
 */
export const visitor = (browser: Browser, options: BrowserContextOptions) =>
  Effect.acquireRelease(
    Effect.suspend(() => {
      const number = MutableRef.incrementAndGet(visitors);
      const address = `198.18.${Math.floor(number / 256)}.${number % 256}`;
      return asked(() => browser.newContext({ ...options, extraHTTPHeaders: { "x-forwarded-for": address } }));
    }),
    (context) => asked(() => context.close()),
  );

/**
 * Has a page be left only once it is calm: its scripts have begun, and nothing was on its way to it for as long as
 * Playwright waits, too, before it calls the network idle. What a page asks for once its leaving has begun, WebKit refuses
 * and calls an error of the page. One that never becomes calm ends its test, which then tells what it still waited for.
 */
const staying = (page: Page, requests: ReturnType<typeof requestsOf>): Page => {
  const isCalm = Effect.suspend(() => {
    const { last, open } = MutableRef.get(requests);
    if (performance.now() - last <= 500) return Effect.succeed(false);
    // What a page has given up just as the answer came is read by nobody. Its client ends it with the garbage of the page,
    // which a page that rests may never collect.
    const isUnread = Array.isReadonlyArrayNonEmpty(open) && Array.every(open, isAnswered);
    return isUnread
      ? Effect.as(
          asked(() => page.requestGC()),
          false,
        )
      : Effect.succeed(Array.isReadonlyArrayEmpty(open));
  });
  // The notice goes once the scripts of a page have taken it over.
  const isTaken = asked(() => page.evaluate(`document.querySelector("#early") === null`));
  const restless = new Cause.TimeoutError("The page never became calm.");
  const calm = Effect.zipWith(isTaken, isCalm, (taken, quiet) => taken === true && quiet).pipe(
    // A page that is on its way to another one has no answer.
    Effect.catchCause(() => Effect.succeed(false)),
    Effect.repeat({ until: (is) => is, schedule: Schedule.spaced("50 millis") }),
    Effect.timeoutOrElse({ duration: "10 seconds", orElse: () => Effect.die(restless) }),
  );
  const patiently =
    <Args extends ReadonlyArray<unknown>, A>(leave: (...args: Args) => Promise<A>) =>
    (...args: Args) =>
      Effect.runPromise(
        Effect.andThen(
          calm,
          asked(() => leave(...args)),
        ),
      );
  page.goto = patiently(page.goto.bind(page));
  page.reload = patiently(page.reload.bind(page));
  page.goBack = patiently(page.goBack.bind(page));
  page.goForward = patiently(page.goForward.bind(page));
  return page;
};

/**
 * A page of somebody, which closes once nobody looks at it any more. Nobody waits for that: a browser that is asked to
 * close a page in the moment in which it shows another document may never answer, and then the page goes with its visitor.
 */
export const opened = Effect.fnUntraced(function* (context: BrowserContext, { isForMany = false } = {}) {
  const page = yield* Effect.acquireRelease(
    asked(() => context.newPage()),
    (own) => Effect.sync(() => void own.close()),
  );
  const requests = requestsOf(page);
  yield* telling(page, requests, isForMany);
  return staying(page, requests);
});

/** The page is taken over by its scripts once what it tells before that is gone. */
export const ready = (page: Page) => asked(() => page.locator("#early").waitFor({ state: "detached" }));

/** Signs in as the page does, which solves the puzzle that it is answered with first. */
export const signIn = (context: BrowserContext, url: string, realm: Realm, email: string) => {
  const post = (headers: Readonly<Record<string, string>>) =>
    asked(() =>
      context.request.post(`${url}/api/sessions/${realm}`, {
        headers: { "sec-fetch-site": "same-origin", ...headers },
        data: { email, password },
      }),
    );
  return Effect.filterOrFail(
    Effect.gen(function* () {
      const first = yield* post({});
      if (first.status() !== 428) return first;
      const puzzle = new Response(yield* asked(() => first.text()), { status: 428 });
      return yield* post(yield* proofFor(puzzle));
    }),
    (response) => response.ok(),
    (response) => new Cause.IllegalArgumentError(`Nobody signed in: ${response.status()}`),
  );
};

/** Strangers are answered with a puzzle first, which the page solves before it asks again. That is nothing wrong. */
const puzzle = 428;
const isPuzzle = String.includes(`status of ${puzzle}`);

/** Firefox forgets a site after a while on which nobody clicks, as a test that only goes from address to address. */
const isForgetful = String.includes("classified as a bounce tracker");

/**
 * The records under an address that a page asks for from now on, whether it waits for the answers or not. A page that
 * asks for what is gone is told so only if it is still there then, so that what it asks says more than what it hears.
 */
export const questionsFor = (page: Page, path: string): ReadonlyArray<string> => {
  const questions = Array.empty<string>();
  page.on("request", (request) => {
    if (request.method() === "GET" && String.includes(`/api${path}/`)(request.url())) questions.push(request.url());
  });
  return questions;
};

/** The address of one record in the API, which ends with its ID. */
const isRecord = /\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/u;

/** What a page does wrong from now on. */
export const listenTo = (page: Page): ReadonlyArray<string> => {
  const heard = Array.empty<string>();
  const gone = Array.empty<string>();
  page.on("pageerror", (error) => heard.push(`${error}`));
  page.on("console", (message) => {
    const text = message.text();
    const isWrong = Array.contains(["error", "warning"], message.type()) && !isPuzzle(text) && !isForgetful(text);
    if (isWrong) heard.push(text);
  });
  page.on("response", (response) => {
    const status = response.status();
    const method = response.request().method();
    if (status >= 400 && status !== puzzle) heard.push(`${status} ${method} ${response.url()}`);
    if (method === "DELETE" && response.ok() && isRecord.test(response.url())) gone.push(response.url());
  });
  page.on("request", (request) => {
    const url = request.url();
    if (request.method() === "GET" && Array.contains(gone, url)) heard.push(`asked for ${url}, which it has removed`);
  });
  // The browser asks whether to leave a page with something unsaved. If nobody listens, it is told to go on, unnoticed.
  page.on("dialog", (dialog) => {
    heard.push(`${dialog.type()} ${page.url()}`);
    void dialog.accept();
  });
  return heard;
};

/** Holds such requests back. Whatever makes one gives it, and it waits for its answer until the test lets it go on. */
export const holding = Effect.fnUntraced(function* (page: Page, isHeld: (request: Request) => boolean) {
  const requests = Array.empty<Route>();
  yield* asked(() =>
    page.route("**/api/**", (route) => (isHeld(route.request()) ? void requests.push(route) : route.fallback())),
  );
  return Effect.fnUntraced(function* (begins: Effect.Effect<unknown>) {
    const before = requests.length;
    yield* begins;
    return yield* Effect.suspend(() => Effect.fromOption(Array.get(requests, before))).pipe(
      Effect.retry(Schedule.spaced("50 millis")),
    );
  });
});

export const narrow = { width: 360, height: 800 };
export const wide = { width: 1280, height: 900 };

/** What can be chosen in the menu that is open, by its name. */
export const entryIn = (page: Page, name: string) =>
  page.locator(".menu-body:popover-open .menu-entry").filter({ hasText: name });

/** Whether somebody sees the whole of something without scrolling. */
export const isInSight = (page: Page, part: Locator) =>
  Effect.map(
    asked(() => part.boundingBox()),
    (box) => box !== null && box.y >= 0 && box.y + box.height <= (page.viewportSize()?.height ?? 0),
  );

/** Axe takes everything in a disabled group for disabled, though a region in it gets the focus all the same. */
const isFocusable = String.includes('tabindex="0"');

/** Notes in the page when it last changed. */
const watchChanges = `if (window.wsctlChanged === undefined) {
  new MutationObserver(() => { window.wsctlChanged = performance.now(); })
    .observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
}
window.wsctlChanged = performance.now();`;

/**
 * When the page last changed, if it has stayed as it is for a while and nothing moves in time but what moves for ever,
 * such as a sign that something is loading. What moves with the scrolling waits for someone to scroll. A dialog begins
 * to fade in only after the page has been idle for a moment.
 */
const stillSince = `performance.now() - window.wsctlChanged > 300 && document.getAnimations().every((animation) =>
  animation.playState !== "running" || animation.timeline !== document.timeline
    || animation.effect?.getTiming().iterations === Infinity) ? window.wsctlChanged : null`;

/** Waits until there are so many of something. A page draws its parts one after the other, and a count alone does not wait. */
export const thereAre = Effect.fnUntraced(function* (found: Locator, many: number) {
  const counted = yield* asked(() => found.count()).pipe(
    Effect.repeat({ while: (now) => now !== many, schedule: Schedule.spaced("50 millis"), times: 200 }),
  );
  assert.strictEqual(counted, many);
});

/** Waits until the page is still, and says since when. One that never is has nothing to say after a while. */
export const settled = Effect.fnUntraced(function* (page: Page) {
  yield* asked(() => page.evaluate(watchChanges));
  return yield* asked(() => page.evaluate(stillSince)).pipe(
    Effect.repeat({ while: (since) => since === null, schedule: Schedule.spaced("50 millis"), times: 200 }),
  );
});

/**
 * What someone sees who looks at the page for longer than a moment. What is told in passing may begin to leave
 * meanwhile, and is half gone then, so they look again if anything has changed.
 */
const inStillness = <A>(page: Page, look: () => Promise<A>) =>
  Effect.gen(function* () {
    const since = yield* settled(page);
    const seen = yield* asked(look);
    const changed = yield* asked(() => page.evaluate("window.wsctlChanged"));
    return { seen, isBlurred: since !== null && since !== changed };
  }).pipe(Effect.repeat({ while: ({ isBlurred }) => isBlurred, times: 5 }), Effect.map(Struct.get("seen")));

/** These are meant to be moved sideways: figures to compare, code, a line of views or of days, and heads of columns. */
const moved = ".scroll:has(> :is(.list-fixed, .prices)), .scroll-moved, pre, .views, .flow, .records thead tr";

/**
 * What was typed or chosen may be longer than its field. What is cut on purpose says all of it when it is pointed at. The
 * symbol beside a form for signing in is larger than its side.
 */
const partial = "input, select, textarea, .cut[title], .entrance-side";

/** What people see only a part of. */
const cuts = Effect.fnUntraced(function* (page: Page, allowed = moved) {
  const cut = yield* asked(() =>
    page.locator(`body *:not(${partial}, ${allowed})`).evaluateAll((all) =>
      // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
      all.flatMap((element) =>
        element instanceof HTMLElement &&
        // What is there for screen readers alone is a point wide.
        element.clientWidth > 1 &&
        element.scrollWidth > element.clientWidth + 1 &&
        getComputedStyle(element).overflowX !== "visible" &&
        element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
          ? [element.innerText]
          : [],
      ),
    ),
  );
  const { width } = page.viewportSize() ?? wide;
  return pipe(
    cut,
    Array.map(String.trim),
    Array.filter(String.isNonEmpty),
    Array.map((text) => `cuts off at a width of ${width}: ${String.takeLeft(60)(text)}`),
  );
});

/**
 * What stays in one line even though it is more than a word: a day, the number of a paper, a number with its unit, and an
 * amount, of which a part would be another one.
 */
const wholes =
  /\d{4}年\d{1,2}月\d{1,2}日|(?<![\p{L}\d.-])[A-Z]{2,5}-\d+(?![\d.-])|\d+\s(?:[kMGT]i?B|[kMGT]o)\b|(?:[A-Z]{0,3}\p{Sc}|\b[A-Z]{3}(?=\u00a0))\u00a0?\d+(?:[.,'’\u00a0\u202f]\d+)*|\d+(?:[.,'’\u00a0\u202f]\d+)*[\u00a0\u202f]?\p{Sc}/gu;

/**
 * The words of buttons, choices, lists, plans and facts that go on in another line. Chinese and Japanese may do that after nearly every
 * letter, and so may what is no word, such as a digest. An address does it where one of its parts ends (`Breaking`), and
 * not within them. What a list shows only the beginning of ends anywhere. The sentences of a log, and what is said of a plan in
 * German, are divided as any German ones are, but for what stays whole.
 */
export const brokenWords = (page: Page) =>
  asked(() =>
    page
      .locator(
        ":is(.button, .radio-box, :is(.list, .compared) :is(th, td), :is(.facts, .figures) dd, .log-what):visible",
      )
      .evaluateAll(
        (places, { flags, source }) =>
          // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
          places.flatMap((place) => {
            const texts = document.createTreeWalker(place, NodeFilter.SHOW_TEXT);
            const broken: Array<string> = [];
            for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
              if (text.parentElement?.closest(".glimpse") !== null) continue;
              // oxlint-disable-next-line effecttsgo/prefer-effect-string -- Nor this.
              for (const { 0: word, index } of (text.textContent ?? "").matchAll(/[\p{Script=Latin}\d.:@_]+/gu)) {
                if (place.matches(".log-what, .compared :lang(de)") || /_|(?:[\dA-F]{2}:){3}/u.test(word)) continue;
                const isAddress = /@|\p{L}\.\p{L}/u.test(word);
                // oxlint-disable-next-line effecttsgo/prefer-effect-string -- Nor this.
                for (const { 0: part, index: from } of word.matchAll(isAddress ? /[^@.:-]+/gu : /.+/gu)) {
                  const range = document.createRange();
                  range.setStart(text, index + from);
                  range.setEnd(text, index + from + part.length);
                  if (part.length <= 15 && range.getClientRects().length > 1) broken.push(word);
                }
              }
              // oxlint-disable-next-line effecttsgo/prefer-effect-string -- Nor this.
              for (const { 0: whole, index } of (text.textContent ?? "").matchAll(new RegExp(source, flags))) {
                const range = document.createRange();
                range.setStart(text, index);
                range.setEnd(text, index + whole.length);
                if (range.getClientRects().length > 1) broken.push(whole);
              }
            }
            return broken;
          }),
        { flags: wholes.flags, source: wholes.source },
      ),
  );

/** What says of itself that it is chosen, or on. */
const chosen = `:is([aria-current]:not([aria-current=false]), [aria-pressed=true], [aria-selected=true],
  [aria-checked=true], [data-highlighted], input:checked)`;

/**
 * The parts of a page that are nothing but a shape, as a knob, a bar or a dot, and stand out from what they lie on as much
 * as anything has to that says something.
 */
const shapes = `(() => {
  const clear = "rgba(0, 0, 0, 0)";
  const brightness = (color) => {
    const [r, g, b] = color.match(/[\\d.]+/g).map((part) => part / 255)
      .map((share) => share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  };
  const groundOf = (element) => {
    const { backgroundColor } = getComputedStyle(element);
    const above = element.parentElement;
    return backgroundColor === clear && above !== null ? groundOf(above) : backgroundColor;
  };
  const found = [];
  for (const element of document.querySelectorAll("body *:not(script, style, svg, svg *, img, iframe, select, textarea)")) {
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    for (const part of [null, "::before", "::after"]) {
      const { backgroundColor, content, height, position, top, width } = getComputedStyle(element, part);
      const isShape = part === null ? element.childNodes.length === 0 : content === '""';
      if (!isShape || backgroundColor === clear || !(parseFloat(width) > 1 && parseFloat(height) > 1)) continue;
      // What is drawn below its element lies on the same as that.
      const isBelow = position === "absolute" && parseFloat(top) >= element.offsetHeight;
      const behind = part === null || isBelow ? element.parentElement : element;
      const [one, other] = [brightness(backgroundColor), brightness(groundOf(behind))];
      if (Math.max(one, other) / Math.min(one, other) >= 3) found.push((part ?? "") + element.outerHTML);
    }
  }
  return found;
})()`;
/**
 * What is lost for whoever has their system draw all pages in a few colours of its own: grounds and shadows are gone
 * then, and with them what they alone have said. Whatever is chosen looks another way than it would if it were not, in
 * more than how bold it is, and a shape that stands out for others does so here.
 */
export const lost = Effect.fn("lost")(function* (page: Page) {
  const standingOut = asked(() => page.evaluate(shapes)).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(Schema.String))),
    Effect.orDie,
  );
  yield* settled(page);
  const usual = yield* standingOut;
  yield* asked(() => page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" }));
  const seen = yield* standingOut;
  const alike = yield* asked(() =>
    page.locator(chosen).evaluateAll((all) => {
      const { backgroundColor: ground } = getComputedStyle(document.documentElement);
      const looks = (element: Element) => {
        const labels = element instanceof HTMLInputElement ? (element.labels ?? []) : [];
        const drawn: Array<string> = [];
        for (const part of [element, ...labels, ...element.querySelectorAll("*")]) {
          for (const pseudo of [null, "::before", "::after"]) {
            const style = getComputedStyle(part, pseudo);
            const isClear = style.backgroundColor === "rgba(0, 0, 0, 0)";
            drawn.push(
              style.display,
              style.insetInlineStart,
              style.textDecorationLine,
              isClear ? ground : style.backgroundColor,
              `${style.borderWidth} ${style.borderStyle} ${style.borderColor}`,
              `${style.outlineWidth} ${style.outlineStyle}`,
            );
          }
        }
        // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
        return drawn.join(" ");
      };
      // oxlint-disable effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
      const visible = all.filter((element) => element.checkVisibility({ visibilityProperty: true }));
      const before = visible.map(looks);
      // None of them is chosen for a moment. One after the other would have a large page drawn anew for each.
      const undoing = visible.map((element) => {
        if (element instanceof HTMLInputElement) {
          element.checked = false;
          return () => {
            element.checked = true;
          };
        }
        const was = element.cloneNode();
        for (const name of ["aria-current", "aria-pressed", "aria-selected", "aria-checked", "data-highlighted"]) {
          element.removeAttribute(name);
        }
        return () => {
          if (was instanceof Element) for (const { name, value } of was.attributes) element.setAttribute(name, value);
        };
      });
      const after = visible.map(looks);
      for (const undo of undoing) undo();
      return visible.filter((_, nth) => before[nth] === after[nth]).map((element) => element.outerHTML);
      // oxlint-enable effecttsgo/prefer-effect-array
    }),
  );
  yield* asked(() => page.emulateMedia({ forcedColors: null, reducedMotion: null }));
  return [
    ...Array.map(alike, (html) => `does not say in forced colours that it is chosen: ${String.takeLeft(200)(html)}`),
    ...Array.map(
      Array.difference(usual, seen),
      (html) => `is not seen in forced colours: ${String.takeLeft(200)(html)}`,
    ),
  ];
});

/** Addresses in a text that do not stand on the line of the words beside them. */
export const offTheLine = (page: Page) =>
  asked(() =>
    page.locator(".breaking:visible").evaluateAll((places) =>
      // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
      places.flatMap((place) => {
        const beside = place.previousSibling;
        // oxlint-disable-next-line effecttsgo/prefer-effect-string -- Nor this.
        const end = beside instanceof Text ? beside.data.trimEnd().length : 0;
        if (!(beside instanceof Text) || end === 0) return [];
        const range = document.createRange();
        range.setStart(beside, end - 1);
        range.setEnd(beside, end);
        const before = range.getBoundingClientRect();
        range.selectNodeContents(place);
        const [first] = range.getClientRects();
        // One that begins the next line is somewhere else altogether.
        const isBeside = first !== undefined && first.top < before.bottom && before.top < first.bottom;
        return isBeside && Math.abs(first.bottom - before.bottom) > 1 ? [place.textContent] : [];
      }),
    ),
  );

/** What people cannot read as it is meant at the width that a page has now. */
const unreadable = Effect.fnUntraced(function* (page: Page) {
  const { width } = page.viewportSize() ?? wide;
  const broken = Array.map(yield* brokenWords(page), (word) => `breaks a word at a width of ${width}: ${word}`);
  const lifted = Array.map(yield* offTheLine(page), (address) => `lifts an address off its line: ${address}`);
  return [...(yield* cuts(page)), ...broken, ...lifted];
});

/** The widths of phones and tablets, and some between them, at which a list may just have too little room. */
const widths = [320, 340, 360, 375, 390, 412, 430, 480, 540, 600, 700, 768, 820, 912, 1024, 1180];

/**
 * The lists that are wider than their place at one of these widths. Only their places are made narrower, as that is all
 * that decides what a list looks like, and a page has too many of them to look at each at every width.
 */
const overflowing = `(async () => {
  const drawn = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  const lists = [...document.querySelectorAll(":is(.scroll:not(.scroll-moved), .records):has(> .list:not(.list-fixed))")]
    .filter((place) => place.checkVisibility())
    .map((place) => ({ place, width: place.clientWidth, style: place.getAttribute("style") }));
  const found = new Set();
  if (lists.length === 0) return [];
  for (const width of [${Array.join(
    Array.map(widths, (width) => `${width}`),
    ", ",
  )}]) {
    const narrower = lists.filter((list) => list.width > width);
    if (narrower.length === 0) break;
    for (const { place } of narrower) place.style.inlineSize = width + "px";
    await drawn();
    for (const { place } of narrower) {
      // What the page is about may change while it is looked at, and a list may be gone.
      const list = place.querySelector(":scope > .list");
      if (list === null || list.offsetWidth <= place.clientWidth + 1) continue;
      const words = place.innerText.trim().replaceAll(/\\s+/g, " ").slice(0, 60);
      found.add("a list does not fit at a width of " + width + ": " + words);
    }
  }
  for (const { place, style } of lists) place.setAttribute("style", style);
  return [...found];
})()`;

/** What whoever has text twice as large on a phone finds beyond the edge of the window, or in two lines that is one thing. */
const magnified = Effect.fnUntraced(function* (page: Page) {
  const browser = yield* asked(() => page.context().newCDPSession(page));
  const write = (standard: number) =>
    asked(() => browser.send("Page.setFontSizes", { fontSizes: { standard, fixed: (standard * 13) / 16 } }));
  yield* asked(() => browser.send("Page.enable"));
  yield* asked(() => page.setViewportSize(narrow));
  yield* write(32);
  yield* settled(page);
  const found = yield* asked(() =>
    page.locator("body *:visible").evaluateAll(
      (all, { flags, source }) => {
        const wrong: Array<string> = [];
        // What is moved sideways, or there for screen readers alone, makes no page wider.
        const isHeld = (place: Element | null): boolean =>
          place !== null &&
          place !== document.body &&
          (getComputedStyle(place).overflowX !== "visible" || isHeld(place.parentElement));
        const isBeyond = document.documentElement.scrollWidth > innerWidth;
        for (const element of all) {
          if (isBeyond && !isHeld(element.parentElement) && element.getBoundingClientRect().right > innerWidth + 1)
            wrong.push(`beyond the edge: ${element.outerHTML}`);
          for (const text of element.childNodes) {
            if (text.nodeType !== Node.TEXT_NODE) continue;
            // oxlint-disable-next-line effecttsgo/prefer-effect-string -- This runs in the page, which does not have it.
            for (const { 0: whole, index } of (text.textContent ?? "").matchAll(new RegExp(source, flags))) {
              const range = document.createRange();
              range.setStart(text, index);
              range.setEnd(text, index + whole.length);
              if (range.getClientRects().length > 1) wrong.push(`in two lines: ${whole}`);
            }
          }
        }
        return wrong;
      },
      { flags: wholes.flags, source: wholes.source },
    ),
  );
  // Plans beside each other are wider than the window then, and are moved as other tables are.
  const cut = yield* cuts(page, `${moved}, .scroll`);
  yield* write(16);
  yield* asked(() => browser.detach());
  return Array.map(
    [...Array.take(found, 5), ...cut],
    (what) => `with text twice as large, ${String.takeLeft(200)(what)}`,
  );
});

/**
 * What is cut off or broken on a small screen, where `obstacles` leaves a page, also with large text, on a wide one, and
 * in lists in between.
 */
export const cutOff = Effect.fn("cutOff")(function* (page: Page) {
  const narrowly = [...(yield* unreadable(page)), ...(yield* magnified(page))];
  yield* asked(() => page.setViewportSize(wide));
  yield* settled(page);
  const between = yield* asked(() => page.evaluate(overflowing)).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(Schema.String))),
    Effect.orDie,
  );
  return [...narrowly, ...between, ...(yield* unreadable(page))];
});

/**
 * Notes what a page begins to load although the server has sent it already, so that it goes and comes back before
 * people's eyes. The script makes anew whatever the server says nothing of: what may hold a secret, and all that is in it.
 */
const watchLoading = `window.wsctlReloaded = new Set();
document.addEventListener("readystatechange", () => {
  const loading = () => document.querySelector("main .loading");
  if (document.readyState !== "interactive" || loading() !== null) return;
  new MutationObserver(() => {
    const part = loading()?.parentElement?.closest("section, main");
    if (part) window.wsctlReloaded.add(part.innerText);
  }).observe(document, { subtree: true, childList: true });
});`;

/**
 * Has every page of a browser note that. The script goes into all frames, and one that is sandboxed refuses it with an error, so
 * this is not for browsers that come to a page with a preview.
 */
export const watchReloads = (context: BrowserContext) => asked(() => context.addInitScript(watchLoading));

/** What a page has noted, if its browser was told to watch. */
export const reloaded = Effect.fnUntraced(function* (page: Page) {
  const parts = yield* asked(() => page.evaluate("[...(window.wsctlReloaded ?? [])]")).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(Schema.String))),
    Effect.orDie,
  );
  return Array.map(parts, (text) => `loads what the server has sent already: ${String.takeLeft(200)(text)}`);
});

/**
 * Writes down what the live regions of a page say from now on. One that comes with something in it says nothing, unless it
 * is an alert: programs that read a page out only tell what changes in a region that they know.
 */
const hearing = `(() => {
  const heard = [];
  window.wsctlHeard = heard;
  const regions = "[aria-live]:not([aria-live=off]), [role=status], [role=alert], [role=log]";
  const say = (text) => {
    const said = (text ?? "").replace(/\\s+/g, " ").trim();
    if (said !== "" && said !== heard.at(-1)) heard.push(said);
  };
  new MutationObserver((changes) => {
    const whole = new Set();
    for (const { addedNodes, target } of changes) {
      const region = (target instanceof Element ? target : target.parentElement)?.closest(regions) ?? null;
      if (region === null) {
        for (const node of addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches("[role=alert]")) whole.add(node);
          node.querySelectorAll("[role=alert]").forEach((alert) => whole.add(alert));
        }
      } else if (region.closest("[aria-busy=true]") !== null) continue;
      else if (region.matches("[role=status], [role=alert], [aria-atomic=true]")) whole.add(region);
      else if (target instanceof Text) say(target.data);
      else addedNodes.forEach((node) => say(node.textContent));
    }
    whole.forEach((region) => say(region.textContent));
  }).observe(document.body, { subtree: true, childList: true, characterData: true });
})()`;

/** Has somebody listen to a page who does not see it. */
export const hears = (page: Page) => asked(() => page.evaluate(hearing));

/** What they have heard since then, once the page is still. */
export const heardOn = Effect.fnUntraced(function* (page: Page) {
  yield* settled(page);
  return yield* asked(() => page.evaluate("window.wsctlHeard")).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(Schema.String))),
    Effect.orDie,
  );
});

/** Has the browser of a page keep passkeys, as a laptop does whose owner has just shown a finger. */
export const giveDevice = Effect.fnUntraced(function* (page: Page) {
  const devices = yield* asked(() => page.context().newCDPSession(page));
  yield* asked(() => devices.send("WebAuthn.enable"));
  yield* asked(() =>
    devices.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
      },
    }),
  );
});

/** What can be typed into. Nothing that is ticked is ever blank, and what says that it is of no form is not sent with one. */
const typed =
  ":is(input, textarea):not([type=hidden], [type=file], [type=checkbox], [type=radio], [form=''], [aria-hidden=true], :disabled)";

/** Empties every form of a page as far as it can be, and sends it. */
const empty = `(async () => {
  const settled = () => new Promise((done) => { setTimeout(done, 20); });
  for (const form of document.querySelectorAll("form:not([method=get])")) {
    const seen = new Set();
    const next = () => [...form.querySelectorAll("${typed}:not([role=combobox])")]
      .find((field) => !seen.has(field) && field.value !== "" && field.checkVisibility());
    for (let field = next(); field !== undefined; field = next()) {
      seen.add(field);
      field.value = "";
      field.dispatchEvent(new Event("input", { bubbles: true }));
      await settled();
    }
    form.querySelector("button[type=submit]:not(:disabled)")?.click();
    await settled();
  }
})()`;

const sendable = "form:not([method=get]):has(button):not(:has(button[type=submit][aria-disabled=true]))";

/** Fields that do not tell the truth about whether they may be blank. Each that may says so, and no other. */
export const untrueFields = Effect.fn("untrueFields")(function* (page: Page) {
  // Nothing reaches the server, which has other work.
  yield* asked(() =>
    page.route("**", (route) => (route.request().method() === "GET" ? route.fallback() : route.abort())),
  );
  yield* asked(() => page.evaluate(empty));
  yield* settled(page);
  const found = yield* asked(() =>
    // What takes one word at a time has no button, and leaves nothing blank. What cannot be sent complains about nothing.
    page.locator(`${sendable} :is(${typed}, select:enabled)`).evaluateAll((all) =>
      // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
      all.map((field) => {
        const isField =
          field instanceof HTMLInputElement ||
          field instanceof HTMLTextAreaElement ||
          field instanceof HTMLSelectElement;
        // What stands in a table of a group is called by the heading of the group.
        const heading = field.closest("fieldset")?.querySelector(":scope > legend") ?? null;
        const label = (isField ? field.labels?.[0] : undefined) ?? heading;
        return {
          isSeen: field.checkVisibility(),
          isRefused: field.getAttribute("aria-invalid") === "true",
          // A choice that has an answer is not blank, also if the answer is that there is none.
          content:
            field instanceof HTMLSelectElement ? (field.selectedOptions[0]?.text ?? "") : isField ? field.value : "",
          isOptional: (label?.querySelector(".field-optional") ?? null) !== null,
          label: field.ariaLabel ?? label?.textContent ?? "",
        };
      }),
    ),
  );
  return pipe(
    found,
    Array.filter(
      ({ content, isOptional, isRefused, isSeen }) =>
        isSeen && String.isEmpty(String.trim(content)) && isOptional === isRefused,
    ),
    Array.map(({ isRefused, label }) =>
      isRefused ? `may not be blank, and says it may: ${label}` : `may be blank, and does not say so: ${label}`,
    ),
  );
});

/** The sizes in which text is set, in pixels. */
const sizes = [12, 14, 16, 20, 24, 32, 48, 64, 128];
/** Regular and bold. */
const weights = ["400", "700"];

/** What lies in front of a page and looks as the place in which it was opened, such as the end of a row, and not as anywhere. */
const swayed = (page: Page) =>
  asked(() =>
    page.locator("dialog, [popover]").evaluateAll((all) =>
      // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
      all.flatMap((front) => {
        const { textAlign, whiteSpace } = getComputedStyle(front);
        const closing = front.querySelector(":scope.front > .icon-button");
        const isPlaced = closing === null || getComputedStyle(closing).position === "absolute";
        return textAlign === "start" && whiteSpace === "normal" && isPlaced
          ? []
          : [`looks as where it was opened: ${front.ariaLabel ?? front.id}`];
      }),
    ),
  );

/**
 * What is not level with what stands beside it, or has no place of its own: the cells of a row and the two ends of a line
 * that have one line each and are not at one height, a name that moves its neighbours once it is chosen, and ground that is
 * left below a table with which its surface ends.
 */
const uneven = `(() => {
  const found = [];
  const told = (element) => element.outerHTML.slice(0, 200);
  const isSeen = (element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  /** The middle of what stands in one line, and how large its text is. */
  const lineOf = (place) => {
    let [top, bottom, size] = [Infinity, -Infinity, null];
    const take = (box) => {
      if (box.width <= 1) return;
      [top, bottom] = [Math.min(top, box.top), Math.max(bottom, box.bottom)];
    };
    const texts = document.createTreeWalker(place, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
      // What is there for screen readers alone is a point wide.
      const isHeard = text.parentElement.getBoundingClientRect().width <= 1;
      if (text.textContent.trim() === "" || isHeard || !isSeen(text.parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      [...range.getClientRects()].forEach(take);
      size ??= parseFloat(getComputedStyle(text.parentElement).fontSize);
    }
    for (const part of place.querySelectorAll("input, select, svg, .switch")) if (isSeen(part)) take(part.getBoundingClientRect());
    return bottom > top && bottom - top < 30 ? { middle: (top + bottom) / 2, size } : null;
  };
  for (const row of document.querySelectorAll("tr, .row-apart")) {
    if (!isSeen(row)) continue;
    const isRow = getComputedStyle(row).display === "table-row";
    if (row.localName === "tr" && !isRow) continue;
    const places = isRow ? [...row.children] : [row.firstElementChild, row.lastElementChild];
    const lines = places.map((place) => place === null ? null : lineOf(place)).filter((line) => line !== null);
    const middles = lines.map(({ middle }) => middle);
    const sizes = lines.flatMap(({ size }) => size === null ? [] : [size]);
    // Of two sizes of text the feet are at one height, and not the middles.
    if (Math.max(...sizes) - Math.min(...sizes) > 2) continue;
    const apart = Math.max(...middles) - Math.min(...middles);
    if (isRow ? apart > 1.5 : apart > 1.5 && apart < 12) found.push("is not level by " + apart.toFixed(1) + "px: " + told(row));
  }
  const chosen = ":is(.views, .segments, .within, .site-menu li) > :is([aria-current]:not([aria-current=false]), [aria-pressed=true], label:has(:checked))";
  for (const one of document.querySelectorAll(chosen)) {
    if (!isSeen(one)) continue;
    const { width } = one.getBoundingClientRect();
    const input = one.querySelector("input");
    const said = ["aria-current", "aria-pressed"].map((name) => [name, one.getAttribute(name)]);
    if (input === null) for (const [name] of said) one.removeAttribute(name);
    else input.checked = false;
    const { width: otherwise } = one.getBoundingClientRect();
    if (input === null) for (const [name, value] of said) if (value !== null) one.setAttribute(name, value);
    if (input !== null) input.checked = true;
    if (Math.abs(width - otherwise) > 0.1) found.push("is wider by " + (width - otherwise).toFixed(1) + "px once it is chosen: " + told(one));
  }
  for (const table of document.querySelectorAll("main :is(.scroll, .records)")) {
    if (!isSeen(table)) continue;
    let part = table;
    while (part !== null && !part.matches("main, dialog, [popover], .card, .message, td, li")) {
      let next = part.nextElementSibling;
      while (next !== null && next.getBoundingClientRect().height === 0) next = next.nextElementSibling;
      if (next !== null) break;
      const surface = part.parentElement;
      if (surface.matches(".card, .message, dialog, [popover], td, li")) break;
      if (getComputedStyle(surface).backgroundColor !== "rgba(0, 0, 0, 0)") {
        const left = surface.getBoundingClientRect().bottom - table.getBoundingClientRect().bottom;
        if (left > 1) found.push("leaves " + left.toFixed(0) + "px below a table: " + told(surface));
        break;
      }
      part = surface;
    }
  }
  // In rows the name of a group is one of them, and stands before its field like all others.
  for (const legend of document.querySelectorAll("fieldset:not(.form-rows *) > legend > :only-child")) {
    const first = legend.parentElement.nextElementSibling;
    if (first?.matches(".field") !== true || !isSeen(legend) || !isSeen(first) || first.getBoundingClientRect().height === 0) continue;
    if (first.getBoundingClientRect().top < legend.getBoundingClientRect().bottom - 1) found.push("has the name of a group beside it, and not above: " + told(legend.closest("fieldset")));
  }
  // One that has a title says by that what it is.
  for (const notice of document.querySelectorAll(".notice:not(.stack, :has(> .icon))"))
    if (isSeen(notice)) found.push("is a notice without a sign: " + told(notice));
  return found;
})()`;

/** Titles beside the one of the page. What stands beside a list is a part of the page, and its title says so. */
const rivals = (page: Page) =>
  Effect.map(
    asked(() => page.locator("h1:visible:not([aria-level])").allTextContents()),
    (titles) => (titles.length > 1 ? [`has several titles: ${Array.join(titles, " / ")}`] : []),
  );

/**
 * Parts of a page that have a name and nothing else, as nothing is known yet of what they would tell. What is done with
 * the buttons and fields beside its name is something.
 */
const hollow = (page: Page) =>
  Effect.map(
    asked(() =>
      page.locator("section:visible").evaluateAll((all) =>
        // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
        all.flatMap((section) => {
          const heading = section.querySelector("h2, h3");
          if (heading === null || heading.closest("section") !== section) return [];
          const head = heading.closest(".row-apart") ?? heading;
          if (head.querySelector("button, input, select") !== null) return [];
          for (const element of section.querySelectorAll("*")) {
            if (head.contains(element) || element.contains(head) || !element.checkVisibility()) continue;
            if (element.matches("a, button, input, select, textarea, svg, img, iframe")) return [];
            for (const node of element.childNodes) {
              // oxlint-disable-next-line effecttsgo/prefer-effect-string -- As above.
              if (node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "") return [];
            }
          }
          return [heading.textContent ?? ""];
        }),
      ),
    ),
    Array.map((name) => `has a part with nothing in it: ${name}`),
  );

/**
 * What shows nothing and still keeps others apart, so that all below it begins lower than on other pages. What stands
 * beside something else in its row takes no room of its own.
 */
const vacant = (page: Page) =>
  Effect.map(
    asked(() =>
      page.locator("main *").evaluateAll((all) =>
        // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
        all.flatMap((element) => {
          const { parentElement: above } = element;
          if (above === null || !element.checkVisibility() || element.getBoundingClientRect().height > 0) return [];
          const { display, flexDirection, rowGap } = getComputedStyle(above);
          const isColumn = display === "grid" || (display === "flex" && flexDirection === "column");
          const { display: own, position } = getComputedStyle(element);
          if (!isColumn || !(Number.parseFloat(rowGap) > 0) || own === "contents" || position === "absolute") return [];
          const { top } = element.getBoundingClientRect();
          // oxlint-disable-next-line effecttsgo/prefer-effect-array -- As above.
          const isBeside = [...above.children].some((other) => {
            const box = other.getBoundingClientRect();
            return box.height > 0 && box.top <= top && box.bottom > top;
          });
          return isBeside ? [] : [`${above.className} > ${element.outerHTML}`];
        }),
      ),
    ),
    Array.map((html) => `keeps others apart and shows nothing: ${String.takeLeft(200)(html)}`),
  );

/**
 * What is called alike and does different things, so that nobody who only hears it knows which is which: buttons, menus, and
 * links that look like buttons or stand beside the name of a part. A group with a name of its own says what is in it.
 */
const namesakes = (page: Page) =>
  Effect.map(
    asked(() =>
      page
        .locator(
          "main :is(button:not([role=radio], [role=tab]), summary, a:is(.button, .icon-button, .row-apart > *, .row-apart > .row > *))",
        )
        .evaluateAll((all) => {
          const modal = document.querySelector("dialog:modal");
          // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
          return all.flatMap((control, index) => {
            const isOut = modal === null ? control.closest("dialog") !== null : !modal.contains(control);
            // The cross of a front closes it, as whatever else is called that there.
            const isCross = control.matches("dialog > .icon-button");
            if (isOut || isCross || !control.checkVisibility({ visibilityProperty: true })) return [];
            const group = control.closest("[role=group][aria-label], [role=log], fieldset");
            const around = group?.ariaLabel ?? group?.querySelector(":scope > legend")?.textContent ?? "";
            // oxlint-disable-next-line effecttsgo/prefer-effect-string -- Nor this.
            const name = (control.ariaLabel ?? control.textContent ?? "").replace(/\s+/gu, " ").trim();
            // Nobody can tell two rows apart that say the same, or differ only in how long ago something was, so what they do is
            // the same as well.
            const row = control.closest("tr, li")?.cloneNode(true);
            if (row instanceof Element) row.querySelectorAll("time[title]").forEach((time) => time.remove());
            return [{ name, around, leads: control.getAttribute("href") ?? row?.textContent ?? `${index}` }];
          });
        }),
    ),
    (controls) =>
      pipe(
        Array.groupBy(controls, ({ around, name }) => `${name} (${around})`),
        Record.toEntries,
        Array.filter(([, alike]) => Array.dedupe(Array.map(alike, Struct.get("leads"))).length > 1),
        Array.map(([name, alike]) => `has ${alike.length} buttons or links that are called alike: ${name}`),
      ),
  );

/**
 * What is read in a list whose head is gone, as in a narrow window, and does not say of which column it is: neither to the
 * eye, nor to whoever has the page read out.
 */
const headless = (page: Page) =>
  Effect.map(
    asked(() =>
      page.locator("table:visible").evaluateAll((all) =>
        // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
        all.flatMap((table) => {
          const head = table.querySelector("thead");
          if (head === null || head.checkVisibility()) return [];
          // oxlint-disable-next-line effecttsgo/prefer-effect-array -- As above.
          return [...table.querySelectorAll("tbody td:not(.cell-beside, .tick, .grip, :has(> .price-other))")].flatMap(
            (cell) => {
              // oxlint-disable-next-line effecttsgo/prefer-effect-string -- Nor this.
              const isBlank = (cell.textContent ?? "").trim() === "" || !cell.checkVisibility();
              // What can be done with a row says so itself.
              if (isBlank || cell.querySelector("a, button, input, select") !== null) return [];
              const { content } = getComputedStyle(cell, "::before");
              // A text with another one after a stroke is read out as that one.
              // oxlint-disable-next-line effecttsgo/prefer-effect-string -- As above.
              return /\p{L}/u.test(content) && !content.endsWith('" / ""') ? [] : [cell.outerHTML];
            },
          );
        }),
      ),
    ),
    Array.map((html) => `is heard without the name of its column: ${String.takeLeft(200)(html)}`),
  );

/** Words that stand in one line without the space that is written between them, as that ends up at the edge of a box. */
const glued = `(() => {
  const found = [];
  const isSeen = (element) => element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const boxesOf = (text, from) => {
    const range = document.createRange();
    range.setStart(text, from);
    range.setEnd(text, from + 1);
    return [...range.getClientRects()].filter(({ width }) => width > 0);
  };
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let last = null;
  let isApart = false;
  for (let text = texts.nextNode(); text !== null; text = texts.nextNode()) {
    const around = text.parentElement;
    if (around.closest("script, style, noscript, option, .unseen, svg") !== null || !isSeen(around)) continue;
    if (getComputedStyle(around).whiteSpaceCollapse !== "collapse") continue;
    const first = text.data.search(/\\S/);
    isApart ||= /^\\s/.test(text.data);
    if (first < 0) continue;
    if (last !== null && isApart) {
      const [before] = boxesOf(last.text, last.at).slice(-1);
      const [after] = boxesOf(text, first);
      const [one, other] = [last.text.data[last.at], text.data[first]];
      const isLetter = /[\\p{L}\\p{N}]/u;
      const isWide = /[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}]/u.test(one + other);
      const isInLine = before && after && Math.abs(before.top + before.height / 2 - after.top - after.height / 2) < 4;
      if (isInLine && !isWide && (isLetter.test(one) || /[.,;:]/.test(one)) && isLetter.test(other) && Math.abs(after.left - before.right) < 1.2)
        found.push(last.text.data.trim().slice(-30) + text.data.trim().slice(0, 30));
    }
    last = { text, at: text.data.trimEnd().length - 1 };
    isApart = /\\s$/.test(text.data);
  }
  return found;
})()`;
const runTogether = (page: Page) =>
  asked(() => page.evaluate(glued)).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(Schema.String))),
    Effect.orDie,
    Effect.map(Array.map((text) => `writes words without the space between them: ${text}`)),
  );

/**
 * What does not keep to the design of all pages: text of another size or weight, and more than one button that stands
 * out, or one that is not the first of its row. A form in front of a page has one of its own.
 */
export const strays = Effect.fn("strays")(function* (page: Page) {
  const texts = yield* asked(() =>
    page.locator("body :not(script, style, noscript, iframe, option)").evaluateAll((all) => {
      const found: Array<{
        readonly text: string;
        readonly size: string;
        readonly weight: string;
        readonly isEven: boolean;
        readonly isFigure: boolean;
      }> = [];
      for (const element of all) {
        if (!element.checkVisibility()) continue;
        const { fontSize: size, fontVariantNumeric, fontWeight: weight } = getComputedStyle(element);
        const isEven = fontVariantNumeric === "tabular-nums";
        const isFigure =
          element.closest("time, output, [role=timer], .number, .check-end, .lines-end, .brief > li > :last-child") !==
            null && element.closest(".total > *") === null;
        for (const node of element.childNodes) {
          if (node.nodeType !== Node.TEXT_NODE) continue;
          found.push({ text: node.textContent ?? "", size, weight, isEven, isFigure });
        }
      }
      return found;
    }),
  );
  const buttons = yield* asked(() =>
    page.locator(".button-main").evaluateAll((all) => {
      const places: Array<Element> = [];
      const found: Array<{ readonly text: string; readonly place: number; readonly isFirst: boolean }> = [];
      for (const button of all) {
        if (!button.checkVisibility({ visibilityProperty: true })) continue;
        // In a picture of a page nothing can be pressed.
        if (button.closest("[inert]") !== null) continue;
        const place = button.closest("dialog, [popover]") ?? document.body;
        // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
        if (!places.includes(place)) places.push(place);
        const isFirst = button.previousElementSibling?.matches(".button") !== true;
        // oxlint-disable-next-line effecttsgo/prefer-effect-array -- As above.
        found.push({ text: button.textContent ?? "", place: places.indexOf(place), isFirst });
      }
      return found;
    }),
  );
  const crooked = yield* asked(() => page.evaluate(uneven)).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(Schema.String))),
    Effect.orDie,
  );
  return [
    ...Array.dedupe(crooked),
    ...pipe(
      texts,
      Array.filter(({ isEven, isFigure, text }) => (isFigure ? !isEven && /\d/u.test(text) : isEven)),
      Array.map(({ isFigure, text }) =>
        isFigure ? `has figures of several widths: ${text}` : `has hyphens as wide as figures: ${text}`,
      ),
    ),
    ...Array.dedupe(yield* swayed(page)),
    ...(yield* rivals(page)),
    ...(yield* namesakes(page)),
    ...(yield* runTogether(page)),
    ...(yield* hollow(page)),
    ...(yield* vacant(page)),
    ...pipe(
      texts,
      Array.filter(
        ({ size, text, weight }) =>
          String.isNonEmpty(String.trim(text)) &&
          !(Array.contains(sizes, Number.parseFloat(size)) && Array.contains(weights, weight)),
      ),
      Array.map(({ size, text, weight }) => `is set in ${size} and ${weight}: ${String.takeLeft(60)(text)}`),
      Array.dedupe,
    ),
    ...pipe(
      buttons,
      Array.filter(({ isFirst }) => !isFirst),
      Array.map(({ text }) => `has a button that stands out behind others: ${text}`),
    ),
    ...pipe(
      Array.groupBy(buttons, ({ place }) => `${place}`),
      Record.values,
      Array.filter((beside) => beside.length > 1),
      Array.map(
        (beside) => `has several buttons that stand out: ${Array.join(Array.map(beside, Struct.get("text")), ", ")}`,
      ),
    ),
  ];
});

/**
 * What can be pressed but does something else, as something else lies over its middle. What is disabled or inert is not
 * meant to do anything, and neither is what lies behind a dialog. A dialog moves in anew when the screen gets small.
 */
const covered = (page: Page) =>
  inStillness(page, () =>
    page.locator("main :is(a[href], button:enabled):not([aria-disabled=true], [inert] *)").evaluateAll((all) => {
      // A question about what stands in front of the page comes after that, and lies over it.
      const dialog = globalThis.Array.from(document.querySelectorAll("dialog:modal")).at(-1) ?? null;
      // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
      return all.flatMap((control) => {
        const isBehind = dialog !== null && !dialog.contains(control);
        if (isBehind || !control.checkVisibility({ visibilityProperty: true })) return [];
        control.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
        // A link may go on in the next line, and then the middle of the whole may be beside it.
        const [box] = control.getClientRects();
        if (box === undefined) return [];
        // A message that says what was done goes by itself, and whoever presses waits for that or closes it.
        const there =
          document
            .elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2)
            // oxlint-disable-next-line effecttsgo/prefer-effect-array -- As above.
            .find((one) => one.closest(".toasts") === null) ?? null;
        // What lies over it is named, as that may be gone again by the time anybody looks.
        return control.contains(there)
          ? []
          : // oxlint-disable-next-line effecttsgo/prefer-effect-string -- This runs in the page, which does not have it.
            [`${control.outerHTML.slice(0, 200)} under ${there?.outerHTML.slice(0, 200) ?? "nothing"}`];
      });
    }),
  );

/**
 * What says something and has no box all the same, as if it said nothing, so that all in it stands without the space around
 * it. The rule for what says nothing is asked itself for what it takes, as other parts have no box on purpose. It is the
 * only one that insists on it. What is in front of the page has a place of its own.
 */
export const adrift = (page: Page) =>
  Effect.map(
    asked(() =>
      page.evaluate(() => {
        const takers = (rules: CSSRuleList): ReadonlyArray<string> =>
          // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
          [...rules].flatMap((rule) => {
            if (rule instanceof CSSStyleRule) {
              const isTaker =
                rule.style.getPropertyValue("display") === "contents" &&
                rule.style.getPropertyPriority("display") === "important";
              return isTaker ? [rule.selectorText] : [];
            }
            return rule instanceof CSSGroupingRule ? takers(rule.cssRules) : [];
          });
        // oxlint-disable-next-line effecttsgo/prefer-effect-array -- As above.
        const taken = [...document.styleSheets].flatMap(({ cssRules }) => takers(cssRules));
        const range = document.createRange();
        // oxlint-disable-next-line effecttsgo/prefer-effect-array -- As above.
        return taken.flatMap((selector) =>
          // oxlint-disable-next-line effecttsgo/prefer-effect-array -- As above.
          [...document.querySelectorAll(selector)].flatMap((element) => {
            // oxlint-disable-next-line effecttsgo/prefer-effect-array -- As above.
            const isSaying = [...element.childNodes].some((child) => {
              if (child instanceof HTMLDialogElement) return false;
              range.selectNode(child);
              // The box of what is only heard is as high as a pixel, and its text would be as high as a line.
              return (child instanceof Element ? child : range).getBoundingClientRect().height > 1;
            });
            return isSaying ? [element.outerHTML] : [];
          }),
        );
      }),
    ),
    Array.map((html) => `has no box and says something: ${String.takeLeft(200)(html)}`),
  );

/** The first of what reaches beyond the edge of the window. */
const beyond = (page: Page) =>
  asked(() =>
    page.locator("body *").evaluateAll((all) => {
      const { clientWidth } = document.documentElement;
      // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
      const found = all.find(
        (element) => element.checkVisibility() && element.getBoundingClientRect().right > clientWidth,
      );
      return found?.outerHTML ?? "";
    }),
  );

/** The program that shows a mail has the landmarks and the heading around it. */
const ofPrograms = {
  "landmark-one-main": { enabled: false },
  "page-has-heading-one": { enabled: false },
  region: { enabled: false },
};

/**
 * What Axe finds in a page. It goes into the page itself: the package that brings it to Playwright opens another page each
 * time, only to write its report there, which took as long as all that Axe does here.
 */
const inaccessible = (page: Page, rules: RuleObject) =>
  page.evaluate(axe.source).then(() =>
    page.evaluate(
      (own) =>
        // What a frame shows is looked at as a page of its own, or is a mail, in which no script runs.
        window.axe.run(document, { iframes: false, resultTypes: ["violations"], rules: own }).then(({ violations }) =>
          // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
          violations.flatMap(({ help, id, nodes }) => nodes.map(({ html }) => ({ help, id, html }))),
        ),
      rules,
    ),
  );

/** A page that makes something and has a field to write in, but not the cursor there: whoever writes at once sets off keys. */
export const unbegun = (page: Page) =>
  Effect.map(
    inStillness(page, () =>
      page.locator("main[data-making]").evaluateAll(
        (all) =>
          // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
          all.filter((main) => {
            const field = main.querySelector(
              "form:not([method=get]) :is(input:not([type=checkbox], [type=radio], [type=file], [type=hidden]), select, textarea):enabled",
            );
            const isInFront = document.querySelector("dialog:modal") !== null;
            return field !== null && !isInFront && document.activeElement?.closest("main form") === null;
          }).length,
      ),
    ),
    (found) => (found === 0 ? [] : ["makes something, and the cursor is in none of its fields"]),
  );

/**
 * Tables and charts of which nobody hears what they are, as they have no name. A table takes its own from the heading
 * above it once the scripts of the page run, for which this waits a while. What is one picture has only a name for all of it.
 */
const nameless = (page: Page) =>
  asked(() =>
    page.locator(":is(table, figure):visible:not(:is([aria-hidden=true], [role=img]) *)").evaluateAll((all) =>
      // oxlint-disable-next-line effecttsgo/prefer-effect-array -- This runs in the page, which does not have it.
      all.flatMap((part) => {
        // Browsers call a table by its caption, but not a figure.
        const caption = part instanceof HTMLTableElement ? part.caption : null;
        const named = [caption, ...(part.ariaLabelledByElements ?? [])];
        // oxlint-disable-next-line effecttsgo/prefer-effect-array -- As above.
        const name = part.ariaLabel ?? named.map((heading) => heading?.textContent ?? "").join(" ");
        // oxlint-disable-next-line effecttsgo/prefer-effect-string -- Nor this.
        return name.trim() === "" ? [part.outerHTML] : [];
      }),
    ),
  ).pipe(
    Effect.repeat({ while: Array.isReadonlyArrayNonEmpty, schedule: Schedule.spaced("50 millis"), times: 100 }),
    Effect.map(Array.map((html) => `has no name: ${String.takeLeft(200)(html)}`)),
  );

/**
 * What keeps people from using a page, or from reading a mail: what is not accessible, what cannot be pressed, and what
 * does not fit on a small screen. It stays narrow.
 */
export const obstacles = Effect.fn("obstacles")(function* (page: Page, kind: "mail" | "page" = "page") {
  // Axe names a field only by what can be seen of its label, and a dialog that is still opening shows nothing yet.
  const violations = yield* inStillness(page, () => inaccessible(page, kind === "mail" ? ofPrograms : {}));
  const coveredWhenWide = yield* covered(page);
  const astray = yield* adrift(page);
  // The tables of a mail only place its parts.
  const uncalled = kind === "mail" ? [] : yield* nameless(page);
  yield* asked(() => page.setViewportSize(narrow));
  const overflow = yield* asked(() => page.evaluate("document.documentElement.scrollWidth > window.innerWidth"));
  const unnamed = yield* headless(page);
  const together = yield* runTogether(page);
  return [
    ...pipe(
      violations,
      Array.filter(({ html, id }) => !(id === "scrollable-region-focusable" && isFocusable(html))),
      Array.map(({ help, html }) => `${help}: ${String.takeLeft(200)(html)}`),
    ),
    ...Array.map(Array.union(coveredWhenWide, yield* covered(page)), (html) => `lies below something else: ${html}`),
    ...astray,
    ...uncalled,
    ...unnamed,
    ...together,
    ...(overflow === true ? [`does not fit on a small screen: ${String.takeLeft(200)(yield* beyond(page))}`] : []),
  ];
});
