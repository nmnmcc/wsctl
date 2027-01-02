/** What invoices are for, in a few words. */
import { Array, Effect, Equal, Record, Struct } from "effect";

import type { InvoiceId } from "#domain/Ids";
import { InvoiceContent } from "#domain/InvoiceContents";

import { Database } from "./database/Database.ts";
import { together } from "./Together.ts";

/**
 * What each invoice is for, or was for if nothing of it is left. What several lines are for is told once, and so are
 * several services of one product.
 */
export const contentsOf = Effect.fnUntraced(function* (ids: ReadonlyArray<InvoiceId>) {
  const { read } = yield* Database;
  const items = yield* read.query.invoiceItems.findMany({
    where: { invoiceId: { in: [...ids] } },
    columns: { invoiceId: true, kind: true, description: true, about: true, serviceId: true, standing: true },
    with: { domain: { columns: { name: true } } },
    orderBy: { id: "asc" },
  });
  return Record.map(
    Array.groupBy(items, ({ invoiceId }) => invoiceId),
    (lines) => {
      const left = Array.filter(lines, ({ standing }) => standing === "billed");
      const each = Array.map(
        Array.isReadonlyArrayEmpty(left) ? lines : left,
        ({ about, description, domain, kind, serviceId }) => ({
          serviceId,
          content:
            // The line of a change or of what was used says more than the name.
            about !== null && kind !== "upgrade" && kind !== "usage"
              ? InvoiceContent.cases.Service.make({ product: about.product, quantity: about.quantity })
              : domain === null
                ? InvoiceContent.cases.Other.make({ description })
                : InvoiceContent.cases.Domain.make({ name: domain.name }),
        }),
      );
      return together(Array.map(Array.dedupeWith(each, Equal.equals), Struct.get("content")));
    },
  );
});
