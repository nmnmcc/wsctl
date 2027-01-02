import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { CurrentCustomer, CurrentStaff } from "#domain/api/Access";
import { Api } from "#domain/api/Api";

import * as Exports from "../Exports.ts";
import * as Ledger from "../Ledger.ts";
import { inquiry, operation } from "../Operation.ts";
import * as QuoteLinks from "../QuoteLinks.ts";
import * as QuoteMessages from "../QuoteMessages.ts";
import * as Quotes from "../Quotes.ts";
import { invoiceName } from "../Reference.ts";
import * as Store from "../Store.ts";
import { admitted, permitted } from "./Access.ts";
import { changeOwn, readOwn, withOwn } from "./Account.ts";
import { download, keeping } from "./Files.ts";
import { send } from "./Sheets.ts";

export const QuotesLive = HttpApiBuilder.group(Api, "quotes", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => readOwn(Quotes.list(query)),
    make: ({ payload }) =>
      Effect.gen(function* () {
        const { session } = yield* CurrentCustomer;
        // Whoever may not order asks the owner, and sends nothing of the account to anybody else.
        if (payload.recipient !== null) {
          yield* admitted(session, "orders");
          yield* admitted(session, "quotes");
        }
        yield* Store.confirm(payload.cart);
        return yield* Quotes.quoteOrder(session.id, payload);
      }),
    summary: () => readOwn(Quotes.summary),
    get: ({ params }) => readOwn(Quotes.view(params.id)),
    open: ({ params }) => changeOwn(Quotes.opened(params.id)),
    accept: ({ params, payload }) =>
      Effect.gen(function* () {
        const { session } = yield* CurrentCustomer;
        const { order } = yield* readOwn(Quotes.view(params.id));
        // Since the quote was made somebody else may have got a name, or its registry may want more for it.
        yield* Store.confirm({ domains: order?.domains ?? [] });
        return yield* changeOwn(
          Quotes.accept(params.id, payload, admitted(session, "orders")).pipe(
            Effect.flatMap(Ledger.invoiceOf),
            Effect.map(invoiceName),
          ),
        );
      }),
    take: ({ params, payload }) => changeOwn(QuoteLinks.take({ ...params, ...payload })),
    decline: ({ params }) => changeOwn(Quotes.decline(params.id)),
    write: ({ params, payload }) => changeOwn(QuoteMessages.post(params.id, payload)),
    askForChange: ({ params, payload }) =>
      keeping(payload, (input, files) => withOwn(QuoteMessages.askForChange(params.id, input, files)), "attachments"),
    askAgain: ({ params }) => changeOwn(QuoteMessages.askAgain(params.id)),
    download: ({ params }) => Effect.map(readOwn(QuoteMessages.ownFile(params.id, params.fileId)), download),
  }),
);

export const StaffQuotesLive = HttpApiBuilder.group(Api, "staffQuotes", (handlers) =>
  handlers.handleAll({
    list: ({ query }) => inquiry(Quotes.staffList(query)),
    counts: ({ query }) => inquiry(Quotes.counts(query)),
    senders: () => inquiry(Quotes.senders),
    file: ({ query }) =>
      Effect.flatMap(CurrentStaff, ({ session }) => Effect.map(inquiry(Exports.ofQuotes(query, session)), send)),
    add: ({ payload }) => operation(Quotes.create(payload)),
    offerChange: ({ payload }) => operation(Quotes.offerChange(payload)),
    get: ({ params }) => inquiry(Quotes.staffView(params.id)),
    edit: ({ params, payload }) => operation(Quotes.edit(params.id, payload)),
    note: ({ params, payload }) => operation(Quotes.keepNote(params.id, payload)),
    remove: ({ params }) => operation(Quotes.remove(params.id)),
    duplicate: ({ params }) => operation(Quotes.duplicate(params.id)),
    send: ({ params, payload }) => operation(Quotes.send(params.id, payload)),
    accept: ({ params: { id }, payload }) =>
      operation(
        Effect.gen(function* () {
          if (yield* Quotes.isForStranger(id)) yield* permitted("customers.change");
          return yield* Quotes.acceptFor(id, payload);
        }),
      ),
    answer: ({ params, payload }) => operation(QuoteMessages.answer(params.id, payload)),
    download: ({ params }) => Effect.map(inquiry(QuoteMessages.download(params.id, params.fileId)), download),
    setBack: ({ params, payload }) => operation(Quotes.setBack(params.id, payload)),
  }),
);
