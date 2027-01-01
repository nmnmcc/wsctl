/**
 * Formats in which programs for accounting read invoices, credit notes and debit
 * notes from a file, which staff load there by hand. One is made with `make`: its
 * settings, and how it is opened with them.
 *
 * It is for programs that publish a format and let no other program in. Where a
 * program does, a `Bookkeeper` enters the documents by itself.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { Exporter } from "#server/modules/Exporter";
import type { ModuleError } from "#server/modules/ModuleError";

import { type ExporterKind, opening, type Services, type Settings } from "./Kinds.ts";

export type { Hindrance } from "#domain/Books";
export type { Exporter, Written } from "#server/modules/Exporter";

/**
 * Makes a format. wsctl asks for the rows of each document of a month, writes
 * them below the titles as CSV in UTF-8, and makes a ZIP file of several if the
 * program takes no more at once. Staff see which documents the file lacks, with
 * the reason that `rows` fails with. Texts that a spreadsheet would take for a
 * formula get an apostrophe in front.
 *
 * **Example** (A program that takes invoices with one line)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Exporter, Money, Setting } from "@nmnmcc/wsctl/plugin"
 * import { bill, buyer, database, open } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Result, Schema } from "effect"
 *
 * const ledger = Exporter.make({
 *   settings: Schema.Struct({ account: Setting.Line }),
 *   open: ({ account }) =>
 *     Effect.succeed({
 *       columns: ["Number", "Day", "Customer", "Amount", "Account"],
 *       rows: ({ currency, issuedOn, kind, number, total }, { name }) =>
 *         kind === "invoice"
 *           ? Result.succeed([[number, issuedOn, name, Money.Amount.format(total, currency.decimals), account]])
 *           : Result.fail("correction"),
 *       most: { documents: 100, rows: null }
 *     })
 * })
 *
 * const rows = await Effect.runPromise(
 *   open(ledger, { account: "200" }).pipe(
 *     Effect.map(({ opened }) => opened.rows(bill, buyer)),
 *     Effect.scoped,
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(rows, Result.succeed([["2026-0042", "2026-03-04", "Ada Lovelace", "119.00", "200"]]))
 * ```
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  open,
  settings,
}: {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<Exporter, ModuleError, Services>;
}): ExporterKind<S> => ({ settings, open: opening(settings, open) });
