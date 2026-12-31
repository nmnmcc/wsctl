import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import { inquiry, operation } from "../Operation.ts";
import * as Receiving from "../Receiving.ts";
import { download } from "./Files.ts";

export const SupplierInvoicesLive = HttpApiBuilder.group(Api, "supplierInvoices", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(Receiving.list(query)),
    inboxes: () => inquiry(Receiving.inboxesNow),
    file: ({ params }) => Effect.map(inquiry(Receiving.download(params.id)), download),
    forward: ({ params, payload }) => operation(Receiving.forward(params.id, payload.to)),
  }),
);
