import { assert, it } from "@effect/vitest";
import { DateTime } from "effect";

import { clocksOf, orUtc } from "#domain/Zones";

it("The clocks of a zone that is newer than what looks for it are not known, and those of Greenwich stand in for them", () => {
  assert.isNull(clocksOf("America/Nowhere"));
  assert.strictEqual(DateTime.zoneToString(orUtc(clocksOf("America/Nowhere"))), "UTC");
  assert.strictEqual(DateTime.zoneToString(orUtc(clocksOf("Asia/Tokyo"))), "Asia/Tokyo");
});
