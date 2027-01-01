/**
 * Readers of other billing systems, for whoever moves to wsctl. A reader is
 * made with `make`: what it has to be told, such as the address of the other
 * system and a key for its API, and how it reads all of it.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { Taken } from "#server/modules/Importer";
import type { ModuleError } from "#server/modules/ModuleError";

import { type ImporterKind, opening, type ReaderServices, type Settings } from "./Kinds.ts";

/** How often something is billed, in the words that the files have for it. */
export { Cycle } from "#domain/Cycle";
export type { FieldKind, ImportFile } from "#domain/Imports";
export type { OptionKind, PayType } from "#domain/Vocabulary";
export type { Enclosure, Line, Lines, Plan, Taken, Told } from "#server/modules/Importer";

/**
 * Makes a reader. It changes nothing in the other system and nothing in wsctl:
 * what it answers with becomes CSV files and their plan, which whoever moves
 * reads, corrects and tries before anything is taken over. So a reader brings
 * what it found as it stands there, and leaves empty what it does not know.
 * What each file can have is in the guide “From another system”.
 *
 * Records name each other by the IDs that they have in the other system. The
 * plan names that system, always the same, as wsctl knows by it what came
 * before, and says what the words of the files mean here where they differ.
 *
 * It can read for hours, so it asks politely and waits when it is told to. If
 * anything is missing from what it was promised, it fails, as nobody would
 * miss a customer that is not in the files.
 *
 * **Example** (A system with a list of its customers)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Answers, Http, Importer, Setting } from "@nmnmcc/wsctl/plugin"
 * import { json, reading } from "@nmnmcc/wsctl/plugin/testing"
 * import { Array, Effect, Schema } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const house = Importer.make({
 *   settings: Schema.Struct({ address: Setting.Address, key: Setting.Secret }),
 *   read: ({ address, key }) =>
 *     Effect.gen(function* () {
 *       const { verifying } = yield* Http.Http
 *       const request = HttpClientRequest.get(Answers.within(address, "api/clients"))
 *       const clients = yield* Http.exchange(verifying, HttpClientRequest.bearerToken(request, key)).pipe(
 *         Effect.flatMap(Http.json(Schema.Array(Answers.Answer)))
 *       )
 *       return {
 *         plan: { source: "house", values: { customers: { status: { frozen: "inactive" } } } },
 *         lines: {
 *           customers: Array.map(clients, (client) => ({
 *             id: Answers.text(client, "id"),
 *             email: Answers.text(client, "mail"),
 *             name: Answers.text(client, "name"),
 *             status: Answers.worded(Answers.text(client, "state"))
 *           }))
 *         },
 *         told: { passwords: clients.length }
 *       }
 *     })
 * })
 *
 * const { taken } = await Effect.runPromise(
 *   Effect.scoped(
 *     reading(house, { address: "https://old.example.com/billing", key: "one" }, () =>
 *       json([{ id: 7, mail: "ada@example.com", name: "Ada Lovelace", state: "Frozen" }])
 *     )
 *   )
 * )
 *
 * deepStrictEqual(taken.lines.customers, [
 *   { id: "7", email: "ada@example.com", name: "Ada Lovelace", status: "frozen" }
 * ])
 * ```
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  read,
  settings,
}: {
  readonly settings: S;
  readonly read: (settings: S["Type"]) => Effect.Effect<Taken, ModuleError, ReaderServices>;
}): ImporterKind<S> => ({ settings, read: opening(settings, read) });
