/** What invoices are for, in a few words. */
import { Array, Effect, Record } from "effect";

import type { InvoiceId } from "#domain/Ids";
import type { InvoiceContent } from "#domain/InvoiceContents";

import { Database } from "./database/Database.ts";

/** What each invoice is for. What several lines are for is told once. */
export const contentsOf = Effect.fnUntraced(function* (ids: ReadonlyArray<InvoiceId>) {
  const { read } = yield* Database;
  const items = yield* read.query.invoiceItems.findMany({
    where: { invoiceId: { in: [...ids] }, standing: "billed" },
    columns: { invoiceId: true, kind: true, description: true, about: true },
    with: { domain: { columns: { name: true } } },
    orderBy: { id: "asc" },
  });
  return Record.map(
    Array.groupBy(items, ({ invoiceId }) => invoiceId),
    (lines) =>
      Array.dedupe(
        Array.map(lines, ({ about, description, domain, kind }): InvoiceContent => {
          // The line of a change or of what was used says more than the name.
          if (about !== null && kind !== "upgrade" && kind !== "usage")
            return { _tag: "Service", name: about.product, quantity: about.quantity };
          return domain === null ? { _tag: "Other", description } : { _tag: "Domain", name: domain.name };
        }),
      ),
  );
});
