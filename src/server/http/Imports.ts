import { Array, Effect, FileSystem, Record, Stream } from "effect";
import type { Multipart } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";
import { ImportFile } from "#domain/Imports";

import * as FormerAddresses from "../FormerAddresses.ts";
import * as Imports from "../Imports.ts";
import * as Sample from "../imports/Sample.ts";
import { inquiry, operation } from "../Operation.ts";
import { BroughtReaders } from "../plugins/Loader.ts";
import { send } from "./Sheets.ts";

type Sent = Readonly<Partial<Record<ImportFile, ReadonlyArray<Multipart.PersistedFile>>>>;

/** The tables of an import, as they were sent. */
const tablesOf = Effect.fnUntraced(function* (sent: Sent) {
  const { readFile } = yield* FileSystem.FileSystem;
  const files = Array.flatMap(ImportFile.literals, (kind) =>
    Array.map(sent[kind] ?? [], ({ path }) =>
      Effect.map(Effect.orDie(readFile(path)), (bytes) => [kind, bytes] as const),
    ),
  );
  return Record.fromEntries(yield* Effect.all(files)) satisfies Imports.Files;
});

export const ImportsLive = HttpApiBuilder.group(Api, "imports", (handlers) =>
  handlers.handleAll({
    imports: () => inquiry(Imports.list),
    import: ({ payload: { files: beside = [], input, ...sent } }) =>
      Effect.gen(function* () {
        const { stream } = yield* FileSystem.FileSystem;
        const { plan, ...mode } = input;
        const enclosures: Imports.Enclosures = new Map(
          Array.map(beside, ({ name, path }) => [name, Stream.orDie(stream(path))] as const),
        );
        return yield* Imports.perform(yield* tablesOf(sent), plan, mode, enclosures);
      }),
    compare: ({ payload: { input, laterInvoices, laterLines = [], ...sent } }) =>
      Effect.gen(function* () {
        const later = yield* tablesOf({ invoices: laterInvoices, lines: laterLines });
        return yield* Imports.compare(yield* tablesOf(sent), later, input);
      }),
    systems: () => BroughtReaders,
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
