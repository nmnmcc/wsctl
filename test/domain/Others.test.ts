/** What visitors are asked about scripts of other makers, and for how much their answer counts. */
import { assert, describe, it } from "@effect/vitest";
import { Schema } from "effect";

import { countingScript, learntBy, OwnScript, ownScriptAs, questionOf } from "#domain/Others";

const chat: OwnScript = {
  isOn: true,
  name: "Chat",
  code: "start()",
  hosts: ["chat.example"],
  asks: true,
  styles: false,
  identifies: false,
};
const asked = (changes: Partial<OwnScript> = {}) => questionOf([ownScriptAs({ ...chat, ...changes })]);

describe("The question about scripts of other makers", () => {
  it("says of each what it learns", () => {
    assert.deepStrictEqual(learntBy(ownScriptAs(chat)), ["visits"]);
    assert.deepStrictEqual(learntBy(ownScriptAs({ ...chat, identifies: true })), ["visits", "person"]);
    const service = { _tag: "Google", measurementId: "G-ABC123" } as const;
    const google = countingScript(service, { asks: true, orders: true });
    assert.deepStrictEqual(learntBy(google), ["visits", "orders"]);
    assert.deepStrictEqual(learntBy(countingScript(service, { asks: true, orders: false })), ["visits"]);
    assert.include(google.hosts, "*.google-analytics.com");
  });

  it("is another one once a script learns more or talks to somebody else, so that an earlier answer does not count", () => {
    assert.notStrictEqual(asked({ identifies: true }), asked());
    assert.notStrictEqual(asked({ hosts: ["chat.example", "ads.example"] }), asked());
    assert.notStrictEqual(asked({ name: "Help" }), asked());
    // What it does on the page without telling anybody is no question of consent.
    assert.strictEqual(asked({ code: "begin()", styles: true }), asked());
  });

  it("is not about a script without code, as there is none", () => {
    assert.isTrue(Schema.is(OwnScript)(chat));
    assert.isFalse(Schema.is(OwnScript)({ ...chat, code: "" }));
  });

  it("leaves out what runs without being asked about", () => {
    assert.strictEqual(asked({ asks: false }), "");
  });
});
