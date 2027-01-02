/** What somebody outside does who carries out orders of domains for the operator. */
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import * as DomainOrders from "../DomainOrders.ts";
import { inquiry, operation } from "../Operation.ts";

export const DomainOrdersLive = HttpApiBuilder.group(Api, "domainOrders", (handlers) =>
  handlers.handleAll({
    view: ({ params }) => inquiry(DomainOrders.view(params.token)),
    code: ({ params }) => Effect.map(operation(DomainOrders.code(params.token)), (code) => ({ code })),
    settle: ({ params, payload }) => operation(DomainOrders.settle(params.token, payload)),
  }),
);
