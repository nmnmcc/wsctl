/** What somebody does who reads the transfer code of a domain with a link. */
import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { CodeOffer } from "../CodeLinks.ts";
import { NotFound, Refused, TooMany } from "../Errors.ts";
import { VisitorAccess } from "./Access.ts";

const params = { token: Schema.Redacted(Schema.String.check(Schema.isMaxLength(200))) };

/** The transfer code of a domain, which staff have sent as a link. Whoever has the link reads it, and gets at nothing else. */
export class CodeLinksApi extends HttpApiGroup.make("codeLinks")
  .add(
    /** Of which domain the code can be read. A link that is no longer good, or never was, is over. */
    HttpApiEndpoint.get("view", "/code-links/:token", { params, success: CodeOffer }),
    /**
     * Asks the registrar for the code. Nothing if it mails the code to the registrant instead. The log of the domain has
     * each time that somebody read it.
     */
    HttpApiEndpoint.post("read", "/code-links/:token/code", {
      params,
      success: Schema.Struct({ code: Schema.NullOr(Schema.Redacted(Schema.String)) }),
      error: [Refused, NotFound, TooMany],
    }),
  )
  .middleware(VisitorAccess) {}
