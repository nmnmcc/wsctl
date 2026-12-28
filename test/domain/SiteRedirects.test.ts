import { assert, describe, it } from "@effect/vitest";
import { Array, Schema } from "effect";

import { isCircle, leading, SitePath, type SiteRedirect } from "#domain/SiteRedirects";
import { HostName } from "#domain/Text";

const to = (path: string, url: string, withRest = true): SiteRedirect => ({
  path,
  url: new URL(url),
  isPermanent: true,
  withRest,
});
const redirects = [
  to("/", "https://example.org"),
  to("/catalogue", "https://shop.example.org/2027"),
  to("/catalogue/old", "https://example.org/archive", false),
];
const domain = HostName.make("example.com");

describe("The redirects of a website", () => {
  it("lead on whatever stands below them, by the one that says the most", () => {
    const seen = (path: string) => leading(redirects, path)?.href;
    assert.strictEqual(seen("/catalogue"), "https://shop.example.org/2027");
    assert.strictEqual(seen("/catalogue/winter"), "https://shop.example.org/2027/winter");
    assert.strictEqual(seen("/catalogue/old"), "https://example.org/archive");
    assert.strictEqual(seen("/catalogue/old/1999"), "https://shop.example.org/2027/old/1999");
    // It is another address, although it begins with the same letters.
    assert.strictEqual(seen("/catalogues"), "https://example.org/catalogues");
    assert.strictEqual(seen("/"), "https://example.org/");
    assert.isNull(leading(Array.drop(redirects, 1), "/about"));
  });

  it("have a path that means nothing else to a web server", () => {
    const isPath = Schema.is(SitePath);
    assert.isTrue(Array.every(["/", "/catalogue", "/a/b.html", "/~mira/", "/a-b_c"], isPath));
    assert.isFalse(
      Array.some(
        ["", "catalogue", "/a b", "//example.org", "/a//b", "/a?b", "/(.*)", "/a\n/b", '/"', "/é", "/%0a"],
        isPath,
      ),
    );
  });

  it("do not lead back to where they begin", () => {
    assert.isTrue(isCircle(domain, to("/", "https://www.example.com/start")));
    assert.isTrue(isCircle(domain, to("/catalogue", "http://example.com/catalogue/new")));
    assert.isFalse(isCircle(domain, to("/catalogue", "https://example.com/shop")));
    assert.isFalse(isCircle(domain, to("/", "https://shop.example.com")));
    assert.isFalse(isCircle(domain, to("/", "https://example.com/start", false)));
  });
});
