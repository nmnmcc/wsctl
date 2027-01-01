import { Array, Effect, FileSystem, Record, Stream } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";
import { ImportFile } from "#domain/Imports";

import * as FormerAddresses from "../FormerAddresses.ts";
import * as Imports from "../Imports.ts";
import * as Sample from "../imports/Sample.ts";
import { inquiry, operation } from "../Operation.ts";
import { send } from "./Sheets.ts";

export const ImportsLive = HttpApiBuilder.group(Api, "imports", (handlers) =>
  handlers.handleAll({
    imports: () => inquiry(Imports.list),
    import: ({ payload: { files: beside = [], input, ...sent } }) =>
      Effect.gen(function* () {
        const { readFile, stream } = yield* FileSystem.FileSystem;
        const { plan, ...mode } = input;
        const files = Array.flatMap(ImportFile.literals, (kind) =>
          Array.map(sent[kind] ?? [], ({ path }) =>
            Effect.map(Effect.orDie(readFile(path)), (bytes) => [kind, bytes] as const),
          ),
        );
        const enclosures: Imports.Enclosures = new Map(
          Array.map(beside, ({ name, path }) => [name, Stream.orDie(stream(path))] as const),
        );
        return yield* Imports.perform(Record.fromEntries(yield* Effect.all(files)), plan, mode, enclosures);
      }),
    names: () => inquiry(Imports.names),
    sample: ({ params: { file } }) =>
      Effect.map(Sample.files, (files) =>
        send({ content: Stream.succeed(files[file]), name: `${file}.csv`, type: "text/csv; charset=utf-8" }),
      ),
    formerAddresses: () => inquiry(FormerAddresses.list),
    addFormerAddress: ({ payload }) => operation(FormerAddresses.add(payload)),
    editFormerAddress: ({ params, payload }) => operation(FormerAddresses.edit(params.id, payload)),
    removeFormerAddress: ({ params }) => operation(FormerAddresses.remove(params.id)),
    origins: ({ query }) => inquiry(Imports.origins(query)),
  }),
);
