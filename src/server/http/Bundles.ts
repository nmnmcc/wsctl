import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import * as BundleOffers from "../BundleOffers.ts";
import * as Bundles from "../Bundles.ts";
import { inquiry, operation } from "../Operation.ts";

export const StaffBundlesLive = HttpApiBuilder.group(Api, "staffBundles", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(Bundles.list(query)),
    add: ({ payload }) => operation(Bundles.add(payload)),
    get: ({ params }) => inquiry(Bundles.view(params.id)),
    choosable: ({ params, query }) => inquiry(Bundles.choosable(params.id, query.cycle)),
    try: ({ payload }) => inquiry(BundleOffers.tried(payload)),
    use: ({ params }) => inquiry(Bundles.use(params.id)),
    edit: ({ params, payload }) => operation(Bundles.edit(params.id, payload)),
    stop: ({ params, payload }) => operation(Bundles.stop(params.id, payload)),
    remove: ({ params }) => operation(Bundles.remove(params.id)),
  }),
);
