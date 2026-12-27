/**
 * The makers of browsers, who take notices for them. Whoever has a browser says where its maker is, and so could name
 * any address: these are reached on the internet alone, and nothing of what they answer is told but the status.
 */
import { Context, type Effect } from "effect";
import type { HttpClientRequest } from "effect/http";

import type { ModuleError } from "./ModuleError.ts";

export class Makers extends Context.Service<
  Makers,
  {
    /** Hands something over, and answers with the status that came back. */
    readonly hand: (request: HttpClientRequest.HttpClientRequest) => Effect.Effect<number, ModuleError>;
  }
>()("wsctl/server/modules/Makers") {}
