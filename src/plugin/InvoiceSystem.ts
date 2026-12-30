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
