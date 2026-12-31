/**
 * National systems for invoices, which an authority runs. One is made with
 * `make`: its settings, what it is, and how it is opened with its settings.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { InvoiceSystem, Nature } from "#server/modules/InvoiceSystem";
import type { ModuleError } from "#server/modules/ModuleError";

import { type InvoiceSystemKind, opening, type Services, type Settings } from "./Kinds.ts";

export type { Document, Mark } from "#domain/Clearances";
export type { Inbox, Received } from "#server/modules/Inbox";
export type {
  Before,
  InvoiceSystem,
  Nature,
  Outcome,
  Record,
  Sent,
  Taken,
  Written,
} from "#server/modules/InvoiceSystem";

/**
 * Makes a national system for invoices. wsctl tells it of every invoice, credit
 * note and debit note that is issued while the module is in use and the company
 * is in its `country`. It has the file of a document written by `write` once,
 * keeps it, and sends the same to `submit` until there is an answer. While a
 * system is at work on a document, `progress` asks for the result, less often
 * the longer it takes. What fails as unreachable is tried again for hours, and
 * what is refused is shown to staff with what the system says, who can have the
 * document written anew.
 *
 * **Example** (A register that gives each document of a company a number)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Domain, Http, InvoiceSystem, Setting } from "@nmnmcc/wsctl/plugin"
 * import { database, document, first, json, open } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Schema } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const Entry = Schema.Struct({ entry: Schema.String })
 *
 * const register = InvoiceSystem.make({
 *   country: Domain.CountryCode.make("DE"),
 *   currency: Domain.CurrencyCode.make("EUR"),
 *   isAwaited: true,
 *   isChained: false,
 *   isAddressed: false,
 *   most: 1,
 *   settings: Schema.Struct({ key: Setting.Secret }),
 *   open: ({ key }) =>
 *     Effect.map(Http.Http, ({ verifying }) => {
 *       const ask = (request: HttpClientRequest.HttpClientRequest) =>
 *         Http.exchange(verifying, HttpClientRequest.bearerToken(request, key))
 *       return {
 *         trial: Effect.asVoid(ask(HttpClientRequest.get("https://register.example.com/me"))),
 *         write: ({ buyer, number, total }) =>
 *           Effect.succeed(
 *             buyer.isCompany
 *               ? { content: JSON.stringify({ number, total }), memory: { number }, until: null, mark: null }
 *               : null
 *           ),
 *         submit: (records) =>
 *           Effect.forEach(records, ({ content }) =>
 *             HttpClientRequest.post("https://register.example.com/documents").pipe(
 *               HttpClientRequest.bodyText(content, "application/json"),
 *               ask,
 *               Effect.flatMap(Http.json(Entry)),
 *               Effect.map(({ entry }) => ({ state: "accepted" as const, registered: entry, mark: null }))
 *             )
 *           ).pipe(Effect.map((outcomes) => ({ outcomes, rest: null }))),
 *         // It answers at once, so nothing is ever on its way.
 *         progress: () => Effect.succeed([]),
 *         // It keeps nothing of suppliers.
 *         inbox: null
 *       }
 *     })
 * })
 *
 * const written = await Effect.runPromise(
 *   open(register, { key: "one" }, () => json({ entry: "R-1" })).pipe(
 *     Effect.flatMap(({ opened }) => opened.write(document, first)),
 *     Effect.scoped,
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(written, {
 *   content: '{"number":"2026-0042","total":11900}',
 *   memory: { number: "2026-0042" },
 *   until: null,
 *   mark: null
 * })
 * ```
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  open,
  settings,
  ...nature
}: Nature & {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<InvoiceSystem, ModuleError, Services>;
}): InvoiceSystemKind<S> => ({ ...nature, settings, open: opening(settings, open) });
