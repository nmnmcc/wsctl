/** What somebody does who lets the operator take money from their bank account. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { MandateGiven, MandateInput, MandateRequest } from "../Debits.ts";
import { NotFound, Refused, TooMany } from "../Errors.ts";
import { Language } from "../Language.ts";
import { VisitorAccess } from "./Access.ts";

const params = { token: Schema.Redacted(Schema.String.check(Schema.isMaxLength(4000))) };

/**
 * The page on which a mandate for SEPA debits is given. Whoever begins to keep a payment method or to pay with such a way is
 * sent there, and its address is good for an hour.
 */
export class MandatesApi extends HttpApiGroup.make("mandates")
  .add(
    /** To whom the mandate is given, and what is taken with it first. */
    HttpApiEndpoint.get("view", "/mandates/:token", { params, success: MandateRequest, error: [Refused, NotFound] }),
    /** Gives the mandate. The browser goes on to the address in the answer, where it is kept as a payment method. */
    HttpApiEndpoint.post("give", "/mandates/:token", {
      params,
      payload: Schema.Struct({
        mandate: MandateInput,
        /** The language in which its words were read. */
        language: Language,
      }),
      success: MandateGiven,
      error: [Refused, NotFound, TooMany],
    }),
  )
  .middleware(VisitorAccess) {}
