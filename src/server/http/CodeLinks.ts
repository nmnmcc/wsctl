/** What somebody does who reads the transfer code of a domain with a link. */
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import * as CodeLinks from "../CodeLinks.ts";
import { inquiry } from "../Operation.ts";
import { summarized } from "./Elsewhere.ts";

export const CodeLinksLive = HttpApiBuilder.group(Api, "codeLinks", (handlers) =>
  handlers.handleAll({
    view: ({ params }) => inquiry(CodeLinks.look(params.token)),
    read: ({ params }) => Effect.map(summarized(CodeLinks.read(params.token)), (code) => ({ code })),
  }),
);
