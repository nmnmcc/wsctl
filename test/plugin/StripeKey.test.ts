/** What the guide says that a key of Stripe has to be allowed. */
import { NodeServices } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { Array, Effect, FileSystem, Record, String } from "effect";

import { permissions } from "../../plugins/stripe/src/Client.ts";

layer(NodeServices.layer)("The permissions of a key of Stripe", (it) => {
  it.effect("are in the guide, each that wsctl needs and no other", () =>
    Effect.gen(function* () {
      const files = yield* FileSystem.FileSystem;
      const guide = yield* files.readFileString("docs/integrations.md");
      const [, rest = ""]: ReadonlyArray<string> = String.split(guide, "#### Permissions at Stripe\n");
      const [section] = String.split(rest, "\n#### ");
      const inTables = Array.map(
        Array.fromIterable(String.matchAll(/^\| ([^|]+?) +\| (Read|Write) +\|/gm)(section)),
        ([, name = "", access = ""]) => `${name}: ${access}`,
      );
      const inSentence = Array.map(
        Array.fromIterable(String.matchAll(/\*\*(Tax [^*]+)\*\* to (read|write)/g)(section)),
        ([, name = "", access = ""]) => `${name}: ${String.capitalize(access)}`,
      );
      const needed = Array.map(Record.values(permissions), ([name, access]) => `${name}: ${access}`);
      assert.sameMembers([...inTables, ...inSentence], Array.dedupe(needed));
    }),
  );
});
