/**
 * What somebody gets whom wsctl could not answer. It stands around everything else, as what goes wrong may do so before
 * a page or a call has begun: only the database knows whether a visitor is kept out, or a kept answer still holds.
 */
import { Array, type Cause, Effect, Option, String } from "effect";
import type { Digest } from "effect/crypto";
import { HttpRouter, HttpServerRequest, HttpServerRespondable, HttpServerResponse } from "effect/http";
import { HttpApiError } from "effect/http-api";
import { HtmlServer } from "effect/ui/html";

import { Away } from "#components/Away";
import { isOwn } from "#domain/Language";
import { languagesOffered } from "#domain/Settings";

import { type Database, silenceIn } from "../database/Database.ts";
import { lastRules } from "../Operation.ts";
import * as PageTexts from "../PageTexts.ts";
import { Site } from "../Site.ts";
import { Assets } from "./Assets.ts";
import * as Look from "./Look.ts";
import { bare } from "./Policy.ts";
import { apology, isAnswered, unavailable } from "./Protocol.ts";
import { languageOf, modeOf } from "./Reader.ts";

const isCall = String.startsWith("/api/");
const isOfStaff = (url: string) => /^\/(?:api\/staff|admin)(?:[/?]|$)/u.test(url);

/**
 * The page of a moment in which there is no other. It knows the company by the rules that were read last. What they do not
 * say, such as where the logo is, is as far away as all else, and before anybody has read any there is only the address.
 * So is whether the plugin of a language is on, and it speaks those of wsctl alone.
 */
const awayPage = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const { styles, vite } = yield* Assets;
  const { url } = yield* Site;
  const isStaff = isOfStaff(request.url);
  const settings = yield* lastRules;
  const { brandCorners: corners, companyName: name } = settings ?? { brandCorners: "sharp", companyName: url.host };
  const language =
    isStaff || settings === null
      ? languageOf(request, "en")
      : languageOf(
          request,
          isOwn(settings.language) ? settings.language : "en",
          [],
          Array.filter(languagesOffered(settings), isOwn),
        );
  const { shared } = yield* PageTexts.forCustomers(language, "en");
  const { common, denial } = shared;
  const { head, html, htmlAttributes } = yield* HtmlServer.renderToHtml(
    Away,
    {
      language,
      mode: modeOf(request),
      company: isStaff ? null : { name, corners },
      title: denial.unavailable,
      hint: isStaff ? denial.unavailableHere : null,
      retry: common.retry,
    },
    { static: true },
  );
  const sheets = [
    styles({ side: isStaff ? "staff" : "customer", page: "Away", language }),
    Look.colorsWithin(isStaff ? null : settings),
  ];
  return HttpServerResponse.text(
    `<!doctype html><html ${htmlAttributes}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${head}${Array.join(sheets, "")}</head><body>${html}</body></html>`,
    {
      status: 503,
      contentType: "text/html; charset=utf-8",
      headers: { "content-language": language, "content-security-policy": bare(vite), "x-robots-tag": "noindex" },
    },
  );
}).pipe(Effect.scoped);

/** Says that nothing can be answered for now, or else apologizes for a mistake, in plain text, as pages may be what does not work. */
export const answered = Effect.fnUntraced(
  function* (cause: Cause.Cause<unknown>) {
    const { url } = yield* HttpServerRequest.HttpServerRequest;
    if (Option.isSome(silenceIn(cause))) {
      const problem = yield* unavailable(cause);
      return isCall(url) ? yield* HttpServerRespondable.toResponse(problem) : yield* awayPage;
    }
    const { code: instance, language, text } = yield* apology(cause, isOfStaff(url) ? "staff" : "customer");
    return isCall(url)
      ? yield* HttpServerRespondable.toResponse(new HttpApiError.InternalServerErrorProblem({ instance, detail: text }))
      : HttpServerResponse.text(text, { status: 500, headers: { "content-language": language } });
  },
  Effect.map(HttpServerResponse.setHeader("cache-control", "no-store")),
);

export const layer = HttpRouter.middleware(
  Effect.map(
    Effect.context<Assets | Database | Digest.Digest | Site>(),
    (services) => (httpEffect) =>
      Effect.catchCauseIf(
        httpEffect,
        (cause) => !isAnswered(cause),
        (cause) => Effect.provideContext(answered(cause), services),
      ),
  ),
).layer;
