import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import * as ServerMoves from "../ServerMoves.ts";
import { explained } from "./Elsewhere.ts";

export const ServerMovesLive = HttpApiBuilder.group(Api, "serverMoves", (handlers) =>
  handlers.handleAll({
    view: ({ params, query }) => explained(ServerMoves.view(params.id, query.to)),
    move: ({ params, payload }) => explained(ServerMoves.move(params.id, payload)),
  }),
);
