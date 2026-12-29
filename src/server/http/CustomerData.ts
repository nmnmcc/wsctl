import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";
import { partsOf } from "#domain/CustomerData";

import * as CustomerData from "../CustomerData.ts";
import { beyond } from "../database/Changes.ts";
import * as DataRequests from "../DataRequests.ts";
import { inquiry, operation } from "../Operation.ts";
import { changeOwn, readOwn } from "./Account.ts";
import { change } from "./Customers.ts";
import { send } from "./Documents.ts";

export const CustomerDataLive = HttpApiBuilder.group(Api, "customerData", (handlers) =>
  handlers.handleAll({
    // Each download is logged, so none is given again from what was kept.
    file: (request) =>
      Effect.andThen(beyond, Effect.flatMap(change(CustomerData.file(partsOf(request.query)))(request), send)),
  }),
);

export const DataRequestsLive = HttpApiBuilder.group(Api, "dataRequests", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(DataRequests.list(query)),
    get: ({ params }) => inquiry(DataRequests.view(params.id)),
    tell: ({ params: { id }, payload }) => operation(DataRequests.withOwnerOf(id)(DataRequests.tell(id, payload))),
    decline: ({ params: { id }, payload }) =>
      operation(DataRequests.withOwnerOf(id)(DataRequests.decline(id, payload))),
    postpone: ({ params: { id }, payload }) =>
      operation(DataRequests.withOwnerOf(id)(DataRequests.postpone(id, payload))),
  }),
);

export const OwnDataLive = HttpApiBuilder.group(Api, "ownData", (handlers) =>
  handlers.handleAll({
    get: () => readOwn(DataRequests.own),
    // Each download is logged and mailed, so none is given again from what was kept.
    file: ({ query }) => Effect.andThen(beyond, Effect.flatMap(changeOwn(DataRequests.load(query)), send)),
    ask: ({ payload }) => changeOwn(DataRequests.ask(payload)),
    withdraw: ({ params }) => changeOwn(DataRequests.withdraw(params.id)),
  }),
);
