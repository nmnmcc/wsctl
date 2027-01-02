/**
 * What wsctl asks of a connector: a system of the operator's own choice, such
 * as a CRM or the books of an accountant, that a plugin tells of what happens
 * here. wsctl needs nothing of it, and nothing waits for it.
 */
import { Context, type Effect } from "effect";

import type { Refused } from "#domain/Errors";
import type { EventName } from "#domain/Hooks";
import type { Heard } from "#plugin/Activity";

import type { Failure } from "../database/Database.ts";
import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

/** What a page or a command of the plugin works through: a connector, as it is opened at the moment. */
export class Lent extends Context.Service<Lent, object>()("wsctl/server/modules/Connector/Lent") {}

/** A connector, opened with the settings of the operator. */
export interface Connector {
  /** Finds out whether the settings work, if there is something to ask. */
  readonly trial: Effect.Effect<void, ModuleError> | null;
  /** Tells it of something that has happened, for which it listens. */
  readonly hear: (heard: Heard) => Effect.Effect<void, ModuleError | Refused | Failure>;
  /** Has a page or a command of its plugin speak to its system. */
  readonly lend: <A, E, R>(task: Effect.Effect<A, E, R>) => Effect.Effect<A, E, Exclude<R, Lent>>;
}

export interface Nature {
  /** What it listens for. */
  readonly hears: ReadonlyArray<EventName>;
}

export type ConnectorModule = AccountModule<Nature, Connector>;
