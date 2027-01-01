/** What somebody does with a quote who has no account, but the link from its mail. */
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Api } from "#domain/api/Api";

import { quotePdf } from "../documents/Documents.ts";
import { inquiry, operation } from "../Operation.ts";
import * as QuoteLinks from "../QuoteLinks.ts";
import { invoiceName } from "../Reference.ts";
import { send } from "./Documents.ts";
import { asStranger, enter } from "./Entrance.ts";

export const QuoteLinksLive = HttpApiBuilder.group(Api, "quoteLinks", (handlers) =>
  handlers.handleAll({
    view: ({ params }) => QuoteLinks.view(params),
    price: ({ params, payload }) => asStranger(QuoteLinks.price(params, payload)),
    open: ({ params }) => asStranger(operation(QuoteLinks.opened(params))),
    accept: Effect.fnUntraced(function* ({ params, payload }) {
      const { invoice, token } = yield* asStranger(QuoteLinks.accept(params, payload));
      yield* enter("customer", token);
      return invoiceName(invoice);
    }),
    decline: ({ params }) => asStranger(operation(QuoteLinks.decline(params))),
    write: ({ params, payload }) => asStranger(operation(QuoteLinks.write(params, payload))),
    askAgain: ({ params }) => asStranger(operation(QuoteLinks.askAgain(params))),
    document: ({ params }) =>
      Effect.flatMap(inquiry(Effect.andThen(QuoteLinks.admit(params), quotePdf(params.id))), send),
  }),
);
