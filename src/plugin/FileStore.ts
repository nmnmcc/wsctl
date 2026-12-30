/**
 * Services that keep files, such as object stores. The operator adds a store
 * with the settings of a service, and says which kind of file goes there. A
 * service is made with `make`: its settings, those of them that say where there the files
 * lie, and how it is opened.
 *
 * @since 0.1.0
 */
import { Array, type Effect, Stream } from "effect";

import type { FileStore } from "#server/modules/FileStore";
import type { ModuleError } from "#server/modules/ModuleError";
import { joined, sizeOf } from "#server/stores/Bytes";

import { type FileStoreKind, opening, type Services, type Settings } from "./Kinds.ts";

export type { FileStore, Listed, Nature, Place } from "#server/modules/FileStore";

/**
 * Makes a service that keeps files. wsctl gives each file a name of its own and
 * never writes one twice, so nobody has to lock anything. Before a store is
 * saved, wsctl writes, reads, lists and removes a file there. A file is as large
 * as a copy of the whole database, so it passes as a stream: `inParts` cuts it for
 * services that take it in parts.
 *
 * **Example** (A service that takes each file at an address of its own)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { FileStore, Failure, Http, Setting } from "@nmnmcc/wsctl/plugin"
 * import { database, open } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Result, Schema, Stream } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const shelf = FileStore.make({
 *   settings: Schema.Struct({ address: Setting.Address, folder: Setting.Line }),
 *   where: ["folder"],
 *   open: Effect.fnUntraced(function* ({ address, folder }) {
 *     const { verifying } = yield* Http.Http
 *     const at = (within: string): FileStore.Place => {
 *       const send = (request: HttpClientRequest.HttpClientRequest) =>
 *         Effect.filterOrElse(Http.exchange(verifying, request), Http.isSuccess, ({ status }) =>
 *           Failure.refused(`HTTP ${status}`)
 *         )
 *       const fileAt = (name: string) => new URL(`${within}/${name}`, address)
 *       return {
 *         title: address.host,
 *         look: Effect.asVoid(send(HttpClientRequest.get(address))),
 *         write: Effect.fnUntraced(function* (name, content) {
 *           const bytes = yield* Stream.mkUint8Array(content)
 *           yield* send(HttpClientRequest.bodyUint8Array(HttpClientRequest.put(fileAt(name)), bytes))
 *           return bytes.length
 *         }),
 *         read: (name) =>
 *           Stream.unwrap(
 *             Effect.flatMap(Http.opened(verifying, HttpClientRequest.get(fileAt(name))), (answer) =>
 *               Result.isSuccess(answer) ? Effect.succeed(answer.success) : Failure.refused("It is not there.")
 *             )
 *           ),
 *         remove: (name) => Effect.asVoid(send(HttpClientRequest.delete(fileAt(name)))),
 *         list: Stream.empty
 *       }
 *     }
 *     return { ...at(folder), folder: (name) => at(`${folder}/${name}`) }
 *   })
 * })
 *
 * const settings = { address: "https://files.example.com", folder: "wsctl" }
 * const [size, sent] = await Effect.runPromise(
 *   Effect.gen(function* () {
 *     const { opened, received } = yield* open(shelf, settings, () => ({ status: 201, body: null }))
 *     const written = yield* opened.folder("copies").write("a", Stream.make(new Uint8Array(3)))
 *     return [written, (yield* received)[0]?.url.href] as const
 *   }).pipe(Effect.scoped, Effect.provide(database()))
 * )
 *
 * deepStrictEqual([size, sent], [3, "https://files.example.com/wsctl/copies/a"])
 * ```
 *
 * @since 0.1.0
 */
export const make = <const S extends Settings>({
  open,
  settings,
  where,
}: {
  readonly settings: S;
  /** The settings that say where there the files lie. They are not changed once there is a store. */
  readonly where: ReadonlyArray<Extract<keyof S["fields"], string>>;
  readonly open: (settings: S["Type"]) => Effect.Effect<FileStore, ModuleError, Services>;
}): FileStoreKind<S> => ({ settings, where, open: opening(settings, open) });

/**
 * Cuts a file into parts of at least this many bytes, but for the last one, such
 * that no more than one of them is ever in the memory. An empty file has none.
 *
 * @since 0.1.0
 */
export const inParts = <E, R>(content: Stream.Stream<Uint8Array, E, R>, size: number) =>
  Stream.mapAccum(
    content,
    (): ReadonlyArray<Uint8Array> => [],
    (held, piece): readonly [ReadonlyArray<Uint8Array>, ReadonlyArray<Uint8Array>] => {
      const all = [...held, piece];
      return sizeOf(all) >= size ? [[], [joined(all)]] : [all, []];
    },
    { onHalt: (held) => (Array.isReadonlyArrayNonEmpty(held) ? [joined(held)] : []) },
  );
