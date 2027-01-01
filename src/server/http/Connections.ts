import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";
import { needOfAccount } from "#domain/Connections";

import * as Connections from "../Connections.ts";
import * as GatewayReplacement from "../GatewayReplacement.ts";
import * as MailingLists from "../MailingLists.ts";
import * as Modules from "../Modules.ts";
import { inquiry, operation } from "../Operation.ts";
import { permitted } from "./Access.ts";
import { explained } from "./Elsewhere.ts";

export const ConnectionsLive = HttpApiBuilder.group(Api, "connections", (handlers) =>
  handlers.handleAll({
    list: () => inquiry(Connections.list),
    offers: ({ query: { kind } }) => inquiry(Modules.offers(kind)),
    account: ({ params }) => inquiry(Connections.account(params.kind, params.name)),
    saveAccount: ({ params: { kind, name }, payload }) =>
      Effect.andThen(permitted(needOfAccount(kind)), explained(Connections.save(kind, { name, ...payload }))),
    trySettings: ({ params: { kind, name }, payload: { settings } }) =>
      Effect.andThen(permitted(needOfAccount(kind)), explained(Connections.attempt(kind, name, settings))),
    replaceSecret: ({ params: { kind, name, setting }, payload }) =>
      Effect.andThen(permitted(needOfAccount(kind)), explained(Modules.replaceSecret(kind, name, setting, payload))),
    replaceGateway: ({ params: { gateway }, payload }) => explained(GatewayReplacement.replace(gateway, payload)),
    compareList: ({ params: { name } }) => operation(MailingLists.order(name)),
    test: ({ payload }) => Connections.test(payload),
    testAll: () => Connections.testAll,
  }),
);
