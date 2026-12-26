import { assert, describe, it } from "@effect/vitest";
import { Array, String, Struct } from "effect";

import { around, asCode, before, begunName, inserted, namedSo, quoted } from "#components/Insertion";

/** A text in which brackets stand around what is selected. */
const selected = ({ end, start, text }: { readonly text: string; readonly start: number; readonly end: number }) =>
  `${String.slice(0, start)(text)}[${String.slice(start, end)(text)}]${String.slice(end)(text)}`;

/** The name that has begun where the cursor is, which is at the end if nothing else is said. */
const at = (text: string, end = text.length) => begunName(text, { start: end, end });

describe("Insertion", () => {
  it("puts a text where the cursor is, and what comes after it behind", () => {
    assert.strictEqual(
      selected(inserted("Dear Lena, bye", "thank you. ", { start: 11, end: 11 })),
      "Dear Lena, thank you. []bye",
    );
  });

  it("replaces what is selected", () => {
    assert.strictEqual(selected(inserted("one two three", "2", { start: 4, end: 7 })), "one 2[] three");
  });

  it("begins a paragraph below what is there if nobody has been in the field", () => {
    assert.strictEqual(selected(inserted("Draft", "Text", null)), "Draft\n\nText[]");
    assert.strictEqual(selected(inserted("", "Text", null)), "Text[]");
  });

  it("stays within the text when that is shorter by now", () => {
    assert.strictEqual(selected(inserted("ab", "c", { start: 9, end: 9 })), "abc[]");
  });

  it("knows a name that somebody has begun behind an @, and an address of mail from one", () => {
    assert.deepStrictEqual(at("Ask @"), { start: 4, part: "" });
    assert.deepStrictEqual(at("Ask @Grace H, please", 12), { start: 4, part: "Grace H" });
    assert.isNull(at("bo@Gr"));
    assert.isNull(at("Ask @ "));
    assert.isNull(begunName("Ask @Gr", { start: 5, end: 7 }), "what is selected is about to be replaced");
  });

  it("offers those who are called so, by any part of their name, until it is one of them", () => {
    const people = [{ name: "Grace Hopper" }, { name: "Ann" }, { name: "Ann Lee" }];
    const names = (part: string) => Array.map(namedSo(people, part), Struct.get("name"));
    assert.deepStrictEqual(names("gr"), ["Grace Hopper"]);
    assert.deepStrictEqual(names("Hop"), ["Grace Hopper"]);
    assert.deepStrictEqual(names("An"), ["Ann", "Ann Lee"]);
    assert.deepStrictEqual(names("Ann"), []);
    assert.deepStrictEqual(names("Ann l"), ["Ann Lee"]);
  });

  it("sets marks around what is selected, or where the cursor is", () => {
    assert.strictEqual(selected(around("**")("not now", { start: 4, end: 7 })), "not **[now]**");
    assert.strictEqual(selected(around("[", "](https://)")("", null)), "[[]](https://)");
  });

  it("gives lines of code a block of their own", () => {
    assert.strictEqual(selected(asCode("run ls", { start: 4, end: 6 })), "run `[ls]`");
    assert.strictEqual(selected(asCode("a\nb", { start: 0, end: 3 })), "```\n[a\nb]\n```");
  });

  it("begins every line that is selected with a mark, in a paragraph of its own", () => {
    assert.strictEqual(
      selected(before("- ")("Try:\none\ntwo\nthen", { start: 5, end: 12 })),
      "Try:\n\n- one\n- two[]\nthen",
    );
    assert.strictEqual(selected(before("> ")("", null)), "> []");
  });

  it("quotes what somebody has said", () => {
    assert.strictEqual(quoted("Hello\n\nIt fails.\n"), "> Hello\n>\n> It fails.\n\n");
  });
});
