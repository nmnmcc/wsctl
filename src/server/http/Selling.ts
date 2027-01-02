import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";
import { isRelinked } from "#domain/Services";

import * as Entering from "../Entering.ts";
import { inquiry, ofAccount, operation, withAccount } from "../Operation.ts";
import * as Quotes from "../Quotes.ts";
import * as Selling from "../Selling.ts";
import { permitted } from "./Access.ts";

export const SellingLive = HttpApiBuilder.group(Api, "selling", (handlers) =>
  handlers.handleAll({
    assortment: ({ params }) => inquiry(ofAccount(params.id)(Selling.assortment)),
    choosable: ({ params, query }) => inquiry(ofAccount(params.id)(Selling.choosable(params.productId, query.cycle))),
    quoteOrder: ({ params, payload, query }) => inquiry(ofAccount(params.id)(Selling.quote(payload, query.language))),
    placeOrder: ({ params, payload }) =>
      Effect.andThen(
        payload.invoicing._tag === "Charged" ? permitted("billing.change") : Effect.void,
        Selling.sell(params.id, payload),
      ),
    quoteSale: ({ params, payload }) => Quotes.quoteSale(params.id, payload),
    enterService: ({ params, payload }) =>
      Effect.andThen(
        isRelinked({ serverId: null, username: "", moduleData: {} }, payload)
          ? permitted("services.passwords")
          : Effect.void,
        operation(withAccount(params.id)(Entering.enterService(payload))),
      ),
    enterDomain: ({ params, payload }) => operation(withAccount(params.id)(Entering.enterDomain(payload))),
  }),
);
