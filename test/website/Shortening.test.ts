/** A type on a page about the source is no longer than somebody can read. */
import { assert, describe, it } from "@effect/vitest";
import { Array, pipe, String } from "effect";

import { screen, shortened } from "#website/Shortening";

/** An object with a field for each of some names, all of the same type. */
const object = (names: ReadonlyArray<string>, type: string) =>
  `{ ${pipe(
    Array.map(names, (name) => `readonly ${name}: ${type};`),
    Array.join(" "),
  )} }`;

const many = Array.makeBy(100, (index) => `field${index}`);

describe("A type on a page about the source", () => {
  it("is whole if a screen has room for it", () => {
    const type = `Effect.Effect<${object(["id", "name"], object(["text"], "string"))}, NotFound, Database>`;
    assert.strictEqual(shortened(type), type);
  });

  it("has as many levels as a screen has room for, and says where something is left out", () => {
    const deep = object(["day"], object(many, object(["amount"], "number")));
    const type = `(id: string) => Effect.Effect<${object(["entry", "related"], deep)}, NotFound, Database>`;
    assert.isAbove(type.length, screen);
    assert.strictEqual(
      shortened(type),
      "(id: string) => Effect.Effect<{ readonly entry: { readonly day: { /* … */ }; }; " +
        "readonly related: { readonly day: { /* … */ }; }; }, NotFound, Database>",
    );
  });

  it("says once that alternatives are left out, and keeps what has nothing in it", () => {
    const alternatives = pipe(
      Array.map(many, (name) => object([name], object(["text"], "string"))),
      Array.join(" | "),
    );
    assert.strictEqual(
      shortened(`{ readonly one: ${alternatives} | null; readonly none: {}; }`),
      "{ readonly one: { /* … */ } | null; readonly none: {}; }",
    );
  });

  it("keeps what is in no object, however long it is", () => {
    const names = pipe(
      Array.map(many, (name) => `"${name} that somebody may have"`),
      Array.join(" | "),
    );
    const type = `(name: ${names}, about: ${object(many, "string")}) => void`;
    assert.strictEqual(shortened(type), `(name: ${names}, about: { /* … */ }) => void`);
  });

  it("does not take a brace in a text for the beginning of an object", () => {
    const few = Array.take(many, 30);
    const type = object(few, `${object(["open", "begin", "other"], `"{" | "\\"{"`)} | \`{\${string}\``);
    assert.strictEqual(shortened(type), object(few, "{ /* … */ } | `{${string}`"));
  });

  it("does as well for a type that nobody could ever read", () => {
    const endless = Array.reduce(Array.makeBy(4000, String.String), "string", (type) => object(["next"], type));
    assert.isAtMost(shortened(endless).length, screen);
  });
});
