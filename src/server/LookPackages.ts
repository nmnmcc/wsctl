/** The look as one file: how it leaves an installation, and how it comes into another one. */
import { Array, Effect, Option, Record, Schema, Stream, String, Struct } from "effect";

import { Refused } from "#domain/Errors";
import { type LookFile, LookFileKind } from "#domain/Look";
import { LookPackage } from "#domain/LookPackage";
import { ofIssue } from "#domain/Problem";

import * as Look from "./Look.ts";
import { inquiry, operation } from "./Operation.ts";
import * as Settings from "./Settings.ts";

const Written = Schema.fromJsonString(LookPackage);
const write = Schema.encodeEffect(Written);
const read = Schema.decodeEffect(Written);

const contentOf = (file: LookFile | null) =>
  file === null
    ? Effect.succeed(null)
    : Look.content(file.id).pipe(
        Effect.flatMap(({ content }) => Stream.mkUint8Array(content)),
        Effect.map((content) => ({ name: file.name, content })),
        Effect.orDie,
      );

/** The look as it would be if the draft held, as whoever exports it sees it there. */
export const written = Effect.gen(function* () {
  const rules = yield* inquiry(Settings.proposed);
  const files = yield* Effect.all(Record.map(Struct.pick(rules, LookFileKind.literals), contentOf));
  return yield* Effect.orDie(
    write({ wsctl: "look", files, rules: Struct.pick(rules, Struct.keys(LookPackage.fields.rules.fields)) }),
  );
}).pipe(Effect.withSpan("LookPackages.written"));

/**
 * Has a look wait in the draft, where it can be seen before it is published. Its files are taken in like any that somebody
 * sends, so nothing comes in with them that would be turned down otherwise.
 */
export const take = Effect.fn("LookPackages.take")(function* (text: string) {
  const { files, rules } = yield* Effect.catchTag(read(text), "SchemaError", ({ issue }) => {
    // Whoever has written into the file by hand is told where.
    const where = Array.findFirst(ofIssue(issue).keys(), String.isNonEmpty);
    return new Refused({
      rule: "look_unreadable",
      ...Option.match(where, { onNone: () => ({}), onSome: (detail) => ({ detail }) }),
    });
  });
  const taken = yield* Effect.forEach(
    Array.filter(LookFileKind.literals, (kind) => files[kind] !== undefined),
    Effect.fnUntraced(function* (kind: LookFileKind) {
      const file = files[kind] ?? null;
      return [
        kind,
        file === null ? null : yield* Look.take(kind, { name: file.name, content: Stream.succeed(file.content) }),
      ] as const;
    }),
  );
  yield* operation(Settings.draft({ ...rules, ...Record.fromEntries(taken) }));
});
