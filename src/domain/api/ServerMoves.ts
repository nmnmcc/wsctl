/** Services that change their server, because somebody has taken their accounts to another one. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { NotFound, Refused } from "../Errors.ts";
import { ServerId } from "../Ids.ts";
import { ServerMove, ServerMoveResult, ServerMoves } from "../ServerMoves.ts";
import { AreaOfStaff, NeedsOfStaff, StaffAccess, StaffIdentity } from "./Access.ts";

const error = [Refused, NotFound];
const params = { id: ServerId };

export class ServerMovesApi extends HttpApiGroup.make("serverMoves")
  .add(
    /**
     * The services of a server whose accounts could be at another one by now. With `to`, that server is asked for its
     * accounts, and each service says whether its own is there: with the same domain and user name, or with the mark that
     * wsctl gives to machines.
     */
    HttpApiEndpoint.get("view", "/servers/:id/moves", {
      params,
      query: Schema.Struct({ to: Schema.optionalKey(ServerId) }),
      success: ServerMoves,
      error,
    }),
    /**
     * Gives services the server to which somebody has taken their accounts, which is asked again before. Neither server is
     * told to do anything: the old accounts stay until somebody deletes them. Each service is moved on its own, so that
     * one that cannot move leaves the others.
     */
    HttpApiEndpoint.post("move", "/servers/:id/moves", {
      params,
      payload: ServerMove,
      success: ServerMoveResult,
      error,
    }).annotate(NeedsOfStaff, "services.change"),
  )
  .annotate(AreaOfStaff, "services")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
