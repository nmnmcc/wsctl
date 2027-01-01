import { Array, DateTime, Option, pipe, Predicate, Schema, String, Struct } from "effect";
import { Cookies, HttpServerRequest, HttpServerResponse } from "effect/http";

import { NetworkIssueId } from "#domain/Ids";
import { Language, OwnLanguage } from "#domain/Language";
import { cookieNames, cookieOf } from "#domain/Preferences";
import type { Settings } from "#domain/Settings";
import { Mode, type Reading } from "#domain/Site";
import { PricesListed } from "#domain/Store";
import { CountryCode, CurrencyCode } from "#domain/Text";
import { calledToday } from "#domain/Zones";
import { localeOf } from "#localization/Format";
import { accepted, languageFor, regionFor } from "#localization/Negotiation";

/**
 * How someone who asks for a page reads: in which language, by the conventions
 * of which place, in what time, and prices in which currency and with which taxes.
 */
import type { Readable } from "../Wording.ts";

declare global {
  namespace Intl {
    interface Locale {
      /** Only the server asks for it: browsers have not all known it for long. Monday is 1, and Sunday is 7. */
      readonly getWeekInfo: () => { readonly firstDay: number };
    }
  }
}

/** What someone has in their account. */
export interface Preferences {
  readonly language: Language;
  readonly region?: CountryCode | null;
  readonly timeZone?: string | null;
}

/** What a link can ask for, which the browser keeps from then on. */
const wishes = {
  language: Schema.is(Language),
  currency: Schema.is(CurrencyCode),
  country: Schema.is(CountryCode),
  prices: Schema.is(PricesListed),
};

/**
 * What a link asks for, as those do with which search engines find each translation. What the page has for itself in its
 * address (`own`) is about that page alone: a list of the customers in France makes nobody French.
 */
const askedOf = (
  name: string,
  request: HttpServerRequest.HttpServerRequest,
  own: ReadonlyArray<string>,
): Option.Option<string> =>
  Array.contains(own, name)
    ? Option.none()
    : Option.flatMapNullishOr(HttpServerRequest.toURL(request), (url) => url.searchParams.get(name));

/** What a link asks for, or else what the browser has kept. */
const wishOf = <A extends string>(
  preference: keyof typeof wishes,
  isOne: (value: unknown) => value is A,
  request: HttpServerRequest.HttpServerRequest,
  own: ReadonlyArray<string>,
): Option.Option<A> =>
  pipe(
    askedOf(preference, request, own),
    Option.filter(isOne),
    Option.orElse(() => Option.liftPredicate(request.cookies[cookieNames[preference]], isOne)),
  );

const isMode = Schema.is(Mode);

/** Whether whoever asks reads in the light or in the dark. */
export const modeOf = ({ cookies }: HttpServerRequest.HttpServerRequest): Mode =>
  Option.getOrElse(Option.liftPredicate(cookies[cookieNames.mode], isMode), () => "system");

const isZone = (name: string): boolean => Option.isSome(DateTime.zoneFromString(name));

/** The language that a request asks for. */
export const languageOf = (
  request: HttpServerRequest.HttpServerRequest,
  otherwise: Language,
  own: ReadonlyArray<string> = [],
  offered: ReadonlyArray<Language> = OwnLanguage.literals,
): Language =>
  pipe(
    wishOf("language", wishes.language, request, own),
    Option.filter((language) => Array.contains(offered, language)),
    Option.getOrElse(() => languageFor(accepted(request.headers["accept-language"]), otherwise, offered)),
  );

/** The day with which the week of a reader begins, as `Date` counts them: Sunday is 0. */
export const firstWeekdayOf = (reader: Pick<Reading, "language" | "region">): number =>
  new Intl.Locale(localeOf(reader)).getWeekInfo().firstDay % 7;

export const readingOf = (
  request: HttpServerRequest.HttpServerRequest,
  settings: Settings,
  { here, offered, otherwise }: Readable,
  account: Preferences | null,
  own: ReadonlyArray<string> = [],
): Reading => {
  const tags = accepted(request.headers["accept-language"]);
  const ownTime = pipe(
    Array.make(account?.timeZone, request.cookies[cookieNames.timeZone]),
    Array.filter(Predicate.isNotNullish),
    Array.findFirst(isZone),
    Option.map(calledToday),
  );
  const language =
    account !== null && Array.contains(here, account.language)
      ? account.language
      : languageOf(request, otherwise, own, offered);
  // The region that a browser names is about how somebody writes, and who reads English is anywhere.
  const country = account?.region ?? Option.getOrNull(wishOf("country", wishes.country, request, own));
  // Where they are says how they write as long as nothing else does.
  const region = account?.region ?? regionFor(tags, language) ?? country;
  return {
    language,
    region,
    firstWeekday: firstWeekdayOf({ language, region }),
    timeZone: Option.getOrElse(ownTime, () => DateTime.zoneToString(settings.timeZone)),
    isOwnTime: Option.isSome(ownTime),
    currency: Option.getOrNull(wishOf("currency", wishes.currency, request, own)),
    country,
    prices: Option.getOrNull(wishOf("prices", wishes.prices, request, own)),
    mode: modeOf(request),
  };
};

/** The issues of the network whose notices were closed in this browser. */
export const closedIssuesOf = ({ cookies }: HttpServerRequest.HttpServerRequest): ReadonlyArray<NetworkIssueId> =>
  Array.filter(String.split(" ")(cookies[cookieNames.closedIssues] ?? ""), Schema.is(NetworkIssueId));

/** Keeps what a link asked for. */
export const remembering = (
  request: HttpServerRequest.HttpServerRequest,
  response: HttpServerResponse.HttpServerResponse,
  own: ReadonlyArray<string>,
): HttpServerResponse.HttpServerResponse =>
  HttpServerResponse.updateCookies(response, (kept) =>
    Array.reduce(Struct.keys(wishes), kept, (all, wish) =>
      Option.match(Option.filter(askedOf(wish, request, own), wishes[wish]), {
        onNone: () => all,
        onSome: (chosen) => Cookies.setCookie(all, cookieOf(wish, chosen)),
      }),
    ),
  );
