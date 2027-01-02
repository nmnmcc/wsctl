/** Where browsers connect to the screens of machines that only wsctl gets to. */
import { Effect, Schema } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import * as Consoles from "../Consoles.ts";
import { Site } from "../Site.ts";
import { sessionIn } from "./Entrance.ts";
import { address } from "./Whence.ts";

const nothing = HttpServerResponse.empty({ status: 404 });

/** The cookie comes along from wherever a page opens a connection, so only the pages of wsctl are let in. */
const connected = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const { url } = yield* Site;
  if (request.headers["origin"] !== url.origin) return nothing;
  const { note } = yield* HttpServerRequest.schemaSearchParams(Schema.Struct({ note: Schema.String }));
  const pass = yield* Consoles.relay(note, { token: yield* sessionIn("customer"), ip: yield* address });
  yield* pass(yield* request.upgrade);
  return HttpServerResponse.empty();
}).pipe(
  Effect.scoped,
  Effect.catchTag(["NotFound", "Refused", "SchemaError", "HttpServerError"], () => Effect.succeed(nothing)),
  Effect.catchTag("ModuleError", () => Effect.succeed(HttpServerResponse.empty({ status: 502 }))),
);

export const layer = HttpRouter.add("GET", "/console", connected);
