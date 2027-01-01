/**
 * Links to a file with the invoices of a month, as a regular mail has them for whoever gets it and does not work here, such
 * as a tax adviser. Whoever has the link gets these invoices and nothing else, as long as they still go out to that reader.
 */
import { Effect, type Redacted } from "effect";

import { issuedIn, type SharedInvoices } from "#domain/Documents";
import { NotFound } from "#domain/Errors";

import { Database } from "./database/Database.ts";
import * as Dispatches from "./Dispatches.ts";
import * as InvoiceFiles from "./documents/InvoiceFiles.ts";
import * as Limits from "./Limits.ts";
import { Office } from "./Operation.ts";
import * as Tokens from "./security/Tokens.ts";

/** Each file is made anew, and that of a large month is much work. */
const byLink: Limits.Limit = { limit: 30, window: "1 day" };

/** The link that a token is of, as long as it is good. */
const find = Effect.fnUntraced(function* (token: Redacted.Redacted) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const found = yield* read.query.invoiceLinks.findFirst({
    where: { digest: { eq: yield* Tokens.digestOf(token) }, goodUntil: { gte: today } },
  });
  return found !== undefined && (yield* Dispatches.isGoingOut(found.dispatchId)) ? found : undefined;
});

/** What somebody finds who has a link. */
export const look = Effect.fn("SharedInvoices.look")(function* (token: Redacted.Redacted) {
  const link = yield* find(token);
  if (link === undefined) return { _tag: "Over" } satisfies SharedInvoices;
  const { from, goodUntil, invoices, until } = link;
  const wanted = issuedIn(invoices, link);
  const documents = yield* InvoiceFiles.count(wanted, "others");
  return {
    _tag: "Open",
    from,
    until,
    format: invoices.format,
    documents,
    awaited: (yield* InvoiceFiles.count(wanted, "staff")) - documents,
    goodUntil,
  } satisfies SharedInvoices;
});

/** The file that a link leads to. */
export const file = Effect.fn("SharedInvoices.file")(function* (token: Redacted.Redacted) {
  const link = yield* find(token);
  if (link === undefined) return yield* new NotFound();
  yield* Limits.allow(["invoiceFile", link.id], byLink);
  const { settings } = yield* Office;
  return yield* InvoiceFiles.file(issuedIn(link.invoices, link), "others", {
    language: settings.language,
    timeZone: null,
  });
});
