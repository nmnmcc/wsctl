/**
 * What the own websites of the operator get from wsctl: a script that shows
 * names, descriptions and prices of the store on their pages, and answers of
 * the store to the browsers that show them. Those that sell also get what it
 * takes to sign in, to order and to pay. Other sites do not get these answers.
 */
import { Array, Effect, Option, Record, Schema, String } from "effect";
import { Cookies, Headers, HttpEffect, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import { accountHeader, customerCookie, fromHeader, knownCookie, signInCookie } from "#domain/api/Access";
import { proofHeader } from "#domain/Captcha";
import { Language } from "#domain/Language";
import { addressIn } from "#domain/Site";
import { keptHeaders } from "#domain/Websites";

import { AtWebsite } from "../AtWebsite.ts";
import type { Database } from "../database/Database.ts";
import { office } from "../Operation.ts";
import { Site } from "../Site.ts";
import { Tallies } from "../Tallies.ts";
import { readableByCustomers } from "../Wording.ts";

/** The answers of the store that are the same for everyone, and only read. */
const isStore = (url: string): boolean => /^\/api\/store(\/|\?|$)/.test(url) && !String.includes("/quotes")(url);

/** What such a page keeps in a header of its own, by the cookie in which the pages of wsctl have the same. */
const kept = [
  [keptHeaders.session, customerCookie.key],
  [keptHeaders.signIn, signInCookie.key],
  [keptHeaders.known, knownCookie.key],
] as const;

const readBy = (origin: string) => ({ "access-control-allow-origin": origin, vary: "origin" });

/** What a page of a website that sells may send and read, which its browser asks before the first call. */
const allowed = {
  "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE",
  "access-control-allow-headers": Array.join(
    ["content-type", "idempotency-key", accountHeader, fromHeader, proofHeader, ...Array.map(kept, ([name]) => name)],
    ", ",
  ),
  "access-control-max-age": "600",
};
const exposed = Array.join(["retry-after", ...Array.map(kept, ([name]) => name)], ", ");

/** A request with what the page has kept where everything else looks for it. Whatever else it tells of who asks is not read. */
const asHere = (request: HttpServerRequest.HttpServerRequest) => {
  const cookies = Array.flatMap(kept, ([name, key]) => {
    const value = request.headers[name] ?? "";
    return value === "" ? [] : [`${key}=${encodeURIComponent(value)}`];
  });
  return request.modify({
    headers: Headers.set(
      Headers.removeMany(request.headers, ["authorization", "cookie"]),
      "cookie",
      Array.join(cookies, "; "),
    ),
  });
};

/** An answer that a page of a website that sells can read, with what it has to keep, as its browser keeps no cookie for it. */
const readable = (response: HttpServerResponse.HttpServerResponse, origin: string) => {
  const said = Array.flatMap(kept, ([name, key]) =>
    Option.match(Cookies.get(response.cookies, key), {
      onNone: () => [],
      onSome: ({ value }) => [[name, value] as const],
    }),
  );
  return HttpServerResponse.setHeaders(HttpServerResponse.replaceCookies(response, Cookies.empty), {
    ...readBy(origin),
    ...Record.fromEntries(said),
    "access-control-expose-headers": exposed,
  });
};

/**
 * Lets the browser give the answers of the store to a page of one of the websites, and to one of a website that sells also
 * those of the calls that it may make for whoever is there. It stands before the API alone.
 */
export const shared = HttpRouter.middleware(
  Effect.gen(function* () {
    const { url: own } = yield* Site;
    const services = yield* Effect.context<Database | Tallies>();
    return (httpEffect) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const { headers, method, url } = request;
        const origin = headers["origin"];
        // The pages here have cookies. If they were taken for another website, nobody could take that back.
        if (origin === undefined || origin === own.origin) return yield* httpEffect;
        const { settings } = yield* Effect.provideContext(office, services);
        const found = Array.findFirst(settings.websites, (website) => website.url.origin === origin);
        if (Option.isNone(found)) return yield* httpEffect;
        const { sells } = found.value;
        if (sells && method === "OPTIONS") {
          return HttpServerResponse.empty({ status: 204, headers: { ...readBy(origin), ...allowed } });
        }
        if (!sells && (method !== "GET" || !isStore(url))) return yield* httpEffect;
        yield* Effect.provideContext(
          Tallies.use(({ ask }) => ask(origin)),
          services,
        );
        if (!sells) return HttpServerResponse.setHeaders(yield* httpEffect, readBy(origin));
        const response = yield* httpEffect.pipe(
          Effect.provideService(HttpServerRequest.HttpServerRequest, asHere(request)),
          Effect.provideService(AtWebsite, origin),
        );
        // The cookies are only there once everything else has had its say.
        yield* HttpEffect.appendPreResponseHandler((_, answer) => Effect.succeed(readable(answer, origin)));
        return response;
      });
  }),
).layer;

const Wanted = Schema.Struct({ store: Schema.String, languages: Schema.Array(Language), language: Language });
const encode = Schema.encodeEffect(Schema.fromJsonString(Wanted));

const scriptPath = "/embed.js";

/** Fills elements of a page with text, never with markup, in the language of the page as far as wsctl has it. */
const filling = `
const languageOf = (element) => {
  const wanted = (element.closest("[lang]")?.getAttribute("lang") ?? "").toLowerCase();
  const [first] = wanted.split("-");
  if (first === "zh") return /^zh-(hant|tw|hk|mo)/.test(wanted) ? "zh-Hant" : "zh-Hans";
  return (
    settings.languages.find((language) => language.toLowerCase() === wanted) ??
    settings.languages.find((language) => language.split("-")[0] === first) ??
    settings.language
  );
};
const answers = new Map();
const ask = (path, element) => {
  const url = new URL(path, settings.store);
  url.searchParams.set("language", languageOf(element));
  if (element.dataset.wsctlCurrency) url.searchParams.set("currency", element.dataset.wsctlCurrency);
  if (!answers.has(url.href)) {
    answers.set(
      url.href,
      fetch(url).then((answer) => {
        if (!answer.ok) throw new Error(url + " answered " + answer.status);
        return answer.json();
      }),
    );
  }
  return answers.get(url.href);
};
const money = (element, amount, { code, decimals }) =>
  new Intl.NumberFormat(languageOf(element), {
    style: "currency",
    currency: code,
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amount / 10 ** decimals);
const said = (element, { language, text }) => {
  if (language !== languageOf(element)) element.lang = language;
  return text;
};
const ofProducts = {
  price: (element, { currency, offers }) => {
    const offer = offers.find(({ cycle }) => cycle === element.dataset.wsctlCycle) ?? offers[0];
    return money(element, offer.price, currency);
  },
  name: (element, { name }) => said(element, name),
  description: (element, { description }) => said(element, description),
};
for (const [what, fill] of Object.entries(ofProducts)) {
  for (const element of document.querySelectorAll("[data-wsctl-" + what + "]")) {
    const slug = element.getAttribute("data-wsctl-" + what);
    ask("products/" + encodeURIComponent(slug), element).then((product) => {
      element.textContent = fill(element, product);
    }, console.error);
  }
}
for (const table of document.querySelectorAll("table[data-wsctl-extensions]")) {
  ask("extensions", table).then(({ currency, extensions }) => {
    const rows = extensions.map(({ extension, prices }) => {
      const year = prices.find(({ years }) => years === 1);
      const row = document.createElement("tr");
      const name = document.createElement("th");
      name.scope = "row";
      name.textContent = extension;
      row.append(name);
      for (const fee of ["register", "transfer", "renew"]) {
        const cell = document.createElement("td");
        const price = year?.[fee] ?? null;
        cell.textContent = price === null ? "–" : money(table, price, currency);
        row.append(cell);
      }
      return row;
    });
    (table.tBodies[0] ?? table.createTBody()).replaceChildren(...rows);
  }, console.error);
}
`;

const script = Effect.gen(function* () {
  const { settings } = yield* office;
  const { url } = yield* Site;
  const wanted = yield* Effect.orDie(
    encode({
      store: addressIn({ url: url.href }, "/api/store/"),
      languages: (yield* readableByCustomers(settings)).offered,
      language: settings.language,
    }),
  );
  return HttpServerResponse.text(`"use strict";\n{\nconst settings = ${wanted};\n${filling}}\n`, {
    contentType: "text/javascript; charset=utf-8",
    headers: { "cache-control": "public, max-age=300" },
  });
});

export const layer = HttpRouter.add("GET", scriptPath, script);
