/** What somebody outside does who carries out orders of domains for the operator. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { DomainOrder, DomainOrderOutcome } from "../DomainOrders.ts";
import { NotFound, Refused } from "../Errors.ts";
import { VisitorAccess } from "./Access.ts";

const params = { token: Schema.Redacted(Schema.String.check(Schema.isMaxLength(200))) };

/**
 * Orders of domains, which whoever carries them out for the operator has got by mail. Whoever has the link of an order reads it
 * and records what has come of it, and gets at nothing else.
 */
export class DomainOrdersApi extends HttpApiGroup.make("domainOrders")
  .add(
    /** What is to be done for which domain. Nothing once that is done, or if the link never was one. */
    HttpApiEndpoint.get("view", "/domain-orders/:token", {
      params,
      success: Schema.NullOr(DomainOrder),
      error: NotFound,
    }),
    /** The code with which the domain is transferred. Nothing if there is none. */
    HttpApiEndpoint.post("code", "/domain-orders/:token/code", {
      params,
      success: Schema.Struct({ code: Schema.NullOr(Schema.Redacted(Schema.String)) }),
      error: [Refused, NotFound],
    }),
    /**
     * Records that the order is carried out, as if a registrar had answered, or why it cannot be, which staff are told. The link
     * does not work again.
     */
    HttpApiEndpoint.post("settle", "/domain-orders/:token", {
      params,
      payload: DomainOrderOutcome,
      error: [Refused, NotFound],
    }),
  )
  .middleware(VisitorAccess) {}
