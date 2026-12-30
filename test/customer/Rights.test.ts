import { assert, describe, it } from "@effect/vitest";

import { websiteAt } from "#customer/pages/services/Rights";
import { HostName } from "#domain/Text";

const site = { domain: HostName.make("example.com"), isWebsite: true, status: "active" } as const;

describe("The website of a service", () => {
  it("is seen where its domain leads to it, and nowhere while that is still on its way", () => {
    assert.strictEqual(websiteAt({ ...site, registration: null }), "https://example.com");
    assert.strictEqual(websiteAt({ ...site, registration: { status: "active" } }), "https://example.com");
    for (const status of ["pending", "pending_registration", "pending_transfer"] as const) {
      assert.isNull(websiteAt({ ...site, registration: { status } }));
    }
  });

  it("is nowhere if it is none, has no domain, or is off", () => {
    assert.isNull(websiteAt({ ...site, registration: null, isWebsite: false }));
    assert.isNull(websiteAt({ ...site, registration: null, domain: null }));
    assert.isNull(websiteAt({ ...site, registration: null, status: "suspended" }));
  });
});
