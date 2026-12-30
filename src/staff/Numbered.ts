/** Addresses with the number of something in place of its ID, as that is all that people know of it. */
import { Array, Option, String, Struct } from "effect";

import { CustomerId, InvoiceId, OrderId, QuoteId, TicketId } from "#domain/Ids";
import type { NumberedKind } from "#domain/Numbered";

import { StaffRoute } from "./routes.ts";

/** The list in which each kind is, and the page of one of them. */
const kinds: Readonly<
  Record<NumberedKind, { readonly list: { readonly href: () => string }; readonly hrefOf: (id: string) => string }>
> = {
  Customer: {
    list: StaffRoute.Customers,
    hrefOf: (id) => StaffRoute.Customer.href({ params: { id: CustomerId.make(id) } }),
  },
  Order: { list: StaffRoute.Orders, hrefOf: (id) => StaffRoute.Order.href({ params: { id: OrderId.make(id) } }) },
  Invoice: {
    list: StaffRoute.Invoices,
    hrefOf: (id) => StaffRoute.Invoice.href({ params: { id: InvoiceId.make(id) } }),
  },
  Quote: { list: StaffRoute.Quotes, hrefOf: (id) => StaffRoute.Quote.href({ params: { id: QuoteId.make(id) } }) },
  Ticket: { list: StaffRoute.Tickets, hrefOf: (id) => StaffRoute.Ticket.href({ params: { id: TicketId.make(id) } }) },
};

/** The page of what has a number. */
export const pageOf = (kind: NumberedKind, id: string): string => kinds[kind].hrefOf(id);

/** What an address asks for by its number, if it does. */
export const numberedAt = (route: StaffRoute): { readonly kind: NumberedKind; readonly number: string } | null => {
  if (route._tag !== "NotFound") return null;
  const path = StaffRoute.printPath(route);
  return Option.getOrNull(
    Option.gen(function* () {
      const kind = yield* Array.findFirst(Struct.keys(kinds), (one) =>
        String.startsWith(`${kinds[one].list.href()}/`)(path),
      );
      const rest = String.slice(kinds[kind].list.href().length + 1)(path);
      const number = yield* Option.liftThrowable(decodeURIComponent)(rest);
      return yield* rest === "" || String.includes("/")(rest) ? Option.none() : Option.some({ kind, number });
    }),
  );
};
