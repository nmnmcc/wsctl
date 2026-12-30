import { assert, describe, it } from "@effect/vitest";

import { reportOf } from "#cli/Plugins";
import type { Found } from "#server/plugins/Loader";

const own = {
  name: "stripe",
  source: "bundled",
  origin: "@nmnmcc/wsctl-stripe",
  version: "0.1.0",
  problems: [],
} satisfies Partial<Found>;
const pay = {
  name: "acme-pay",
  source: "npm",
  origin: "@acme/wsctl-pay@^1",
  version: "1.4.0",
  problems: [],
} satisfies Partial<Found>;

describe("What is said of the plugins of an installation", () => {
  it("names each that was added, and counts those that come with wsctl", () => {
    assert.deepStrictEqual(reportOf([own, { ...own, name: "openprovider" }, pay]), [
      "acme-pay 1.4.0 (npm, @acme/wsctl-pay@^1): loads",
      "Of those that come with wsctl, 2 load",
    ]);
  });

  it("names every one that does not load, with all reasons", () => {
    const problems = ["It has no English text.", "Its name is taken."];
    assert.deepStrictEqual(reportOf([own, { ...own, name: "openprovider", problems }, { ...pay, problems }]), [
      "openprovider 0.1.0 (bundled, @nmnmcc/wsctl-stripe): cannot be loaded",
      "  It has no English text.",
      "  Its name is taken.",
      "acme-pay 1.4.0 (npm, @acme/wsctl-pay@^1): cannot be loaded",
      "  It has no English text.",
      "  Its name is taken.",
      "Of those that come with wsctl, 1 load",
    ]);
  });
});
