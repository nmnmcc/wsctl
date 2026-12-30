import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import * as DecisionList from "../DecisionList.ts";
import { inquiry } from "../Operation.ts";

export const DecisionsLive = HttpApiBuilder.group(Api, "decisions", (handlers) =>
  handlers.handleAll({
    points: () => inquiry(DecisionList.points),
    list: ({ query }) => inquiry(DecisionList.list(query)),
    ofRecord: ({ params: { id, kind } }) => inquiry(DecisionList.ofRecord(kind, id)),
  }),
);
