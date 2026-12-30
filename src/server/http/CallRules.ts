/**
 * With which rules each call can be refused. The source says so, but it takes a parser to find it there, which an installation
 * does not have. So a build notes it beside the scripts of the pages, for the description of the API.
 */
import { Effect, FileSystem, Option, Path, Schema } from "effect";

import { Rule } from "#domain/Errors";

import { directory } from "./Assets.ts";

/** In the directory of a build. */
export const rulesFile = ".vite/rules.json";

/** By the group and the name of a call. */
export const CallRules = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Array(Rule)));

/** Tells the rules of a call. */
export type RulesOf = (call: string) => ReadonlyArray<Rule>;

export const unknown: RulesOf = () => [];

/** Those that the build has noted. While wsctl is developed there may be none. */
export const noted = Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* Effect.option(files.readFileString(path.join(yield* directory, rulesFile)));
  if (Option.isNone(text)) return unknown;
  const rules = yield* Schema.decodeEffect(CallRules)(text.value);
  return ((call) => rules[call] ?? []) satisfies RulesOf;
});
