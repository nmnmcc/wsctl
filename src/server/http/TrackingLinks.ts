import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import { inquiry, operation } from "../Operation.ts";
import * as TrackingLinks from "../TrackingLinks.ts";

export const StaffTrackingLinksLive = HttpApiBuilder.group(Api, "staffTrackingLinks", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(TrackingLinks.list(query)),
    incomes: ({ query }) => inquiry(TrackingLinks.incomes(query)),
    add: ({ payload }) => operation(TrackingLinks.add(payload)),
    get: ({ params }) => inquiry(TrackingLinks.view(params.id)),
    use: ({ params }) => inquiry(TrackingLinks.use(params.id)),
    edit: ({ params, payload }) => operation(TrackingLinks.edit(params.id, payload)),
    remove: ({ params }) => operation(TrackingLinks.remove(params.id)),
  }),
);

export const TrackingLinksLive = HttpApiBuilder.group(Api, "trackingLinks", (handlers) =>
  handlers.handleAll({
    follow: ({ params }) => TrackingLinks.follow(params.slug),
    begin: ({ params }) => TrackingLinks.begin(params.slug),
  }),
);
