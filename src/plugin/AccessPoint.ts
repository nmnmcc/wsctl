/**
 * Access points to Peppol, through which the operator sends e-invoices. One is
 * made with `make`: its settings, and how it is opened with them.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { Variant } from "#domain/Electronic";
import type { AccessPoint } from "#server/modules/AccessPoint";
import type { ModuleError } from "#server/modules/ModuleError";

import { type AccessPointKind, opening, type Services, type Settings } from "./Kinds.ts";

export type { Endpoint, Variant } from "#domain/Electronic";
export type { AccessPoint, Progress, Route } from "#server/modules/AccessPoint";
export type { Inbox, Received } from "#server/modules/Inbox";

/**
 * Makes an access point. `variants` names which of those that Peppol has for some countries it sends, besides Peppol
 * BIS Billing 3.0: `aunz` of Australia and New Zealand, `jp` of Japan and `sg` of Singapore. Nothing in another one is
 * ever handed to it.
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  open,
  settings,
  variants,
}: {
  readonly settings: S;
  readonly variants: ReadonlyArray<Variant>;
  readonly open: (settings: S["Type"]) => Effect.Effect<AccessPoint, ModuleError, Services>;
}): AccessPointKind<S> => ({ settings, variants, open: opening(settings, open) });
