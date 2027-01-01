import { assert, describe, it } from "@effect/vitest";
import { Array, Effect, Schema, String, Struct } from "effect";
import { Cookies, HttpServerRequest, HttpServerResponse } from "effect/http";

import { NetworkIssueId } from "#domain/Ids";
import { cookieNames, cookieOf, type Preference } from "#domain/Preferences";
import { Settings } from "#domain/Settings";
import { CountryCode } from "#domain/Text";
import { closedIssuesOf, firstWeekdayOf, readingOf, remembering } from "#server/http/Reader";
import { readableByCustomers } from "#server/Wording";

/** What the server learns from a browser that keeps this. */
const closed = (value: string) => {
  const [cookie] = String.split(Cookies.serializeCookie(cookieOf("closedIssues", value)), ";");
  return closedIssuesOf(HttpServerRequest.fromWeb(new Request("https://my.example.com/", { headers: { cookie } })));
};

/** What the server has a browser keep that comes with this link, to a page that has some of it for itself. */
const keptOf = (search: string, own: ReadonlyArray<string> = []) => {
  const request = HttpServerRequest.fromWeb(new Request(`https://my.example.com/store?${search}`));
  const { headers } = HttpServerResponse.toWeb(remembering(request, HttpServerResponse.empty(), own));
  return Array.map(headers.getSetCookie(), (cookie) => String.split(cookie, ";")[0]);
};

const attributes = ["Max-Age=31536000", "Path=/", "Secure", "SameSite=Lax"];

const firstWeekdayIn = (region: string) => firstWeekdayOf({ language: "en", region: CountryCode.make(region) });

describe("The week of a reader", () => {
  it("begins with the day that is usual where they are", () => {
    assert.deepStrictEqual(Array.map(["US", "IS", "AE", "GB", "MV", "EG"], firstWeekdayIn), [0, 0, 1, 1, 5, 6]);
  });

  it("begins as international conventions have it for English from nowhere, and else where the language is at home", () => {
    assert.strictEqual(firstWeekdayOf({ language: "en", region: null }), 1);
    assert.strictEqual(firstWeekdayOf({ language: "ja", region: null }), 0);
  });
});

describe("Where a reader is", () => {
  /** What is known of somebody whose browser sends these headers. */
  const readBy = Effect.fnUntraced(function* (headers: Record<string, string>, region: string | null = null) {
    const settings = yield* Schema.decodeEffect(Settings)({});
    const request = HttpServerRequest.fromWeb(new Request("https://my.example.com/store", { headers }));
    const account = region === null ? null : { language: "en" as const, region: CountryCode.make(region) };
    return Struct.pick(readingOf(request, settings, yield* readableByCustomers(settings), account), [
      "region",
      "country",
    ]);
  });
  const english = { "accept-language": "en-US" };

  it.effect("is nothing that the language of a browser says, which tells only how they read", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual<unknown>(yield* readBy(english), { region: "US", country: null });
    }),
  );

  it.effect("is what their account says, or else what they have chosen", () =>
    Effect.gen(function* () {
      const chosen = { ...english, cookie: "wsctl_country=FR" };
      assert.deepStrictEqual<unknown>(yield* readBy(chosen), { region: "US", country: "FR" });
      assert.deepStrictEqual<unknown>(yield* readBy(chosen, "DE"), { region: "DE", country: "DE" });
      // A browser that names no region writes as people do where they are.
      const plain = { "accept-language": "en", cookie: "wsctl_country=FR" };
      assert.deepStrictEqual<unknown>(yield* readBy(plain), { region: "FR", country: "FR" });
    }),
  );
});

describe("What a browser keeps of a reader", () => {
  it("is sent over encrypted connections only, whether the server or a page writes it", () => {
    const request = HttpServerRequest.fromWeb(new Request("https://my.example.com/?language=de"));
    const response = remembering(request, HttpServerResponse.empty(), []);
    const ofServer = HttpServerResponse.toWeb(response).headers.get("set-cookie") ?? "";
    const names: ReadonlyArray<Preference> = ["language", "currency", "country", "prices", "timeZone", "mode"];
    const ofPages = Array.map(names, (name) => Cookies.serializeCookie(cookieOf(name, "Europe/Berlin")));
    for (const cookie of [ofServer, ...ofPages]) assert.sameMembers(String.split(cookie, "; ").slice(1), attributes);
    assert.isTrue(String.startsWith("wsctl_language=de;")(ofServer));
  });

  it("is what a link asks for, unless nobody could mean it", () => {
    assert.deepStrictEqual(keptOf("country=FR&currency=EUR&prices=with_taxes"), [
      "wsctl_currency=EUR",
      "wsctl_country=FR",
      "wsctl_prices=with_taxes",
    ]);
    assert.deepStrictEqual(keptOf("country=France&currency=euro&prices=low&mode=dark"), []);
  });

  it("is nothing that a page says of itself, such as that it lists the customers of a country", () => {
    assert.deepStrictEqual(keptOf("country=FR&currency=EUR", ["country"]), ["wsctl_currency=EUR"]);
  });

  it("is read as it was written", () => {
    const [written] = String.split(Cookies.serializeCookie(cookieOf("timeZone", "Europe/Berlin")), ";");
    const read = Cookies.parseHeader(written);
    assert.strictEqual(read[cookieNames.timeZone], "Europe/Berlin");
  });

  it("names the notices that were closed, whatever else stands there", () => {
    const one = NetworkIssueId.make("0199a0b2-0000-7000-8000-000000000001");
    const other = NetworkIssueId.make("0199a0b2-0000-7000-8000-000000000002");
    assert.deepStrictEqual(closed(`${one} ${other}`), [one, other]);
    assert.deepStrictEqual(closed(`<b> ${other} 1`), [other]);
    assert.deepStrictEqual(closed(""), []);
  });
});
