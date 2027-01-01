/**
 * What wsctl asks of the access point through which the operator takes part
 * in Peppol. A document is handed over first and sent afterwards, so that
 * the name it has there is kept before anything leaves: a send that is asked
 * for again, as after an answer that was lost, is not a second delivery.
 */
import type { Effect } from "effect";

import type { Endpoint, Variant } from "#domain/Electronic";

import type { AccountModule } from "../plugins/Module.ts";
import type { Inbox } from "./Inbox.ts";
import type { ModuleError } from "./ModuleError.ts";

/** Who sends a document and who receives it, by their participant IDs. */
export interface Route {
  readonly sender: Endpoint;
  readonly receiver: Endpoint;
}

/** What has become of a document that was sent. One that is still `waiting` has to be sent again. */
export type Progress =
  | { readonly state: "waiting" | "transit" | "delivered" }
  /** With the words of the access point, if it has any. */
  | { readonly state: "failed"; readonly detail: string | null };

/** An access point, opened with the account of the operator. */
export interface AccessPoint {
  /** Finds out whether the account works. */
  readonly trial: Effect.Effect<void, ModuleError>;
  /** Hands over a document in UBL without sending it, and answers with its name there. */
  readonly upload: (ubl: string) => Effect.Effect<string, ModuleError>;
  /** Sends a document that was handed over, unless it is on its way or has arrived already. */
  readonly send: (reference: string, route: Route) => Effect.Effect<void, ModuleError>;
  readonly progress: (reference: string) => Effect.Effect<Progress, ModuleError>;
  /** What suppliers have sent to the operator through it, unless it does not hand that out. */
  readonly inbox: Inbox | null;
}

/** What is known of an access point before it is opened. */
export interface AccessPointNature {
  /** The variants of Peppol for some countries that it sends, besides Peppol BIS Billing 3.0. */
  readonly variants: ReadonlyArray<Variant>;
}

/** An access point of a plugin. */
export type AccessPointModule = AccountModule<AccessPointNature, AccessPoint>;
