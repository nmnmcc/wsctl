/** Where what is done stands in the records of a customer. */
import { assert, describe, it } from "@effect/vitest";
import { Array, Struct } from "effect";

import { doingsIn } from "#domain/Hooks";
import { doingsOf, RecordPart } from "#domain/Logs";

describe("The records of a customer", () => {
  it("have what is done with tickets, bills, sign-ins and details in one part each, and nothing in two", () => {
    const parts = Array.map(RecordPart.literals, doingsOf);
    const areas = Array.map(["support", "billing", "customers", "logs"] as const, doingsIn);
    assert.sameMembers(
      Array.flatMap(parts, Struct.get("events")),
      Array.dedupe(Array.flatMap(areas, Struct.get("events"))),
    );
    assert.sameMembers(Array.flatMap(parts, Struct.get("records")), Array.flatMap(areas, Struct.get("records")));
  });

  it("have a note with the notes, a file with the files, and a message with the mails", () => {
    assert.include(doingsOf("notes").events, "NoteAdded");
    assert.include(doingsOf("files").events, "AccountFileAdded");
    assert.include(doingsOf("mails").events, "MessageSent");
    assert.include(doingsOf("access").events, "SignedIn");
  });
});
