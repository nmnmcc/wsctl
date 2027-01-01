/**
 * Notes in a build with which rules each call of the API can be refused: `node src/website/noteRules.ts`. Only what developers
 * have can read that in the source, and an installation is to say it as well.
 */
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Array, Effect, FileSystem, Function, Path, Record, Schema } from "effect";
import { HttpApi } from "effect/http-api";

import { Api } from "#domain/api/Api";
import { directory } from "#server/http/Assets";
import { CallRules, rulesFile } from "#server/http/CallRules";

import { rules } from "./Rules.ts";

const calls = Array.empty<string>();
HttpApi.reflect(Api, {
  onGroup: Function.constVoid,
  onEndpoint: ({ endpoint, group }) => void calls.push(`${group.identifier}.${endpoint.identifier}`),
});

Effect.gen(function* () {
  const files = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const rulesOf = yield* rules;
  const known = Record.filter(
    Record.fromIterableWith(calls, (call) => [call, rulesOf(call)]),
    Array.isReadonlyArrayNonEmpty,
  );
  yield* files.writeFileString(path.join(yield* directory, rulesFile), yield* Schema.encodeEffect(CallRules)(known));
}).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
