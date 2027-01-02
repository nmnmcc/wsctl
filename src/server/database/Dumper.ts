/** The whole database in one file. */
import { Context, type Effect, type Scope } from "effect";

import type { ModuleError } from "../modules/ModuleError.ts";
import type { Database } from "./Database.ts";

export class Dumper extends Context.Service<
  Dumper,
  {
    /** Writes the database as it is now into a file. */
    readonly dump: (file: string) => Effect.Effect<void, ModuleError>;
    /**
     * Puts what a file has in the place of all that the database holds, and then does with it what a script says. If anything
     * is wrong, nothing changes.
     */
    readonly restore: (file: string, script?: string) => Effect.Effect<void, ModuleError>;
    /**
     * Puts what a file has into a database of its own on the same server, and answers that one. It is only there for as
     * long as the scope is open.
     */
    readonly restoreBeside: (file: string) => Effect.Effect<Database["Service"], ModuleError, Scope.Scope>;
  }
>()("wsctl/server/database/Dumper") {}
