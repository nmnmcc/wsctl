import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { CurrentUser } from "#domain/api/Access";
import { Api } from "#domain/api/Api";

import * as Applications from "../Applications.ts";
import * as Connections from "../Connections.ts";
import { beyond } from "../database/Changes.ts";
import { inquiry, operation } from "../Operation.ts";
import * as Sessions from "../Sessions.ts";
import * as SigningKeys from "../SigningKeys.ts";

export const ConsentsLive = HttpApiBuilder.group(Api, "consents", (handlers) =>
  handlers.handleAll({
    list: () => Effect.flatMap(CurrentUser, ({ session }) => inquiry(Applications.allowed(session.id))),
    withdraw: ({ params }) =>
      Effect.flatMap(CurrentUser, ({ session }) => operation(Applications.withdraw(session.id, params.id))),
    question: ({ query }) =>
      Effect.flatMap(CurrentUser, ({ session, token }) =>
        inquiry(
          Effect.flatMap(Sessions.shown(token), (shown) => Applications.question(query.request, session.id, shown)),
        ),
      ),
    allow: ({ payload }) =>
      Effect.flatMap(CurrentUser, ({ session, token }) =>
        operation(
          Effect.flatMap(Sessions.shown(token), (shown) => Applications.allow(payload.request, session.id, shown)),
        ),
      ),
    deny: ({ payload }) => inquiry(Applications.deny(payload.request)),
  }),
);

// What a question says of the program that asks is sealed, and good for some minutes only. So neither answer is kept.
export const ArrivalsLive = HttpApiBuilder.group(Api, "arrivals", (handlers) =>
  handlers.handleAll({
    view: ({ query }) => Effect.andThen(beyond, inquiry(Applications.arrival(query.request))),
  }),
);

export const PartingsLive = HttpApiBuilder.group(Api, "partings", (handlers) =>
  handlers.handleAll({
    view: ({ query }) => Effect.andThen(beyond, inquiry(Applications.parting(query.request))),
  }),
);

export const ApplicationsLive = HttpApiBuilder.group(Api, "applications", (handlers) =>
  handlers.handleAll({
    list: () => inquiry(Applications.list),
    get: ({ params }) => inquiry(Connections.application(params.id)),
    add: ({ payload }) => operation(Applications.add(payload)),
    edit: ({ params, payload }) => operation(Applications.edit(params.id, payload)),
    replaceSecret: ({ params, payload }) => operation(Applications.replaceSecret(params.id, payload)),
    endSecret: ({ params }) => operation(Applications.endSecret(params.id, params.secret)),
    replaceKey: () => operation(SigningKeys.replace),
    remove: ({ params }) => operation(Applications.remove(params.id)),
  }),
);
