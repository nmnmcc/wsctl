/**
 * What wsctl asks of a connector: a system of the operator's own choice, such
 * as a CRM or the books of an accountant, that a plugin tells of what happens
 * here. wsctl needs nothing of it, and nothing waits for it.
 */
import type { Effect } from "effect";

import type { Refused } from "#domain/Errors";
import type { EventName } from "#domain/Hooks";
import type { Heard } from "#plugin/Activity";

import type { Failure } from "../database/Database.ts";
import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

/** A connector, opened with the settings of the operator. */
export interface Connector {
  /** Finds out whether the settings work, if there is something to ask. */
  readonly trial: Effect.Effect<void, ModuleError> | null;
  /** Tells it of something that has happened, for which it listens. */
  readonly hear: (heard: Heard) => Effect.Effect<void, ModuleError | Refused | Failure>;
}

export interface Nature {
  /** What it listens for. */
  readonly hears: ReadonlyArray<EventName>;
}

export type ConnectorModule = AccountModule<Nature, Connector>;
